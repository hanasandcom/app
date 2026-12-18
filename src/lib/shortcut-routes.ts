import type { SiteNavigationItem } from '../data/site-navigation'

export function shortcutRoutes(items: SiteNavigationItem[], text: string) {
    const query = text.trim().toLowerCase()
    if (!query || /[?\n]/.test(query)) return []
    const matches = new Map<string, { item: SiteNavigationItem; score: number }>()
    function visit(item: SiteNavigationItem) {
        if (item.items) return item.items.forEach(visit)
        if (!item.path || !item.path.startsWith('/') || item.path.startsWith('//')) return
        const path = item.path.toLowerCase()
        const title = item.label.toLowerCase()
        const score = path === query ? 4 : path.slice(1) === query ? 3 : title === query ? 2
            : title.includes(query) || path.includes(query) ? 1 : 0
        if (score > (matches.get(item.path)?.score ?? 0)) matches.set(item.path, { item, score })
    }
    items.forEach(visit)
    return [...matches.values()].sort((a, b) => b.score - a.score).slice(0, 4)
}

export function shortcutDefault(matches: ReturnType<typeof shortcutRoutes>) {
    return matches[0]?.score > 1 && matches[0].score !== matches[1]?.score ? matches[0].item : undefined
}
