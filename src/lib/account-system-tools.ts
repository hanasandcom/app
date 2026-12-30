import { infrastructureRead } from './infrastructure-read'
import type { AppSettings } from '../types'
import { thresholds } from './mobile-usage'
import { accountRequest } from './profile-api'

const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const text = (value: unknown) => typeof value === 'string' ? value : ''
const rows = (value: unknown) => Array.isArray(value) ? value.map(object) : []
const strings = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
export function accountToolKey(settings: AppSettings) { return JSON.stringify([settings.apiBaseUrl, settings.userId, settings.impersonationToken, settings.selectedOrganizationId]) }
export function safeBillingPortalUrl(value: unknown) {
    try {
        const url = new URL(text(value))
        if (url.protocol === 'https:' && url.hostname === 'billing.stripe.com' && !url.username && !url.password && !url.port) return url.toString()
    } catch { /* Invalid service output must not launch another destination. */ }
    throw new Error('The billing service returned an invalid management link.')
}
export async function loadAccountSubscription(settings: AppSettings, signal: AbortSignal) {
    const payload = object(await accountRequest<unknown>(settings, 'billing/subscription', { signal }))
    if (payload.subscription !== null && (!payload.subscription || typeof payload.subscription !== 'object' || Array.isArray(payload.subscription))) throw new Error('Subscription information is unavailable. Try again.')
    const subscription = object(payload.subscription)
    return {
        alertThreshold: typeof payload.alertThreshold === 'number' && thresholds.includes(payload.alertThreshold) ? payload.alertThreshold : null,
        alerts: rows(payload.billingAlerts).map(row => ({ id: text(row.id), key: text(row.key), threshold: count(row.threshold), used: count(row.used), limit: count(row.limit), time: text(row.time) })),
        runs: Array.isArray(payload.runs) ? rows(payload.runs).map(row => {
            const input = count(row.input), output = count(row.output)
            return { day: text(row.day), hour: text(row.hour), member: text(row.member), project: text(row.project), model: text(row.model), platform: text(row.platform),
                tokens: input === null || output === null ? null : input + output, cost: count(row.cost) }
        }) : null,
        subscription: payload.subscription === null ? null : { planId: text(subscription.planId), status: text(subscription.status), currentPeriodStart: text(subscription.currentPeriodStart), currentPeriodEnd: text(subscription.currentPeriodEnd), cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true },
        entitlements: rows(payload.entitlements).map(row => ({ planId: text(row.planId), features: strings(row.features) })),
        quotas: rows(payload.quotas).map(row => ({ key: text(row.key), limit: count(row.limit), used: count(row.used), remaining: count(row.remaining), resetsAt: text(row.resetsAt) })),
    }
}
export async function saveUsageThreshold(settings: AppSettings, alertThreshold: number, signal: AbortSignal) {
    if (settings.impersonationToken || settings.impersonatingUserId) throw new Error('Return to your own account to manage alerts.')
    if (!thresholds.includes(alertThreshold)) throw new Error('Choose an available alert threshold.')
    const payload = object(await accountRequest<unknown>(settings, 'billing/checkout-limit', { method: 'POST', signal, body: JSON.stringify({ alertThreshold }) }))
    if (payload.alertThreshold !== alertThreshold) throw new Error('Could not confirm the new threshold.')
    return alertThreshold
}
export async function createAccountBillingPortal(settings: AppSettings, signal: AbortSignal) {
    if (settings.impersonationToken) throw new Error('Return to your own account to manage billing.')
    const payload = object(await accountRequest<unknown>(settings, 'billing/portal', { method: 'POST', signal }))
    return safeBillingPortalUrl(payload.url)
}
export type UpdateHost = 'inspur' | 'ovhcloud'
export type HostUpdates = Awaited<ReturnType<typeof loadHostUpdates>>
export async function loadHostUpdates(settings: AppSettings, host: UpdateHost, signal: AbortSignal) {
    if (host !== 'inspur' && host !== 'ovhcloud') throw new Error('Choose Inspur or OVH.')
    const payload = object(await accountRequest<unknown>(settings, `system/updates?host=${host}`, { signal }))
    if (payload.host !== host || !payload.status || typeof payload.status !== 'object' || Array.isArray(payload.status) || !Array.isArray(payload.history)) throw new Error('Host update information is unavailable. Try again.')
    const status = object(payload.status)
    const policy = object(status.policy)
    return {
        host, status: text(status.status) || 'unknown', checkedAt: text(status.checked_at), error: text(status.last_error), lastUpdateAt: text(status.last_update_at), lastUpdatedPackages: strings(status.last_updated_packages),
        policy: { delayHours: count(policy.non_security_delay_hours), securityInstall: text(policy.security_install), verification: text(policy.repository_verification) },
        pending: rows(status.pending_updates).map(row => ({ name: text(row.package), version: text(row.version), repository: text(row.repo), origin: text(row.origin), security: row.security === true, firstSeen: count(row.installed_at) || count(row.first_seen) })),
        installed: rows(status.installed_packages).map(row => ({ name: text(row.package), version: text(row.version) })),
        history: rows(payload.history).map(row => ({ id: text(row.run_id), status: text(row.status), occurredAt: text(row.occurred_at), today: row.is_today === true, packages: strings(row.packages), error: text(row.error) })),
    }
}
export function pendingUpdateTiming(item: HostUpdates['pending'][number], delayHours: number | null, now = Date.now()) {
    if (item.security) return 'Security update · immediate policy'
    if (item.firstSeen === null || delayHours === null || item.firstSeen * 1000 > now) return 'Waiting for reported timing'
    const ageHours = Math.max(0, Math.floor((now - item.firstSeen * 1000) / 3600000))
    return ageHours >= delayHours ? 'Ready under the reported policy' : `${ageHours} of ${delayHours} hours elapsed`
}
export function packageGroups(items: HostUpdates['pending'], delay: number | null, now: number) {
    const groups = new Map<string, { version: string; timing: string; names: string[] }>()
    for (const item of items) {
        const timing = pendingUpdateTiming(item, delay, now)
        const key = JSON.stringify([item.version, timing, item.repository, item.origin])
        const group = groups.get(key)
        if (group) group.names.push(item.name)
        else groups.set(key, { version: item.version, timing, names: [item.name] })
    }
    return [...groups.values()]
}
export async function loadHostAccess(settings: AppSettings, signal: AbortSignal) {
    if (settings.impersonationToken) throw new Error('Return to your own account to review host access.')
    const payload = object(await infrastructureRead(signal, () => accountRequest<unknown>(settings, 'host-overview', { signal })))
    if (!Array.isArray(payload.hosts) || !Array.isArray(payload.users)) throw new Error('Host access information is unavailable. Try again.')
    return {
        hosts: rows(payload.hosts).map(row => ({ id: text(row.id), name: text(row.name), address: text(row.address), username: text(row.username), status: row.status === 'online' ? 'online' : row.status === 'offline' ? 'offline' : 'unknown', hostname: text(row.hostname), operatingSystem: text(row.operatingSystem) })),
        users: rows(payload.users).map(row => ({ id: text(row.id), name: text(row.name), username: text(row.username), keyCount: count(row.keyCount) })),
    }
}

export type HostIdentity = 'inspur' | 'ovh'
export type HostPowerImpact = { runningServiceCount: number; runningVmCount: number; unverifiedVmCount: number; checkedAt: string; hostStatus: 'online' | 'offline' | 'unknown' }
export type HostMetrics = {
    sampledAt: string
    cpuPercent: number | null
    memoryPercent: number | null
    memoryTotalBytes: number | null
    memoryAvailableBytes: number | null
    storage: Array<{ path: string; usedPercent: number | null; totalBytes: number | null; availableBytes: number | null; error: string }>
    storageTargets: Array<{ name: string; path: string; usedPercent: number | null; totalBytes: number | null; availableBytes: number | null; error: string }>
    temperatures: Array<{ label: string; value: number | null; unit: string }>
    power: Array<{ label: string; value: number | null; unit: string }>
    gpus: Array<{ name: string; usedPercent: number | null }>
    unavailable: string[]
}
export type HostPowerAction = 'poweroff' | 'reboot'

export async function loadHostPowerImpact(settings: AppSettings, host: HostIdentity, signal: AbortSignal): Promise<HostPowerImpact> {
    const payload = object(await accountRequest<unknown>(settings, `host-overview/${host}`, { signal }))
    const runningServiceCount = count(payload.runningServiceCount)
    const runningVmCount = count(payload.runningVmCount), unverifiedVmCount = count(payload.unverifiedVmCount)
    const checkedAt = text(payload.checkedAt)
    const hostStatus = payload.hostStatus === 'online' || payload.hostStatus === 'offline' ? payload.hostStatus : 'unknown'
    if (payload.host !== host || runningServiceCount === null || runningVmCount === null || unverifiedVmCount === null || !Number.isFinite(Date.parse(checkedAt))) throw new Error('Host VM activity could not be verified.')
    return { runningVmCount, runningServiceCount, unverifiedVmCount, checkedAt, hostStatus }
}

function metricNumber(value: unknown) { return typeof value === 'number' && Number.isFinite(value) ? value : null }
function metricText(value: unknown) { return typeof value === 'string' ? value : '' }
function metricRows(value: unknown) { return Array.isArray(value) ? value.map(object) : [] }
function metricPercent(value: unknown) { const number = metricNumber(value); return number === null ? null : Math.max(0, Math.min(100, number)) }

export async function loadHostMetrics(settings: AppSettings, host: HostIdentity, signal: AbortSignal): Promise<HostMetrics> {
    const response = object(await accountRequest<unknown>(settings, 'metrics', { signal }))
    const payload = object(response.data || response)
    const sample = host === 'inspur' ? object(payload.host) : object(object(payload.hosts).ovhcloud)
    const storage = metricRows(sample.storage).map(row => ({ path: metricText(row.path) || 'Filesystem', usedPercent: metricPercent(row.usedPercent), totalBytes: metricNumber(row.totalBytes), availableBytes: metricNumber(row.availableBytes), error: metricText(row.error) }))
    const storageTargets = Object.entries(object(sample.storageTargets)).map(([name, value]) => {
        const row = object(value)
        return { name, path: metricText(row.path) || name, usedPercent: metricPercent(row.usedPercent), totalBytes: metricNumber(row.totalBytes), availableBytes: metricNumber(row.availableBytes), error: metricText(row.error) }
    })
    const temperatures = metricRows(sample.temperatures).map(row => ({ label: metricText(row.label) || 'Sensor', value: metricNumber(row.value), unit: metricText(row.unit) }))
    const power = metricRows(sample.power).map(row => ({ label: metricText(row.label) || 'Device', value: metricNumber(row.value), unit: metricText(row.unit) }))
    const gpus = metricRows(sample.gpus).map(row => ({ name: metricText(row.name) || metricText(row.id) || 'GPU', usedPercent: metricPercent(row.usedPercent) }))
    const unavailable = strings(sample.unavailable)
    if (!sample.sampledAt || !Number.isFinite(Date.parse(String(sample.sampledAt)))) throw new Error(`${host === 'inspur' ? 'Inspur' : 'OVH'} telemetry is unavailable.`)
    return { sampledAt: String(sample.sampledAt), cpuPercent: metricPercent(sample.cpuPercent), memoryPercent: metricPercent(sample.memoryPercent), memoryTotalBytes: metricNumber(sample.memoryTotalBytes), memoryAvailableBytes: metricNumber(sample.memoryAvailableBytes), storage, storageTargets, temperatures, power, gpus, unavailable }
}

export async function requestHostPowerAction(settings: AppSettings, host: HostIdentity, action: HostPowerAction, confirmation: string, impact: HostPowerImpact, signal: AbortSignal) {
    const payload = object(await accountRequest<unknown>(settings, `host-overview/${host}/power`, { method: 'POST', signal, body: JSON.stringify({ action, ...(confirmation ? { confirmation, confirmedImpact: true } : {}), runningServiceCount: impact.runningServiceCount, runningVmCount: impact.runningVmCount, unverifiedVmCount: impact.unverifiedVmCount }) }))
    if (payload.status !== 'requested' || payload.host !== host || payload.action !== action || !Number.isFinite(Date.parse(text(payload.requestedAt)))) throw new Error('The host power request could not be confirmed. Refresh its status before trying again.')
    return { requestedAt: text(payload.requestedAt), runningVmCount: count(payload.runningVmCount) ?? impact.runningVmCount, unverifiedVmCount: count(payload.unverifiedVmCount) ?? impact.unverifiedVmCount }
}

export function periodCountdown(value: string, now: Date, language: AppSettings['language'] = 'en') {
    const remaining = Date.parse(value) - now.getTime()
    if (!Number.isFinite(remaining) || remaining <= 0) return ''
    const minutes = Math.ceil(remaining / 60000)
    const hours = Math.floor(minutes / 60)
    const days = Math.floor(hours / 24)
    const h = language === 'nb' ? 't' : 'h'
    const duration = days ? [days + 'd', hours % 24 && hours % 24 + h]
        : hours ? [hours + h, minutes % 60 && minutes % 60 + 'm']
            : [minutes + (language === 'en' && minutes !== 1 ? ' mins' : ' min')]
    return { en: 'in ', nb: 'om ', es: 'en ' }[language] + duration.filter(Boolean).join(' ')
}
