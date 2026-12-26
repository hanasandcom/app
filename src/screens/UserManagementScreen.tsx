import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AppState, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useFocusEffect } from '@react-navigation/native'
import { Search, X, Building2 } from 'lucide-react-native'
import type { AppSettings } from '../types'
import { InlineNotice, LabeledInput, Screen } from '../components/ui'
import { UserManagementDetail } from '../components/UserManagementDetail'
import { useAppTheme } from '../theme/context'
import { changeManagedUser, isReservedUser, loadManagedProfile, loadUserManagement, mayOpenUserOrganization, UserManagementError, UserManagementOperations, userManagementScope, visibleManagedUsers, type ManagedProfile, type ManagedUser, type UserAction, type UserOrganization, type UserSnapshot } from '../lib/user-management'

type Props = { settings: AppSettings; onSelectOrganization: (id: string) => void }
export function UserManagementScreen(props: Props) { return <Users key={userManagementScope(props.settings)} {...props} /> }
function Users({ settings, onSelectOrganization }: Props) {
    const theme = useAppTheme(), [snapshot, setSnapshot] = useState<UserSnapshot | null>(null)
    const [selected, setSelected] = useState(''), [profile, setProfile] = useState<ManagedProfile | null>(null), [profileError, setProfileError] = useState('')
    const [query, setQuery] = useState(''), [searchOpen, setSearchOpen] = useState(false), [showReserved, setShowReserved] = useState(false), [shown, setShown] = useState(30)
    const [refreshing, setRefreshing] = useState(false)
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [boundary, setBoundary] = useState(0)
    const operations = useRef(new UserManagementOperations()), mounted = useRef(true), focused = useRef(false), foreground = useRef(AppState.currentState === 'active')
    const latest = useRef({ snapshot, selected }); latest.current = { snapshot, selected }
    const lastSuccessfulRefresh = useRef(0)
    const captured = operations.current.generation
    function publishBoundary() { setBoundary(operations.current.generation) }
    function visible() { return mounted.current && focused.current && foreground.current }
    function hide() {
        const ops = operations.current
        if (ops.pending) ops.locked = true
        ops.visible = false; ops.pending = false; ops.invalidate()
        setBusy(false); setRefreshing(false); publishBoundary()
    }
    async function refresh(explicit = true, pull = false) {
        const ops = operations.current
        if (!visible() || ops.pending) return
        if (!explicit && lastSuccessfulRefresh.current && Date.now() - lastSuccessfulRefresh.current < 30_000) return
        ops.visible = true
        const read = ops.beginRead(explicit)
        const cached = latest.current.snapshot
        if (!cached || pull) setBusy(true)
        setRefreshing(pull)
        if (!cached || pull) setError('')
        publishBoundary()
        try {
            const result = await loadUserManagement(settings, read.controller.signal)
            if (!ops.finishRead(read.ticket)) return
            lastSuccessfulRefresh.current = Date.now()
            setSnapshot(result)
            const selectedId = latest.current.selected
            const keepSelection = selectedId && result.users.some(item => item.id === selectedId)
            if (!keepSelection) { setSelected(''); ops.selection = ''; setProfile(null); setProfileError('') }
            if (!cached || pull) setError('')
        } catch (cause) {
            if (ops.current(read.ticket.generation) && !read.controller.signal.aborted) { ops.failRead(read.ticket); if (!cached || pull) setError(message(cause)) }
        } finally { if (ops.current(read.ticket.generation)) { setBusy(false); setRefreshing(false); publishBoundary() } }
    }
    useFocusEffect(useCallback(() => {
        mounted.current = true; focused.current = true
        if (foreground.current) void refresh(false)
        const timer = setInterval(() => {
            if (visible() && !operations.current.pending) void refresh(false)
        }, 30_000)
        return () => { clearInterval(timer); focused.current = false; hide() }
    }, []))
    useEffect(() => {
        mounted.current = true
        const listener = AppState.addEventListener('change', state => {
            const returning = !foreground.current && state === 'active'
            foreground.current = state === 'active'
            if (!foreground.current) hide()
            else if (returning && focused.current) void refresh(false)
        })
        return () => { mounted.current = false; operations.current.visible = false; operations.current.invalidate(); listener.remove() }
    }, [])
    function usable(generation = captured) { return visible() && operations.current.current(generation) && !operations.current.pending }
    async function select(user: ManagedUser) {
        const ops = operations.current
        if (!usable() || busy) return
        ops.selection = user.id
        const read = ops.beginRead(false)
        setSelected(user.id); setProfile(null); setProfileError(''); setBusy(true); publishBoundary()
        try {
            const result = await loadManagedProfile(settings, user.id, read.controller.signal)
            if (ops.current(read.ticket.generation) && ops.selection === user.id && !read.controller.signal.aborted) setProfile(result)
        } catch (cause) { if (ops.current(read.ticket.generation) && !read.controller.signal.aborted) setProfileError(message(cause)) }
        finally { if (ops.current(read.ticket.generation)) setBusy(false) }
    }
    function review(action: UserAction) {
        const ops = operations.current, current = latest.current.snapshot
        const user = current?.users.find(user => user.id === latest.current.selected)
        if (!usable() || busy || ops.locked || !current?.access.canWrite || !user) return
        const confirmation = ops.confirm(userManagementScope(settings), action)
        const description = action === 'delete' ? 'Schedule this account for deletion in 30 days. Access tokens will be revoked now. Active organization ownership may need to be transferred first.'
            : action === 'deactivate' ? 'Deactivate this account and revoke all its access tokens.' : 'Reactivate this account. Previously revoked access tokens remain revoked.'
        Alert.alert(`${action === 'delete' ? 'Schedule deletion' : action === 'deactivate' ? 'Deactivate' : 'Activate'} ${user.username}?`, description, [
            { text: 'Cancel', style: 'cancel' }, { text: action === 'delete' ? 'Schedule deletion' : action === 'deactivate' ? 'Deactivate' : 'Activate', style: action === 'activate' ? 'default' : 'destructive', onPress: () => {
                if (!visible() || !ops.canConfirm(confirmation, userManagementScope(settings)) || !latest.current.snapshot?.access.canWrite) return
                const operation = ops.beginWrite(); setBusy(true); setError(''); setNotice(''); publishBoundary()
                void changeManagedUser(settings, current.access, user.id, action, operation.controller.signal).then(receipt => {
                    if (!ops.current(operation.generation) || operation.controller.signal.aborted) return
                    setNotice(receipt.action === 'delete' ? `Deletion scheduled for ${new Date(receipt.deletionScheduledAt!).toLocaleString()}.` : receipt.active ? 'Account activated.' : 'Account deactivated; access tokens revoked.')
                }).catch(cause => {
                    if (!ops.current(operation.generation)) return
                    setError(message(cause)); ops.locked = true
                }).finally(() => {
                    if (!ops.current(operation.generation)) return
                    ops.endWrite(); setBusy(false); publishBoundary()
                    if (!ops.locked) void refresh(false)
                })
            } }
        ])
    }
    async function openOrganization(org: UserOrganization) {
        const ops = operations.current
        if (!usable() || busy) return
        const read = ops.beginRead(false); setBusy(true); publishBoundary()
        try {
            const fresh = await loadUserManagement(settings, read.controller.signal)
            if (!ops.current(read.ticket.generation) || read.controller.signal.aborted) return
            setSnapshot(fresh)
            if (!mayOpenUserOrganization(settings, fresh, org)) throw new UserManagementError('This organization is not available through your current active memberships.')
            onSelectOrganization(org.id)
        } catch (cause) { if (ops.current(read.ticket.generation)) setError(message(cause)) }
        finally { if (ops.current(read.ticket.generation)) setBusy(false) }
    }
    const user = snapshot?.users.find(user => user.id === selected)
    const rows = visibleManagedUsers(snapshot?.users || [], query, showReserved)
    return <Screen title='Users' onScroll={({ nativeEvent: e }) => { if (!user && shown < rows.length && e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - 300) setShown(shown + 30) }} right={!user && <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search users'} onPress={() => {
        if (searchOpen) { setQuery(''); setShown(30) }
        setSearchOpen(value => !value)
    }} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder }}>{searchOpen ? <X color={theme.text} size={18} /> : <Search color={theme.text} size={18} />}</Pressable>} refreshing={refreshing} onRefresh={() => { if (usable()) void refresh(true, true) }}>
        <InlineNotice message={error} /><InlineNotice tone='success' message={notice} />
        {operations.current.locked && <InlineNotice message='Changes are locked. Pull down to review users before another action.' />}
        {busy && !snapshot && <Text style={{ color: theme.textMuted }}>Loading…</Text>}
        {snapshot && !user && <View style={{ flexDirection: 'row', padding: 4, gap: 4, borderRadius: 18, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }}>
            {([
                { label: 'Users', count: snapshot.users.filter(user => !isReservedUser(user)).length, selected: !showReserved, value: false },
                { label: 'Reserved', count: snapshot.users.filter(isReservedUser).length, selected: showReserved, value: true },
            ]).map(tab => <Pressable key={tab.label} accessibilityRole='tab' accessibilityState={{ selected: tab.selected }} onPress={() => { if (usable()) { setShowReserved(tab.value); setShown(30) } }} style={{ flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 14, backgroundColor: tab.selected ? theme.surfaceStrong : 'transparent' }}>
                <Text style={{ color: tab.selected ? theme.text : theme.textMuted, fontSize: 14, fontWeight: tab.selected ? '600' : '500' }}>{tab.label}</Text><Text style={{ color: tab.selected ? theme.textMuted : theme.textSoft, fontSize: 12 }}>{tab.count}</Text>
            </Pressable>)}
        </View>}
        {user && snapshot ? <UserManagementDetail settings={settings} user={user} snapshot={snapshot} profile={profile} profileError={profileError}
            boundary={boundary} busy={busy} disabled={busy || operations.current.locked || !snapshot.access.canWrite}
            onBack={() => { if (usable() && !busy) { operations.current.invalidate(); operations.current.selection = ''; setSelected(''); setProfile(null); publishBoundary() } }}
            onAction={review} onOrganization={org => void openOrganization(org)} /> : <>
            <View key={`directory:${boundary}`} style={{ gap: 10 }}>
                {searchOpen && <LabeledInput label='Search' value={query} onChangeText={value => { if (usable()) { setQuery(value); setShown(30) } }} autoCapitalize='none' autoCorrect={false} placeholder='Name, username, account ID or email' />}
            </View>
            {rows.slice(0, shown).map(user => <Pressable key={user.id} accessibilityRole='button' accessibilityLabel={`Open ${user.username}`} disabled={busy} onPress={() => void select(user)} style={({ pressed }) => ({ gap: 4, paddingVertical: 11, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: theme.surfaceBorderSoft, backgroundColor: pressed ? theme.accentSoft : 'transparent' })}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>{user.name || '@' + user.username}</Text>
                    {!user.active && <Text style={{ color: theme.textMuted }}>Inactive</Text>}
                    <Building2 size={15} color={theme.textMuted} /><Text accessibilityLabel={user.organizations.length + ' organizations'} style={{ color: theme.textMuted }}>{user.organizations.length}</Text>
                </View>
                <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 13 }}>{[user.name && '@' + user.username, user.email].filter(Boolean).join(' · ')}</Text>
            </Pressable>)}
            {snapshot && !rows.length && <Text style={{ color: theme.textMuted }}>No matching users</Text>}
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Users is unavailable. Refresh and review before continuing.' }
