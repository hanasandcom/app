import { expect, mock, test } from 'bun:test'
import { overview, personal, releasePath, serviceLink } from './model'
import { nativeToolForPath } from '../../lib/native-tool-navigation'
import type { AppSettings } from '../../types'

const owner = { apiBaseUrl:'https://api.hanasand.com/api', userId:'me', authToken:'synthetic', selectedOrganizationId:'personal' } as AppSettings
const launch = { id:'launch',ownerId:'me',startedBy:'me',vmName:'vm1',serviceName:'shop',status:'running',accessPolicy:'owner_only',createdAt:'2026-02-01' }
const release = { vm_name:'vm1',service_name:'shop',live:true,status:'current',id:'rel_current',image:'first',deployment_id:'launch',revision:'a'.repeat(40) }
const old = { ...release,id:'rel_old',image:'previous',status:'superseded',live:false }
const calls: string[] = []
mock.module('../../lib/api',()=>({
    apiFetch:async (_settings: AppSettings,url: string,init: RequestInit)=>{
        calls.push(init.method+' '+url)
        if (init.method==='POST') return Response.json({ state:'healthy',checkedAt:'2026-02-01',streak:0,restarts:1 })
        return Response.json({deployments:[launch]})
    },
}))
const { loadOverview, verifyService } = await import('./api')
test('inbound notification links can open a view but never dispatch an action',()=>{
    expect(serviceLink('/agent-activity?service=deploy_123')).toEqual({tool:'applications',query:'deploy_123'})
    expect(nativeToolForPath('/applications')).toBe(serviceLink('deployments#release-controls')?.tool)
    expect(nativeToolForPath('/deployments')).toBe('deployments')
    expect(nativeToolForPath('/notifications')).toBe(serviceLink('notifications')?.tool)
    for (const bad of ['//deployments','deployments/rollback','agent-activity?service=../x','notifications?url=http://bad.test']) {
        expect(serviceLink(bad)).toBeUndefined()
    }
    expect(releasePath('rel_old')).toBe('/deployments?compare=rel_old#release-controls')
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
    expect(calls.length).toBe(4)
    expect(calls.every(c=>c.startsWith('GET '))).toBe(true)
    await expect(verifyService(owner,'../rollback',signal)).rejects.toThrow()
    expect((await verifyService(owner,launch.id,signal)).state).toBe('healthy')
    expect(calls.slice(4)).toEqual(['POST https://api.hanasand.com/api/service-console/launch/verify'])
})
