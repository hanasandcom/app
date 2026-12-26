import { IconAction } from '../components/CompactControls'
import { User, Shield, Monitor, KeyRound, MessageCircle, Pencil, X, Plus, Trash2, LogOut } from 'lucide-react-native'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useIsFocused } from '@react-navigation/native'
import { Alert, AppState, Platform, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { AuthenticationError, deleteHanasandAccount, fetchProfileStats, friendlyPasskeyError, type MobileProfileStats } from '../lib/api'
import {
    AccountRequestError, addAccountSshKey, fetchAccountIdentity, fetchAccountPasskeys, fetchAccountSessions, fetchAccountSshKeys,
    nativePasskeysSupported, registerAccountPasskey, removeAccountPasskey,
    removeAccountSshKey, renameAccountPasskey, revokeAccountSession, revokeOtherAccountSessions, updateAccountIdentity,
    describeAccountSession, visibleSessionLocation, filterAccountSessions, logOutCurrentAccountSession,
    type AccountIdentity, type AccountPasskey, type AccountSession, type AccountSshKey,
} from '../lib/profile-api'
import { ProfileSupportPanel } from '../components/ProfileSupportPanel'
import { supportAccountScope } from '../lib/profile-api'
import { GlassCard, InlineNotice, LabeledInput, PillButton, Screen, SectionTitle } from '../components/ui'
import { getThemePalette, spacing, type ThemePalette } from '../theme/tokens'

const sections = ['Profile', 'Security', 'Sessions', 'SSH keys', 'Support'] as const
type Section = typeof sections[number]

type ProfileProps = {
    initialSection?: Section; settings: AppSettings; onLogout: () => Promise<void>; onDeleted: () => Promise<void>
}

export function ProfileScreen(props: ProfileProps) {
    return <AccountProfile key={supportAccountScope(props.settings)} {...props} />
}

function AccountProfile({ settings, onLogout, onDeleted, initialSection }: ProfileProps) {
    const theme = getThemePalette(settings.themeMode)
    const styles = useMemo(() => createStyles(theme), [theme])
    const [editingProfile, setEditingProfile] = useState(false)
    const [section, setSection] = useState<Section>(initialSection || 'Profile')
    const focused = useIsFocused()
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const read = useRef<AbortController | null>(null)
    const visible = useRef(focused && foreground)
    const deferred = useRef<(() => void) | null>(null)
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') { visible.current = false; read.current?.abort() }
            else setRevision(value => value + 1)
            setForeground(state === 'active')
        })
        return () => subscription.remove()
    }, [])
    useEffect(() => { if (focused && initialSection) setSection(initialSection) }, [focused, initialSection])
    const [busy, setBusy] = useState(false)
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [readError, setReadError] = useState('')
    const [notice, setNotice] = useState('')
    const [revision, setRevision] = useState(0)
    const [identity, setIdentity] = useState<AccountIdentity | null>(null)
    const [nameEdit, setName] = useState<string>()
    const [usernameEdit, setUsername] = useState<string>()
    const name = nameEdit ?? identity?.name ?? ''
    const username = usernameEdit ?? (identity?.username || identity?.id || '')
    const [stats, setStats] = useState<MobileProfileStats | null>(null)
    const [statsError, setStatsError] = useState('')
    const [passkeys, setPasskeys] = useState<AccountPasskey[]>([])
    const [sessions, setSessions] = useState<AccountSession[]>([])
    const [sessionQuery, setSessionQuery] = useState('')
    const [sessionDetailsId, setSessionDetailsId] = useState<number | null>(null)
    const visibleSessions = useMemo(() => filterAccountSessions(sessions, sessionQuery), [sessions, sessionQuery])
    const [keys, setKeys] = useState<AccountSshKey[]>([])
    const [keyName, setKeyName] = useState('')
    const [publicKey, setPublicKey] = useState('')
    const [addingKey, setAddingKey] = useState(false)
    const [editingPasskey, setEditingPasskey] = useState('')
    const [passkeyLabel, setPasskeyLabel] = useState('')
    const [passkeysSupported] = useState(nativePasskeysSupported)

    useEffect(() => {
        visible.current = focused && foreground
        if (!visible.current) return
        const finish = deferred.current
        deferred.current = null
        finish?.()
        return () => { visible.current = false }
    }, [focused, foreground])

    useEffect(() => {
        if (!focused || !foreground || busy) return
        const controller = new AbortController()
        read.current = controller
        const { signal } = controller
        setLoading(true)
        setReadError('')
        async function load() {
            if (section === 'Profile') {
                const statistics = fetchProfileStats(settings, signal).then(value => {
                    if (!signal.aborted) { setStats(value); setStatsError('') }
                }).catch(cause => {
                    if (signal.aborted) return
                    if (cause instanceof AuthenticationError) setStats(null)
                    setStatsError(message(cause))
                })
                await Promise.all([statistics, fetchAccountIdentity(settings, signal).then(value => {
                    if (!signal.aborted) setIdentity(value)
                })])
            } else if (section === 'Security') {
                const value = await fetchAccountPasskeys(settings, signal)
                if (!signal.aborted) setPasskeys(value)
            } else if (section === 'Sessions') {
                const value = await fetchAccountSessions(settings, signal)
                if (!signal.aborted) setSessions(value)
            } else if (section === 'SSH keys') {
                const value = await fetchAccountSshKeys(settings, signal)
                if (!signal.aborted) setKeys(value)
            }
        }
        void load().catch(cause => {
            if (signal.aborted) return
            setReadError(message(cause))
            if (cause instanceof AccountRequestError && [401, 403].includes(cause.status)) {
                controller.abort()
                setLoading(false)
                setIdentity(null); setStats(null); setName(undefined); setUsername(undefined)
                setPasskeys([]); setSessions([]); setKeys([])
            }
        }).finally(() => { if (!signal.aborted) setLoading(false) })
        return () => controller.abort()
    }, [focused, foreground, busy, revision, section, settings.selectedOrganizationId])

    // Writes run once. Apply their UI changes when the screen is visible again.
    async function act(work: () => Promise<unknown>, success: string, onSuccess?: () => void) {
        if (busy || !visible.current) return
        setBusy(true); setError(''); setNotice('')
        const finish = (apply: () => void) => {
            const commit = () => { apply(); setBusy(false) }
            if (visible.current) commit()
            else deferred.current = commit
        }
        try {
            await work()
            finish(() => { onSuccess?.(); setNotice(success) })
        } catch (cause) { finish(() => setError(message(cause))) }
    }
    function saveProfile() {
        if (!identity) return
        void act(() => updateAccountIdentity(settings, name, username), 'Profile updated.', () => {
            setIdentity({ ...identity, name: name.trim(), username: username.trim() })
            setName(value => value === nameEdit ? undefined : value)
            setUsername(value => value === usernameEdit ? undefined : value)
        })
    }
    async function logOut(selected?: AccountSession) {
        const result = await logOutCurrentAccountSession(settings, onLogout, selected)
        if (!result.serverRevoked) Alert.alert('Signed out on this device', 'Server sign-out could not be confirmed. Your server session may still be active. Sign in again to review Sessions.')
    }
    function confirm(title: string, body: string, label: string, work: () => Promise<unknown>, success: string) {
        Alert.alert(title, body, [
            { text: 'Cancel', style: 'cancel' },
            { text: label, style: 'destructive', onPress: () => void act(work, success) },
        ])
    }

    const hasContent = section === 'Profile' ? identity || stats : section === 'Security' ? passkeys.length : section === 'Sessions' ? sessions.length : section === 'SSH keys' ? keys.length : true
    const pullRefresh = useScreenRefresh(loading, busy, () => { setError(''); setRevision(n => n + 1) }, addingKey || editingPasskey || section === 'Profile' && identity && (name !== (identity.name || '') || username !== (identity.username || identity.id)) ? undefined : () => setRevision(n => n + 1))
    return (
        <Screen title={section} {...pullRefresh}>
            <View accessibilityRole='tablist' style={{ flexDirection: 'row', borderRadius: 24, backgroundColor: theme.backgroundRaised }}>
                {sections.map((item, i) => {
                    const Icon = [User, Shield, Monitor, KeyRound, MessageCircle][i]
                    return <Pressable key={item} accessibilityRole='tab' accessibilityLabel={item} accessibilityState={{ selected: section === item }}
                        disabled={busy} onPress={() => { setSection(item); setNotice(''); setError('') }}
                        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: 44 }}>
                        <Icon size={21} color={section === item ? theme.accent : theme.textMuted} />
                    </Pressable>
                })}
            </View>
            <InlineNotice message={error || readError} />
            <InlineNotice message={notice} tone='success' />
            {loading && !hasContent && <Text accessibilityRole='progressbar' style={styles.meta}>Loading {section.toLowerCase()}…</Text>}
            {section === 'Profile' && <>
                <GlassCard style={styles.card}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={{ flex: 1 }}><SectionTitle title={identity?.name || settings.userId} body={identity?.email} />
                            {!!identity?.username && <Text style={styles.meta}>@{identity.username}</Text>}
                        </View>
                        <IconAction icon={editingProfile ? X : Pencil} label={editingProfile ? 'Close editor' : 'Edit profile'} disabled={busy || !identity} onPress={() => setEditingProfile(!editingProfile)} />
                    </View>
                    {identity?.active === false && <Text style={styles.meta}>Inactive account</Text>}
                    {editingProfile && <><LabeledInput label='Display name' value={name} onChangeText={value => setName(!busy && value === identity?.name ? undefined : value)} />
                        <LabeledInput label='Username' value={username} onChangeText={value => setUsername(!busy && value === (identity?.username || identity?.id) ? undefined : value)} autoCapitalize='none' autoCorrect={false} />
                        <PillButton label='Save profile' tone='accent' disabled={busy || loading || !identity || !name.trim() || username.trim().length < 3 || (name === identity.name && username === identity.username)} onPress={saveProfile} /></>}
                </GlassCard>
                <GlassCard style={styles.card}>
                    <SectionTitle title='Workspace usage' />
                    {stats ? <View style={styles.statsGrid}>{[
                        ['Organizations', stats.counts.organizations], ['Files', stats.counts.shares], ['Virtual machines', stats.counts.vms],
                        ['Containers', stats.counts.containers], ['Articles', stats.counts.articles],
                    ].map(([label, value]) => <View key={String(label)} style={styles.stat}><Text style={styles.statValue}>{Number(value).toLocaleString()}</Text><Text style={styles.meta}>{label}</Text></View>)}</View> : <Text style={styles.meta}>{statsError || 'Loading statistics…'}</Text>}
                </GlassCard>
                {stats && <GlassCard style={styles.card}>
                    <SectionTitle title='Login activity' body={`${stats.loginDays.length} active days · ${stats.loginDays.reduce((total, day) => total + day.logins, 0)} sign-ins in the past year`} />
                    <View style={styles.activity}>{recentActivity(stats.loginDays).map(day => <View key={day.day} accessible accessibilityLabel={`${day.day}: ${day.logins} sign-ins`} style={[styles.activityDay, { backgroundColor: day.logins ? theme.accent : theme.ambientNeutral, opacity: day.logins ? Math.min(1, 0.3 + day.logins / 8) : 1 }]} />)}</View>
                    <Text style={styles.meta}>Past 12 weeks · More color shows more sign-ins</Text>
                </GlassCard>}
            </>}
            {section === 'Security' && <>
                <GlassCard style={styles.card}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><SectionTitle title='Passkeys' /><IconAction icon={Plus} label='Add passkey' disabled={busy || !passkeysSupported} onPress={() => void act(() => registerAccountPasskey(settings), 'Passkey added.')} /></View>
                    {!passkeysSupported && <Text style={styles.meta}>Passkeys are unavailable on this device.</Text>}
                    {!loading && !error && !passkeys.length && <Text style={styles.meta}>No passkeys added.</Text>}
                    {passkeys.map(key => <View key={key.credentialId} style={styles.item}>
                        <Text style={styles.title}>{key.label || 'Passkey'}</Text>
                        <Text style={styles.meta}>{key.algorithm} · Added {date(key.createdAt)}{key.lastUsedAt ? ` · Last used ${date(key.lastUsedAt)}` : ' · Never used'}</Text>
                        {editingPasskey === key.credentialId ? <>
                            <LabeledInput label='Passkey name' value={passkeyLabel} onChangeText={setPasskeyLabel} />
                            <View style={styles.row}><PillButton label='Save name' disabled={busy || !passkeyLabel.trim()} onPress={() => void act(() => renameAccountPasskey(settings, key.credentialId, passkeyLabel), 'Passkey renamed.', () => setEditingPasskey(''))} /><PillButton label='Cancel' disabled={busy} onPress={() => setEditingPasskey('')} /></View>
                        </> : <View style={styles.row}>
                            <IconAction icon={Pencil} label='Rename' disabled={busy} onPress={() => { setEditingPasskey(key.credentialId); setPasskeyLabel(key.label) }} />
                            <IconAction icon={Trash2} label='Remove passkey' danger disabled={busy} onPress={() => confirm('Remove passkey?', 'You will no longer be able to sign in with this passkey.', 'Remove', () => removeAccountPasskey(settings, key.credentialId), 'Passkey removed.')} />
                        </View>}
                    </View>)}
                </GlassCard>
                <GlassCard style={styles.card}>
                    <SectionTitle title='Access' />
                    <View style={styles.row}>
                        <PillButton label='Log out' disabled={busy} onPress={() => confirm('Log out?', 'End your session on this device.', 'Log out', () => logOut(), '')} />
                        <PillButton label='Delete account' tone='danger' disabled={busy} onPress={() => confirm('Delete account?', 'Your account will be logged out everywhere and scheduled for permanent deletion after 30 days.', 'Delete', async () => { await deleteHanasandAccount(settings); await onDeleted() }, '')} />
                    </View>
                </GlassCard>
            </>}
            {section === 'Sessions' && <GlassCard style={styles.card}>
                <SectionTitle title='Sessions' body={loading ? 'Loading signed-in devices…' : error ? 'Session count unavailable' : `${sessions.filter(item => !item.revoked_at).length} active sessions`} />
                <PillButton label='Revoke other sessions' tone='danger' disabled={busy || loading || !sessions.some(item => !item.current && !item.revoked_at)} onPress={() => confirm('Revoke other sessions?', 'Other devices will need to sign in again.', 'Revoke', () => revokeOtherAccountSessions(settings), 'Other sessions revoked.')} />
                <LabeledInput label='Find a session' value={sessionQuery} onChangeText={setSessionQuery} placeholder='Device, IP address or location' autoCapitalize='none' autoCorrect={false} />
                {!!sessionQuery && <IconAction icon={X} label='Clear search' onPress={() => setSessionQuery('')} />}
                {!loading && !error && !sessions.length && <Text style={styles.meta}>No sessions found.</Text>}
                {!loading && !error && !!sessions.length && !visibleSessions.length && <Text style={styles.meta}>No sessions match your search.</Text>}
                {visibleSessions.map(session => {
                    const details = describeAccountSession(session)
                    const location = visibleSessionLocation(details.location)
                    const expanded = sessionDetailsId === session.token_id
                    return <View key={session.token_id} style={styles.item}>
                        <Pressable accessibilityRole='button' accessibilityState={{ expanded }} onPress={() => setSessionDetailsId(expanded ? null : session.token_id)}>
                            <Text style={styles.title}>{details.device} {expanded ? '⌃' : '⌄'}</Text>
                            <Text style={styles.meta}>{session.current ? 'This device' : session.revoked_at ? 'Revoked' : 'Active'} · {date(session.last_seen_at)}</Text>
                            {location && <Text style={styles.meta}>{location}</Text>}
                        </Pressable>
                        {expanded && <>
                            <Text selectable style={styles.meta}>{details.address}</Text>
                            <Text selectable style={styles.meta}>ISP / network: {details.network}</Text>
                            {location && <Text selectable style={styles.meta}>Approximate location: {location}</Text>}
                            <Text style={styles.meta}>Signed in {date(session.created_at)}</Text>
                            <Text selectable style={styles.fingerprint}>User agent: {session.user_agent || 'Not recorded'}</Text>
                            {!session.revoked_at && (session.current
                                ? <IconAction icon={LogOut} label='Log out this device' danger disabled={busy} onPress={() => confirm('Log out this device?', 'End your current session and return to sign in.', 'Log out', () => logOut(session), '')} />
                                : <IconAction icon={LogOut} label='Revoke session' danger disabled={busy} onPress={() => confirm(`Revoke ${details.device}?`, `${details.address}. This device will need to sign in again.`, 'Revoke', () => revokeAccountSession(settings, session.token_id), 'Session revoked.')} />)}
                        </>}
                    </View>
                })}
            </GlassCard>}
            {section === 'SSH keys' && <GlassCard style={styles.card}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><SectionTitle title='SSH keys' body={`${keys.length} keys`} /><IconAction icon={addingKey ? X : Plus} label={addingKey ? 'Cancel' : 'Add SSH key'} disabled={busy} onPress={() => setAddingKey(value => !value)} /></View>
                {addingKey && <>
                    <LabeledInput label='Key name' value={keyName} onChangeText={setKeyName} placeholder='Work laptop' />
                    <LabeledInput label='Public key' value={publicKey} onChangeText={setPublicKey} placeholder='ssh-ed25519 AAAA…' multiline autoCapitalize='none' autoCorrect={false} />
                    <PillButton label='Save SSH key' tone='accent' disabled={busy || !keyName.trim() || !publicKey.trim()} onPress={() => void act(() => addAccountSshKey(settings, keyName, publicKey), 'SSH key added.', () => { setKeyName(''); setPublicKey(''); setAddingKey(false) })} />
                </>}
                {!loading && !error && !keys.length && <Text style={styles.meta}>No SSH keys added.</Text>}
                {keys.map(key => <View key={key.id} style={styles.item}>
                    <Text style={styles.title}>{key.name} · {key.keyType}</Text>
                    <Text selectable style={styles.fingerprint}>{key.fingerprint}</Text>
                    <Text style={styles.meta}>Added {date(key.addedAt)} · Last used {date(key.lastUsedAt)}</Text>
                    {!!(key.lastUsedServer || key.lastUsedIp) && <Text selectable style={styles.meta}>{[key.lastUsedServer, key.lastUsedIp].filter(Boolean).join(' · ')}</Text>}
                    <IconAction icon={Trash2} label='Remove SSH key' danger disabled={busy} onPress={() => confirm('Remove SSH key?', `Remove ${key.name} from your account?`, 'Remove', () => removeAccountSshKey(settings, key.id), 'SSH key removed.')} />
                </View>)}
            </GlassCard>}
            {section === 'Support' && <ProfileSupportPanel active={focused && foreground} key={supportAccountScope(settings)} settings={settings} revision={revision} />}
        </Screen>
    )
}
function message(error: unknown) { return friendlyPasskeyError(error) || (error instanceof Error ? error.message : 'Unable to complete this request.') }
function date(value: string | null) { const parsed = value ? new Date(value) : null; return parsed && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleString() : 'Not recorded' }
function recentActivity(days: MobileProfileStats['loginDays']) {
    const activity = new Map(days.map(day => [day.day, day.logins]))
    const today = new Date(); const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
    return Array.from({ length: 84 }, (_, index) => { const day = new Date(end - (83 - index) * 86400000).toISOString().slice(0, 10); return { day, logins: activity.get(day) || 0 } })
}
function createStyles(theme: ThemePalette) {
    return {
        card: { gap: spacing.md }, row: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: spacing.sm },
        meta: { color: theme.textMuted, fontSize: 13, lineHeight: 19 }, title: { color: theme.text, fontSize: 15, fontWeight: '700' as const },
        item: { gap: spacing.sm, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingTop: spacing.md },
        fingerprint: { color: theme.textMuted, fontSize: 12, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
        statsGrid: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: spacing.sm },
        stat: { minWidth: 120, flexGrow: 1, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.ambientNeutral, padding: 12 },
        statValue: { color: theme.text, fontSize: 22, fontWeight: '800' as const },
        activity: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 4 }, activityDay: { width: 14, height: 14, borderRadius: 3 },
    }
}
