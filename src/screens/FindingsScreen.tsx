import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { BookOpen, ChevronLeft, Search, X } from 'lucide-react-native'
import { ActivityIndicator, AppState, FlatList, Keyboard, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { FindingEvidence } from '../components/FindingEvidence'
import { useAppTheme } from '../theme/context'
import { filterFindings, findingTime, findingCaseRef, findingsScope, FindingsError, readFindingsList, type Finding, type FindingCaseRef, type FindingsList } from '../lib/findings'

type Props = { settings: AppSettings; onOpenCase: (ref: FindingCaseRef) => void; onOpenActor: (name: string) => void }
export function FindingsScreen(props: Props) { return <WorkspaceFindings key={findingsScope(props.settings)} {...props} /> }
function WorkspaceFindings({ settings, onOpenCase, onOpenActor }: Props) {
    const theme = useAppTheme(), focused = useIsFocused(), scroll = useRef<FlatList<Finding>>(null)
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [page, setPage] = useState<FindingsList | null>(null)
    const loaded = useRef<FindingsList | null>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [query, setQuery] = useState(''), [status, setStatus] = useState<Finding['status']>()
    const [selectedId, setSelectedId] = useState(''), [error, setError] = useState('')
    const [pending, setPending] = useState<'initial' | 'manual' | 'more' | 'background' | null>(null)
    const nearEnd = useRef(false)
    const active = useRef(false), read = useRef<AbortController | null>(null)
    const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 }
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 20 }
    const load = useCallback(async (mode: NonNullable<typeof pending>) => {
        if (!active.current || (read.current && mode !== 'manual')) return
        const previous = loaded.current
        if (mode === 'more' && !previous?.nextCursor) return
        read.current?.abort()
        const controller = new AbortController()
        read.current = controller
        setPending(mode)
        if (mode !== 'background') setError('')
        try {
            const depth = (previous?.cursors.size ?? 0) + 1
            const next = await readFindingsList(settings, controller.signal, mode === 'more' ? previous! : undefined, depth)
            if (controller.signal.aborted || !active.current) return
            loaded.current = next
            setPage(next)
            setError('')
            setSelectedId(id => id && next.items.some(item => item.id === id) ? id : '')
        } catch (cause) {
            if (controller.signal.aborted || !active.current) return
            if (cause instanceof FindingsError && [401, 403, 404].includes(cause.status)) {
                loaded.current = null
                setPage(null)
                setSelectedId('')
            }
            setError(cause instanceof Error ? cause.message : 'Findings unavailable. Pull down to retry.')
        } finally {
            if (read.current === controller) { read.current = null; setPending(null) }
        }
    }, [settings])
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') { active.current = false; read.current?.abort() }
            setForeground(state === 'active')
        })
        return () => subscription.remove()
    }, [])
    useEffect(() => {
        active.current = focused && foreground
        if (!active.current) { setPending(null); return }
        void load(loaded.current ? 'background' : 'initial')
        return () => { active.current = false; read.current?.abort(); read.current = null }
    }, [focused, foreground, load])
    useEffect(() => {
        if (!focused || !foreground) return
        const timer = setInterval(() => void load('background'), 30_000)
        return () => clearInterval(timer)
    }, [focused, foreground, load])

    function top() { nearEnd.current = false; scroll.current?.scrollToOffset({ offset: 0, animated: false }) }
    const filtered = useMemo(() => filterFindings(page?.items || [], query, status), [page, query, status])
    const selected = page?.items.find(item => item.id === selectedId)
    const caseRef = selected ? findingCaseRef(selected) : undefined
    const available = !!page && page.scope === findingsScope(settings) && focused && foreground
    const more = !!page?.nextCursor && !error && !selected && focused && foreground
    const searching = !!query.trim() || !!status
    // A page without new matches may leave the list height unchanged, so
    // FlatList won't send another end event until we find a match.
    useEffect(() => {
        if (!more || pending || (!searching && filtered.length && !nearEnd.current)) return
        const timer = setTimeout(() => {
            if (searching || !filtered.length || nearEnd.current) void load('more')
        }, 300)
        return () => clearTimeout(timer)
    }, [more, pending, filtered.length, load, searching, query, status])
    if (selected) return <Screen title='Findings' refreshing={pending === 'manual'} onRefresh={() => void load('manual')}
        left={<Pressable accessibilityRole='button' accessibilityLabel='Back to findings' hitSlop={8}
            style={{ width: 30, height: 32, justifyContent: 'center' }} onPress={() => { setSelectedId(''); top() }}>
            <ChevronLeft size={23} color={theme.textMuted} />
        </Pressable>}>
        <InlineNotice message={error} />
        <GlassCard style={{ gap: 10 }}>
            <FindingContent item={selected} />
            <Text selectable style={{ color: theme.text, lineHeight: 22 }}>{selected.recommendedAction || 'No recommended action was recorded.'}</Text>
            <View style={row}>
                {selected.actor && <PillButton label='Search actor' disabled={!available} onPress={() => { if (available && active.current) onOpenActor(selected.actor) }} />}
                {caseRef ? <PillButton label='Open case' disabled={!available} onPress={() => { if (available && active.current) onOpenCase(caseRef) }} /> : <Text style={meta}>No case yet</Text>}
            </View>
        </GlassCard>
        <FindingEvidence key={selected.id} items={selected.evidence} />
    </Screen>
    return <Screen title='Findings' scroll={false} contentStyle={{ paddingBottom: 0, paddingHorizontal: 0 }}
        right={<Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search findings'}
            accessibilityState={{ expanded: searchOpen }} hitSlop={5}
            onPress={() => {
                if (searchOpen) { Keyboard.dismiss(); setQuery(''); setStatus(undefined); top() }
                setSearchOpen(!searchOpen)
            }}
            style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}>
            {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
        </Pressable>}
        belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12, gap: 8 }}>
            <VoiceTextInput autoFocus accessibilityLabel='Search findings' value={query} maxLength={120}
                onChangeText={value => { setQuery(value); top() }} autoCorrect={false} autoCapitalize='none'
                returnKeyType='search' onSubmitEditing={Keyboard.dismiss} placeholder='Company, domain, or actor' placeholderTextColor={theme.textSoft}
                style={{ minHeight: 46, color: theme.text, backgroundColor: theme.backgroundRaised, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 16, paddingHorizontal: 14 }} />
            <View style={row}>
                {(['Open', 'Closed'] as const).map(value => <PillButton key={value} small label={value}
                    tone={status === value ? 'accent' : 'default'} onPress={() => { setStatus(status === value ? undefined : value); top() }} />)}
            </View>
        </View>}>
        <FlatList ref={scroll} data={filtered} keyExtractor={item => item.id}
            style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 168, gap: 16 }}
            keyboardShouldPersistTaps='handled' keyboardDismissMode='on-drag' indicatorStyle={theme.isLight ? 'black' : 'white'}
            refreshing={pending === 'manual'} onRefresh={() => void load('manual')}
            onScroll={({ nativeEvent: event }) => {
                nearEnd.current = event.contentSize.height - event.contentOffset.y <= event.layoutMeasurement.height * 1.75
            }}
            onContentSizeChange={() => { nearEnd.current = false }}
            onEndReachedThreshold={0.75} onEndReached={() => {
                nearEnd.current = true
                if (more && !pending && page === loaded.current) void load('more')
            }}
            ListHeaderComponent={error ? <InlineNotice message={error} /> : null}
            ListEmptyComponent={page && !more && !error ? <Text style={meta}>{page.items.length ? 'No findings match this filter.' : 'No recent findings.'}</Text> : null}
            ListFooterComponent={<View style={{ height: 24 }}>
                {(pending === 'initial' || pending === 'more') && <ActivityIndicator color={theme.accent} />}
            </View>}
            renderItem={({ item }) => <Pressable accessibilityRole='button' disabled={!available}
                style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}
                onPress={() => { if (active.current) { Keyboard.dismiss(); setSelectedId(item.id) } }}>
                <GlassCard style={{ gap: 10 }}><FindingContent item={item} /></GlassCard>
            </Pressable>}
        />
    </Screen>
}

function FindingContent({ item }: { item: Finding }) {
    const theme = useAppTheme()
    const severity = item.severity.toLowerCase()
    const color = severity === 'low' ? theme.success : severity === 'medium' ? theme.warning
        : severity === 'high' || severity === 'critical' ? theme.danger : theme.textMuted
    const meta = { color: theme.textMuted, fontSize: 13 }
    return <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Text style={{ flex: 1, color: theme.text, fontWeight: '600', fontSize: 18 }}>{item.title}</Text>
            <Text style={meta}>{item.status}</Text>
            {!!severity && <Text style={{ color, backgroundColor: color + '1A', borderRadius: 12, overflow: 'hidden',
                paddingHorizontal: 10, paddingVertical: 4, fontWeight: '600', fontSize: 12 }}>
                {severity[0].toUpperCase() + severity.slice(1)}
            </Text>}
        </View>
        {!!item.summary && <Text style={{ color: theme.text, lineHeight: 22 }}>{item.summary}</Text>}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text style={[meta, { flex: 1, fontVariant: ['tabular-nums'] }]}>{findingTime(item.observedAt)}</Text>
            <Text style={meta} accessibilityLabel={item.evidence.length + ' evidence ' + (item.evidence.length === 1 ? 'record' : 'records')}>{item.evidence.length}</Text>
            <BookOpen size={15} color={theme.textMuted} />
        </View>
    </>
}
