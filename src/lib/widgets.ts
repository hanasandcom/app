import type { SiteNavigationItem } from '../data/site-navigation'
import { shortcutDefault, shortcutRoutes } from './shortcut-routes'

export type Machine = { id: string; name: string; status: string }
export type Tile = { kind: 'images' | 'feed' | 'call' | 'vm' | 'page' | 'watch'; value?: string; lineCount?: number }
export type Layout = { id: string; title: string; tiles: Tile[] }
export type Snapshot = {
    scope: string
    updated: number
    machines: Machine[]
    headlines: { title: string; detail: string }[]
    layouts: Layout[]
    diagnostics?: {
        checkedAt: number; partial: boolean; worst: string | null
        machines: { id: string; severity: string; lines: string[] }[]
    }
}

export function widgetRequest(raw: string, snapshot: Snapshot, now: number) {
    try {
        const { action, scope, target, time, id } = JSON.parse(raw)
        const age = now - Number(time)
        if (!id || !scope || scope !== snapshot.scope || !(age >= 0 && age < 30000) || typeof target !== 'string') return
        if (action === 'call' && !target) return { action: 'call' as const }
        if (action === 'intel' && snapshot.headlines.some(item => item.title === target)) return { action: 'intel' as const, target: String(target) }
        if (action === 'page' && snapshot.layouts.some(layout => layout.tiles.some(t => t.kind === 'page' && t.value === target))) return { action: 'page' as const, target: String(target) }
        if (action === 'start' || action === 'stop' || action === 'restart') {
            const machine = snapshot.machines.find(vm => vm.id === target)
            if (machine && machine.status === (action === 'start' ? 'stopped' : 'running')) return { action: action as 'start' | 'stop' | 'restart', machine }
        }
    } catch { return }
}

const legacyPages = new Map([
    ['overview', '/organizations'], ['repositories', '/projects'], ['repos', '/projects'], ['actor profiles', '/findings/actors'],
    ['activity', '/organizations/events'], ['organization activity', '/organizations/events'], ['organization settings', '/organizations'],
    ['load testing', '/test'], ['hosts', '/vms'], ['search', '/logs'], ['system · overview', '/system'],
    ['traffic · overview', '/traffic'], ['traffic overview', '/traffic'], ['api reference', '/api'], ['thesis', '/thesis'],
])

export function widgetPage(routes: SiteNavigationItem[], label: string) {
    return shortcutDefault(shortcutRoutes(routes, legacyPages.get(label.trim().toLowerCase()) ?? label))
}

export function parseLayout(raw: string, snapshot: Snapshot, routes: SiteNavigationItem[], newId: string): Layout | undefined {
    try {
        const value = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
        const title = value.title?.trim()
        if (!title || title.length > 40 || Array.from(String(title)).some(char => char.charCodeAt(0) < 32) || !Array.isArray(value.tiles) || value.tiles.length < 1 || value.tiles.length > 4) return
        const tiles: Tile[] = []
        for (const tile of value.tiles) {
            const { kind } = tile
            if (kind === 'vm' || kind === 'watch') {
                const lineCount = tile.lineCount ?? (kind === 'watch' ? 3 : 0)
                if (!Number.isInteger(lineCount) || lineCount < 0 || lineCount > 3) return
                if (kind === 'watch') {
                    if (tile.value != null) return
                    tiles.push({ kind, lineCount })
                    continue
                }
                const vm = snapshot.machines.find(item => item.name === tile.value)
                if (!vm) return
                tiles.push({ kind, value: vm.id, ...(lineCount ? { lineCount } : {}) })
            } else if (kind === 'page') {
                const item = widgetPage(routes, tile.value)
                if (!item || widgetPage(routes, item.label)?.path !== item.path) return
                tiles.push({ kind, value: item.label })
            } else if (kind === 'images' || kind === 'feed' || kind === 'call') tiles.push({ kind })
            else return
        }
        if (tiles.reduce((height, tile) => height + 46 + (tile.lineCount || 0) * 17, 0) > 240) return
        const previous = snapshot.layouts.find(item => item.title.toLowerCase() === title.toLowerCase())
        return { id: previous?.id ?? newId, title, tiles }
    } catch { return }
}

export function layoutPrompt(request: string, snapshot: Snapshot, routes: SiteNavigationItem[]) {
    const pages: string[] = []
    function visit(item: SiteNavigationItem) {
        if (item.items) item.items.forEach(visit)
        else if (item.path && widgetPage(routes, item.label)?.path === item.path) pages.push(item.label)
    }
    routes.forEach(visit)
    const layouts = snapshot.layouts.map(layout => ({ title: layout.title, tiles: layout.tiles.map(tile =>
        tile.kind === 'vm' ? { kind: 'vm', lineCount: tile.lineCount, value: snapshot.machines.find(vm => vm.id === tile.value)?.name } : tile) }))
    return [
        'Design an iPhone widget. Return only JSON {"title":"short name","tiles":[{"kind":"images"}]} with 1–4 tiles. No tool calls.',
        'Kinds: images, feed (threat intel), call (AI), page (value is exact page label), vm (value is exact VM name, includes power controls).',
        'Use kind watch without a value for the most urgent VM automatically selected by server logs. For watch or vm, set lineCount from 0 to 3 for recent log lines. At most 1 control with logs when using 4 tiles.',
        'Reuse the exact title to update an existing layout. Never invent a target. If ambiguous, unsupported or just a question, respond in plain language instead. Never claim installation.',
        JSON.stringify({ pages, machines: snapshot.machines.map(vm => vm.name), layouts, request }),
    ].join('\n')
}

// Never let server data introduce a new power target. Only the current inventory supplies IDs.
export function widgetDiagnostics(value: unknown, machines: Machine[]): Snapshot['diagnostics'] {
    if (!value || typeof value !== 'object') return
    const data = value as Record<string, unknown>
    const checkedAt = Date.parse(String(data.checkedAt))
    if (!Number.isFinite(checkedAt) || !Array.isArray(data.machines) || typeof data.partial !== 'boolean') return
    const ids = new Map(machines.map(vm => [vm.name, vm.id]))
    const result: NonNullable<Snapshot['diagnostics']> = { checkedAt, partial: data.partial, worst: null, machines: [] }
    for (const row of data.machines) {
        const id = ids.get(row?.name)
        if (!id) { result.partial = true; continue }
        if (!['ok', 'stopped', 'unknown', 'critical', 'warning'].includes(row.severity) ||
            !Array.isArray(row.lines) || row.lines.some((line: unknown) => typeof line !== 'string' || line.length > 100 || /[\r\n]/.test(line))) return
        result.machines.push({ id, severity: row.severity, lines: row.lines.slice(0, 3) })
        if (row.name === data.worst && ['critical', 'warning'].includes(row.severity)) result.worst = id
    }
    if (data.worst && !result.worst) result.partial = true
    return result
}
