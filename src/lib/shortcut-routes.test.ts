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

test('dynamic links retain case and exact parameters, and restricted destinations stay hidden', () => {
    const href = '/thesis?sheet=March'
    const items = siteNavigation('route-test', {
        hasHanasandOrganization: true, thesisSheets: [{ label: 'March figures', href }],
    })
    for (const input of [href, 'Open March figures', 'gå til March figures']) {
        expect(shortcutDefault(shortcutRoutes(items, input))?.path).toBe(href)
    }
    expect(shortcutRoutes(items, 'vms')).toHaveLength(0)
    for (const path of ['/logout', '/login/identity-callback', '//example.com']) {
        expect(shortcutRoutes([{ label: 'Hidden', path }], path)).toHaveLength(0)
    }
    const all = siteNavigation('route-test')
    for (const query of ['virtual machines', 'åpne virtuelle maskiner', 'go to the virtual machines']) {
        expect(shortcutDefault(shortcutRoutes(all, query))?.path).toBe('/vms')
    }
})
