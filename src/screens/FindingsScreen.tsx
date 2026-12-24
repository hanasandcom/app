import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Search, X } from 'lucide-react-native'
import { ActivityIndicator, AppState, FlatList, Keyboard, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen, SectionTitle } from '../components/ui'
import { FindingEvidence, time } from '../components/FindingEvidence'
import { useAppTheme } from '../theme/context'
import { filterFindings, findingCaseRef, findingsScope, FindingsError, readFindingsList, type Finding, type FindingCaseRef, type FindingsList } from '../lib/findings'

type Props = { settings: AppSettings; onOpenCase: (ref: FindingCaseRef) => void; onOpenActor: (name: string) => void }
export function FindingsScreen(props: Props) { return <WorkspaceFindings key={findingsScope(props.settings)} {...props} /> }
function WorkspaceFindings({ settings, onOpenCase, onOpenActor }: Props) {
    const theme = useAppTheme(), focused = useIsFocused(), scroll = useRef<FlatList<Finding>>(null)
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [page, setPage] = useState<FindingsList | null>(null)
    const loaded = useRef<FindingsList | null>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [query, setQuery] = useState(''), [reviewOnly, setReviewOnly] = useState(false)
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
        if (!active.current) { loaded.current = null; setPage(null); setSelectedId(''); return }
        void load('initial')
        return () => { active.current = false; read.current?.abort(); read.current = null }
    }, [focused, foreground, load])
    useEffect(() => {
        if (!focused || !foreground || selectedId) return
        const timer = setInterval(() => void load('background'), 30_000)
        return () => clearInterval(timer)
    }, [focused, foreground, selectedId, load])

    function top() { nearEnd.current = false; scroll.current?.scrollToOffset({ offset: 0, animated: false }) }
    const filtered = useMemo(() => filterFindings(page?.items || [], query, reviewOnly), [page, query, reviewOnly])
    const selected = page?.items.find(item => item.id === selectedId)
    const caseRef = selected ? findingCaseRef(selected) : undefined
    const available = !!page && page.scope === findingsScope(settings) && active.current
    const more = !!page?.nextCursor && !error && !selected && focused && foreground
    // A page without new matches may leave the list height unchanged, so
    // FlatList won't send another end event until we find a match.
    useEffect(() => {
        if (!more || pending || (filtered.length && !nearEnd.current)) return
        const timer = setTimeout(() => {
            if (!filtered.length || nearEnd.current) void load('more')
        }, 150)
        return () => clearTimeout(timer)
    }, [more, pending, filtered.length, load])
    if (selected) return <Screen title='Findings' refreshing={pending === 'manual'} onRefresh={() => void load('manual')}>
        <InlineNotice message={error} />
        <PillButton label='Back to findings' onPress={() => { setSelectedId(''); top() }} />
        <GlassCard style={{ gap: 10 }}>
            <SectionTitle eyebrow={`${selected.severity || 'Severity not recorded'} · ${selected.reviewState.replaceAll('_', ' ') || 'Review state not recorded'}`} title={selected.title} body={`Matched ${selected.matchedTerm}`} />
            <Text selectable style={{ color: theme.text, lineHeight: 22 }}>{selected.summary}</Text>
            <Text style={meta}>{selected.observation} · {time(selected.observedAt)}</Text>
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
                if (searchOpen) { Keyboard.dismiss(); setQuery(''); if (query) top() }
                setSearchOpen(!searchOpen)
            }}
            style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}>
            {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
        </Pressable>}
        belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
            <VoiceTextInput autoFocus accessibilityLabel='Search findings' value={query} maxLength={120}
                onChangeText={value => { setQuery(value); top() }} autoCorrect={false} autoCapitalize='none'
                returnKeyType='search' onSubmitEditing={Keyboard.dismiss} placeholder='Company, domain, or actor' placeholderTextColor={theme.textSoft}
                style={{ minHeight: 46, color: theme.text, backgroundColor: theme.backgroundRaised, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 16, paddingHorizontal: 14 }} />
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
            ListHeaderComponent={<View style={{ gap: 12 }}>
                <View style={row}>
                    <PillButton small label='All findings' tone={!reviewOnly ? 'accent' : 'default'} onPress={() => { setReviewOnly(false); top() }} />
                    <PillButton small label='Needs review' tone={reviewOnly ? 'accent' : 'default'} onPress={() => { setReviewOnly(true); top() }} />
                </View>
                {page && <Text style={meta}>{query || reviewOnly ? `${filtered.length} matching · ` : ''}{page.items.length} of {page.total} findings</Text>}
                <InlineNotice message={error} />
            </View>}
            ListEmptyComponent={page && !more && !error ? <Text style={meta}>{page.items.length ? 'No findings match this filter.' : 'No recent findings.'}</Text> : null}
            ListFooterComponent={<View style={{ height: 24 }}>
                {(pending === 'initial' || pending === 'more') && <ActivityIndicator color={theme.accent} />}
            </View>}
            renderItem={({ item }) => <GlassCard style={{ gap: 10 }}>
                <SectionTitle eyebrow={`${item.severity || 'Unspecified'} · ${item.reviewState.replaceAll('_', ' ') || 'Not recorded'}`} title={item.title} body={`Matched ${item.matchedTerm}`} />
                <Text selectable style={{ color: theme.text, lineHeight: 22 }}>{item.summary}</Text>
                <Text style={meta}>{item.observation} · {time(item.observedAt)} · {item.evidence.length} evidence records</Text>
                <PillButton label={`Investigate ${item.title}`} disabled={!available} onPress={() => { if (available && active.current) { Keyboard.dismiss(); setSelectedId(item.id) } }} />
            </GlassCard>}
        />
    </Screen>
}
