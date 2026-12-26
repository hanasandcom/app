function record(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function short(value: unknown, length = 85) {
    if (typeof value !== 'string') return ''
    const line = value.trim().replace(/\s+/g, ' ')
    return line.length > length ? line.slice(0, length - 1) + '…' : line
}

export function presentLog(row: Record<string, unknown>) {
    const normalized = record(row.normalized)
    const raw = normalized.message ?? row.message
    let payload = raw
    if (typeof raw === 'string' && /^[\s]*[\[{]/.test(raw)) {
        try { payload = JSON.parse(raw) } catch { /* Keep malformed messages as text. */ }
    }
    const entry = record(payload)
    const req = record(entry.req ?? entry.request)
    const res = record(entry.res ?? entry.response)
    const route = short(req.url ?? row.path, 200).split(/[?#]/)[0]
    const method = short(req.method ?? row.method, 12)
    const status = res.statusCode ?? row.status_code
    const tokenUser = route.match(/^\/api\/auth\/token\/([\w.@-]{1,64})\/?$/)?.[1]
    const message = short(entry.msg ?? entry.message ?? (typeof payload === 'string' ? payload : ''))
    const service = short(normalized.service ?? row.service)
    const title = tokenUser ? 'Token Authentication • ' + tokenUser
        : route ? [method, route, typeof status === 'number' ? status : ''].filter(Boolean).join(' ')
        : message || short(entry.event ?? entry.action) || (service ? service + ' event' : 'Log event')
    return {
        title: short(title), service, message,
        body: payload !== null && typeof payload === 'object' ? JSON.stringify(payload, null, 2)
            : typeof payload === 'string' ? payload : payload == null ? '' : String(payload),
        structured: payload !== null && typeof payload === 'object',
    }
}

export function presentHttpError(row: Record<string, unknown>) {
    const code = Number(row.status_code)
    const family = Number.isInteger(code) && code >= 100 && code < 600 ? Math.floor(code / 100) : 0
    const rawPath = typeof row.path === 'string' ? row.path : ''
    const path = rawPath.split(/[?#]/)[0]
    const method = typeof row.method === 'string' ? row.method.toUpperCase()
        : typeof row.message === 'string' ? row.message.match(/^[A-Z]+(?= \/)/)?.[0] || '' : ''
    const vm = path.match(/^\/api\/vms\/internal\/([\w.-]+)\/status\/?$/)?.[1]
    const log = presentLog(row)
    const summary = short(row.ai_summary)
    const title = summary || (vm ? 'Virtual machine status • ' + vm
        : /^\/api\/vm\/?$/.test(path) && method === 'POST' ? 'Create virtual machine'
        : /^\/api\/ai\/(?:health|metrics)(?:\/|$)/.test(path) ? 'AI health and metrics'
        : path && (!log.message || / responded with \d{3}\b/i.test(log.message)) ? path
        : log.title)
    return { family, title: short(title), request: [method, path].filter(Boolean).join(' ') }
}
