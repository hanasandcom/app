import type { SiteNavigationItem } from '../data/site-navigation'

export type MenuPage = { item: SiteNavigationItem & { path: string }; section: string; heading: string }

export function menuPages(groups: SiteNavigationItem[]) {
    const pages: MenuPage[] = []
    function visit(item: SiteNavigationItem, section: string, headings: string[]) {
        if (item.items) {
            for (const child of item.items) visit(child, section, [...headings, item.label])
        } else if (item.path && !['/gallery', '/upload', '/images', '/ti', '/ai'].includes(item.path)) {
            pages.push({ item: { ...item, path: item.path }, section, heading: headings.join(' · ') })
        }
    }
    for (const group of groups) {
        if (group.items) for (const child of group.items) visit(child, group.label, [])
        else visit(group, '', [])
    }
    return pages
}

export function favoritePages(pages: MenuPage[], paths: string[]) {
    const available = new Map(pages.map(page => [page.item.path, page]))
    return paths.flatMap(path => available.get(path) ?? [])
}

export function toggleFavorite(paths: string[], path: string) {
    return paths.includes(path) ? paths.filter(value => value !== path) : [...paths, path]
}

const favoriteAliases = new Map([
    ['/repositories', '/projects'],
    ['/ti/profiles', '/findings/actors'],
    ['/load-testing', '/test'],
    ['/organizations/settings', '/organizations'],
    ['/organizations/activity', '/organizations/events'],
])

export function parseFavorites(raw: string | null): string[] {
    try {
        const value: unknown = JSON.parse(raw || '[]')
        if (Array.isArray(value)) return [...new Set(value.filter((path): path is string => typeof path === 'string')
            .map(path => favoriteAliases.get(path) ?? path))]
    } catch { /* Ignore damaged preferences. */ }
    return []
}
