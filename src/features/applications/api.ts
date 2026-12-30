import { apiFetch } from '../../lib/api'
import type { AppSettings } from '../../types'
import { overview, personal, reading, id, row, releaseOptions, type Plan } from './model'

async function request(settings: AppSettings, path: string, signal: AbortSignal, payload?: object) {
    if (!personal(settings) || signal.aborted) throw Error('A personal session is required.')
    const url = new URL(settings.apiBaseUrl.replace(/\/+$/, '') + '/' + path)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw Error('Invalid API address.')
    const controller = new AbortController()
    const cancel = () => controller.abort()
    const timer = setTimeout(cancel, payload ? 180000 : 20000)
    signal.addEventListener('abort', cancel, { once: true })
    try {
        const response = await apiFetch({ ...settings, selectedOrganizationId: 'personal' }, url.toString(), {
            method: payload ? 'POST' : 'GET', cache: 'no-store', signal: controller.signal,
            headers: { Authorization: 'Bearer ' + settings.authToken, id: settings.userId, Accept: 'application/json', 'Content-Type': 'application/json' },
            ...(payload ? { body: JSON.stringify(payload) } : {}),
        })
        if (path === 'service-console/applications' && [404,405,501].includes(response.status)) return undefined
        if (!response.ok) throw Error('Service read unavailable.')
        return await response.json()
    } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
    }
}

export async function loadOverview(settings: AppSettings, signal: AbortSignal) {
    // The primary route filters both launch owner and actor, and omits the actor field.
    // Never substitute old launch history for an empty inventory or a denied request.
    const inventory = request(settings, 'service-console/applications', signal).then(rows =>
        rows === undefined ? request(settings, 'ai/deployments', signal) : rows)
    const paths = ['service-console','ai/release-controls','ai/git-deployments']
    const reads = [inventory, ...paths.map(path => request(settings,path,signal))]
    const results = await Promise.all(reads.map(read => read.catch(() => null)))
    return overview(settings.userId, results)
}

export async function verifyService(settings: AppSettings, deployment: string, signal: AbortSignal) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(deployment)) throw Error('Invalid deployment.')
    return reading(await request(settings, 'service-console/' + deployment + '/verify', signal, {}))
}

export async function applyRelease(settings: AppSettings, plan: Plan, confirm: string, signal: AbortSignal) {
    if (confirm !== plan.action + ' ' + plan.vm) throw Error('Confirmation mismatch.')
    // Re-read under the current identity before sending an immutable target to the VM lock.
    const data = await request(settings,'ai/release-controls',signal)
    const options = releaseOptions(data, plan.vm, plan.service)
    const found = options.find(option => JSON.stringify(option) === JSON.stringify(plan))
    if (!found) throw Error('Release changed.')
    const result = await request(settings,'ai/releases/'+found.target+'/'+found.action,signal,
        { current:found.current, revision:found.revision, confirm })
    if (result?.ok !== true || !id(result.deploymentId)) throw Error('Missing receipt.')
    return result.deploymentId as string
}

export async function investigate(settings: AppSettings, deployment: string, signal: AbortSignal) {
    if (!id(deployment)) throw Error('Invalid deployment.')
    const result = await request(settings,'service-console/'+deployment+'/investigate',signal,{ hours:6 })
    const signals = result?.signals
    if (!Array.isArray(signals?.launches) || !row(signals.resources) || !Number.isFinite(Date.parse(result.capturedAt))) {
        throw Error('No evidence.')
    }
    const metric = (value: unknown, unit = '') => typeof value === 'number' && Number.isFinite(value) ? value + unit : 'unknown'
    const { resources, recovery } = signals
    return [
        'Last 6 hours · '+new Date(result.capturedAt).toLocaleString(),
        'VM peak CPU '+metric(resources.peak_cpu,'%')+' · RAM '+metric(resources.peak_ram,'%')+' · Samples '+metric(resources.samples),
        'Recovery failures '+metric(recovery?.failures)+' · Restarts '+metric(recovery?.restarts),
        ...signals.launches.slice(0,10).filter(row).map((entry: Record<string, unknown>) =>
            String(entry.status).slice(0,30)+' · '+new Date(String(entry.at)).toLocaleString()),
        typeof result.report === 'string' ? 'AI assessment · Verify before acting\n'+result.report.slice(0,5000) : 'AI assessment unavailable.',
    ].join('\n')
}

function routeBase(vm: string) {
    if (!id(vm)) throw Error('Invalid VM.')
    return 'vm/'+vm+'/public-services'
}

export type Route = { vm: string; routeId: string; hostname: string; port: number; manage: boolean }
export async function routes(settings: AppSettings, vm: string, signal: AbortSignal): Promise<Route[]> {
    const data = await request(settings,routeBase(vm),signal)
    if (!Array.isArray(data?.services)) throw Error('No route list.')
    return data.services.filter(row).flatMap((r: Record<string, unknown>) => {
        if (r.type !== 'http' || !id(r.name) || !id(r.id) || !/^[1-9]\d{0,18}$/.test(r.id) ||
            r.hostname !== r.name+'.hanasand.com' || typeof r.port !== 'number' || !Number.isInteger(r.port)) return []
        return [{ vm, routeId:r.id, hostname:String(r.hostname), port:r.port, manage:data.canManage === true }]
    })
}

function routePath(route: Route) {
    if (!route.manage || !/^[1-9]\d{0,18}$/.test(route.routeId)) throw Error('Route unavailable.')
    return routeBase(route.vm)+'/'+route.routeId
}

export async function checkRoute(settings: AppSettings, route: Route, signal: AbortSignal) {
    const result = await request(settings,routePath(route)+'/verify',signal,{})
    if (result?.hostname !== route.hostname || !Number.isInteger(result.status)) throw Error('Route changed.')
    return route.hostname+' · HTTP '+result.status
}

export type Domain = { hostname: string; token: string; active: boolean; reason: string }
export async function domains(settings: AppSettings, route: Route, signal: AbortSignal): Promise<Domain[]> {
    const data = await request(settings,routePath(route)+'/domains',signal)
    if (!Array.isArray(data?.domains)) throw Error('No domain list.')
    return data.domains.filter(row).flatMap((d: Record<string,unknown>) =>
        typeof d.hostname === 'string' && /^[a-z0-9.-]{1,253}$/.test(d.hostname) &&
        typeof d.token === 'string' && /^hanasand-verification=[a-f0-9]{48}$/.test(d.token)
            ? [{hostname:d.hostname,token:d.token,active:d.active === true,reason:typeof d.reason === 'string' ? d.reason.slice(0,250) : ''}] : [])
}

export async function checkDomain(settings: AppSettings, route: Route, domain: Domain, action: 'https'|'verify', signal: AbortSignal) {
    const listed = await domains(settings,route,signal)
    if (!listed.some(d=>d.hostname===domain.hostname && d.token===domain.token && (action==='verify' || d.active))) {
        throw Error('Domain changed.')
    }
    const result = await request(settings,routePath(route)+'/domains',signal,{ action,hostname:domain.hostname })
    if (typeof result?.reason !== 'string') throw Error('Unknown response.')
    return domain.hostname+' · '+result.reason.slice(0,250)
}

export async function sample(settings: AppSettings, deployment: string, signal: AbortSignal) {
    if (!id(deployment)) throw Error('Invalid deployment.')
    const data = await request(settings,'service-console/'+deployment+'/operations',signal,{})
    if (!data || ![data.cpu,data.memory,data.restarts,data.at].every(n=>Number.isFinite(n) && n>=0) ||
        !(data.events===null || Array.isArray(data.events))) throw Error('No sample.')
    const count = (kind: string) => data.events.filter((event: unknown)=>row(event) && event.kind===kind).length
    return [
        'Container · '+new Date(data.at).toLocaleString(),
        'CPU '+data.cpu.toFixed(1)+'% · '+data.memory.toFixed(1)+' MiB · Restarts '+data.restarts,
        data.events===null?'Log sample unavailable':data.events.length+' log entries · Errors '+count('error')+' · Warnings '+count('warning'),
    ].join('\n')
}

export async function delivery(settings: AppSettings, deployment: string, signal: AbortSignal) {
    if (!id(deployment)) throw Error('Invalid deployment.')
    const data = await request(settings,'service-console/'+deployment+'/delivery',signal)
    if (!Array.isArray(data?.history)) throw Error('No history.')
    const launches = data.history.slice(0,50).filter(row).flatMap((r: Record<string,unknown>)=>{
        const at = Date.parse(String(r.started))
        const end = Date.parse(String(r.finished))
        if (!id(r.id) || !id(r.status) || !Number.isFinite(at)) return []
        return [new Date(at).toLocaleString()+' · '+r.status+(end>=at?' · '+Math.round((end-at)/1000)+'s':'')+'\n'+r.id]
    })
    return launches.length?'Launches · Last 30 days, up to 50\n'+launches.join('\n'):'No launches reported in the last 30 days.'
}
