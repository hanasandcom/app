import type { SiteNavigationItem } from '../data/site-navigation'

export function shortcutRoutes(items: SiteNavigationItem[], text: string) {
    const input = text.trim().toLowerCase()
    if (!input || /[\r\n]/.test(input)) return []
    const query = input.replace(/^(?:(?:can|could|would) you |kan du )?(?:please )?(?:go to|open|take me to|gå til|åpne|ir a|abre) (?:the )?/, '')
    if (!query || (!query.startsWith('/') && query.includes('?'))) return []
    const matches = new Map<string, { item: SiteNavigationItem; score: number }>()
    function visit(item: SiteNavigationItem) {
        if (item.items) return item.items.forEach(visit)
        if (!item.path || !item.path.startsWith('/') || item.path.startsWith('//') || item.path.includes('\\') || /^\/(?:logout|login\/identity-callback)(?:[/?#]|$)/i.test(item.path)) return
        const path = item.path.toLowerCase()
        const title = item.label.toLowerCase()
        const score = item.path === text.trim() ? 6 : path === query ? 5 : path.slice(1) === query ? 4
            : path === '/vms' && ['virtual machines', 'virtuelle maskiner', 'máquinas virtuales'].includes(query) ? 3
                : title === query ? 2
                    : title.includes(query) || path.includes(query) ? 1 : 0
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
