import type { AppLanguage } from './localization'

export function checkAge(value: string | undefined, now: number, language: AppLanguage) {
    const date = new Date(value || '')
    if (!Number.isFinite(date.getTime())) return '—'
    const current = new Date(now)
    if (date.toDateString() !== current.toDateString()) {
        const day = String(date.getDate()).padStart(2, '0')
        const month = String(date.getMonth() + 1).padStart(2, '0')
        const year = date.getFullYear() === current.getFullYear() ? '' : '.' + date.getFullYear()
        return day + '.' + month + year
    }
    const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1000))
    const age = seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.floor(seconds / 60)}m` : `${Math.floor(seconds / 3600)}${language === 'nb' ? 't' : 'h'}`
    return language === 'nb' ? `For ${age} siden` : language === 'es' ? `Hace ${age}` : `${age} ago`
}

export type Check = {
    service: string; check_name: string; status: string; checked_at?: string; latency_ms?: number
    uptime_90d?: string | number; fresh?: boolean; sourceService?: string; message?: string
}
type History = { service: string; check_name: string; date: string; status: string; samples?: number; healthy_samples?: number; failed_samples?: number; degraded_samples?: number; history_backfilled?: boolean }
type Incident = { id: string; service: string; check_name: string; title: string; impact: string; status: string; started_at: string; resolved_at?: string; summary: string }
export type Feed = { generated_at?: string; checks: Check[]; history: History[]; incidents: Incident[]; overall: string; last_verified_at?: string; history_available?: boolean; monitoring?: string }
const labels: Record<string, string> = { core: 'Core platform', website: 'Website', ai: 'AI', 'browser-sandbox': 'Browser sandbox', 'dark-web-monitoring': 'Dark web monitoring', 'threat-intelligence': 'Threat intelligence' }
const required = [['core', 'API'], ['website', 'Website'], ['threat-intelligence', 'TI']] as const

export function normalizeFeed(raw: Partial<Feed>, previous?: Feed | null, now = Date.now()): Feed {
    const checks = (raw.checks || []).map(check => {
        const sourceService = check.sourceService || check.service
        const checkName = check.service === 'docker' ? normalizeDocker(check.check_name) : check.check_name
        // Regions combines fast tunnel probes and scheduled certificate checks.
        // checked_at is the oldest component, not the time of the assessment.
        const aggregate = sourceService === 'infrastructure' && checkName === 'Regions' && check.fresh === true
        const timestamp = aggregate ? raw.generated_at ?? raw.last_verified_at ?? check.checked_at : check.checked_at
        const age = now - Date.parse(timestamp || '')
        const vm = check.service === 'virtual-machines' && check.check_name === 'Virtual Machines'
        const fresh = check.fresh !== false && Number.isFinite(age) && age >= -60_000 && age <= (vm ? 7 * 60 * 60_000 : 300_000)
        return { ...check, sourceService, service: labels[check.service] || check.service, check_name: checkName, fresh }
    })
    const known = new Set(checks.map(check => `${check.sourceService}\n${check.check_name}`))
    for (const [service, check_name] of required) if (!known.has(`${service}\n${check_name}`)) checks.unshift({ service: labels[service] || service, sourceService: service, check_name, status: 'unknown', fresh: false, checked_at: '', uptime_90d: 'unverified' })
    const freshChecks = checks.filter(check => check.fresh)
    const overall = !freshChecks.length ? 'unknown' : freshChecks.some(check => check.status === 'down') ? 'down' : freshChecks.some(check => check.status === 'degraded') ? 'degraded' : checks.some(check => !check.fresh) ? 'unknown' : 'up'
    return { ...raw, checks, overall, history: (raw.history || previous?.history || []).map(row => row.service === 'docker' ? { ...row, check_name: normalizeDocker(row.check_name) } : row), incidents: (raw.incidents || previous?.incidents || []).map(row => row.service === 'docker' ? { ...row, title: normalizeDocker(row.title) } : row) } as Feed
}
function normalizeDocker(name: string) {
    const clean = name.replace(/^Container ·\s*/i, '')
    if (/^browsers?(?:\s+(?:(?:warm\s+)?\d+|turn))?$/i.test(clean)) return 'Browsers'
    if (/mail/i.test(clean)) return 'Mail'
    if (/^(?:ti web|ti scraper|scanner)$/i.test(clean)) return 'TI'
    if (/^(?:auth|identity)\s+(?:primary|secondary)$/i.test(clean)) return 'Authentication'
    if (/^support api$/i.test(clean)) return 'Support API'
    return clean
}

export function headline(feed: Feed) {
    const affected = new Map<string, string>()
    for (const check of feed.checks.filter(row => row.fresh && ['down', 'degraded'].includes(row.status))) {
        let name = check.check_name.replace(/^Container ·\s*/i, '')
        if (check.sourceService === 'core' || name.toLowerCase() === 'api health') name = 'API'
        else if (name === 'Public website') name = 'Website'
        else if (name === 'Processing backlog') name = 'Threat intelligence processing'
        affected.set(name, affected.get(name) === 'down' || check.status === 'down' ? 'down' : 'degraded')
    }
    const services = [...affected]
    if (services.length === 1) return `${services[0][0]} ${services[0][1] === 'down' ? 'unavailable' : 'degraded'}`
    if (services.length > 2) return feed.overall === 'down' ? 'Service interruption' : 'Some systems degraded'
    if (services.length === 2) return services.map(([name, status]) => `${name} ${status === 'down' ? 'unavailable' : 'degraded'}`).join(' and ')
    const unverified = [...new Set(feed.checks.filter(check => check.fresh === false || check.status === 'unknown').map(check => check.check_name.replace(/^Container ·\s*/i, '')))]
    if (unverified.length === 1) return `${unverified[0]} unverified`
    if (unverified.length === 2) return `${unverified.join(' and ')} unverified`
    if (unverified.length > 2) return 'Some checks unverified'
    return feed.overall === 'up' ? 'Everything operational' : feed.overall === 'down' ? 'Service interruption' : feed.overall === 'degraded' ? 'Some systems degraded' : 'Status checks out of date'
}
