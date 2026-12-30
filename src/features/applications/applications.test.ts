import { expect, mock, test } from 'bun:test'
import { overview, personal, releaseOptions, releasePath, serviceLink } from './model'
import { nativeToolForPath } from '../../lib/native-tool-navigation'
import type { AppSettings } from '../../types'

const owner = { apiBaseUrl:'https://api.hanasand.com/api', userId:'me', authToken:'synthetic', selectedOrganizationId:'personal' } as AppSettings
const launch = { id:'launch',ownerId:'me',startedBy:'me',vmName:'vm1',serviceName:'shop',status:'running',accessPolicy:'owner_only',createdAt:'2026-02-01' }
const release = { vm_name:'vm1',service_name:'shop',live:true,status:'current',id:'rel_current',image:'first',deployment_id:'launch',revision:'a'.repeat(40) }
const old = { ...release,id:'rel_old',image:'previous',status:'superseded',live:false }
const calls: string[] = []
let answer: ((url: string,init: RequestInit) => Response) | undefined
let indexStatus = 404
mock.module('../../lib/api',()=>({
    apiFetch:async (_settings: AppSettings,url: string,init: RequestInit)=>{
        calls.push(init.method+' '+url)
        if (answer) return answer(url,init)
        if (init.method==='POST') return Response.json({ state:'healthy',checkedAt:'2026-02-01',streak:0,restarts:1 })
        if (url.endsWith('/service-console/applications')) {
            return Response.json([{...launch,startedBy:undefined}],{status:indexStatus})
        }
        return Response.json({deployments:[launch]})
    },
}))
const { loadOverview, verifyService, sample, delivery, investigate, checkRoute, checkDomain, routes, domains, applyRelease } = await import('./api')
test('inbound notification links can open a view but never dispatch an action',()=>{
    expect(serviceLink('/agent-activity?service=deploy_123')).toEqual({tool:'applications',query:'deploy_123'})
    expect(nativeToolForPath('/applications')).toBe(serviceLink('deployments#release-controls')?.tool)
    expect(nativeToolForPath('/deployments')).toBe('deployments')
    expect(nativeToolForPath('/notifications')).toBe(serviceLink('notifications')?.tool)
    for (const bad of ['//deployments','deployments/rollback','agent-activity?service=../x','notifications?url=http://bad.test']) {
        expect(serviceLink(bad)).toBeUndefined()
    }
    expect(releasePath('rel_old','vm1','shop')).toBe('/applications?app=vm1%2Fshop&compare=rel_old#release-controls')
    expect(releasePath('rel_old','../admin','shop')).toBe('/deployments#release-controls')
    expect(releasePath('../admin')).toBe('/deployments#release-controls')
})
test('owner and service boundaries preserve launch failures alongside the active release',()=>{
    const page = overview('me',[
        {deployments:[launch,{...launch,id:'next',status:'blocked',createdAt:'2026-02-02'},{...launch,ownerId:'other',vmName:'another'}]},
        {recovery:[{deployment:'launch',vm:'vm1',enabled:false,outcome:'Automation paused.'}],backup:[],scaling:[]},
        {releases:[release,{...old,vm_name:'wrong'},old],watches:[{vm:'vm1',pending:'b'.repeat(40)}],rollbacks:[]},
        {previews:[]},
    ])
    expect(page.services).toHaveLength(1)
    expect(page.services[0]).toMatchObject({ failed:true,canVerify:false,revision:'aaaaaaaaaa',prior:'rel_old' })
    expect(page.alerts).toHaveLength(3)
    expect(page.missing).toEqual([])
})
test('personal access only, partial failures remain visible, only an explicit probe can POST',async()=>{
    const signal = new AbortController().signal
    for (const values of [{selectedOrganizationId:'org'},{impersonatingUserId:'other'},{authToken:''}]) {
        const s = {...owner,...values}
        expect(personal(s)).toBe(false)
        await loadOverview(s,signal)
    }
    expect(calls).toEqual([])
    const page = await loadOverview(owner,signal)
    expect(page.missing).toContain('Monitoring')
    expect(calls.length).toBe(5)
    expect(calls[0]).toEndWith('/service-console/applications')
    expect(calls[4]).toEndWith('/ai/deployments')
    expect(calls.every(c=>c.startsWith('GET '))).toBe(true)
    await expect(verifyService(owner,'../rollback',signal)).rejects.toThrow()
    expect((await verifyService(owner,launch.id,signal)).state).toBe('healthy')
    expect(calls.slice(5)).toEqual(['POST https://api.hanasand.com/api/service-console/launch/verify'])
})

test('inventory works without startedBy and does not fall back on access denial',async()=>{
    calls.length=0
    indexStatus=200
    const signal = new AbortController().signal
    const data = await loadOverview(owner,signal)
    expect(data.services[0]?.canVerify).toBe(true)
    expect(overview(owner.userId,[[]]).services).toEqual([])
    indexStatus=403
    expect((await loadOverview(owner,signal)).missing).toContain('Launches')
    expect(calls.some(call=>call.endsWith('/ai/deployments'))).toBe(false)
})

const active = {...release, repository_id:'repo', vm_created:'2026-02-01', repo:'org/shop', branch:'main',
    environment:'production', config_hash:'c'.repeat(64), image:'sha256:'+'d'.repeat(64)}
const previous = {...active, id:'prev', deployment_id:'old', status:'superseded', live:false, revision:'b'.repeat(40), image:'sha256:'+'e'.repeat(64)}
const watch = {release_id:active.id, vm:'vm1', repo:active.repo, branch:'main', state:'pending', pending:'f'.repeat(40)}
const controls = {releases:[active,previous],watches:[watch]}
const signal = new AbortController().signal

test('rollback requires matching machine lifetime, source, environment and complete immutable receipts',()=>{
    for (const invalid of [{branch:'other'},{repo:'another'},{repository_id:'id'},{config_hash:''},{vm_created:'other'},
        {image:active.image},{revision:'short'},{live:true},{status:'current'},{environment:'staging'},{id:'../other'}]) {
        expect(releaseOptions({releases:[active,{...previous,...invalid}],watches:[]},'vm1','shop')).toEqual([])
    }
    expect(releaseOptions({...controls,watches:[{...watch,state:'paused'}]},'vm1','shop').length).toBe(1)
})

test('approved writes re-read receipts and pin the exact revision without retries',async()=>{
    const [rollback,approve] = releaseOptions(controls,'vm1','shop')
    const requests: string[] = []
    answer=(url,init)=>{
        if (init.method==='GET') return Response.json(controls)
        requests.push(url+' '+init.body)
        return Response.json({ok:true,deploymentId:'deployed'})
    }
    try {
        await expect(applyRelease(owner,rollback,'rollback vm2',signal)).rejects.toThrow()
        await expect(applyRelease({...owner,selectedOrganizationId:'org'},rollback,'rollback vm1',signal)).rejects.toThrow()
        await expect(applyRelease(owner,{...rollback,image:active.image},'rollback vm1',signal)).rejects.toThrow()
        await expect(applyRelease(owner,{...approve,revision:active.revision},'approve vm1',signal)).rejects.toThrow()
        expect(requests).toEqual([])
        for (const plan of [rollback,approve]) {
            expect(await applyRelease(owner,plan,plan.action+' vm1',signal)).toBe('deployed')
        }
        expect(requests).toEqual([['prev','rollback',previous.revision],[active.id,'approve',watch.pending]].map(([target,action,revision])=>
            owner.apiBaseUrl+'/ai/releases/'+target+'/'+action+' '+JSON.stringify({current:active.id,revision,confirm:action+' vm1'})))
        answer=(_,init)=>Response.json(init.method==='GET'?controls:{ok:true})
        await expect(applyRelease(owner,rollback,'rollback vm1',signal)).rejects.toThrow()
    } finally { answer=undefined }
})

test('incident evidence survives missing AI and route checks reject stale or read-only bindings',async()=>{
    const site = {id:'42',type:'http',name:'store',hostname:'store.hanasand.com',port:3000}
    const domain = {hostname:'example.org',token:'hanasand-verification='+'d'.repeat(48),active:false}
    answer=(url,init)=>{
        if (url.endsWith('/operations')) return Response.json({cpu:0,memory:15,restarts:2,at:100,events:[{kind:'error'}]})
        if (url.endsWith('/delivery')) return Response.json({history:[{id:'last',status:'running',started:'2026-01-01',finished:'2026-01-01T00:01:00Z'}]})
        if (url.endsWith('/investigate')) return Response.json({capturedAt:'2026-05-03',signals:{launches:[],resources:{samples:4,peak_cpu:34}}})
        if (url.endsWith('/public-services')) return Response.json({canManage:true,services:[site,{...site,id:'../etc'}]})
        if (url.endsWith('/domains')) return Response.json(init.method==='GET'?{domains:[domain]}:{reason:'Verified'})
        return Response.json({hostname:site.hostname,status:302})
    }
    try {
        expect(await sample(owner,launch.id,signal)).toContain('Errors 1')
        expect(await delivery(owner,launch.id,signal)).toContain('running · 60s')
        const report=await investigate(owner,launch.id,signal)
        expect(report).toContain('34%')
        expect(report).toContain('AI assessment unavailable')
        const list=await routes(owner,'vm1',signal)
        expect(list).toHaveLength(1)
        const route=list[0]
        await expect(checkRoute(owner,{...route,manage:false},signal)).rejects.toThrow()
        expect(await checkRoute(owner,route,signal)).toContain('HTTP 302')
        const [d]=await domains(owner,route,signal)
        await expect(checkDomain(owner,route,d,'https',signal)).rejects.toThrow()
        await expect(checkDomain(owner,route,{...d,token:'other'},'verify',signal)).rejects.toThrow()
        expect(await checkDomain(owner,route,d,'verify',signal)).toContain('Verified')
    } finally { answer=undefined }
})
