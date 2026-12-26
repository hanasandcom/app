import { findingTime } from '../lib/findings'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useFocusEffect } from '@react-navigation/native'
import { Clock, CalendarDays, Hash, Search, X, Check, ChevronRight, Users, ArrowUpDown } from 'lucide-react-native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, LabeledInput, DropdownMenu, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import {
    canSwitchDirectoryOrganization, directoryRows, directoryScope, directorySorts, DirectoryRequests,
    loadOrganizationDirectory, type DirectoryOrganization, type DirectorySnapshot, type DirectorySort
} from '../lib/organization-directory'

export function OrganizationDirectoryScreen({ settings, onSelectOrganization }: {
    settings: AppSettings
    onSelectOrganization: (id: string) => void
}) {
    return <Directory key={directoryScope(settings)} settings={settings} onSelectOrganization={onSelectOrganization} />
}
function Directory({ settings, onSelectOrganization }: {
    settings: AppSettings
    onSelectOrganization: (id: string) => void
}) {
    const theme = useAppTheme()
    const [snapshot, setSnapshot] = useState<DirectorySnapshot | null>(null)
    const [query, setQuery] = useState('')
    const [sort, setSort] = useState<DirectorySort>('name')
    const [direction, setDirection] = useState<'asc' | 'desc'>('asc')
    const [shown, setShown] = useState(50)
    const [searchOpen, setSearchOpen] = useState(false)
    const [busy, setBusy] = useState(false)
    const [refreshing, setRefreshing] = useState(false)
    const [fresh, setFresh] = useState(false)
    const [switchRequested, setSwitchRequested] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const requests = useRef(new DirectoryRequests())
    const mounted = useRef(true), focused = useRef(true)
    const foreground = useRef(AppState.currentState === 'active')
    const running = useRef(false), requested = useRef(false)
    const snapshotRef = useRef(snapshot); snapshotRef.current = snapshot
    const visible = () => mounted.current && focused.current && foreground.current
    function hide() {
        requests.current.invalidate()
        running.current = false
        setBusy(false); setRefreshing(false); setFresh(false)
    }
    useFocusEffect(useCallback(() => {
        mounted.current = true; focused.current = true
        if (foreground.current) void refresh()
        const interval = setInterval(() => { if (visible() && !running.current) void refresh() }, 30_000)
        return () => { clearInterval(interval); focused.current = false; hide() }
    }, []))
    useEffect(() => {
        mounted.current = true
        const listener = AppState.addEventListener('change', (state) => {
            const returning = !foreground.current && state === 'active'
            foreground.current = state === 'active'
            if (!foreground.current) hide()
            else if (returning && focused.current) void refresh()
        })
        return () => { mounted.current = false; requests.current.invalidate(); listener.remove() }
    }, [])
    async function refresh(pull = false) {
        if (running.current || !visible()) return
        const operation = requests.current.start()
        running.current = true; requested.current = false
        const hasCachedSnapshot = Boolean(snapshotRef.current)
        setBusy(!hasCachedSnapshot || pull); setRefreshing(pull); if (!hasCachedSnapshot || pull) setFresh(false); setSwitchRequested(false); setError(''); setNotice('')
        try {
            const value = await loadOrganizationDirectory(settings, operation.controller.signal)
            if (!requests.current.canApply(operation, visible())) return
            snapshotRef.current = value; setSnapshot(value); setFresh(true)
        } catch (cause) {
            if (requests.current.canApply(operation, visible())) setError(message(cause))
        } finally {
            if (requests.current.finish(operation)) { running.current = false; if (visible()) { setBusy(false); setRefreshing(false) } }
        }
    }
    async function select(organization: DirectoryOrganization) {
        if (running.current || requested.current || !fresh || !visible() || !snapshot
            || !canSwitchDirectoryOrganization(settings, organization, snapshot.memberships)) return
        const operation = requests.current.start()
        running.current = true; setBusy(true); setFresh(false); setError(''); setNotice('Verifying your current workspace access…')
        try {
            // A global directory entry is never authority to join or switch into that organization.
            const current = await loadOrganizationDirectory(settings, operation.controller.signal)
            if (!requests.current.canApply(operation, visible())) return
            snapshotRef.current = current; setSnapshot(current); setFresh(true)
            const target = current.organizations.find((item) => item.id === organization.id)
            if (!target || !canSwitchDirectoryOrganization(settings, target, current.memberships))
                throw new Error('This organization is no longer available through your active memberships. Pull down to review access.')
            requested.current = true; setSwitchRequested(true)
            setNotice(`Opening ${target.name}. If the workspace does not change, pull down to refresh before another attempt.`)
            onSelectOrganization(target.id)
        } catch (cause) {
            if (requests.current.canApply(operation, visible())) { setFresh(false); setNotice(''); setError(message(cause)) }
        } finally {
            if (requests.current.finish(operation)) { running.current = false; if (visible()) setBusy(false) }
        }
    }
    const organizations = snapshot?.organizations || []
    const rows = directoryRows(organizations, query, sort, direction)
    const displayed = rows.slice(0, shown)
    const impersonating = Boolean(settings.impersonationToken || settings.impersonatingUserId)
    return (
        <Screen title='Organizations' right={<Pressable accessibilityRole='button'
            accessibilityLabel={searchOpen ? 'Close organization search' : 'Search organizations'}
            accessibilityState={{ expanded: searchOpen }}
            onPress={() => { setSearchOpen(value => !value); if (searchOpen) { setQuery(''); setShown(50) } }}
            style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder }}>
            {searchOpen ? <X color={theme.text} size={18} /> : <Search color={theme.text} size={18} />}
        </Pressable>} onScroll={({ nativeEvent: e }) => {
            if (shown < rows.length && e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - 300) setShown(shown + 50)
        }} refreshing={refreshing} onRefresh={() => void refresh(true)}>
            <InlineNotice message={error} />
            <InlineNotice message={notice} tone='info' />
            {searchOpen && <GlassCard style={{ gap: 12 }}>
                {impersonating && <InlineNotice tone='info' message='Workspace switching is disabled while impersonating. Return to your own account first.' />}
                <LabeledInput label='Search organizations' value={query} onChangeText={(value) => { setQuery(value); setShown(50) }} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                        <DropdownMenu label={directorySorts.find(item => item.key === sort)?.label || 'Sort'} title='Sort by'
                            items={directorySorts.map(item => ({ label: item.label, selected: sort === item.key, onPress: () => { setSort(item.key); setShown(50) } }))} />
                    </View>
                    <Pressable accessibilityRole='button' accessibilityLabel={direction === 'asc' ? 'Sort descending' : 'Sort ascending'}
                        onPress={() => { setDirection(direction === 'asc' ? 'desc' : 'asc'); setShown(50) }} style={{ padding: 10 }}>
                        <ArrowUpDown size={18} color={theme.text} />
                    </Pressable>
                </View>
            </GlassCard>}
            {snapshot && !rows.length && <Text style={{ color: theme.textMuted }}>No organizations found</Text>}
            {displayed.map(organization => {
                const current = settings.selectedOrganizationId === organization.id
                const accessible = !current && snapshot && canSwitchDirectoryOrganization(settings, organization, snapshot.memberships)
                const created = sort === 'created' || !organization.lastActiveAt
                const date = created ? organization.createdAt : organization.lastActiveAt
                return <Pressable key={organization.id} accessibilityRole={accessible ? 'button' : undefined}
                    accessibilityLabel={accessible ? `Open ${organization.name}` : undefined}
                    disabled={!accessible || busy || !fresh || switchRequested} onPress={() => void select(organization)}
                    style={({ pressed }) => ({ paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.surfaceBorderSoft, gap: 5, opacity: pressed ? 0.7 : 1 })}>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <Text style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' }}>{organization.name}</Text>
                        {organization.memberCount != null && <><Users size={15} color={theme.textMuted} /><Text style={{ color: theme.textMuted }}>{organization.memberCount}</Text></>}
                        {current ? <Check accessibilityLabel='Current workspace' size={18} color={theme.text} /> : accessible && <ChevronRight size={17} color={theme.textMuted} />}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <View accessible accessibilityLabel={organization.status} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: organization.status === 'active' ? theme.success : theme.textMuted }} />
                        <Hash size={13} color={theme.textMuted} />
                        <Text numberOfLines={1} style={{ flex: 1, color: theme.textMuted, fontSize: 13 }}>{organization.slug}</Text>
                        {!!date && <>
                            {created ? <CalendarDays accessibilityLabel='Created' size={14} color={theme.textMuted} /> : <Clock accessibilityLabel='Last active' size={14} color={theme.textMuted} />}
                            <Text style={{ color: theme.textMuted, fontSize: 13 }}>{findingTime(date).split(' ')[0]}</Text>
                        </>}
                    </View>
                </Pressable>
            })}
        </Screen>
    )
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'The directory is unavailable. Pull down to try again.' }
