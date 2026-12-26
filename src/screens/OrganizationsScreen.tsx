import { pendingOrganizationEdits } from '../lib/organization-edits'
import { Metric } from '../components/CompactControls'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useIsFocused } from '@react-navigation/native'
import { Alert, AppState, Pressable, View, type ScrollView } from 'react-native'
import { Text } from '../components/LocalizedText'
import { CalendarDays, Bell, Mail, Users, ChevronLeft, Ellipsis, Plus, Settings, UserPlus, X } from 'lucide-react-native'
import type { AppSettings, OrganizationSection } from '../types'
import {
    AccountRequestError, accountRequest, fetchOrganizations, fetchOrganizationMembers, fetchOrganizationInvites,
    fetchOrganizationSettings, organizationPath, type Organization, type OrganizationInvite,
    type OrganizationMember, type OrganizationSettings,
} from '../lib/profile-api'
import { organizationLifecycleActions, organizationLifecycleTarget } from '../lib/organization-lifecycle-actions'
import { DropdownMenu, GlassCard, InlineNotice, LabeledInput, PillButton, Screen } from '../components/ui'
import { getThemePalette, spacing } from '../theme/tokens'

export type { Organization } from '../lib/profile-api'
const roles = ['admin', 'editor', 'reader'] as const

type OrganizationProps = {
    settings: AppSettings; selectedOrganizationId?: string; onSelectOrganization?: (id: string) => void; onOpenPrivacy?: (id: string) => void; initialSection?: OrganizationSection
}

export function OrganizationsScreen(props: OrganizationProps) {
    const { settings, selectedOrganizationId } = props
    const scope = JSON.stringify([settings.apiBaseUrl, settings.userId, settings.authToken, settings.impersonationToken, settings.impersonatingUserId, settings.selectedOrganizationId, selectedOrganizationId])
    return <OrganizationWorkspace key={scope} {...props} />
}

function accessLost(cause: unknown) {
    return cause instanceof AccountRequestError && [401, 403, 404].includes(cause.status)
}

function OrganizationWorkspace({ settings, selectedOrganizationId, onSelectOrganization, onOpenPrivacy, initialSection }: OrganizationProps) {
    const theme = getThemePalette(settings.themeMode)
    const styles = useMemo(() => ({
        card: { gap: spacing.md }, row: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: spacing.sm },
        text: { color: theme.text, fontSize: 15, fontWeight: '700' as const },
        meta: { color: theme.textMuted, fontSize: 13, lineHeight: 19 },
        person: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8, paddingVertical: 11 },
        separator: { borderTopWidth: 1, borderColor: theme.surfaceBorderSoft },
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
    const [edits, setEdits] = useState<OrganizationSettings>({})
    const [savedSettings, setSavedSettings] = useState<OrganizationSettings | null>(null)
    const draft = { ...savedSettings, ...edits }
    function changeSettings(change: OrganizationSettings) {
        setEdits(current => busy ? { ...current, ...change } : pendingOrganizationEdits({ ...current, ...change }, savedSettings))
    }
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
    const [inviting, setInviting] = useState(false)
    const [inviteEmails, setInviteEmails] = useState('')
    const [inviteRole, setInviteRole] = useState('reader')
    const selected = organizations.find(item => item.id === selectedId)
    const impersonating = Boolean(settings.impersonationToken || settings.impersonatingUserId)
    const mayManage = !!selected && !impersonating && ['owner', 'admin'].includes(selected.role?.toLowerCase() || '')

    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    useEffect(() => {
        const listener = AppState.addEventListener('change', state => setForeground(state === 'active'))
        return () => listener.remove()
    }, [])
    useEffect(() => {
        if (!focused || !foreground || busy || loading || detailsLoading) return
        const timer = setTimeout(() => setRevision(value => value + 1), 30_000)
        return () => clearTimeout(timer)
    }, [focused, foreground, busy, loading, detailsLoading, revision])

    useEffect(() => {
        if (!focused || !foreground) return
        const controller = new AbortController()
        setLoading(true); setError('')
        void fetchOrganizations(settings, controller.signal).then(value => {
            if (controller.signal.aborted) return
            setOrganizations(value)
        }).catch(cause => {
            if (controller.signal.aborted) return
            if (accessLost(cause)) setOrganizations([])
            setError(errorMessage(cause))
        }).finally(() => {
            if (!controller.signal.aborted) { setLoading(false); setPullRefreshing(false) }
        })
        return () => controller.abort()
    }, [focused, foreground, revision])

    // Only a different selection or authority invalidates the current workspace.
    useEffect(() => {
        setMembers([]); setInvites([]); setSavedSettings(null); setEdits({}); setDetailErrors([])
        setInviteEmails(''); setInviting(false)
    }, [selected?.id, selected?.role])

    useEffect(() => {
        if (!selected || !focused || !foreground) { setDetailsLoading(false); return }
        const controller = new AbortController()
        const { signal } = controller
        const id = selected.id
        setDetailsLoading(true)
        const requests = [
            { label: 'Settings', clear: () => { setSavedSettings(null); setEdits({}) },
                run: async () => { const value = await fetchOrganizationSettings(settings, id, signal); if (!signal.aborted) setSavedSettings(value) } },
            { label: 'Members', clear: () => setMembers([]),
                run: async () => { const value = await fetchOrganizationMembers(settings, id, signal); if (!signal.aborted) setMembers(value) } },
            ...(mayManage ? [{ label: 'Invites', clear: () => setInvites([]),
                run: async () => { const value = await fetchOrganizationInvites(settings, id, signal); if (!signal.aborted) setInvites(value) } }] : []),
        ]
        void Promise.allSettled(requests.map(item => item.run())).then(results => {
            if (signal.aborted) return
            setDetailErrors(results.flatMap((result, index) => {
                if (result.status === 'fulfilled') return []
                if (accessLost(result.reason)) requests[index].clear()
                return [requests[index].label + ': ' + errorMessage(result.reason)]
            }))
            setDetailsLoading(false)
        })
        return () => controller.abort()
    }, [selected?.id, selected?.role, focused, foreground, revision])

    function choose(id: string) {
        setSelectedId(id); setNotice(''); setError(''); setInviteEmails(''); setInviting(false); onSelectOrganization?.(id)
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
        const submitted = { ...draft, name: draft.name.trim(), slug: draft.slug?.trim() || '', retentionDays }
        await mutation('settings', 'PUT', submitted)
        setSavedSettings(submitted)
        setEdits(current => pendingOrganizationEdits(current, draft))
    }

    const iconStyle = { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' } as const
    return <Screen title={selected && tab !== 'Overview' ? tab : 'Organizations'} scrollViewRef={scrollViewRef}
        refreshing={pullRefreshing} onRefresh={() => { setPullRefreshing(true); setRevision(value => value + 1) }}
        right={(!selected || tab === 'Overview') ? <View style={{ flexDirection: 'row', gap: 8 }}>
            {selected && !creating && <Pressable accessibilityRole='button' accessibilityLabel='Organization settings' disabled={busy} style={iconStyle} onPress={() => setTab('Settings')}>
                <Settings size={20} color={theme.text} />
            </Pressable>}
            <Pressable accessibilityRole='button' accessibilityLabel={creating ? 'Cancel organization creation' : 'Create organization'}
                disabled={busy || impersonating} onPress={() => setCreating(value => !value)}
                style={iconStyle}>
                {creating ? <X color={theme.text} size={19} /> : <Plus color={theme.text} size={20} />}
            </Pressable>
        </View> : tab === 'Team' && mayManage ? <Pressable accessibilityRole='button' accessibilityLabel={inviting ? 'Close invitation form' : 'Invite members'}
            disabled={busy} style={iconStyle} onPress={() => { setInviting(value => !value); scrollViewRef.current?.scrollTo({ y: 0 }) }}>
            {inviting ? <X size={19} color={theme.text} /> : <UserPlus size={19} color={theme.text} />}
        </Pressable> : null}
        left={selected && tab !== 'Overview' ? <Pressable accessibilityLabel='Organization overview' accessibilityRole='button' disabled={busy}
            style={{ paddingVertical: 6 }} hitSlop={8} onPress={() => setTab('Overview')}><ChevronLeft size={23} color={theme.text} /></Pressable> : undefined}>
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
        {!creating && tab === 'Overview' && organizations.filter(org => org.id !== selectedId).map(org =>
            <Pressable key={org.id} accessibilityRole='button' disabled={busy || (!!org.lifecycleStatus && org.lifecycleStatus !== 'active')}
                onPress={() => choose(org.id)}>
                <GlassCard style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Text style={[styles.text, { flex: 1 }]}>{org.name}</Text>
                    <Text style={styles.meta}>{org.lifecycleStatus && org.lifecycleStatus !== 'active' ? org.lifecycleStatus : org.role}</Text>
                </GlassCard>
            </Pressable>)}
        {!loading && !error && !selected && !organizations.length && <Text style={styles.meta}>You do not belong to an organization yet.</Text>}
        {selected && <>
            {detailsLoading && !savedSettings && !members.length && !invites.length && <Text style={styles.meta}>Loading organization…</Text>}
            {detailErrors.map(item => <InlineNotice key={item} message={item} />)}
            {tab === 'Overview' && <GlassCard style={styles.card}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <View style={{ flex: 1, gap: 4 }}>
                        <Text style={[styles.text, { fontSize: 18 }]}>{selected.name}</Text>
                        <Text style={styles.meta}>{[selected.role, selected.lifecycleStatus || selected.status].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <DropdownMenu iconOnly icon={<Ellipsis size={20} color={theme.text} />} label='Organization actions' title={`${selected.name} actions`} disabled={busy || detailsLoading} items={[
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
                </View>
                <View style={[styles.row, { justifyContent: 'space-between' }]}>
                    {selected.activeMemberCount !== undefined && <Metric icon={Users} label='Members' value={selected.activeMemberCount} />}
                    {selected.pendingInviteCount !== undefined && <Metric icon={Mail} label='Pending invitations' value={selected.pendingInviteCount} />}
                    {selected.sharedWatchlistCount !== undefined && <Metric icon={Bell} label='Shared watchlists' value={selected.sharedWatchlistCount} />}
                </View>
            </GlassCard>}
            {tab === 'Team' && <>
                {mayManage && inviting && <GlassCard style={styles.card}>
                    <LabeledInput label='Email addresses' value={inviteEmails} onChangeText={setInviteEmails} placeholder='name@example.com' keyboardType='email-address' autoCapitalize='none' autoCorrect={false} multiline />
                    <DropdownMenu label={`Invite role · ${inviteRole}`} title='Choose invitation role' items={roles.map(role => ({ label: role, selected: inviteRole === role, onPress: () => setInviteRole(role) }))} />
                    <PillButton label='Send invitations' disabled={busy || !inviteEmails.trim()} onPress={() => void act(async () => {
                        const emails = [...new Set(inviteEmails.split(/[,\n]/).map(value => value.trim().toLowerCase()).filter(Boolean))]
                        if (!emails.length || emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new Error('Enter valid email addresses, separated by commas or new lines.')
                        await mutation('invites', 'POST', { emails, role: inviteRole, requestId: requestId() }); setInviteEmails(''); setInviting(false)
                    }, 'Invitations sent.')} />
                </GlassCard>}
                <GlassCard style={{ paddingVertical: 4, gap: 0 }}>
                    {!detailsLoading && !detailErrors.some(item => item.startsWith('Members:')) && !members.length && <Text style={styles.meta}>No members found.</Text>}
                    {members.map((member, index) => <View key={member.userId} style={[styles.person, index > 0 && styles.separator]}>
                        <View style={{ flex: 1, gap: 3 }}>
                            <Text style={styles.text}>{member.name || member.email || member.userId}{member.userId === settings.userId ? ' · You' : ''}</Text>
                            {!!member.email && !!member.name && <Text selectable style={styles.meta}>{member.email}</Text>}
                            <View style={[styles.row, { alignItems: 'center' }]}>
                                <View accessible accessibilityLabel={member.status} style={{ padding: 2, borderWidth: 1, borderRadius: 8, borderColor: theme.surfaceBorder }}>
                                    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: member.status === 'active' ? theme.success : member.status === 'suspended' ? theme.danger : theme.textMuted }} />
                                </View>
                                <Text style={styles.meta}>{member.role === 'content' ? 'Content editor' : member.role === 'admin' ? 'Administrator' : member.role.charAt(0).toUpperCase() + member.role.slice(1)}</Text>
                                {!!member.joinedAt && <Metric icon={CalendarDays} label='Joined' value={formatDate(member.joinedAt)} />}
                            </View>
                        </View>
                        {mayManage && !(member.role === 'owner' && selected.ownerCount === 1) && (selected.role?.toLowerCase() === 'owner' || ['editor', 'reader', 'member', 'viewer'].includes(member.role)) &&
                            <DropdownMenu iconOnly icon={<Ellipsis size={20} color={theme.textMuted} />} label='Member actions' title={`Actions for ${member.name || member.email || member.userId}`} disabled={busy} items={[
                                ...roles.filter(role => (selected.role?.toLowerCase() === 'owner' && (member.role !== 'owner' || selected.ownerCount !== 1)) || (selected.role?.toLowerCase() === 'admin' && ['editor', 'reader'].includes(member.role) && ['editor', 'reader'].includes(role))).map(role => ({ label: `Change role to ${role}`, selected: role === member.role, disabled: role === member.role, onPress: () => void act(async () => {
                                    await mutation(`members/${encodeURIComponent(member.userId)}/role`, 'PATCH', { role, reason: 'Role updated from mobile organization workspace.', requestId: requestId() })
                                }, 'Member role updated.') })),
                                ...((selected.role?.toLowerCase() === 'owner' && (member.role !== 'owner' || selected.ownerCount !== 1) || (selected.role?.toLowerCase() === 'admin' && ['editor', 'reader', 'member', 'viewer'].includes(member.role))) ? [{ label: 'Remove member', destructive: true, onPress: () => confirm('Remove member?', `Remove ${member.name || member.email || member.userId} from ${selected.name}?`, () => mutation(`members/${encodeURIComponent(member.userId)}`, 'DELETE', { reason: 'Member removed from mobile organization workspace.', requestId: requestId() }), 'Member removed.') }] : []),
                            ]} />}
                    </View>)}
                </GlassCard>
                {mayManage && !!invites.length && <GlassCard style={styles.card}>
                    <Text style={styles.text}>Invitations</Text>
                    {invites.map((invite, index) => <View key={invite.id} style={[styles.person, index > 0 && styles.separator]}>
                        <View style={{ flex: 1, gap: 3 }}>
                            <Text style={styles.text}>{invite.email}</Text><Text style={styles.meta}>{invite.role} · {invite.status}{invite.expiresAt ? ` · Expires ${formatDate(invite.expiresAt)}` : ''}</Text>
                        </View>
                        {invite.status !== 'accepted' && <DropdownMenu iconOnly icon={<Ellipsis size={20} color={theme.textMuted} />} label='Invitation actions' title={invite.email} disabled={busy || invite.status === 'revoked'} items={[
                            { label: 'Resend invitation', disabled: invite.status === 'revoked', onPress: () => void act(() => mutation(`invites/${encodeURIComponent(invite.id)}/actions`, 'POST', { action: 'resend', reason: 'Invite reissued from mobile workspace.', requestId: requestId() }), 'Invitation resent.') },
                            { label: 'Revoke invitation', destructive: true, disabled: invite.status === 'revoked', onPress: () => confirm('Revoke invitation?', `Revoke the invitation for ${invite.email}?`, () => mutation(`invites/${encodeURIComponent(invite.id)}/actions`, 'POST', { action: 'revoke', reason: 'Access no longer required.', requestId: requestId() }), 'Invitation revoked.') },
                        ]} />}
                    </View>)}
                </GlassCard>}
            </>}
            {tab === 'Settings' && savedSettings && <GlassCard style={styles.card}>

                {mayManage ? <>
                    <LabeledInput label='Name' value={draft.name || ''} onChangeText={name => changeSettings({ name })} />
                    <LabeledInput label='Slug' value={draft.slug || ''} onChangeText={slug => changeSettings({ slug })} autoCapitalize='none' autoCorrect={false} />
                    <LabeledInput label='Retention days (30–2555)' value={String(draft.retentionDays ?? 365)} onChangeText={retentionDays => changeSettings({ retentionDays: Number(retentionDays) })} keyboardType='number-pad' />
                    <PillButton label='Save settings' tone='accent' disabled={busy || detailsLoading || JSON.stringify(draft) === JSON.stringify(savedSettings)} onPress={() => void act(saveSettings, 'Organization settings updated.')} />
                </> : <>
                    <Text style={styles.meta}>Name: {savedSettings.name || selected.name}</Text><Text style={styles.meta}>Slug: {savedSettings.slug || 'None'}</Text>
                    <Text style={styles.meta}>Retention: {savedSettings.retentionDays ?? 365} days</Text>
                </>}
                <View style={styles.item}>
                    {[['ID', selected.id], ['Webhooks', savedSettings.defaultWebhookPolicy], ['Alerts', savedSettings.alertVisibilityPolicy], ['Status', savedSettings.lifecycleStatus]].map(([label, value]) =>
                        !!value && <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
                            <Text style={styles.meta}>{label}</Text>
                            <Text selectable style={[styles.meta, { flexShrink: 1, textAlign: 'right', color: theme.text }]}>{label === 'ID' ? value : value.replace(/_/g, ' ')}</Text>
                        </View>)}
                </View>
            </GlassCard>}
        </>}
    </Screen>
}
function requestId() { return `org-mobile-${Date.now()}-${Math.random().toString(36).slice(2)}` }
function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'Unable to complete this request.' }
function formatDate(value: string) { const parsed = new Date(value); return Number.isNaN(parsed.getTime()) ? 'Unknown' : [parsed.getDate(), parsed.getMonth() + 1, parsed.getFullYear() % 100].map(n => String(n).padStart(2, '0')).join('.') }
