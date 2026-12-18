import { expect, test } from 'bun:test'
import { siteNavigation, type SiteNavigationItem } from '../data/site-navigation'
import { shortcutDefault, shortcutRoutes } from './shortcut-routes'

test('every accessible menu path opens the original item, including nested pages', () => {
    const items = siteNavigation('route-test')
    const paths = new Set<string>()
    function visit(item: SiteNavigationItem) {
        if (item.items) return item.items.forEach(visit)
        if (!item.path) return
        paths.add(item.path)
        expect(shortcutDefault(shortcutRoutes(items, item.path))?.path).toBe(item.path)
    }
    items.forEach(visit)
    expect(paths.size).toBeGreaterThan(30)
    expect(shortcutDefault(shortcutRoutes(items, 'vms'))?.path).toBe('/vms')
    for (const input of ['start VM x', 'vms?', 'fix my mail', '']) expect(shortcutDefault(shortcutRoutes(items, input))).toBeUndefined()
})
