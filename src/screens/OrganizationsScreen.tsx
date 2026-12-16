import { useEffect, useMemo, useRef, useState } from 'react'
import { useIsFocused } from '@react-navigation/native'
import { Alert, Pressable, View, type ScrollView } from 'react-native'
import { Text } from '../components/LocalizedText'
import { Plus, X } from 'lucide-react-native'
import type { AppSettings, OrganizationSection } from '../types'
import {
    accountRequest, fetchOrganizations, fetchOrganizationMembers, fetchOrganizationInvites,
    fetchOrganizationSettings, organizationPath, type Organization, type OrganizationInvite,
    type OrganizationMember, type OrganizationSettings,
} from '../lib/profile-api'
import { organizationLifecycleActions, organizationLifecycleTarget } from '../lib/organization-lifecycle-actions'
import { DropdownMenu, GlassCard, InlineNotice, LabeledInput, PillButton, Screen, SectionTitle } from '../components/ui'
import { getThemePalette, spacing } from '../theme/tokens'

export type { Organization } from '../lib/profile-api'
const roles = ['admin', 'editor', 'reader'] as const

export function OrganizationsScreen({ settings, selectedOrganizationId, onSelectOrganization, onOpenPrivacy, initialSection }: {
    settings: AppSettings; selectedOrganizationId?: string; onSelectOrganization?: (id: string) => void; onOpenPrivacy?: (id: string) => void; initialSection?: OrganizationSection
}) {
    const theme = getThemePalette(settings.themeMode)
    const styles = useMemo(() => ({
        card: { gap: spacing.md }, row: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: spacing.sm },
        text: { color: theme.text, fontSize: 15, fontWeight: '700' as const },
        meta: { color: theme.textMuted, fontSize: 13, lineHeight: 19 },
        item: { gap: spacing.sm, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingTop: spacing.md },
    }), [theme])
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [selectedId, setSelectedId] = useState(selectedOrganizationId || '')
    const [tab, setTab] = useState<OrganizationSection>(initialSection || 'Overview')
    const scrollViewRef = useRef<ScrollView>(null)
    const focused = useIsFocused()
    const focusedBefore = useRef(false)
    useEffect(() => {
        if (!focused) return
        setTab(initialSection || 'Overview')
        if (focusedBefore.current) setRevision(value => value + 1)
        focusedBefore.current = true
    }, [focused, initialSection])
    useEffect(() => { if (focused) scrollViewRef.current?.scrollTo({ y: 0, animated: false }) }, [focused, tab])
    const [members, setMembers] = useState<OrganizationMember[]>([])
    const [invites, setInvites] = useState<OrganizationInvite[]>([])
    const [draft, setDraft] = useState<OrganizationSettings>({})
    const [savedSettings, setSavedSettings] = useState<OrganizationSettings | null>(null)
    const [loading, setLoading] = useState(false)
    const [pullRefreshing, setPullRefreshing] = useState(false)
    const [detailsLoading, setDetailsLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [detailErrors, setDetailErrors] = useState<string[]>([])
    const [notice, setNotice] = useState('')
    const [revision, setRevision] = useState(0)
    const [createName, setCreateName] = useState('')
    const [creating, setCreating] = useState(false)
    const [inviteEmails, setInviteEmails] = useState('')
    const [inviteRole, setInviteRole] = useState('reader')
    const selected = organizations.find(item => item.id === selectedId)
    const impersonating = Boolean(settings.impersonationToken || settings.impersonatingUserId)
    const mayManage = !!selected && !impersonating && ['owner', 'admin'].includes(selected.role?.toLowerCase() || '')

    useEffect(() => { setSelectedId(selectedOrganizationId || '') }, [selectedOrganizationId])
    useEffect(() => {
        let active = true
        setLoading(true); setError('')
        void fetchOrganizations(settings).then(value => {
            if (!active) return
            setOrganizations(value)
            setSelectedId(current => value.some(item => item.id === current) ? current : '')
        }).catch(cause => { if (active) { setError(errorMessage(cause)); setOrganizations([]) } })
            .finally(() => { if (active) { setLoading(false); setPullRefreshing(false) } })
        return () => { active = false }
    }, [settings.apiBaseUrl, settings.authToken, settings.userId, settings.impersonationToken, revision])
    useEffect(() => {
        if (!focused) return
        const timer = setInterval(() => {
            void (async () => {
                try {
                    const value = await fetchOrganizations(settings)
                    setOrganizations(value)
                    setSelectedId(current => value.some(item => item.id === current) ? current : '')
                    const current = value.find(item => item.id === selectedId)
                    if (!current) return
                    const [nextSettings, nextMembers, nextInvites] = await Promise.allSettled([
                        fetchOrganizationSettings(settings, current.id),
                        fetchOrganizationMembers(settings, current.id),
                        mayManage ? fetchOrganizationInvites(settings, current.id) : Promise.resolve(null),
                    ])
                    if (nextSettings.status === 'fulfilled') setSavedSettings(nextSettings.value)
                    if (nextMembers.status === 'fulfilled') setMembers(nextMembers.value)
                    if (nextInvites.status === 'fulfilled' && nextInvites.value) setInvites(nextInvites.value)
                } catch { /* Keep the current organization data visible if a background refresh fails. */ }
            })()
        }, 30_000)
        return () => clearInterval(timer)
    }, [focused, selectedId, mayManage, settings.apiBaseUrl, settings.authToken, settings.userId, settings.impersonationToken])
    useEffect(() => {
        let active = true
        setMembers([]); setInvites([]); setSavedSettings(null); setDraft({}); setDetailErrors([])
        if (!selected) { setDetailsLoading(false); return }
        const id = selected.id
        setDetailsLoading(true)
        const requests = [
            { label: 'Settings', run: async () => { const value = await fetchOrganizationSettings(settings, id); if (active) { setSavedSettings(value); setDraft(value) } } },
            { label: 'Members', run: async () => { const value = await fetchOrganizationMembers(settings, id); if (active) setMembers(value) } },
            ...(mayManage ? [{ label: 'Invites', run: async () => { const value = await fetchOrganizationInvites(settings, id); if (active) setInvites(value) } }] : []),
        ]
        void Promise.allSettled(requests.map(item => item.run())).then(results => {
            if (!active) return
            setDetailErrors(results.flatMap((result, index) => result.status === 'rejected' ? [`${requests[index].label}: ${errorMessage(result.reason)}`] : []))
            setDetailsLoading(false)
        })
        return () => { active = false }
    }, [selected?.id, selected?.role, settings.apiBaseUrl, settings.authToken, settings.userId, settings.impersonationToken, revision])

    function choose(id: string) {
        setSelectedId(id); setNotice(''); setError(''); setInviteEmails(''); onSelectOrganization?.(id)
    }
    async function act(work: () => Promise<unknown>, success: string) {
        if (busy) return
        setBusy(true); setError(''); setNotice('')
        try { await work(); setNotice(success); setRevision(value => value + 1) }
        catch (cause) { setError(errorMessage(cause)) } finally { setBusy(false) }
    }
    function mutation(suffix: string, method: string, body?: object) {
        if (impersonating) return Promise.reject(new Error('Return to your own account before changing organization settings.'))
        if (!selected || !mayManage) return Promise.reject(new Error('An owner or admin role is required.'))
        return accountRequest(settings, organizationPath(selected.id, suffix), { method, ...(body ? { body: JSON.stringify(body) } : {}) }, settings.apiBaseUrl)
    }
    function confirm(title: string, body: string, work: () => Promise<unknown>, success: string) {
        Alert.alert(title, body, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: 'destructive', onPress: () => void act(work, success) }])
    }
    async function saveSettings() {
        const retentionDays = Number(draft.retentionDays)
        if (!draft.name?.trim()) throw new Error('Organization name is required.')
        if (draft.slug && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(draft.slug)) throw new Error('Use lowercase letters, numbers and hyphens for the slug.')
        if (!Number.isFinite(retentionDays) || retentionDays < 30 || retentionDays > 2555) throw new Error('Retention days must be between 30 and 2555.')
        await mutation('settings', 'PUT', { ...draft, name: draft.name.trim(), slug: draft.slug?.trim() || '', retentionDays })
    }

    return <Screen title={selected && tab !== 'Overview' ? tab : 'Organizations'} scrollViewRef={scrollViewRef}
        refreshing={pullRefreshing} onRefresh={() => { setPullRefreshing(true); setRevision(value => value + 1) }}
        right={(!selected || tab === 'Overview') ? <Pressable accessibilityRole='button' accessibilityLabel={creating ? 'Cancel organization creation' : 'Create organization'}
            disabled={busy || impersonating} onPress={() => setCreating(value => !value)}
            style={({ pressed }) => ({ width: 38, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface, opacity: pressed ? 0.82 : 1 })}>
            {creating ? <X color={theme.text} size={19} /> : <Plus color={theme.text} size={20} />}
        </Pressable> : null}>
        {selected && <DropdownMenu label={tab} title='Organization sections' disabled={busy} items={(['Overview', 'Team', 'Settings'] as const).map(item => ({ label: item, selected: tab === item, onPress: () => setTab(item) }))} />}
        {impersonating && <InlineNotice tone='info' message='Organization changes are disabled while impersonating. Return to your own account first.' />}
        <InlineNotice message={error} /><InlineNotice message={notice} tone='success' />
        {creating && (!selected || tab === 'Overview') && <GlassCard style={styles.card}>
            {creating && <>
                <LabeledInput label='Organization name' value={createName} onChangeText={setCreateName} />
                <PillButton label='Create organization' tone='accent' disabled={busy || impersonating || !createName.trim()} onPress={() => void act(async () => {
                    const payload = await accountRequest<{ organization?: Organization }>(settings, 'organizations', { method: 'POST', body: JSON.stringify({ name: createName.trim() }) })
                    if (!payload.organization?.id) throw new Error('Organization created, but no organization ID was returned. Refresh to view it.')
                    setCreating(false); setCreateName(''); choose(payload.organization.id)
                }, 'Organization created.')} />
            </>}
        </GlassCard>}
        {!loading && !error && !selected && !organizations.length && <Text style={styles.meta}>You do not belong to an organization yet.</Text>}
        {selected && <>
            {detailsLoading && <Text style={styles.meta}>Loading organization…</Text>}
            {detailErrors.map(item => <InlineNotice key={item} message={item} />)}
            {tab === 'Overview' && <GlassCard style={styles.card}>
                <SectionTitle eyebrow={selected.role || 'Membership'} title={selected.name} body={selected.slug ? `@${selected.slug}` : undefined} />
                <Text selectable style={styles.meta}>{selected.id}</Text>
                <Text style={styles.meta}>Status: {selected.lifecycleStatus || selected.status || 'Active'}</Text>
                {selected.activeMemberCount !== undefined && <Text style={styles.meta}>{selected.activeMemberCount} active members</Text>}
                {selected.pendingInviteCount !== undefined && <Text style={styles.meta}>{selected.pendingInviteCount} pending invites</Text>}
                {selected.sharedWatchlistCount !== undefined && <Text style={styles.meta}>{selected.sharedWatchlistCount} shared watchlists</Text>}
                <DropdownMenu label='Organization actions' title={`${selected.name} actions`} disabled={busy || detailsLoading} items={[
                    { label: 'Organization settings', onPress: () => setTab('Settings') },
                    { label: 'Manage team', onPress: () => setTab('Team') },
                    ...(onOpenPrivacy ? [{ label: 'Privacy and data deletion', onPress: () => onOpenPrivacy(selected.id) }] : []),
                    ...(mayManage ? organizationLifecycleActions(savedSettings?.lifecycleStatus || selected.lifecycleStatus || selected.status).map(action => ({
                        label: action === 'reactivate' ? 'Reactivate organization' : action === 'delete' ? 'Delete organization' : 'Archive organization',
                        destructive: action !== 'reactivate',
                        onPress: () => {
                            const lifecycleStatus = organizationLifecycleTarget(action)
                            const title = action === 'reactivate' ? 'Reactivate organization?' : action === 'delete' ? 'Delete organization?' : 'Archive organization?'
                            const body = action === 'reactivate'
                                ? `Reactivate ${selected.name}? Organization services will resume.`
                                : action === 'delete'
                                    ? `Delete ${selected.name}? Members will lose access and services tied to this organization will stop.`
                                    : `Archive ${selected.name}? Organization activity will pause. You can reactivate it later.`
                            const success = action === 'reactivate' ? 'Organization reactivated.' : action === 'delete' ? 'Organization deleted.' : 'Organization archived.'
                            confirm(title, body, async () => {
                                const receipt = await mutation('settings', 'PUT', { lifecycleStatus }) as { organization?: { id?: unknown; lifecycleStatus?: unknown } }
                                if (receipt.organization?.id !== selected.id || receipt.organization.lifecycleStatus !== lifecycleStatus) throw new Error('The organization lifecycle change could not be verified. Refresh before trying again.')
                                return receipt
                            }, success)
                        },
                    })) : []),
                ]} />
            </GlassCard>}
            {tab === 'Team' && <>
                <GlassCard style={styles.card}>
                    <SectionTitle eyebrow='Team' title='Members' />
                    {!detailsLoading && !detailErrors.some(item => item.startsWith('Members:')) && !members.length && <Text style={styles.meta}>No members found.</Text>}
                    {members.map(member => <View key={member.userId} style={styles.item}>
                        <Text style={styles.text}>{member.name || member.email || member.userId}{member.userId === settings.userId ? ' · You' : ''}</Text>
                        {!!member.email && <Text selectable style={styles.meta}>{member.email}</Text>}
                        <Text style={styles.meta}>{member.role} · {member.status}{member.joinedAt ? ` · Joined ${formatDate(member.joinedAt)}` : ''}</Text>
                        {mayManage && <DropdownMenu label='Member actions' title={`${member.name || member.email || member.userId}`} disabled={busy} items={[
                            ...roles.filter(role => (selected.role?.toLowerCase() === 'owner' && (member.role !== 'owner' || selected.ownerCount !== 1)) || (selected.role?.toLowerCase() === 'admin' && ['editor', 'reader'].includes(member.role) && ['editor', 'reader'].includes(role))).map(role => ({ label: `Change role to ${role}`, selected: role === member.role, disabled: role === member.role, onPress: () => void act(async () => {
                                await mutation(`members/${encodeURIComponent(member.userId)}/role`, 'PATCH', { role, reason: 'Role updated from mobile organization workspace.', requestId: requestId() })
                            }, 'Member role updated.') })),
                            ...((selected.role?.toLowerCase() === 'owner' && (member.role !== 'owner' || selected.ownerCount !== 1) || (selected.role?.toLowerCase() === 'admin' && ['editor', 'reader', 'member', 'viewer'].includes(member.role))) ? [{ label: 'Remove member', destructive: true, onPress: () => confirm('Remove member?', `Remove ${member.name || member.email || member.userId} from ${selected.name}?`, () => mutation(`members/${encodeURIComponent(member.userId)}`, 'DELETE', { reason: 'Member removed from mobile organization workspace.', requestId: requestId() }), 'Member removed.') }] : []),
                        ]} />}
                    </View>)}
                </GlassCard>
                {mayManage && <GlassCard style={styles.card}>
                    <SectionTitle eyebrow='Team' title='Invitations' />
                    <LabeledInput label='Email addresses' value={inviteEmails} onChangeText={setInviteEmails} placeholder='name@example.com' keyboardType='email-address' autoCapitalize='none' autoCorrect={false} multiline />
                    <DropdownMenu label={`Invite role · ${inviteRole}`} title='Choose invitation role' items={roles.map(role => ({ label: role, selected: inviteRole === role, onPress: () => setInviteRole(role) }))} />
                    <PillButton label='Send invitations' disabled={busy || !inviteEmails.trim()} onPress={() => void act(async () => {
                        const emails = [...new Set(inviteEmails.split(/[,\n]/).map(value => value.trim().toLowerCase()).filter(Boolean))]
                        if (!emails.length || emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new Error('Enter valid email addresses, separated by commas or new lines.')
                        await mutation('invites', 'POST', { emails, role: inviteRole, requestId: requestId() }); setInviteEmails('')
                    }, 'Invitations sent.')} />
                    {!detailsLoading && !detailErrors.some(item => item.startsWith('Invites:')) && !invites.length && <Text style={styles.meta}>No invitations.</Text>}
                    {invites.map(invite => <View key={invite.id} style={styles.item}>
                        <Text style={styles.text}>{invite.email}</Text><Text style={styles.meta}>{invite.role} · {invite.status}{invite.expiresAt ? ` · Expires ${formatDate(invite.expiresAt)}` : ''}</Text>
                        {invite.status !== 'accepted' && <DropdownMenu label='Invitation actions' title={invite.email} disabled={busy || invite.status === 'revoked'} items={[
                            { label: 'Resend invitation', disabled: invite.status === 'revoked', onPress: () => void act(() => mutation(`invites/${encodeURIComponent(invite.id)}/actions`, 'POST', { action: 'resend', reason: 'Invite reissued from mobile workspace.', requestId: requestId() }), 'Invitation resent.') },
                            { label: 'Revoke invitation', destructive: true, disabled: invite.status === 'revoked', onPress: () => confirm('Revoke invitation?', `Revoke the invitation for ${invite.email}?`, () => mutation(`invites/${encodeURIComponent(invite.id)}/actions`, 'POST', { action: 'revoke', reason: 'Access no longer required.', requestId: requestId() }), 'Invitation revoked.') },
                        ]} />}
                    </View>)}
                </GlassCard>}
            </>}
            {tab === 'Settings' && savedSettings && <GlassCard style={styles.card}>
                <SectionTitle eyebrow='Workspace' title='Organization settings' />
                {mayManage ? <>
                    <LabeledInput label='Name' value={draft.name || ''} onChangeText={name => setDraft(value => ({ ...value, name }))} />
                    <LabeledInput label='Slug' value={draft.slug || ''} onChangeText={slug => setDraft(value => ({ ...value, slug }))} autoCapitalize='none' autoCorrect={false} />
                    <LabeledInput label='Retention days (30–2555)' value={String(draft.retentionDays ?? 365)} onChangeText={retentionDays => setDraft(value => ({ ...value, retentionDays: Number(retentionDays) }))} keyboardType='number-pad' />
                    <Text style={styles.meta}>Webhook policy: {draft.defaultWebhookPolicy || 'active_destinations'}</Text>
                    <Text style={styles.meta}>Alert visibility: {draft.alertVisibilityPolicy || 'members'}</Text>
                    <Text style={styles.meta}>Lifecycle: {draft.lifecycleStatus || 'active'}</Text>
                    <PillButton label='Save settings' tone='accent' disabled={busy || detailsLoading || JSON.stringify(draft) === JSON.stringify(savedSettings)} onPress={() => void act(saveSettings, 'Organization settings updated.')} />
                    <View style={styles.item}>
                        <Text style={styles.text}>Organization lifecycle</Text>
                        <Text style={styles.meta}>Archiving pauses organization activity. An owner or admin can reactivate it later. Deleting marks the organization deleted and stops its services.</Text>
                    </View>
                </> : <>
                    <Text style={styles.meta}>Name: {savedSettings.name || selected.name}</Text><Text style={styles.meta}>Slug: {savedSettings.slug || 'None'}</Text>
                    <Text style={styles.meta}>Retention: {savedSettings.retentionDays ?? 365} days</Text>
                    <Text style={styles.meta}>An owner or admin can change organization settings.</Text>
                </>}
            </GlassCard>}
        </>}
    </Screen>
}
function requestId() { return `org-mobile-${Date.now()}-${Math.random().toString(36).slice(2)}` }
function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'Unable to complete this request.' }
function formatDate(value: string) { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? 'Unknown' : parsed.toLocaleDateString() }
