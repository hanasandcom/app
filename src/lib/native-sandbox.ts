import type { AppSettings } from '../types'
import type { BrowserView } from '../components/LiveBrowser'
import { apiFetch } from './api'

const origin = 'https://browsers.hanasand.com/api'
export const sandboxBroker = 'wss://browsers.hanasand.com/api/ws/browser/'
export const triageTools = [
    { id: 'virustotal', name: 'VirusTotal', url: 'https://www.virustotal.com/gui/search/{url}' },
    { id: 'urlquery', name: 'urlquery', url: 'https://urlquery.net/search?q={url}' },
    { id: 'webcrack', name: 'WebCrack', url: 'https://webcrack.netlify.app/' },
]
export class SandboxAccessError extends Error {}
export function sandboxTarget(input: string) {
    const value = input.trim()
    if (!value || value.length > 2048 || /[\s\\]/.test(value)) return null
    try {
        const url = new URL(/^[a-z]+:\/\//i.test(value) ? value : 'https://' + value)
        if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.href.length > 2048) return null
        return { target: url.href, network: /\.onion\.?$/i.test(url.hostname) ? 'tor' : 'regular' }
    } catch { return null }
}

function count(value: unknown) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null
}
export async function sandboxOverview(settings: AppSettings, signal: AbortSignal) {
    async function get(path: 'runs' | 'stats') {
        const response = await apiFetch(settings, origin + '/browser/' + path, { signal, redirect: 'error', cache: 'no-store' })
        if ([401, 403].includes(response.status)) throw new SandboxAccessError('Sign in again to use Sandbox.')
        if (!response.ok) throw new Error('Sandbox history is unavailable.')
        return response.json()
    }
    const [history, stats] = await Promise.all([get('runs'), get('stats').catch(() => null)])
    if (history?.quota?.identityKind !== 'user') throw new SandboxAccessError('Sign in again to use Sandbox.')
    if (!Array.isArray(history.runs)) throw new Error('Invalid Sandbox history.')
    const runs = (history.runs as Record<string, unknown>[]).slice(0, 12).flatMap(item => {
        const target = typeof item?.target === 'string' && sandboxTarget(item.target)
        if (!target || typeof item.id !== 'string') return []
        return [{ id: item.id, target: target.target, status: String(item.status || '').slice(0, 40),
            title: String(item.title || '').slice(0, 180), started: String(item.startedAt || '').slice(0, 40) }]
    })
    return { runs, active: count(history.quota.active), duration: count(history.quota.sessionSeconds),
        total: count(stats?.runs24h), dark: count(stats?.darkweb_runs24h) }
}

export function sandboxFrame(id: string, event: Record<string, unknown>): BrowserView | null {
    const { width, height, image, url, title } = event
    if (!['frame', 'live_frame'].includes(String(event.type)) || event.sessionId !== id ||
        typeof width !== 'number' || typeof height !== 'number' || !count(width) || !count(height) || width > 4096 || height > 4096 ||
        typeof image !== 'string' || !image.startsWith('/9j/') || image.length > 4_000_000) return null
    let host = 'Sandbox'
    try { host = new URL(String(url)).hostname || host } catch { /* Initial frame */ }
    return { conversationId: id, assistantMessageId: id, toolId: id, browser: {
        id, host, title: typeof title === 'string' ? title.slice(0, 160) : '', state: 'live', frame: { image, width, height },
    } }
}

export function sandboxCommands(event: object): object[] {
    const input = (event as { input?: Record<string, unknown> }).input
    if (!input) return []
    const { type, x, y, deltaY, key, text } = input
    if ((type === 'click' || type === 'move') && Number.isFinite(x) && Number.isFinite(y)) {
        return [type === 'click' ? { type, x, y } : { type: 'pointer', event: 'pointermove', x, y }]
    }
    if (type === 'scroll' && Number.isFinite(deltaY)) return [{ type: 'wheel', deltaY }]
    if (type === 'key' && key === 'Enter') return [{ type, key }]
    if (type === 'text' && typeof text === 'string') return Array.from(text.slice(0, 1024), key => ({ type: 'key', key }))
    return []
}
