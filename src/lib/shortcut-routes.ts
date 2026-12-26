import { menuLabels } from './menu-labels'
import type { SiteNavigationItem } from '../data/site-navigation'

export function shortcutRoutes(items: SiteNavigationItem[], text: string) {
    const input = text.trim().toLowerCase()
    if (!input || /[\r\n]/.test(input)) return []
    const query = input.replace(/^(?:(?:can|could|would) you |kan du )?(?:please )?(?:go to|open|show(?: me)?|take me to|gå til|åpne|vis|ir a|abre) (?:the )?/, '')
    if (!query || (!query.startsWith('/') && query.includes('?'))) return []
    // These permanent tabs may be absent from the server's page list.
    if (query === 'feed') return [{ item: { label: 'Feed', path: '/ti', tab: 'Intelligence' as const }, score: 5 }]
    if (query === 'images') return [{ item: { label: 'Images', path: '/images', tab: 'Images' as const }, score: 5 }]
    if (query === 'infra') return [{ item: { label: 'Infra', path: '/vms', tab: 'VirtualMachines' as const }, score: 5 }]
    const matches = new Map<string, { item: SiteNavigationItem; score: number }>()
    function visit(item: SiteNavigationItem) {
        item.shortcuts?.forEach(visit)
        if (item.items) return item.items.forEach(visit)
        if (!item.path || !item.path.startsWith('/') || item.path.startsWith('//') || item.path.includes('\\') || /^\/(?:logout|login\/identity-callback)(?:[/?#]|$)/i.test(item.path)) return
        const path = item.path.toLowerCase()
        const title = item.label.toLowerCase()
        const vmAlias = path === '/vms' && ['virtual machines', 'virtuelle maskiner', 'máquinas virtuales'].includes(query)
        const sheet = path.startsWith('/thesis?sheet=')
        let score = 0
        if (item.path === text.trim()) score = 7
        else if (path === query || vmAlias || (sheet && query === 'thesis ' + title)) score = 6
        else if (!sheet && (title === query || menuLabels[path]?.toLowerCase() === query)) score = 5
        else if (path.slice(1) === query && query !== 'organizations') score = 4
        else if (query === 'overview' && path === '/organizations') score = 3
        else if (sheet && title === query) score = 2
        else if (title.includes(query) || path.includes(query)) score = 1
        if (score > (matches.get(item.path)?.score ?? 0)) matches.set(item.path, { item, score })
    }
    items.forEach(visit)
    return [...matches.values()].sort((a, b) => b.score - a.score).slice(0, 4)
}

export function shortcutDefault(matches: ReturnType<typeof shortcutRoutes>) {
    return matches[0]?.score > 1 && matches[0].score !== matches[1]?.score ? matches[0].item : undefined
}

// Only local interaction and user messages count. Renames and late replies do not reset the clock.
export function shortcutExpired(now: number, lastInteraction: number, messages: readonly { role: string; createdAt: number }[]) {
    let latest = Number.isFinite(lastInteraction) && lastInteraction <= now ? lastInteraction : 0
    for (const row of messages) {
        if (row.role === 'user' && row.createdAt > latest && row.createdAt <= now) latest = row.createdAt
    }
    return !latest || now - latest >= 60 * 60 * 1000
}

// Only the floating shortcut treats a bare page name as a navigation command.
export function chatChoices(items: SiteNavigationItem[], input: string, shortcut: boolean) {
    const command = input.trim().replace(/^(?:(?:can|could|would) you |kan du )?(?:please )?/i, '')
    const match = command.match(/^(?:go to|open|show(?: me)?|take me to|gå til|åpne|vis|ir a|abre)\s+(?:the |la |el )?(.+?)(?: tab| page| fanen|[- ]?siden|-fanen)?[.!?]*$/i)
    if (!match && !shortcut) return []
    const query = match?.[1] ?? command
    const matches = shortcutRoutes(items, query)
    const direct = shortcutDefault(matches)
    if (direct) return [direct]
    // Only offer exact, visible tab labels. Fuzzy text remains a normal chat prompt.
    return matches.filter(({ item }) => item.path && menuLabels[item.path]?.toLowerCase() === query.toLowerCase()).map(({ item }) => item)
}
