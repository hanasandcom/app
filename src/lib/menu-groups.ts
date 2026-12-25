import { menuLayout, menuSections, type SiteNavigationItem } from '../data/site-navigation'
import { menuPages, type MenuPage } from './menu-pages'
import { nativeToolForPath } from './native-tool-navigation'
import { organizationSectionForPath } from './organization-navigation'

export type MenuGroup = { title: string, pages: MenuPage[] }
const layout = [
    ['Everyday', '/ti', '/images', '/mail'],
    ['Investigations', '/cases', '/findings', '/watchlists'],
    ['Logs', '/logs', '/logs/realtime', '/logs/search'],
    ['Infrastructure', '/vms', '/system', '/system/containers'],
    ['Intelligence', '/ti/activity', '/findings/actors', '/ti/profiles'],
    ['Traffic', '/traffic', '/traffic/recent', '/traffic/map'],
    ['Rules', '/rules/match', '/rules/analysis', '/rules/detection'],
    ['Security tools', '/sandbox', '/scanner', '/pwned'],
    ['Collection', '/ti/sources', '/ti/runs', '/ti/timeliness'],
    ['Delivery', '/findings/actions', '/findings/delivery', '/organizations/events'],
    ['Operations', '/logs/errors', '/rules/tuning', '/traffic/blocklist'],
    ['Automation', '/automation/health', '/automation/cron', '/status'],
    ['Performance', '/system/ai', '/system/rates', '/load-testing'],
    ['Maintenance', '/db', '/db/backups', '/system/updates'],
    ['Workspace', '/scan', '/repositories', '/test'],
    ['Content', '/notes', '/content/articles', '/content/thoughts'],
    ['Organization', '/organizations', '/organizations/settings', '/organizations/activity'],
    ['Access', '/organizations/team', '/organizations/api-keys', '/management/service-accounts'],
    ['Administration', '/management/organizations', '/management/users', '/organizations/privacy'],
    ['Plans & projects', '/subscription', '/thesis'],
]

export function menuGroups(source: SiteNavigationItem[]): MenuGroup[] {
    const pages = menuPages(menuLayout(menuSections(source)).groups)
    const remaining = new Map(pages.map(page => [page.item.path, page]))
    const tabs = { '/ti': ['Feed', 'Intelligence'], '/images': ['Images', 'Images'], '/mail': ['Mail', 'Mail'], '/vms': ['Infra', 'VirtualMachines'] } as const
    for (const [path, [label, tab]] of Object.entries(tabs)) remaining.set(path, { item: { path, label, tab }, heading: '', section: '' })
    const groups: MenuGroup[] = []
    const extras: MenuPage[] = []
    for (const [title, ...paths] of layout) {
        const entries = paths.flatMap(path => {
            const page = remaining.get(path)
            remaining.delete(path)
            return page ? [page] : []
        })
        if (entries.length === 3) groups.push({ title, pages: entries })
        else extras.push(...entries)
    }
    extras.push(...remaining.values())
    for (let i = 0; i < extras.length; i += 3) {
        const entries = extras.slice(i, i + 3)
        const matching = layout.find(([, ...paths]) => entries.every(page => paths.includes(page.item.path)))
        const title = matching ? matching[0] : entries.every(page => page.heading && page.heading === entries[0].heading)
            ? entries[0].heading : entries.map(page => page.item.label).join(' · ')
        groups.push({ title, pages: entries })
    }
    return groups
}

export function matchesRoute({ item }: MenuPage, name: string, params?: object) {
    const route = params as { path?: string, tool?: string, section?: string } | undefined
    if (!item.tab) return name === 'WorkspacePage' && route?.path === item.path
    if (item.tab !== name) return false
    if (name === 'Tools') return route?.tool === nativeToolForPath(item.path)
    if (name === 'Organizations') return route?.section === organizationSectionForPath(item.path)
    if (name === 'Automations') return route?.section === (item.path === '/automation/health' ? 'health' : 'cron')
    return true
}

export function nextGroup(index: number, count: number, translation: number) {
    return (index + (translation < 0 ? 1 : -1) + count) % count
}
