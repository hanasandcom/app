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
async function getSandbox(settings: AppSettings, path: string, signal: AbortSignal) {
    const response = await apiFetch(settings, origin + '/browser/' + path, { signal, redirect: 'error', cache: 'no-store' })
    if ([401, 403].includes(response.status)) throw new SandboxAccessError('Sign in again to use Sandbox.')
    if (!response.ok) throw new Error('Sandbox history is unavailable.')
    return response.json()
}

function parseRuns(rows: unknown) {
    if (!Array.isArray(rows)) throw new Error('Invalid Sandbox history.')
    return rows.flatMap(item => {
        const target = typeof item?.target === 'string' && sandboxTarget(item.target)
        if (!target || typeof item.id !== 'string' || !item.id) return []
        return [{ id: String(item.id), target: target.target, status: String(item.status || '').slice(0, 40),
            title: String(item.title || '').slice(0, 180), started: String(item.startedAt || '').slice(0, 40) }]
    })
}

export async function sandboxHistory(settings: AppSettings, offset: number, signal: AbortSignal) {
    if (count(offset) === null) throw new Error('Invalid history offset.')
    const page = await getSandbox(settings, 'runs?history=all&offset=' + offset, signal)
    if (page?.quota && page.quota.identityKind !== 'user') throw new SandboxAccessError('Sign in again to use Sandbox.')
    const nextOffset = count(page?.nextOffset)
    if (page?.nextOffset !== null && (nextOffset === null || nextOffset <= offset)) throw new Error('Invalid history offset.')
    return { runs: parseRuns(page.runs), nextOffset }
}

type HistoryPage = Awaited<ReturnType<typeof sandboxHistory>>

export function appendSandboxHistory(current: HistoryPage, page: HistoryPage) {
    const seen = new Set(current.runs.map(run => run.id))
    const runs = [...current.runs]
    for (const run of page.runs) {
        if (seen.has(run.id)) continue
        seen.add(run.id)
        runs.push(run)
    }
    return { runs, nextOffset: page.nextOffset }
}

// A new run shifts every subsequent offset. Align the cached tail with
// the last shared run so periodic refreshes don't discard older pages.
export function refreshSandboxHistory(current: HistoryPage, first: HistoryPage): HistoryPage {
    if (first.nextOffset === null || current.runs.length <= first.runs.length) return first
    const last = first.runs.at(-1)
    const anchor = current.runs.findIndex(run => run.id === last?.id)
    if (anchor < 0) return first
    const tail = current.runs.slice(anchor + 1)
    return appendSandboxHistory(first, { runs: tail, nextOffset: current.nextOffset === null ? null : first.nextOffset + tail.length })
}

export async function sandboxOverview(settings: AppSettings, signal: AbortSignal) {
    const [history, stats, page] = await Promise.all([
        getSandbox(settings, 'runs', signal), getSandbox(settings, 'stats', signal).catch(() => null),
        sandboxHistory(settings, 0, signal),
    ])
    if (history?.quota?.identityKind !== 'user') throw new SandboxAccessError('Sign in again to use Sandbox.')
    const titles = new Map(parseRuns(history.runs).map(run => [run.id, run.title]))
    const runs = page.runs.map(run => ({ ...run, title: run.title || titles.get(run.id) || '' }))
    return { runs, nextOffset: page.nextOffset, active: count(history.quota.active), duration: count(history.quota.sessionSeconds),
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
        return [type === 'click' ? { type, x, y, ...(Number.isSafeInteger(input.inputId) ? { inputId: input.inputId } : {}) } : { type: 'pointer', event: 'pointermove', x, y }]
    }
    if (type === 'scroll' && Number.isFinite(deltaY)) return [{ type: 'wheel', deltaY, ...(Number.isFinite(x) && Number.isFinite(y) ? { x, y } : {}) }]
    if (type === 'key' && (key === 'Enter' || key === 'Backspace')) return [{ type, key }]
    if (type === 'text' && typeof text === 'string') return [{ type: 'insert_text', text: text.slice(0, 1024) }]
    return []
}

export async function sandboxReport(settings: AppSettings, id: string, signal: AbortSignal) {
    if (!id || id.length > 200) throw new Error('Invalid Sandbox run.')
    return getSandbox(settings, 'runs/' + encodeURIComponent(id) + '/report', signal)
}
