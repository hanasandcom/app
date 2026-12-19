import type { SiteNavigationItem } from '../data/site-navigation'
import { shortcutDefault, shortcutRoutes } from './shortcut-routes'

export type Machine = { id: string; name: string; status: string }
export type Tile = { kind: 'images' | 'feed' | 'call' | 'vm' | 'page'; value?: string }
export type Layout = { id: string; title: string; tiles: Tile[] }
export type Snapshot = {
    scope: string
    updated: number
    machines: Machine[]
    headlines: { title: string; detail: string }[]
    layouts: Layout[]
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

export function widgetPage(routes: SiteNavigationItem[], label: string) {
    return shortcutDefault(shortcutRoutes(routes, label))
}

export function parseLayout(raw: string, snapshot: Snapshot, routes: SiteNavigationItem[], newId: string): Layout | undefined {
    try {
        const value = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''))
        const title = value.title?.trim()
        if (!title || title.length > 40 || Array.from(String(title)).some(char => char.charCodeAt(0) < 32) || !Array.isArray(value.tiles) || value.tiles.length < 1 || value.tiles.length > 4) return
        const tiles: Tile[] = []
        for (const tile of value.tiles) {
            const { kind } = tile
            if (kind === 'vm') {
                const vm = snapshot.machines.find(item => item.name === tile.value)
                if (!vm) return
                tiles.push({ kind, value: vm.id })
            } else if (kind === 'page') {
                const item = widgetPage(routes, tile.value)
                if (!item || widgetPage(routes, item.label)?.path !== item.path) return
                tiles.push({ kind, value: item.label })
            } else if (kind === 'images' || kind === 'feed' || kind === 'call') tiles.push({ kind })
            else return
        }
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
        tile.kind === 'vm' ? { kind: 'vm', value: snapshot.machines.find(vm => vm.id === tile.value)?.name } : tile) }))
    return [
        'Design an iPhone widget. Return only JSON {"title":"short name","tiles":[{"kind":"images"}]} with 1–4 tiles. No tool calls.',
        'Kinds: images, feed (threat intel), call (AI), page (value is exact page label), vm (value is exact VM name, includes power controls).',
        'Reuse the exact title to update an existing layout. Never invent a target. If ambiguous, unsupported or just a question, respond in plain language instead. Never claim installation.',
        JSON.stringify({ pages, machines: snapshot.machines.map(vm => vm.name), layouts, request }),
    ].join('\n')
}
