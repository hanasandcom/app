import { matchesRoute, menuGroups, nextGroup } from './menu-groups'
import { favoritePages, menuPages, parseFavorites, toggleFavorite } from './menu-pages'
import { nativeToolForPath } from './native-tool-navigation'
import { describe, expect, it } from 'bun:test'
import { menuLayout, menuSections, siteNavigation, siteNavigationFromSections, workspacePageDefinition, type SiteNavigationItem } from '../data/site-navigation'

function leaves(items: SiteNavigationItem[]): SiteNavigationItem[] {
    return items.flatMap(item => item.items ? leaves(item.items) : [item])
}

describe('native website navigation', () => {
    it('omits the Account dropdown while preserving all account routes for shortcuts', () => {
        const routes = siteNavigation('test')
        expect(menuSections(routes).some(group => group.label === 'Account')).toBe(false)
        expect(routes.find(group => group.label === 'Account')?.items?.map(item => item.label))
            .toEqual(['Profile', 'Security', 'Sessions', 'SSH Keys', 'Tickets'])
    })

    it('keeps Home available to shortcuts but omits it from the Workspace card', () => {
        const routes = siteNavigation('test')
        const workspace = menuSections(routes).find(group => group.label === 'Workspace')
        expect(workspace?.items?.map(item => item.label)).toEqual(['Scan documents', 'Projects', 'Studio', 'Service status'])
        expect(leaves(routes).some(item => item.path === '/' && item.tab === 'Home')).toBe(true)
    })

    it('moves Support and Resources into the header and keeps Mail in its own tab', () => {
        const routes = siteNavigation('test')
        const { groups, support, apiDocs, resources } = menuLayout(menuSections(routes))
        expect(groups.map(group => group.label)).not.toContain('Communication')
        expect(groups.map(group => group.label)).not.toContain('Resources')
        expect(support?.path).toBe('/support')
        expect(apiDocs?.path).toBe('/api')
        expect(resources).toEqual([])
        expect(leaves(routes).some(item => item.path === '/mail' && item.tab === 'Mail')).toBe(true)
    })

    it('keeps public resource links available without adding a signed-in API shortcut', () => {
        const links = [{ label: 'Status', path: '/status', opensWebsite: true }]
        const menu = menuLayout([{ label: 'Resources', items: links }])
        expect(menu.apiDocs).toBeUndefined()
        expect(menu.resources).toEqual(links)
    })

    it('only offers available shortcuts and keeps unrelated communication links', () => {
        const other = { label: 'Other', path: '/other' }
        const pages = [{ label: 'Communication', items: [other] }]
        expect(menuLayout(pages)).toEqual({ groups: pages, status: undefined, support: undefined, apiDocs: undefined, resources: [] })
    })

    it('omits Threat Search only from the Investigations menu and preserves Cases', () => {
        const routes = siteNavigation('test')
        const security = menuSections(routes).find(group => group.label === 'Security & intelligence')
        const investigations = security?.items?.find(group => group.label === 'Investigations')
        expect(investigations?.items?.map(item => item.path)).toEqual(['/cases'])
        expect(leaves(routes).some(item => item.path === '/ti')).toBe(true)
    })

    it('hides Virtual Machines in Monitoring and Compute while keeping Infra and shortcuts', () => {
        const routes = siteNavigation('test', { hasVMs: true })
        const menu = menuSections(routes)
        const security = menu.find(group => group.label === 'Security & intelligence')
        const monitoring = security?.items?.find(group => group.label === 'Monitoring')
        expect(monitoring?.items?.map(item => item.path)).toEqual(['/watchlists', '/findings', '/findings/actions'])
        expect(leaves(menu).some(item => item.path === '/vms')).toBe(false)
        expect(leaves(routes).some(item => item.path === '/vms')).toBe(true)
        const infrastructure = menuSections(siteNavigation('test')).find(group => group.label === 'Infrastructure')
        const compute = infrastructure?.items?.find(section => section.label === 'Compute')
        expect(compute?.items?.map(item => item.label)).toEqual(['Host Updates'])
        expect(leaves(routes).some(item => item.path === '/system/virtual-machines')).toBe(true)
    })

    it('keeps host management in Infra without a separate Hosts route', () => {
        const routes = siteNavigation('test')
        const infrastructure = menuSections(routes).find(group => group.label === 'Infrastructure')
        const system = infrastructure?.items?.find(section => section.label === 'System')
        expect(system?.items?.map(item => item.label)).toEqual(['System', 'Containers'])
        expect(leaves(routes).some(item => item.path === '/system/hosts')).toBe(false)
    })

    it('flattens nested destinations under headings and excludes bottom tab duplicates', () => {
        const pages = menuPages(menuLayout(menuSections(siteNavigation('test'))).groups)
        expect(pages.find(page => page.item.path === '/cases')).toMatchObject({ section: 'Security & intelligence', heading: 'Investigations' })
        expect(pages.find(page => page.item.path === '/automation/health')?.heading).toBe('')
        expect(pages.some(page => ['/mail', '/gallery', '/upload', '/ti', '/vms', '/support', '/api'].includes(page.item.path))).toBe(false)
    })

    it('toggles favorites by path and resolves only available pages from current navigation', () => {
        const pages = menuPages([{ label: 'Overview', path: '/system' }, { label: 'Overview', path: '/traffic' }])
        const saved = parseFavorites('["/traffic","/traffic",false,"/private"]')
        const added = toggleFavorite(saved, '/system')
        expect(favoritePages(pages, added).map(page => page.item.path)).toEqual(['/traffic', '/system'])
        expect(toggleFavorite(added, '/system')).toEqual(saved)
        expect(favoritePages([], saved)).toEqual([])
        expect(parseFavorites('{')).toEqual([])
    })

    it('uses both explicit case collections in every investigation and organization view', () => {
        const canonical = workspacePageDefinition('/cases')!.sections
        for (const path of ['/cases', '/organizations/events']) {
            const page = workspacePageDefinition(path)!
            const cases = page.sections.filter(section => section.endpoint.startsWith('api/cases'))
            expect(cases.map(section => section.endpoint)).toEqual(canonical.map(section => section.endpoint))
            expect(cases.map(section => new URL(section.endpoint, 'https://synthetic.invalid').searchParams.get('collection'))).toEqual(['intelligence', 'monitoring'])
            expect(cases[0].cursorParam).toBe('cursor')
            expect(cases[0].cursorPath).toBe('nextCursor')
            expect(page.requiresOrganization).toBe(path === '/cases' ? undefined : true)
        }
    })
    it('resolves each native Tools menu leaf to a distinct registered workflow', () => {
        const visit = (items: ReturnType<typeof siteNavigation>) => {
            for (const item of items) {
                if (item.tab === 'Tools') expect(nativeToolForPath(item.path)).toBeTruthy()
                if (item.items) visit(item.items)
            }
        }
        visit(siteNavigation('synthetic-user'))
        expect(nativeToolForPath('/ti')).toBe('threat-search')
        expect(nativeToolForPath('/pwned')).toBe('password-check')
        expect(nativeToolForPath('/subscription')).toBe('subscription')
        expect(nativeToolForPath('/system/hosts')).toBeUndefined()
        expect(nativeToolForPath('/system/updates')).toBe('host-updates')
        expect(nativeToolForPath('/ti/profiles')).toBeUndefined()
        expect(workspacePageDefinition('/organizations/activity')).toBeUndefined()
        expect(nativeToolForPath('/studio')).toBe('studio')
        expect(nativeToolForPath('/findings/actors')).toBe('actors')
        expect(nativeToolForPath('/ti/activity')).toBe('latest-activity')
        expect(nativeToolForPath('/ti/timeliness')).toBe('delivery-health')
        expect(nativeToolForPath('/organizations/api-keys')).toBe('api-keys')
        expect(nativeToolForPath('/management/service-accounts')).toBe('service-accounts')
        for (const category of ['match', 'analysis', 'detection'] as const) {
            expect(nativeToolForPath(`/rules/${category}`)).toBe(`rules-${category}`)
            expect(leaves(siteNavigation('synthetic-user')).find(item => item.path === `/rules/${category}`)?.tab).toBe('Tools')
        }
        expect(nativeToolForPath('/traffic/map')).toBe('traffic-map')
        expect(nativeToolForPath('/traffic')).toBe('traffic-overview')
        expect(nativeToolForPath('/traffic/recent')).toBe('traffic-recent')
        expect(nativeToolForPath('/system/rates')).toBe('rate-limits')
        expect(nativeToolForPath('/db')).toBe('database')
        expect(nativeToolForPath('/db/backups')).toBe('backups')
        expect(nativeToolForPath('/unknown')).toBeUndefined()
        const items = leaves(siteNavigation('synthetic-user'))
        expect(items.some(item => item.path === '/ti/profiles')).toBe(false)
        for (const path of ['/findings/actors', '/ti/timeliness', '/organizations/api-keys']) {
            expect(items.find(item => item.path === path)?.tab).toBe('Tools')
        }
    })
    it('uses the maintained full status API without the public seven-check projection', () => {
        const status = workspacePageDefinition('/status')
        expect(status?.sections.length).toBe(4)
        for (const section of status!.sections) {
            expect(section.endpoint).toBe('api/status?dashboard=true')
            expect(section.origin).toBe('status')
            expect(section.statusFeed).toBe(true)
        }
    })

    it('keeps log dashboard counters separate from paginated search and realtime views', () => {
        for (const path of ['/logs', '/logs/search', '/logs/realtime']) {
            const section = workspacePageDefinition(path)!.sections[0]
            const params = new URL(section.endpoint, 'https://synthetic.invalid/').searchParams
            const dashboard = path === '/logs'
            const realtime = path === '/logs/realtime'
            expect(section.origin).toBeUndefined()
            expect(params.get('hours')).toBe('24')
            expect(params.get('hql')).toBe(`Logs | take ${realtime ? 100 : 200}`)
            expect(params.get('stats')).toBe(dashboard ? '1' : null)
            expect(params.get('paginate')).toBe(dashboard ? null : '1')
            expect(params.has('stats') && params.has('paginate')).toBe(false)
            expect(params.has('realtime')).toBe(false)
            expect(params.get('severity')).toBe(realtime ? 'high,critical' : null)
            expect(section.cursorPath).toBe(dashboard ? undefined : 'next_cursor')
            expect(section.cursorParam).toBe(dashboard ? undefined : 'cursor')
        }
        expect(workspacePageDefinition('/logs/errors')!.sections[0].endpoint).toBe('logs/errors?limit=150')
    })

    it('opens account and workspace tasks in native screens', () => {
        const items = leaves(siteNavigation('account-id'))
        for (const tab of ['Profile', 'Mail', 'Notes', 'Images', 'Organizations', 'Automations']) {
            expect(items.some(item => item.tab === tab && !item.opensWebsite)).toBe(true)
        }
        expect(items.some(item => item.label === 'Utilities')).toBe(false)
        expect(items.find(item => item.path === '/watchlists')?.tab).toBe('Watchlists')
        expect(items.find(item => item.path === '/watchlists')?.opensWebsite).toBeUndefined()
    })

    it('opens native Support queue while Profile keeps personal tickets', () => {
        const item = leaves(siteNavigation('account-id')).find(row => row.path === '/support')
        expect(item?.tab).toBe('Tools')
        expect(nativeToolForPath('/support')).toBe('support-desk')
        expect(item?.opensWebsite).toBeUndefined()
    })

    it('marks pages without a native workflow as website links', () => {
        const items = leaves(siteNavigation('account-id'))
        expect(items.filter(item => item.opensWebsite).some(item => item.path === '/sandbox' || item.path === '/scanner')).toBe(false)
        expect(items.find(item => item.path === '/sandbox')?.opensWebsite).toBeUndefined()
        expect(items.find(item => item.path === '/scanner')?.opensWebsite).toBeUndefined()
        expect(items.find(item => item.path === '/sandbox')?.tab).toBe('Tools')
        expect(items.find(item => item.path === '/scanner')?.tab).toBe('Tools')
        expect(nativeToolForPath('/sandbox')).toBe('sandbox')
        expect(nativeToolForPath('/scanner')).toBe('security-scanner')
        expect(nativeToolForPath('/findings/actors')).toBe('actors')
        expect(items.find(item => item.path === '/ti/activity')?.tab).toBe('Tools')
        expect(items.find(item => item.path === '/ti/activity')?.opensWebsite).toBeUndefined()
        for (const item of items.filter(item => !item.tab && !workspacePageDefinition(item.path || ''))) {
            expect(item.opensWebsite).toBe(true)
        }
    })
    it('keeps native viewport routes inside the app', () => {
        const items = leaves(siteNavigation('account-id'))
        for (const path of ['/sandbox', '/scanner']) expect(items.find(item => item.path === path)?.tab).toBe('Tools')
    })
    it('opens the existing CDN blocklist API in the native traffic workflow', () => {
        const item = leaves(siteNavigation('account-id')).find(row => row.path === '/traffic/blocklist')
        expect(item?.tab).toBe('Tools')
        expect(item?.opensWebsite).toBeUndefined()
        expect(nativeToolForPath('/traffic/blocklist')).toBe('traffic-blocklist')
    })
    it('opens the authenticated TI collection history natively', () => {
        const item = leaves(siteNavigation('account-id')).find(row => row.path === '/ti/runs')
        expect(item?.tab).toBe('Tools')
        expect(item?.opensWebsite).toBeUndefined()
        expect(nativeToolForPath('/ti/runs')).toBe('ti-runs')
    })
    it('opens the authenticated TI source inventory natively', () => {
        const item = leaves(siteNavigation('account-id')).find(row => row.path === '/ti/sources')
        expect(item?.tab).toBe('Tools')
        expect(item?.opensWebsite).toBeUndefined()
        expect(nativeToolForPath('/ti/sources')).toBe('ti-sources')
    })
})

it('keeps delivery history separate from destination configuration and registers new menu jobs', () => {
    const items = leaves(siteNavigation('synthetic-user'))
    for (const [path, tool] of Object.entries({ '/findings/actions': 'delivery-history', '/findings/delivery': 'integrations', '/system/ai': 'ai-metrics', '/management/organizations': 'organization-directory' } as const)) {
        expect(nativeToolForPath(path)).toBe(tool)
        expect(items.some(item => item.path === path && item.tab === 'Tools' && !item.opensWebsite)).toBe(true)
    }
    expect(items.find(item => item.label === 'Delivery')?.path).toBe('/findings/actions')
    expect(items.find(item => item.label === 'Integrations')?.path).toBe('/findings/delivery')
    expect(items.find(item => item.label === 'Security Scanner')?.path).toBe('/scanner')
    expect(items.some(item => item.label === 'Vulnerabilities')).toBe(false)
})

it('registers Findings investigation, Rule Tuning, API reference and complete JSON as native jobs', () => {
    const items = leaves(siteNavigation('synthetic-user'))
    for (const [path, tool] of Object.entries({ '/findings': 'findings', '/rules/tuning': 'rule-tuning', '/api': 'api-reference', '/api/openapi': 'openapi-json' } as const)) {
        expect(nativeToolForPath(path)).toBe(tool)
        expect(items.some(item => item.path === path && item.tab === 'Tools' && !item.opensWebsite)).toBe(true)
    }
})

it('opens management Users in the native directory workflow', () => {
    const item = leaves(siteNavigation('synthetic-user')).find(row => row.path === '/management/users')
    expect(item?.tab).toBe('Tools')
    expect(item?.opensWebsite).toBeUndefined()
    expect(nativeToolForPath(item?.path)).toBe('user-management')
})

it('shares the native load-test workflow between its public and administration menu paths', () => {
    for (const access of [undefined, {}, { canViewInternalPages: true }]) {
        const groups = menuGroups(siteNavigation('synthetic-user', access))
        const tools = groups.flatMap(group => group.pages.map(page => nativeToolForPath(page.item.path))).filter(Boolean)
        expect(new Set(tools).size).toBe(tools.length)
        expect(tools).toContain('load-tests')
        if (access?.canViewInternalPages) expect(groups.find(group => group.title === 'Performance')?.pages.some(page => page.item.path === '/test')).toBe(true)
    }
    expect(nativeToolForPath('/load-testing')).toBe('load-tests')
    expect(parseFavorites('["/load-testing","/test"]')).toEqual(['/test'])
})

it('opens Thesis in its native shared document workflow', () => {
    const item = leaves(siteNavigation('synthetic-user')).find(row => row.path === '/thesis')
    expect(item?.tab).toBe('Tools')
    expect(item?.opensWebsite).toBeUndefined()
    expect(nativeToolForPath(item?.path)).toBe('thesis')
})

it('opens organization privacy in its native retention workflow', () => {
    const item = leaves(siteNavigation('synthetic-user')).find(row => row.path === '/organizations/privacy')
    expect(item?.tab).toBe('Tools')
    expect(item?.opensWebsite).toBeUndefined()
    expect(nativeToolForPath(item?.path)).toBe('organization-privacy')
})

it('opens Articles and Thoughts in their native editorial workflows', () => {
    const items = leaves(siteNavigation('synthetic-user'))
    for (const [path, tool] of Object.entries({ '/content/articles': 'articles', '/content/thoughts': 'thoughts' } as const)) {
        const item = items.find(row => row.path === path)
        expect(item?.tab).toBe('Tools')
        expect(item?.opensWebsite).toBeUndefined()
        expect(nativeToolForPath(item?.path)).toBe(tool)
    }
})

it('opens System and Containers in their native runtime workflows', () => {
    const items = leaves(siteNavigation('synthetic-user'))
    for (const [path, tool] of Object.entries({ '/system': 'system-overview', '/system/containers': 'system-containers' } as const)) {
        expect(nativeToolForPath(path)).toBe(tool)
        expect(items.find(item => item.path === path)?.tab).toBe('Tools')
    }
})

it('opens the registered monitoring case workflow while keeping both collection contracts explicit', () => {
    expect(nativeToolForPath('/cases')).toBe('monitoring-cases')
    expect(leaves(siteNavigation('synthetic-user')).find(item => item.path === '/cases')?.tab).toBe('Tools')
    expect(workspacePageDefinition('/cases')?.sections).toHaveLength(2)
})

it('fresh case and health handoffs remount even when the requested ID repeats', async () => {
    // Model the native screen remount boundary: local selection B must not survive a new request for A.
    let nonce = 0, mountedKey = '', selection = ''
    const handoff = (id: string) => {
        const key = JSON.stringify([id, ++nonce])
        if (key !== mountedKey) { mountedKey = key; selection = id }
    }
    expect(selection).toBe('')
    handoff('A'); expect(selection).toBe('A')
    selection = 'B'; expect(selection).toBe('B')
    handoff('A')
    expect(selection).toBe('A')
    expect(nonce).toBe(2)
    const app = await Bun.file(new URL('../App.tsx', import.meta.url)).text()
    expect(app).toContain('handoffId: ++navigationHandoff.current')
    expect(app).toContain('key={JSON.stringify([route.params?.automationId, route.params?.handoffId])}')
    expect(app).toContain('key={JSON.stringify([route.params.tool, route.params.caseId, route.params.handoffId])}')
    const health = app.slice(app.indexOf('function openHealthCheck'), app.indexOf('function openPage(item:'))
    expect(health.indexOf('sessionTransition.current')).toBeLessThan(health.indexOf('navigation.navigate'))
    expect(app).toContain('onOpenHealthCheck={openHealthCheck}')
    expect(app).toContain('automationId: undefined, handoffId: undefined')
})


it('both VM menu paths and the System fallback use the native VM workflow', async () => {
    for (const path of ['/vms', '/system/virtual-machines']) {
        expect(nativeToolForPath(path)).toBeUndefined()
        expect(leaves(siteNavigation('synthetic-user')).find(item => item.path === path)?.tab).toBe('VirtualMachines')
    }
    const app = await Bun.file(new URL('../App.tsx', import.meta.url)).text()
    expect(app).toContain('onOpenVms={openVms}')
    const open = app.slice(app.indexOf('function openVms()'), app.indexOf('async function openVmCheckout'))
    expect(open.indexOf('sessionTransition.current')).toBeLessThan(open.indexOf('navigation.navigate'))
    expect(app).toContain('onOpenCheckout={openVmCheckout}')
})

describe('swipeable menu groups', () => {
    it('prioritizes cases and logs after the everyday shortcuts', () => {
        const groups = menuGroups(siteNavigation('test'))
        expect(groups.slice(0, 3).map(group => group.pages.map(page => page.item.path))).toEqual([
            ['/ti', '/images', '/mail', '/vms'], ['/cases', '/findings', '/watchlists'], ['/logs', '/logs/realtime', '/logs/errors'],
        ])
        expect(nextGroup(0, groups.length, -50)).toBe(1)
        expect(nextGroup(0, groups.length, 50)).toBe(groups.length - 1)
        expect(nextGroup(groups.length - 1, groups.length, -50)).toBe(0)
    })

    it('keeps every available destination once, including custom links, with related short groups', () => {
        for (const access of [undefined, {}, { canManageOrganizations: true }]) {
            const source = [...siteNavigation('test', access), { label: 'Custom', path: '/custom' }]
            const groups = menuGroups(source)
            const paths = groups.flatMap(group => group.pages.map(page => page.item.path))
            const expected = menuPages(menuLayout(menuSections(source)).groups).map(page => page.item.path)
            expect(paths.sort()).toEqual([...expected, '/ti', '/images', '/mail', '/vms'].sort())
            expect(paths).not.toContain('/logs/search')
            expect(paths).not.toContain('/status')
            expect(menuLayout(menuSections(source)).status?.path).toBe('/status')
            expect(new Set(paths).size).toBe(paths.length)
            expect(groups.slice(1, -1).every(group => group.pages.length === 3 || ['Organization', 'Automation'].includes(group.title) && group.pages.length === 2)).toBe(true)
            expect(groups.at(-1)?.pages.length).toBeGreaterThan(0)
            if (access) expect(paths).not.toContain('/logs')
        }
    })

    it('keeps organization settings inside overview and activity under Events & Cases', () => {
        const pages = menuGroups(siteNavigation('test')).flatMap(group => group.pages)
        const paths = pages.map(page => page.item.path)
        expect(paths).not.toContain('/organizations/settings')
        expect(paths).not.toContain('/organizations/activity')
        expect(paths).toContain('/organizations/events')
        expect(pages.filter(page => matchesRoute(page, 'Organizations', { section: 'Settings' })).map(page => page.item.path)).toEqual(['/organizations'])
        expect(parseFavorites('["/organizations/settings","/organizations","/organizations/activity"]')).toEqual(['/organizations', '/organizations/events'])
    })

    it('identifies shared routes by the open tool, section or path', () => {
        const pages = menuGroups(siteNavigation('test')).flatMap(group => group.pages)
        for (const [name, params, expected] of [
            ['Tools', { tool: 'monitoring-cases' }, '/cases'],
            ['WorkspacePage', { path: '/logs/errors' }, '/logs/errors'],
            ['Organizations', { section: 'Team' }, '/organizations/team'],
            ['Automations', { section: 'cron' }, '/automation/cron'],
        ] as const) {
            expect(pages.filter(page => matchesRoute(page, name, params)).map(page => page.item.path)).toEqual([expected])
        }
    })
})

it('offers Projects and Studio once even with old server navigation', () => {
    const paths = ['/dashboard', '/projects', '/repositories', '/studio', '/organizations/activity', '/ti/profiles']
    const routes = siteNavigationFromSections('test', [{ label: 'Old menu', items: paths.map(href => ({ href, label: href })) }])
    const entries = leaves(routes).filter(item => paths.includes(item.path || ''))
    expect(entries.map(item => item.path)).toEqual(['/projects', '/studio'])
    expect(entries.some(item => item.opensWebsite)).toBe(false)
    expect(parseFavorites('["/ti/profiles","/findings/actors","/repositories"]')).toEqual(['/findings/actors', '/projects'])
})

it('excludes redundant server links and opens one native Thesis', () => {
    const items = leaves(siteNavigationFromSections('test', [{ label: 'Menu', items: [
        ...['/system/hosts', '/logs/search?q=test', '/load-testing', '/organizations/settings', '/test'].map(href => ({ label: href, href })),
        { label: 'Thesis', items: ['one', 'two'].map(label => ({ label, href: '/thesis?sheet=' + label })) },
    ] }]))
    expect(items.slice(-2).map(item => item.path)).toEqual(['/test', '/thesis'])
    expect(items.filter(item => item.label.startsWith('/'))).toHaveLength(1)
    expect(items.at(-1)?.tab).toBe('Tools')
})

it('keeps service filters local to the requested log search', () => {
    const service = 'api & worker/1'
    const filtered = workspacePageDefinition('/logs/search', service)!.sections[0]
    expect(new URL(filtered.endpoint, 'https://example.org').searchParams.get('service')).toBe(service)
    expect(workspacePageDefinition('/logs/search')!.sections[0].endpoint).not.toContain('service=')
})

it('keeps the operations shortcuts native on the local and synced menus',()=>{
    for (const key of ['timeline','deployments','infrastructure'] as const) {
        const path = '/'+key
        expect(nativeToolForPath(path)).toBe(key)
        for (const source of [siteNavigation('test'),siteNavigationFromSections('test',[{label:key,href:path}])]) {
            expect(leaves(source).find(item=>item.path===path)?.tab).toBe('Tools')
        }
    }
})
