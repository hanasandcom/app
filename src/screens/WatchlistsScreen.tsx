import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, AppState, Keyboard, Pressable, View, type ScrollView } from 'react-native'
import { Text } from '../components/LocalizedText'
import { Plus, Search, SearchX, X } from 'lucide-react-native'
import Svg, { Circle, Defs, Line, Path, RadialGradient, Stop } from 'react-native-svg'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, LabeledInput, PillButton, Screen, SectionTitle } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { changeWatchlists, filterWatchlists, loadWatchlists, mayChangeWatchlists, maySyncWatchlists, syncWatchlists, validateWatchlistDraft, watchlistKinds, watchlistScope, WatchlistRequestError, type WatchlistChange, type WatchlistDraft, type WatchlistPage, type WatchlistStatus } from '../lib/watchlists'

export function WatchlistsScreen({ settings }: { settings: AppSettings }) {
    return <WorkspaceWatchlists key={watchlistScope(settings)} settings={settings} />
}
function WorkspaceWatchlists({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme(), live = useRef(true), saving = useRef(false)
    const focused = useIsFocused(), scrollViewRef = useRef<ScrollView>(null)
    const [page, setPage] = useState<WatchlistPage | null>(null)
    const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false)
    const [searchOpen, setSearchOpen] = useState(false)
    const request = useRef<AbortController | null>(null)
    const [loadError, setLoadError] = useState('')
    const [error, setError] = useState(''), [notice, setNotice] = useState(''), [warning, setWarning] = useState('')
    const [mustRefresh, setMustRefresh] = useState(false)
    const [query, setQuery] = useState(''), [status, setStatus] = useState<WatchlistStatus | ''>('')
    const [selected, setSelected] = useState(''), [cleanupIds, setCleanupIds] = useState<string[]>([])
    const [editing, setEditing] = useState<string | null>(null)
    const pausePolling = useRef(false)
    pausePolling.current = editing !== null || cleanupIds.length > 0 || mustRefresh
    const [draft, setDraft] = useState<WatchlistDraft>({ kind: 'company', value: '', notes: '' })
    const organizationId = settings.selectedOrganizationId
    const hasOrganization = !!organizationId && organizationId !== 'personal'
    useEffect(() => { live.current = true; return () => { live.current = false } }, [])
    const cancelRead = useCallback(() => {
        request.current?.abort()
        request.current = null
        setLoading(false)
    }, [])
    const refresh = useCallback(async (manual = false) => {
        if (!focused || !hasOrganization || saving.current || AppState.currentState !== 'active') return
        if (!manual && request.current) return
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        setLoading(manual)
        try {
            const value = await loadWatchlists(settings, controller.signal)
            if (controller.signal.aborted) return
            setPage(value)
            setLoadError('')
            if (manual) { setMustRefresh(false); setError('') }
            setCleanupIds(ids => ids.filter(id => value.items.some(item => item.id === id && item.status !== 'archived')))
        } catch (cause) {
            if (!controller.signal.aborted) setLoadError(message(cause))
        } finally {
            if (request.current === controller) { request.current = null; setLoading(false) }
        }
    }, [focused, hasOrganization, settings])
    useEffect(() => {
        if (!focused || !hasOrganization) return
        void refresh()
        const timer = setInterval(() => { if (!pausePolling.current) void refresh() }, 30_000)
        const listener = AppState.addEventListener('change', state => {
            if (state === 'active') void refresh()
            else cancelRead()
        })
        return () => { clearInterval(timer); listener.remove(); cancelRead() }
    }, [focused, hasOrganization, refresh, cancelRead])
    const disabled = busy || loading || mustRefresh || !!loadError
    const allowed = (type: WatchlistChange['type']) => !!page && !disabled && mayChangeWatchlists(settings, page, type)
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 20 }
    const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 }
    async function save(change: WatchlistChange) {
        if (!page || saving.current || !allowed(change.type)) return
        cancelRead()
        saving.current = true; setBusy(true); setError(''); setNotice(''); setWarning('')
        try {
            const result = await changeWatchlists(settings, page, change, `watchlist-mobile-${Date.now()}-${Math.random().toString(36).slice(2)}`)
            if (!live.current) return
            setPage(current => current && { ...current, items: [...current.items.filter(item => !result.items.some(saved => saved.id === item.id)), ...result.items] })
            setNotice(result.message); setWarning(result.warning); setMustRefresh(result.requiresRefresh)
            setEditing(null); setCleanupIds([])
            if (result.items[0]) setSelected(result.items[0].id)
        } catch (cause) {
            if (live.current) { setError(message(cause)); if (cause instanceof WatchlistRequestError && cause.outcomeUnknown) setMustRefresh(true) }
        } finally { saving.current = false; if (live.current) setBusy(false) }
    }
    async function sync(itemId: string) {
        if (!page || saving.current || disabled || !maySyncWatchlists(settings, page)) return
        cancelRead()
        saving.current = true; setBusy(true); setError(''); setNotice(''); setWarning('')
        try {
            const result = await syncWatchlists(settings, page, [itemId], `watchlist-sync-${Date.now()}-${Math.random().toString(36).slice(2)}`)
            if (live.current) { setNotice(result.message); setWarning(result.warning) }
        } catch (cause) { if (live.current) setError(message(cause)) }
        finally { saving.current = false; if (live.current) setBusy(false) }
    }
    function confirm(change: WatchlistChange, title: string, body: string) {
        Alert.alert(title, body, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: 'destructive', onPress: () => void save(change) }])
    }
    function openEditor(id: string, value: WatchlistDraft) {
        cancelRead()
        Keyboard.dismiss()
        setSearchOpen(false); setQuery(''); setStatus('')
        setEditing(id); setDraft(value)
        scrollViewRef.current?.scrollTo({ y: 0, animated: false })
    }
    function submitDraft() {
        try {
            const normalized = validateWatchlistDraft(draft)
            void save(editing ? { type: 'edit', itemId: editing, draft: normalized } : { type: 'create', draft: normalized })
        } catch (cause) { setError(message(cause)) }
    }
    const items = page ? filterWatchlists(page.items, query, status) : []
    const iconStyle = {
        width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder,
        alignItems: 'center' as const, justifyContent: 'center' as const,
    }
    function toggleSearch() {
        if (searchOpen) { Keyboard.dismiss(); setQuery(''); setStatus('') }
        setSearchOpen(!searchOpen)
    }
    const canCreate = allowed('create')
    return <Screen title='Watchlists' scrollViewRef={scrollViewRef}
        refreshing={loading} onRefresh={hasOrganization && !busy ? () => void refresh(true) : undefined}
        contentStyle={{ flexGrow: 1 }}
        right={hasOrganization && editing === null && <View style={row}>
            <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search watchlists'}
                accessibilityState={{ expanded: searchOpen }} hitSlop={4} style={iconStyle} onPress={toggleSearch}>
                {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
            </Pressable>
            <Pressable accessibilityRole='button' accessibilityLabel='Create watch term' disabled={!canCreate}
                accessibilityState={{ disabled: !canCreate }} hitSlop={4} style={iconStyle}
                onPress={() => openEditor('', { kind: 'company', value: '', notes: '' })}>
                <Plus size={21} color={canCreate ? theme.text : theme.textSoft} />
            </Pressable>
        </View>}
        belowHeader={searchOpen && <View style={{ paddingHorizontal: 20, paddingBottom: 12, gap: 10 }}>
            <VoiceTextInput autoFocus accessibilityLabel='Search watchlists' value={query} autoCorrect={false} autoCapitalize='none'
                placeholder='Term, type or notes' placeholderTextColor={theme.textSoft} returnKeyType='search' onSubmitEditing={Keyboard.dismiss}
                onChangeText={value => { setQuery(value); scrollViewRef.current?.scrollTo({ y: 0, animated: false }) }}
                style={{ minHeight: 46, paddingHorizontal: 14, borderWidth: 1, borderRadius: 16, borderColor: theme.surfaceBorderSoft, color: theme.text, backgroundColor: theme.backgroundRaised }} />
            <View style={row}>{(['', 'active', 'paused', 'archived'] as const).map(value =>
                <PillButton small key={value} label={value || 'All states'} tone={status === value ? 'accent' : 'default'}
                    onPress={() => { Keyboard.dismiss(); setStatus(value); scrollViewRef.current?.scrollTo({ y: 0, animated: false }) }} />)}</View>
        </View>}
    >
        {!hasOrganization ? <InlineNotice tone='info' message='Select an organization in the workspace picker to view its watchlists.' /> : <>
            {!page && !loadError && !loading && <ActivityIndicator color={theme.accent} />}
            <InlineNotice message={loadError} />
            <InlineNotice message={error} /><InlineNotice message={notice} tone='success' /><InlineNotice message={warning} tone='info' />
            {page && !page.projectionSupported && <InlineNotice tone='info' message='You can view watchlists. Changes are temporarily unavailable.' />}
            {page && !page.canWrite && <InlineNotice tone='info' message='Your organization access is read-only for watch terms.' />}
            {mustRefresh && <InlineNotice tone='info' message='Refresh to review the saved state before another change. No action will be retried automatically.' />}
            {editing !== null && <GlassCard style={{ gap: 12 }}>
                <SectionTitle eyebrow='Watch term' title={editing ? 'Edit watch term' : 'Create watch term'} />
                <View style={row}>{watchlistKinds.map(kind => <PillButton small key={kind} label={kind} disabled={busy} tone={draft.kind === kind ? 'accent' : 'default'} onPress={() => setDraft(value => ({ ...value, kind }))} />)}</View>
                <LabeledInput label='Term' value={draft.value} onChangeText={value => { if (!saving.current) setDraft(current => ({ ...current, value })) }} autoCapitalize='none' autoCorrect={false} />
                <LabeledInput label='Notes' value={draft.notes} onChangeText={notes => { if (!saving.current) setDraft(current => ({ ...current, notes })) }} multiline />
                <View style={row}><PillButton label={busy ? 'Saving…' : 'Save watch term'} tone='accent' disabled={!allowed(editing ? 'edit' : 'create') || !draft.value.trim()} onPress={submitDraft} /><PillButton label='Cancel' disabled={busy} onPress={() => setEditing(null)} /></View>
            </GlassCard>}
            {page && searchOpen && items.length > 0 && <Text style={text}>{items.length} of {page.items.length} watch terms</Text>}
            {page && !loadError && !items.length && editing === null && <WatchlistEmpty
                filtered={page.items.length > 0} writable={mayChangeWatchlists(settings, page, 'create')}
                clear={() => { Keyboard.dismiss(); setQuery(''); setStatus('') }} />}
            {items.map(item => <GlassCard key={item.id} style={{ gap: 10 }}>
                <SectionTitle eyebrow={`${item.kind} · ${item.status}`} title={item.value} body={item.notes || undefined} />
                <PillButton small label={selected === item.id ? 'Close details' : 'View details'} onPress={() => setSelected(value => value === item.id ? '' : item.id)} />
                {selected === item.id && <>
                    <Text selectable style={text}>Item: {item.id}</Text><Text style={text}>Updated: {item.updatedAt || 'Not reported'}</Text>
                    <View style={row}>
                        {page?.canReconcile && <PillButton small label='Sync monitoring' disabled={disabled || !maySyncWatchlists(settings, page)} onPress={() => void sync(item.id)} />}
                        {item.status !== 'archived' && <PillButton small label='Edit' disabled={!allowed('edit')} onPress={() => openEditor(item.id, { kind: item.kind, value: item.value, notes: item.notes })} />}
                        {item.status === 'active' && <PillButton small label='Pause' disabled={!allowed('pause')} onPress={() => confirm({ type: 'pause', itemId: item.id }, 'Pause watch term?', item.value)} />}
                        {item.status === 'paused' && <PillButton small label='Resume' disabled={!allowed('resume')} onPress={() => void save({ type: 'resume', itemId: item.id })} />}
                        {item.status === 'archived' && <PillButton small label='Restore' disabled={!allowed('restore')} onPress={() => void save({ type: 'restore', itemId: item.id })} />}
                        {item.status !== 'archived' && <PillButton small label='Archive' tone='danger' disabled={!allowed('archive')} onPress={() => confirm({ type: 'archive', itemId: item.id }, 'Archive watch term?', `${item.value} will be archived. It can be restored later.`)} />}
                    </View>
                </>}
                {item.status !== 'archived' && page?.canCleanup && <PillButton small label={cleanupIds.includes(item.id) ? 'Remove from cleanup selection' : 'Select for cleanup'} disabled={!allowed('cleanup')} onPress={() => setCleanupIds(ids => ids.includes(item.id) ? ids.filter(id => id !== item.id) : ids.length < 50 ? [...ids, item.id] : ids)} />}
            </GlassCard>)}
            {!!cleanupIds.length && <PillButton label={`Archive ${cleanupIds.length} selected terms`} tone='danger' disabled={!allowed('cleanup')} onPress={() => confirm({ type: 'cleanup', itemIds: cleanupIds }, 'Archive selected watch terms?', `Archive ${cleanupIds.length} selected terms. No permanent deletion is performed.`)} />}
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Watchlists could not be loaded.' }

function WatchlistEmpty({ filtered, writable, clear }: { filtered: boolean; writable: boolean; clear: () => void }) {
    const theme = useAppTheme()
    return <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 28, gap: 10 }}>
        {filtered ? <SearchX size={42} color={theme.textSoft} strokeWidth={1.5} /> :
            <Svg width={174} height={150} viewBox='0 0 174 150' accessible={false}>
                <Defs>
                    <RadialGradient id='glow' cx='50%' cy='50%' r='50%'>
                        <Stop offset='0%' stopColor={theme.accent} stopOpacity={0.18} />
                        <Stop offset='100%' stopColor={theme.accent} stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Circle cx={87} cy={75} r={75} fill='url(#glow)' />
                {[21, 40, 59].map(r => <Circle key={r} cx={87} cy={75} r={r} stroke={theme.surfaceBorder} fill='none' />)}
                <Path d='M87 16 V134 M28 75 H146' stroke={theme.surfaceBorderSoft} />
                <Path d='M87 75 L87 16 A59 59 0 0 1 136 42 Z' fill={theme.accent} opacity={0.15} />
                <Line x1={87} y1={75} x2={136} y2={42} stroke={theme.accent} strokeWidth={2} strokeLinecap='round' />
                {[[87, 75], [62, 53], [103, 106], [119, 40]].map(([cx, cy], i) =>
                    <Circle key={cx} cx={cx} cy={cy} r={i === 0 ? 5 : 3.5} fill={i === 0 || i === 3 ? theme.accent : theme.textMuted} />)}
            </Svg>}
        <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 21, fontWeight: '700', textAlign: 'center' }}>
            {filtered ? 'No matching terms' : 'No watch terms yet'}
        </Text>
        {filtered ? <PillButton small label='Clear filters' onPress={clear} /> :
            <Text style={{ color: theme.textMuted, fontSize: 15, lineHeight: 22, maxWidth: 280, textAlign: 'center' }}>
                {writable ? 'Tap + to monitor a company, domain, threat actor or keyword.' : 'Watch terms added by your organization will appear here.'}
            </Text>}
    </View>
}
