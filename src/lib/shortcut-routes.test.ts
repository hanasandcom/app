import { expect, test } from 'bun:test'
import { siteNavigation, siteNavigationFromSections, type SiteNavigationItem } from '../data/site-navigation'
import { chatChoices, shortcutDefault, shortcutExpired, shortcutRoutes } from './shortcut-routes'

function chatDestination(items: SiteNavigationItem[], input: string, shortcut: boolean) {
    const choices = chatChoices(items, input, shortcut)
    return choices.length === 1 ? choices[0] : undefined
}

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

test('shortcut expires at one hour, even with a recent assistant reply', () => {
    const now = Date.UTC(2026, 11, 25)
    const hour = 3600000
    const messages = [{ role: 'user', createdAt: now - hour }, { role: 'assistant', createdAt: now - 500 }]
    expect(shortcutExpired(now - 1, 0, messages)).toBe(false)
    expect(shortcutExpired(now, 0, messages)).toBe(true)
    expect(shortcutExpired(now, now - hour + 1, messages)).toBe(false)
    expect(shortcutExpired(now, now - hour, messages)).toBe(true)
    expect(shortcutExpired(now, now + hour, messages)).toBe(true)
    expect(shortcutExpired(now, 0, [])).toBe(true)
    expect(shortcutExpired(now, 0, [...messages, { role: 'user', createdAt: now }])).toBe(false)
})

test('nested Thesis sheets resolve by name without creating additional menu pages', () => {
    const thesisSheets = Array.from({ length: 14 }, (_, i) => ({ label: 'Budget ' + i, href: '/thesis?sheet=Budget%20' + i }))
    const items = siteNavigation('test', { hasHanasandOrganization: true, thesisSheets })
    for (const sheet of thesisSheets) {
        const match = shortcutDefault(shortcutRoutes(items, 'Open ' + sheet.label))
        expect(match?.path).toBe(sheet.href)
        expect(match?.tab).toBe('Tools')
        expect(match?.opensWebsite).toBeUndefined()
    }
    expect(shortcutDefault(shortcutRoutes(items, 'Thesis'))?.path).toBe('/thesis')
})

test('the directory, current organization and system overviews resolve independently', () => {
    const items = siteNavigationFromSections('test', [
        ...['/system', '/traffic', '/organizations'].map(href => ({ label: 'Overview', href })),
        { label: 'Organizations', href: '/management/organizations' },
    ])
    for (const [label, path] of Object.entries({
        Organizations: '/management/organizations', 'Organization overview': '/organizations',
        Overview: '/organizations', System: '/system', Traffic: '/traffic',
    })) expect(shortcutDefault(shortcutRoutes(items, 'Open ' + label))?.path).toBe(path)
    expect(shortcutDefault(shortcutRoutes(items, '/organizations'))?.path).toBe('/organizations')
    expect(shortcutDefault(shortcutRoutes(siteNavigation('test', {}), 'Organizations'))).toBeUndefined()
})

test('explicit chat commands use the same accessible destinations in both modes', () => {
    const items = siteNavigation('test', { hasHanasandOrganization: true, canManageOrganizations: true, thesisSheets: [{ label: 'Budget', href: '/thesis?sheet=Budget' }] })
    for (const shortcut of [true, false]) {
        for (const [label, path] of Object.entries({
            Scanner: '/scanner', Scan: '/scan', Organizations: '/management/organizations',
            Feed: '/ti', Thesis: '/thesis', Budget: '/thesis?sheet=Budget',
        })) expect(chatDestination(items, 'Open ' + label, shortcut)?.path).toBe(path)
        expect(chatDestination(siteNavigation('test', {}), 'Open Organizations', shortcut)).toBeUndefined()
    }
    expect(chatDestination(items, 'Scanner', false)).toBeUndefined()
})

test('everyday tabs work as bare shortcuts without a matching server entry', () => {
    for (const [label, tab] of [['Images', 'Images'], ['Infra', 'VirtualMachines']] as const) {
        for (const source of [[], siteNavigation('test')]) {
            expect(shortcutDefault(shortcutRoutes(source, label))?.tab).toBe(tab)
            expect(chatDestination(source, label.toLowerCase(), true)?.tab).toBe(tab)
            expect(chatDestination(source, 'Open ' + label, false)?.tab).toBe(tab)
            expect(chatDestination(source, label, false)).toBeUndefined()
        }
    }
})

test('Feed autocomplete opens the same tab as submit without redirecting Feeds or Threat Search', () => {
    const items = siteNavigation('test', { canViewInternalPages: true })
    for (const input of ['Feed', 'Open Feed', 'go to the feed']) {
        const match = shortcutRoutes(items, input)[0].item
        expect(match.tab).toBe('Intelligence')
        expect(chatDestination(items, input, true)).toEqual(match)
    }
    expect(shortcutDefault(shortcutRoutes(items, 'Feeds'))?.path).toBe('/ti/sources')
    expect(shortcutDefault(shortcutRoutes(items, '/ti'))?.tab).toBe('Tools')
})

test('all abbreviated menu labels resolve in both chat modes, including the two Health tabs', () => {
    const source = siteNavigation('test')
    for (const [label, path] of Object.entries({
        Activity: '/ti/activity', Recent: '/traffic/recent', Match: '/rules/match', Analysis: '/rules/analysis',
        Detection: '/rules/detection', Password: '/pwned', Events: '/organizations/events', Limits: '/system/rates',
        Updates: '/system/updates', Org: '/organizations', Accounts: '/management/service-accounts',
        Orgs: '/management/organizations', Privacy: '/organizations/privacy',
    })) {
        expect(chatChoices(source, 'Open ' + label, false).map(item => item.path)).toEqual([path])
        expect(chatChoices(source, label, true).map(item => item.path)).toEqual([path])
        expect(chatChoices(source, label, false)).toEqual([])
        expect(chatChoices([], label, true)).toEqual([])
    }
    const health = chatChoices(source, 'Open Health', false)
    expect(health.map(item => item.path).sort()).toEqual(['/automation/health', '/ti/timeliness'])
    expect(chatChoices(health.slice(0, 1), 'Health', true)).toEqual(health.slice(0, 1))
    expect(chatChoices(source, 'Health', true)).toEqual(health)
})

test('native pages win sheet collisions and the qualified sheet command still works', () => {
    const sheets = ['Team', 'Mail', 'Activity', 'Health', 'Overview'].map(label => ({ label, href: '/thesis?sheet=' + label }))
    const source = siteNavigation('test', { hasHanasandOrganization: true, canViewInternalPages: true, thesisSheets: sheets })
    for (const [name, path] of Object.entries({ Team: '/organizations/team', Mail: '/mail', Activity: '/ti/activity', Overview: '/organizations' })) {
        expect(chatDestination(source, 'Open ' + name, false)?.path).toBe(path)
        expect(shortcutDefault(shortcutRoutes(source, name))?.path).toBe(path)
    }
    expect(chatChoices(source, 'Open Health', false)).toHaveLength(2)
    for (const { label, href } of sheets) {
        expect(chatDestination(source, 'Open Thesis ' + label, false)?.path).toBe(href)
        expect(chatDestination(source, href, true)?.path).toBe(href)
    }
})
