import type { AppSettings } from '../../types'

export function personal(settings: AppSettings) {
    const org = settings.selectedOrganizationId
    return !!settings.authToken && !!settings.userId && !settings.impersonatingUserId && !settings.impersonationToken &&
        (!org || org === 'personal' || org === settings.userId)
}

export function serviceLink(path: string) {
    const match = /^\/?(applications|deployments|notifications|agent-activity)(?:\?service=([a-zA-Z0-9_-]{1,128}))?(?:#release-controls)?$/.exec(path)
    if (!match || (match[1] === 'agent-activity' && !match[2])) return
    return { tool: match[1] === 'notifications' ? 'service-alerts' as const : 'applications' as const, query: match[2] }
}

const id = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value)
const text = (v: unknown) => typeof v === 'string' ? v.slice(0, 150) : ''
const row = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0
const sha = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v) ? v.slice(0, 10) : ''

export function releasePath(release?: string, vm?: string, service?: string) {
    if (id(release) && id(vm) && id(service)) {
        return '/applications?app=' + encodeURIComponent(vm + '/' + service) + '&compare=' + encodeURIComponent(release) + '#release-controls'
    }
    return '/deployments#release-controls'
}

export type AlertItem = { vm: string, message: string, path: string }
export function overview(owner: string, results: unknown[]) {
    const missing = new Set<string>()
    const rows = (index: number, key: string, label: string) => {
        const payload = results[index]
        const value = row(payload) ? payload[key] : undefined
        if (!Array.isArray(value)) { missing.add(label); return [] }
        return value.filter(row)
    }
    const indexed = Array.isArray(results[0])
    const inventory = indexed ? (results[0] as unknown[]).filter(row) : rows(0, 'deployments', 'Launches')
    const launches = inventory.filter(d => d.ownerId === owner && id(d.id) && id(d.vmName) && id(d.serviceName))
        .sort((a,b) => Date.parse(text(b.createdAt)) - Date.parse(text(a.createdAt)))
    const recovery = rows(1, 'recovery', 'Monitoring')
    const releases = rows(2, 'releases', 'Releases')
    const alerts: AlertItem[] = []
    const notify = (vm: unknown, message: string, path = releasePath()) => {
        if (id(vm)) alerts.push({ vm, message, path })
    }
    for (const r of recovery) {
        if (id(r.deployment) && /unverified|exhausted|paused|review|unavailable/i.test(text(r.outcome))) {
            notify(r.vm, text(r.outcome), '/agent-activity?service=' + r.deployment)
        }
    }
    for (const kind of ['backup','scaling']) {
        for (const r of rows(1, kind, 'Monitoring')) {
            if (/failed|paused|unavailable|incomplete/i.test(text(r.note))) notify(r.name, kind + ' · ' + text(r.note), '/vms')
        }
    }
    for (const r of rows(2, 'watches', 'Branch approvals')) {
        if (sha(r.pending)) notify(r.vm, 'Approval needed · ' + text(r.repo) + ' · ' + sha(r.pending))
    }
    for (const r of rows(2, 'rollbacks', 'Rollback history')) {
        if (['consumed','invalidated','unverified'].includes(text(r.state))) notify(r.vm, 'Automatic rollback · ' + text(r.state))
    }
    for (const r of rows(3, 'previews', 'Git previews')) {
        if (['failed','paused','unavailable'].includes(text(r.state))) notify(r.vm, 'Preview · ' + text(r.state), '/deployments')
    }
    const seen = new Set<string>()
    const services = launches.flatMap(d => {
        const key = text(d.vmName) + '/' + text(d.serviceName)
        if (seen.has(key)) return []
        seen.add(key)
        const active = releases.find(r => r.vm_name === d.vmName && r.service_name === d.serviceName && r.live === true && r.status === 'current')
        const prior = active && releases.find(r => r.vm_name === active.vm_name && r.service_name === active.service_name &&
            r.vm_created === active.vm_created && r.repository_id === active.repository_id && r.environment === active.environment &&
            r.config_hash === active.config_hash && r.image !== active.image && r.status === 'superseded' && id(r.id))
        const monitor = recovery.find(r => r.vm === d.vmName && r.deployment === (active?.deployment_id || d.id))
        const failed = d.status === 'failed' || d.status === 'blocked'
        if (failed) notify(d.vmName, text(d.serviceName) + ' · Launch ' + text(d.status), '/deployments')
        return [{ key, id: text(d.id), vm: text(d.vmName), service: text(d.serviceName), status: text(d.status), failed,
            launched: text(d.createdAt), canVerify: d.accessPolicy === 'owner_only' && d.status === 'running' && (indexed || d.startedBy === owner),
            revision: sha(active?.revision), environment: text(active?.environment), repo: text(active?.repo), branch: text(active?.branch),
            prior: text(prior?.id), policy: monitor ? { enabled: monitor.enabled === true, outcome: text(monitor.outcome),
                checked: text(monitor.last_check), failures: number(monitor.failures), restarts: number(monitor.restarts) } : null }]
    })
    return { alerts, services, missing: [...missing] }
}

export function reading(data: unknown) {
    if (!row(data) || !['healthy','starting','unhealthy'].includes(text(data.state)) || !Number.isFinite(Date.parse(text(data.checkedAt)))) {
        throw Error('Invalid health reading.')
    }
    return { state: text(data.state), streak: number(data.streak), restarts: number(data.restarts), checked: text(data.checkedAt) }
}
