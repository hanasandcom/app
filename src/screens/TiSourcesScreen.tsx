import { useCallback, useMemo, useEffect, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Search, X } from 'lucide-react-native'
import { ActivityIndicator, Alert, AppState, FlatList, Keyboard, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import * as WebBrowser from 'expo-web-browser'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { TiSourcesAccessError, mergeTiPages, nextTiPage, tiFeedCount, uniqueTiSources, loadTiSources, setTiSourceStatus, tiSourcesAccountKey, tiSourcesWebsiteUrl, type TiSourcesPage, type TiSource } from '../lib/ti-sources'
import { useAppTheme } from '../theme/context'

type Mode = 'refresh' | 'pull' | 'more'

export function TiSourcesScreen({ settings }: { settings: AppSettings }) {
    return <TiSourcesWorkspace key={tiSourcesAccountKey(settings)} settings={settings} />
}

function TiSourcesWorkspace({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme(), focused = useIsFocused()
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [searchOpen, setSearchOpen] = useState(false)
    const [query, setQuery] = useState(''), [activeQuery, setActiveQuery] = useState('')
    const [busyId, setBusyId] = useState(''), [error, setError] = useState('')
    const [moreFailed, setMoreFailed] = useState(false)
    const [pending, setPending] = useState<Mode | null>(null)
    const [pages, setPages] = useState<TiSourcesPage[]>([])
    const loaded = useRef<TiSourcesPage[]>([])
    const visible = useRef(1), busy = useRef(false), read = useRef<AbortController | null>(null)
    const sources = useMemo(() => uniqueTiSources(pages), [pages])
    const trackVisible = useCallback(({ viewableItems }: { viewableItems: { index: number | null }[] }) => {
        if (viewableItems.length) visible.current = Math.floor((viewableItems[0].index ?? 0) / 25) + 1
    }, [])

    const load = useCallback(async (mode: Mode) => {
        if (!focused || !foreground || busy.current || read.current) return
        const previous = loaded.current
        const next = nextTiPage(previous)
        if (mode === 'more' && !next) return
        // Refresh the first and visible pages without downloading the whole inventory.
        const target = Math.min(visible.current, previous.length)
        const numbers = mode === 'more' && next ? [next] : target > 1 ? [1, target] : [1]
        const controller = new AbortController()
        read.current = controller
        setPending(mode)
        try {
            const updates = await Promise.all(numbers.map(page => loadTiSources(settings, page, activeQuery, controller.signal)))
            if (controller.signal.aborted) return
            loaded.current = mergeTiPages(previous, updates)
            setPages(loaded.current)
            if (mode === 'more') setMoreFailed(false)
            setError('')
        } catch (cause) {
            if (controller.signal.aborted) return
            if (mode === 'more') setMoreFailed(true)
            if (cause instanceof TiSourcesAccessError) { loaded.current = []; setPages([]) }
            setError(cause instanceof Error ? cause.message : 'The TI source inventory is unavailable.')
        } finally {
            if (read.current === controller) { read.current = null; setPending(null) }
        }
    }, [focused, foreground, activeQuery, settings])

    useEffect(() => {
        const listener = AppState.addEventListener('change', state => setForeground(state === 'active'))
        return () => listener.remove()
    }, [])
    useEffect(() => {
        if (!focused || !foreground) return
        void load('refresh')
        const timer = setInterval(() => void load('refresh'), 30_000)
        return () => { clearInterval(timer); read.current?.abort(); read.current = null }
    }, [focused, foreground, load])

    function search(value: string) {
        Keyboard.dismiss()
        if (value === activeQuery) return
        read.current?.abort(); read.current = null
        visible.current = 1; loaded.current = []
        setPages([]); setMoreFailed(false); setError(''); setActiveQuery(value)
    }

    async function changeStatus(source: TiSource) {
        if (busy.current || source.status === 'unknown') return
        const next = source.status === 'active' ? 'paused' : 'active'
        const action = next === 'paused' ? 'Pause collection' : 'Activate source'
        Alert.alert(`${action}?`, `${source.name} will ${next === 'paused' ? 'stop being collected' : 'be included in scheduled collection'}.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: action, onPress: () => { void applyStatus(source, next) } },
        ])
    }

    async function applyStatus(source: TiSource, next: 'active' | 'paused') {
        if (busy.current) return
        read.current?.abort(); read.current = null; setPending(null)
        busy.current = true; setBusyId(source.id); setError('')
        try {
            await setTiSourceStatus(settings, source.id, next)
            loaded.current = loaded.current.map(page => ({ ...page, sources: page.sources.map(item => item.id === source.id ? { ...item, status: next } : item) }))
            setPages(loaded.current)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'The source status could not be changed.')
        } finally { busy.current = false; setBusyId('') }
    }

    async function openWebsite(path?: string) {
        try { await WebBrowser.openBrowserAsync(tiSourcesWebsiteUrl(settings, path)) }
        catch { setError('The TI website could not be opened. Try again shortly.') }
    }

    return <Screen title='TI sources' scroll={false} contentStyle={{ paddingBottom: 0, paddingHorizontal: 0 }}
        right={<Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search TI sources'}
            accessibilityState={{ expanded: searchOpen }} hitSlop={5}
            onPress={() => {
                if (searchOpen) { setQuery(''); search('') }
                setSearchOpen(!searchOpen)
            }}
            style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}>
            {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
        </Pressable>}
        belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <VoiceTextInput autoFocus accessibilityLabel='Search TI sources' value={query} maxLength={100} onChangeText={setQuery}
                onSubmitEditing={() => search(query.trim())} placeholder='Name, domain, or source type' placeholderTextColor={theme.textSoft}
                returnKeyType='search' autoCapitalize='none' autoCorrect={false}
                style={{ flex: 1, minHeight: 44, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 14, paddingHorizontal: 12, color: theme.text, backgroundColor: theme.backgroundRaised }} />
            <PillButton small label='Search' onPress={() => search(query.trim())} />
        </View>}>
        <FlatList key={activeQuery} data={sources} keyExtractor={item => item.id} onViewableItemsChanged={trackVisible}
            style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 168, gap: 12 }}
            keyboardShouldPersistTaps='handled' keyboardDismissMode='on-drag' showsVerticalScrollIndicator indicatorStyle={theme.isLight ? 'black' : 'white'}
            refreshing={pending === 'pull'} onRefresh={() => void load('pull')}
            onEndReachedThreshold={0.75} onEndReached={() => { if (!error && !moreFailed) void load('more') }}
            ListHeaderComponent={<View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    {pages.length > 0 && <Text style={{ color: theme.textMuted, fontSize: 14 }}>{tiFeedCount(pages[0].total)}</Text>}
                    <PillButton small label='Open full feed controls' onPress={() => void openWebsite()} />
                </View>
                <InlineNotice message={error} />
            </View>}
            ListEmptyComponent={pending === 'refresh' ? <ActivityIndicator accessibilityLabel='Loading TI sources' color={theme.accent} />
                : pages.length && !error ? <Text style={{ color: theme.textMuted }}>No matching feeds.</Text> : null}
            ListFooterComponent={pending === 'more' ? <ActivityIndicator accessibilityLabel='Loading more feeds' color={theme.accent} />
                : moreFailed && nextTiPage(pages) ? <PillButton label='Retry loading more feeds' onPress={() => void load('more')} /> : null}
            renderItem={({ item }) => <GlassCard><SourceCard source={item} busy={busyId === item.id} onStatus={() => void changeStatus(item)}
                onOpen={() => void openWebsite(`/dashboard/ti/sources/${encodeURIComponent(item.id)}?scope=global`)} /></GlassCard>} />
    </Screen>
}

function SourceCard({ source, busy, onStatus, onOpen }: { source: TiSource; busy: boolean; onStatus: () => void; onOpen: () => void }) {
    const theme = useAppTheme()
    const statusColor = source.status === 'active' ? theme.success : source.status === 'unknown' ? theme.warning : theme.textMuted
    return <View style={{ gap: 7 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>{source.name}</Text>
                <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }}>{source.family.replaceAll('_', ' ')} · {source.accessMethod || source.type}</Text>
            </View>
            <Text style={{ color: statusColor, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' }}>{source.status === 'candidate' ? 'Inactive' : source.status}</Text>
        </View>
        <Text style={{ color: theme.textSoft, fontSize: 12 }}>Health: {source.healthState.replaceAll('_', ' ')} · {source.productiveCycleCount.toLocaleString()} useful runs · {source.customerMatchCount.toLocaleString()} matches</Text>
        {!!(source.domain || source.domains.length) && <Text numberOfLines={2} style={{ color: theme.textMuted, fontSize: 12 }}>{[source.domain, ...source.domains].filter((value, index, values) => value && values.indexOf(value) === index).join(' · ')}</Text>}
        {!!source.lastUsefulAt && <Text style={{ color: theme.textSoft, fontSize: 12 }}>Last useful result {formatDate(source.lastUsefulAt)}</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <PillButton small label={busy ? 'Saving…' : source.status === 'active' ? 'Pause collection' : 'Activate'} disabled={busy || source.status === 'unknown'} onPress={onStatus} />
            <Pressable accessibilityRole='button' accessibilityLabel={`Open full settings for ${source.name} on the TI website`} onPress={onOpen} style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 12 }}><Text style={{ color: theme.accentAlt, fontSize: 13, fontWeight: '700' }}>Details</Text></Pressable>
        </View>
    </View>
}

function formatDate(value: string) {
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Oslo' }) : 'not recorded'
}
