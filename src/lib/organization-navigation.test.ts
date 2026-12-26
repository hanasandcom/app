import { describe, expect, it } from 'bun:test'
import { readFileSync } from 'node:fs'
import { URL } from 'node:url'
import { siteNavigation, type SiteNavigationItem } from '../data/site-navigation'
import { organizationSectionForPath } from './organization-navigation'

const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8')
const screen = readFileSync(new URL('../screens/OrganizationsScreen.tsx', import.meta.url), 'utf8')
const ui = readFileSync(new URL('../components/ui.tsx', import.meta.url), 'utf8')

describe('organization menu navigation', () => {
    it('maps canonical paths to Overview, Team and Settings without matching similar paths', () => {
        expect(organizationSectionForPath('/organizations')).toBe('Overview')
        expect(organizationSectionForPath('/organizations/team')).toBe('Team')
        expect(organizationSectionForPath('/organizations/settings')).toBe('Settings')
        expect(organizationSectionForPath()).toBe('Overview')
        for (const path of ['/organizations/team-other', '/organizations/settings/details', 'Team', 'Organization Settings']) {
            expect(organizationSectionForPath(path)).toBe('Overview')
        }
    })

    it('resolves the actual organization menu paths independently of labels', () => {
        const leaves = (items: SiteNavigationItem[]): SiteNavigationItem[] => items.flatMap(item => item.items ? leaves(item.items) : [item])
        const items = leaves(siteNavigation('synthetic-user')).filter(item => item.tab === 'Organizations')
        expect(items.map(item => [item.path, organizationSectionForPath(item.path)])).toEqual([
            ['/organizations', 'Overview'], ['/organizations/team', 'Team'],
        ])
        expect(app).toContain('navigation.navigate(\'Organizations\', { section: organizationSectionForPath(item.path) })')
        expect(app).toContain('initialSection={route.params?.section}')
    })

    it('wires focus changes so repeating the same Team request reselects Team', () => {
        // Menu -> Team -> manual Overview -> Menu -> Team keeps the same
        // route parameter. Focus must also trigger section synchronization.
        expect(screen).toContain('const focused = useIsFocused()')
        expect(screen).toContain('setTab(initialSection || \'Overview\')')
        expect(screen).toContain('if (focusedBefore.current) setRevision(value => value + 1)')
        expect(['/organizations/team', '/organizations/settings', '/organizations/team'].map(organizationSectionForPath)).toEqual(['Team', 'Settings', 'Team'])
    })

    it('changes the active tab without remounting or resetting the organization and drafts', () => {
        expect(app.split('\n').find(line => line.includes('<OrganizationsScreen'))).not.toMatch(/\bkey=/)
        expect(app).toContain('setWorkspaceOpen(false); navigation.navigate(\'Organizations\', { section: \'Overview\' })')
        const synchronization = screen.match(/useEffect\(\(\) => \{ if \(focused\)[^\n]+/)?.[0]
        expect(synchronization).not.toMatch(/setSelectedId|setDraft|setInviteEmails|setCreateName|onSelectOrganization/)
        expect(screen).toContain('const [selectedId, setSelectedId] = useState(selectedOrganizationId || \'\')')
        expect(screen).toContain('const [edits, setEdits] = useState<OrganizationSettings>({})')
    })

    it('puts selected Team and Settings content first while keeping the chooser in Overview or no organization', () => {
        expect(screen).toContain('title={selected && tab !== \'Overview\' ? tab : \'Organizations\'}')
        expect(screen).toContain('{creating && (!selected || tab === \'Overview\') && <GlassCard')
        expect(screen).toContain('accessibilityLabel=\'Organization settings\'')
        expect(screen).toContain('accessibilityLabel=\'Organization overview\'')
        expect(screen).not.toContain('title=\'Organization sections\'')
        expect(screen).toContain('mayManage && inviting')
        expect(screen).toContain('iconOnly icon={<Ellipsis')
        expect(screen).toContain('accessibilityLabel={creating ? \'Cancel organization creation\' : \'Create organization\'}')
    })

    it('resets only scroll position on focus or tab changes through the existing ScrollView', () => {
        expect(screen).toContain('const scrollViewRef = useRef<ScrollView>(null)')
        expect(screen).toContain('scrollViewRef={scrollViewRef}')
        expect(screen).toContain('scrollViewRef.current?.scrollTo({ y: 0, animated: false })')
        expect(screen).toContain('[focused, tab]')
        expect(ui).toContain('scrollViewRef?: Ref<ScrollView>')
        expect(ui).toContain('ref={scrollViewRef}')
        expect(ui).toContain('keyboardShouldPersistTaps=\'handled\'')
        expect(ui).toContain('contentContainerStyle={[styles.content, contentStyle]}')
        const scrollEffect = screen.split('\n').find(line => line.includes('scrollViewRef.current?.scrollTo'))
        expect(scrollEffect).not.toMatch(/setSelectedId|setDraft|setInviteEmails|setCreateName|onSelectOrganization/)
    })

    it('opens an organization after a directory or user-detail handoff saves its workspace selection', () => {
        expect(app).toContain('onSelectOrganization={id => void openOrganizationWorkspace(id)}')
        const open = app.slice(app.indexOf('async function openOrganizationWorkspace'), app.indexOf('function openWebsite'))
        expect(open).toContain('if (!await selectWorkspace(id)) {')
        expect(open).toContain('Alert.alert(\'Unable to open organization\'')
        expect(open).toContain('setOrganizationRevision(value => value + 1)')
        expect(open).toContain('navigation.navigate(\'Organizations\', { section: \'Overview\' })')
        expect(open.indexOf('await selectWorkspace(id)')).toBeLessThan(open.indexOf('navigation.navigate(\'Organizations\''))
    })

    it('opens the existing privacy and data deletion workflow from the selected organization', () => {
        expect(screen).toContain('label: \'Privacy and data deletion\', onPress: () => onOpenPrivacy(selected.id)')
        const open = app.slice(app.indexOf('async function openOrganizationPrivacy'), app.indexOf('function openWebsite'))
        expect(open).toContain('await selectWorkspace(id)')
        expect(open).toContain('navigation.navigate(\'Tools\', { tool: \'organization-privacy\'')
        expect(app).toContain('onOpenPrivacy={id => void openOrganizationPrivacy(id)}')
    })

})

describe('same-workspace organization refresh', () => {
    it('keeps team data through refreshes and clears it on a scope or authority change', () => {
        const reset = screen.slice(screen.indexOf('setMembers([])'), screen.indexOf('if (!selected || !focused'))
        expect(reset).toContain('setInvites([])')
        expect(reset).toContain('[selected?.id, selected?.role]')
        expect(reset).not.toContain('revision')
        expect(screen).toContain('key={scope}')
        expect(screen).toContain('if (accessLost(result.reason)) requests[index].clear()')
    })

    it('keeps overview on transient failure and ignores superseded responses', () => {
        expect(screen).toContain('if (accessLost(cause)) setOrganizations([])')
        expect(screen).toContain('if (controller.signal.aborted) return')
        expect(screen).toContain('if (!signal.aborted) setMembers(value)')
        expect(screen).toContain('if (!signal.aborted) setInvites(value)')
    })

    it('preserves local edits across refresh, including typing during a save', async () => {
        const { pendingOrganizationEdits } = await import('./organization-edits')
        const original = { name: 'One', slug: 'one', retentionDays: 365 }
        const edits = pendingOrganizationEdits({ name: 'Two', slug: 'one' }, original)
        expect(edits).toEqual({ name: 'Two' })
        const submitted = { ...original, slug: 'updated', ...edits }
        expect(submitted).toEqual({ name: 'Two', slug: 'updated', retentionDays: 365 })
        expect(pendingOrganizationEdits(edits, submitted)).toEqual({})
        expect(pendingOrganizationEdits({ ...edits, name: 'Three' }, submitted)).toEqual({ name: 'Three' })
        expect(screen).toContain('const draft = { ...savedSettings, ...edits }')
        expect(screen).toContain('pendingOrganizationEdits(current, draft)')
    })
})
