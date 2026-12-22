import { useEffect, useMemo, useRef, useState } from 'react'
import { ThreatSearchInput, type HintControl } from './ThreatSearchInput'
import { ActivityIndicator, AppState, Keyboard, Linking, Pressable, ScrollView, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import { Search, X } from 'lucide-react-native'
import type { AppSettings } from '../types'
import { changeSavedThreatSearch, loadSavedThreatSearches, searchThreatIntel, savedSearchMutationOutcome, threatAccountKey, ThreatRefreshBudget, type SavedThreatSearch, type ThreatSearchResult } from '../lib/threat-search'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { spacing } from '../theme/tokens'
import { IntelFeed, type IntelFeedControl } from './IntelFeed'
import { useAppTheme } from '../theme/context'

const SUGGESTED_SEARCHES = ['APT29', 'APT42', 'APT28 · Fancy Bear', 'APT1 · Comment Crew', 'APT41', 'Cozy Bear', 'Fancy Bear', 'Sandworm Team', 'Wizard Spider', 'Lazarus Group']
const SUGGESTION_GAP = 8
type SuggestionItem = { label: string; index: number; width: number }

function packSuggestions(labels: string[], widths: Record<string, number>, availableWidth: number) {
    if (!labels.length || availableWidth <= 0 || labels.some(label => !widths[label])) return []
    const items: SuggestionItem[] = labels.map((label, index) => ({ label, index, width: widths[label] }))
    if (items.length > 14) {
        const rows: SuggestionItem[][] = []
        for (const item of [...items].sort((a, b) => b.width - a.width || a.index - b.index)) {
            const row = rows.find(candidate => candidate.reduce((sum, value) => sum + value.width, 0) + SUGGESTION_GAP * candidate.length + item.width <= availableWidth)
            if (row) row.push(item)
            else rows.push([item])
        }
        return rows.map(row => row.sort((a, b) => a.index - b.index).map(item => item.label))
    }

    const memo = new Map<number, { rows: SuggestionItem[][]; firstRowWidth: number }>()
    function solve(mask: number): { rows: SuggestionItem[][]; firstRowWidth: number } {
        if (!mask) return { rows: [], firstRowWidth: 0 }
        const cached = memo.get(mask)
        if (cached) return cached
        const firstIndex = items.findIndex((_, index) => (mask & (1 << index)) !== 0)
        const remaining = items.map((item, index) => ({ item, index })).filter(({ index }) => index !== firstIndex && (mask & (1 << index)) !== 0)
        let best: { rows: SuggestionItem[][]; firstRowWidth: number } | null = null
        function consider(rowMask: number, rowItems: SuggestionItem[], rowWidth: number) {
            const tail = solve(mask ^ rowMask)
            const candidate = { rows: [rowItems, ...tail.rows], firstRowWidth: rowWidth }
            const candidateCount = candidate.rows.length
            const bestCount = best?.rows.length ?? Infinity
            const candidateItemCount = candidate.rows[0].length
            const bestItemCount = best?.rows[0].length ?? -1
            const candidateFill = rowWidth
            const bestFill = best ? best.firstRowWidth : -1
            const tieBreak = best && rowItems.map(item => item.index).join(',').localeCompare(best.rows[0].map(item => item.index).join(',')) < 0
            const improvesRows = candidateCount < bestCount
            const improvesItemCount = candidateCount === bestCount && candidateItemCount > bestItemCount
            const improvesFill = candidateCount === bestCount && candidateItemCount === bestItemCount && candidateFill > bestFill
            const improvesTie = candidateCount === bestCount && candidateItemCount === bestItemCount && candidateFill === bestFill && tieBreak
            if (improvesRows || improvesItemCount || improvesFill || improvesTie) best = candidate
        }
        function enumerate(position: number, rowItems: SuggestionItem[], rowWidth: number, rowMask: number) {
            if (position === remaining.length) {
                consider(rowMask, rowItems, rowWidth)
                return
            }
            enumerate(position + 1, rowItems, rowWidth, rowMask)
            const { item, index } = remaining[position]
            const nextWidth = rowWidth + SUGGESTION_GAP + item.width
            if (nextWidth <= availableWidth) enumerate(position + 1, [...rowItems, item], nextWidth, rowMask | (1 << index))
        }
        const first = items[firstIndex]
        enumerate(0, [first], first.width, 1 << firstIndex)
        best ||= { rows: [[first]], firstRowWidth: first.width }
        memo.set(mask, best)
        return best
    }

    const fullMask = (1 << items.length) - 1
    return solve(fullMask).rows.map(row => row.sort((a, b) => a.index - b.index).map(item => item.label))
}

export function ThreatSearchScreen({ settings, initialQuery = '', guestProfile, covered = false, onLogin }: { covered?: boolean; settings: AppSettings; initialQuery?: string; guestProfile?: React.ReactNode; onLogin?: () => void }) {
    return <AccountThreatSearch key={`${threatAccountKey(settings)}:${initialQuery}`} settings={settings} initialQuery={initialQuery} guestProfile={guestProfile} covered={covered} onLogin={onLogin} />
}
function AccountThreatSearch({ settings, initialQuery, guestProfile, covered, onLogin }: { covered: boolean; settings: AppSettings; initialQuery: string; guestProfile?: React.ReactNode; onLogin?: () => void }) {
    const theme = useAppTheme()
    const hint = useRef<HintControl>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [viewportTop, setViewportTop] = useState(0)
    const resultsScroll = useRef<ScrollView>(null)
    const feed = useRef<IntelFeedControl>(null)
    const viewportHeight = useRef(0)
    const fieldBottom = useRef(0)
    const [query, setQuery] = useState(initialQuery)
    const focused = useIsFocused(), [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [result, setResult] = useState<ThreatSearchResult | null>(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [autoRefreshPaused, setAutoRefreshPaused] = useState(false)
    const [saved, setSaved] = useState<SavedThreatSearch[]>([])
    const [savedError, setSavedError] = useState('')
    const [savedBusy, setSavedBusy] = useState(false)
    const [savedRevision, setSavedRevision] = useState(0)
    const [feedRevision, setFeedRevision] = useState(0)
    const [view, setView] = useState<'activity' | 'sources' | 'techniques' | 'targets'>('activity')
    const [limit, setLimit] = useState(20)
    const [suggestionAreaWidth, setSuggestionAreaWidth] = useState(0)
    const [suggestionWidths, setSuggestionWidths] = useState<Record<string, number>>({})
    const lifecycle = useRef(0)
    const active = useRef(focused && foreground)
    active.current = focused && foreground
    const attempt = useRef(0)
    const request = useRef<AbortController | null>(null)
    const mutation = useRef<AbortController | null>(null)
    const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const refreshBudget = useRef(new ThreatRefreshBudget())
    useEffect(() => { active.current = true; return () => { active.current = false; attempt.current += 1; request.current?.abort(); mutation.current?.abort(); refreshBudget.current.cancel(); if (pollTimer.current) clearTimeout(pollTimer.current) } }, [])
    useEffect(() => {
        const listener = AppState.addEventListener('change', state => {
            if (state !== 'active') { active.current = false; pause() }
            setForeground(state === 'active')
        })
        return () => listener.remove()
    }, [])
    useEffect(() => {
        active.current = focused && foreground
        if (!active.current) pause()
        return () => { active.current = false; lifecycle.current++; attempt.current++; request.current?.abort(); mutation.current?.abort(); refreshBudget.current.cancel(); if (pollTimer.current) clearTimeout(pollTimer.current) }
    }, [focused, foreground])
    const pendingLookup = useRef(initialQuery)
    useEffect(() => {
        if (!focused || !foreground || !pendingLookup.current) return
        const lookup = pendingLookup.current
        const frame = requestAnimationFrame(() => {
            if (!active.current) return
            pendingLookup.current = ''
            void search(lookup)
        })
        return () => cancelAnimationFrame(frame)
    }, [focused, foreground])
    function pause() {
        lifecycle.current++; attempt.current++; request.current?.abort(); mutation.current?.abort(); refreshBudget.current.cancel()
        if (pollTimer.current) clearTimeout(pollTimer.current)
        setResult(null); setSaved([]); setBusy(false); setSavedBusy(false); setError(''); setSavedError(''); setAutoRefreshPaused(true)
    }
    useEffect(() => {
        if (guestProfile || !focused || !foreground) return
        const controller = new AbortController()
        let current = true
        const timeout = setTimeout(() => controller.abort(), 15000)
        setSavedError('')
        void loadSavedThreatSearches(settings, controller.signal).then(rows => { if (active.current && current && !controller.signal.aborted) setSaved(rows) })
            .catch(() => { if (active.current && current) setSavedError(settings.impersonationToken ? 'Return to your own account to manage saved searches.' : 'Saved searches are unavailable. Please try again.') })
            .finally(() => clearTimeout(timeout))
        const interval = setInterval(() => setSavedRevision(revision => revision + 1), 30_000)
        return () => { current = false; controller.abort(); clearTimeout(timeout); clearInterval(interval) }
    }, [savedRevision, focused, foreground, guestProfile])
    function cancel(clear = false) {
        attempt.current += 1; request.current?.abort(); refreshBudget.current.cancel(); setAutoRefreshPaused(true); if (pollTimer.current) clearTimeout(pollTimer.current); setBusy(false)
        if (clear) { setQuery(''); setResult(null); setError('') }
    }
    async function search(value = query, automatic = false) {
        if (!active.current) return
        if (guestProfile && !automatic) {
            Keyboard.dismiss()
            setSearchOpen(true)
            resultsScroll.current?.scrollTo({ y: 0, animated: false })
        }
        if (!automatic) { refreshBudget.current.start(value); setAutoRefreshPaused(false) }
        request.current?.abort()
        if (pollTimer.current) clearTimeout(pollTimer.current)
        const controller = new AbortController()
        request.current = controller
        const id = ++attempt.current
        setQuery(value); setBusy(true); setError('')
        if (!result || result.query.toLowerCase() !== value.trim().toLowerCase()) setResult(null)
        const timeout = setTimeout(() => controller.abort(), 20000)
        try {
            const next = await searchThreatIntel(settings, value, controller.signal)
            if (active.current && attempt.current === id && !controller.signal.aborted) { setResult(next); setLimit(20) }
        } catch (cause) {
            if (active.current && attempt.current === id) setError(controller.signal.aborted ? 'Search timed out. Try again.' : cause instanceof Error ? cause.message : 'Threat search is unavailable.')
        } finally { if (active.current && attempt.current === id) setBusy(false); clearTimeout(timeout) }
    }
    useEffect(() => {
        if (!result?.refreshAfterSeconds || ['ready', 'unavailable', 'blocked_unsafe_target'].includes(result.status)) return
        if (!refreshBudget.current.take(result.query)) { setAutoRefreshPaused(true); return }
        pollTimer.current = setTimeout(() => void search(result.query, true), result.refreshAfterSeconds * 1000)
        return () => { if (pollTimer.current) clearTimeout(pollTimer.current) }
    }, [result])
    async function changeSaved(value: string, save: boolean) {
        if (savedBusy || !active.current || settings.impersonationToken || settings.impersonatingUserId) return
        const controller = new AbortController(), generation = lifecycle.current
        mutation.current = controller
        const outcome = () => savedSearchMutationOutcome({ visible: active.current, generation, currentGeneration: lifecycle.current, currentRequest: mutation.current === controller, aborted: controller.signal.aborted })
        const unconfirmed = 'The saved-search change could not be confirmed. Refresh saved searches before trying again.'
        const timeout = setTimeout(() => controller.abort(), 15000)
        setSavedBusy(true); setSavedError('')
        try {
            await changeSavedThreatSearch(settings, value, save, controller.signal)
            if (outcome() === 'apply') setSavedRevision(revision => revision + 1)
            else if (outcome() === 'unconfirmed') setSavedError(unconfirmed)
        } catch (cause) { if (outcome() !== 'ignore') setSavedError(controller.signal.aborted ? unconfirmed : cause instanceof Error ? cause.message : unconfirmed) }
        finally { if (active.current && mutation.current === controller) setSavedBusy(false); clearTimeout(timeout) }
    }
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 21 }
    const heading = { color: theme.text, fontSize: 17, fontWeight: '700' as const }
    const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 }
    const suggestions = SUGGESTED_SEARCHES
    const suggestionRows = useMemo(() => packSuggestions(suggestions, suggestionWidths, suggestionAreaWidth), [suggestions, suggestionWidths, suggestionAreaWidth])
    const evidence = (url: string | null) => url ? <PillButton small label='Open source' onPress={() => { void Linking.openURL(url).catch(() => setError('Unable to open this source.')) }} /> : null
    const field = (
        <View onLayout={({ nativeEvent: { layout } }) => { fieldBottom.current = layout.y + layout.height }}
            style={{ minHeight: 50, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surface, borderRadius: 18, paddingLeft: 14, paddingRight: 8 }}>
            <ThreatSearchInput ref={hint} autoFocus={!!guestProfile && !query} active={focused && foreground && !covered} accessibilityLabel='Threat search query' value={query} onChangeText={value => { cancel(); setQuery(value); setResult(null); setError('') }} onSubmitEditing={() => { if (!busy && query.trim().length >= 2) void search() }} placeholderTextColor={theme.textSoft} autoCapitalize='none' autoCorrect={false} maxLength={200} returnKeyType='search' style={{ flex: 1, minHeight: 48, color: theme.text, paddingVertical: 8 }} />
            {!!query && <Pressable accessibilityRole='button' accessibilityLabel='Clear search' onPress={() => { cancel(!busy); setQuery(''); setResult(null); setError('') }} hitSlop={8} style={{ padding: 5 }}><X size={18} color={theme.textMuted} /></Pressable>}
            {!!query.trim() && <Pressable accessibilityRole='button' accessibilityLabel='Search threat intelligence' disabled={busy || query.trim().length < 2} onPress={() => void search()} hitSlop={8} style={{ padding: 5, opacity: busy || query.trim().length < 2 ? 0.45 : 1 }}><Search size={19} color={theme.accent} /></Pressable>}
        </View>
    )
    const results = result && <>
        <GlassCard style={{ gap: 10 }}>
            <Text accessibilityRole='header' style={heading}>{result.query}</Text>
            <Text style={text}>{result.status.replaceAll('_', ' ')}{result.generatedAt ? ` · ${new Date(result.generatedAt).toLocaleString()}` : ''}</Text>
            {(result.catalogOnly || result.mode === 'seeded') && <InlineNotice message='Catalog identity only. Recent activity evidence is not available for this match.' />}
            {!!result.summary && <Text selectable style={text}>{result.summary}</Text>}
            {!!result.aliases.length && <Text style={text}>Also known as: {result.aliases.join(', ')}</Text>}
            {result.candidates.map((candidate, index) => <View key={`${candidate.name}:${index}`} style={{ gap: 6 }}><Text style={heading}>{candidate.name}</Text><Text selectable style={text}>{candidate.description}</Text>{evidence(candidate.url)}</View>)}
            {result.notes.map((note, index) => <Text selectable key={index} style={text}>{note}</Text>)}
            {!guestProfile && !saved.length && <PillButton small label={savedBusy ? 'Updating…' : 'Save current search'} disabled={savedBusy || busy || !!settings.impersonationToken || !!settings.impersonatingUserId} onPress={() => void changeSaved(result.query, true)} />}
            {autoRefreshPaused && !['ready', 'unavailable', 'blocked_unsafe_target'].includes(result.status) && <Text style={text}>Automatic refresh is paused. Refresh the result to check again.</Text>}
            <PillButton small label='Refresh result' disabled={busy} onPress={() => void search(result.query)} />
        </GlassCard>
        <View style={row}>{(['activity', 'sources', 'techniques', 'targets'] as const).map(tab => <PillButton key={tab} small label={`${tab[0].toUpperCase()}${tab.slice(1)} · ${result[tab].length}`} tone={view === tab ? 'accent' : 'default'} onPress={() => { setView(tab); setLimit(20) }} />)}</View>
        <GlassCard style={{ gap: 16 }}>
            {!result[view].length && <Text style={text}>No {view} returned for this result.</Text>}
            {view === 'activity' && result.activity.slice(0, limit).map((item, index) => <View key={index} style={{ gap: 6 }}><Text style={heading}>{item.title}</Text><Text style={text}>{item.date}{item.reviewState ? ` · ${item.reviewState}` : ''}{item.corroboration ? ` · ${item.corroboration}` : ''}</Text><Text selectable style={text}>{item.detail}</Text>{!!item.sourceIds.length && <Text selectable style={text}>Sources: {item.sourceIds.join(', ')}</Text>}{evidence(item.url)}</View>)}
            {view === 'sources' && result.sources.slice(0, limit).map((source, index) => <View key={`${source.id}:${index}`} style={{ gap: 6 }}><Text style={heading}>{source.name || source.id}</Text><Text style={text}>{source.type}{source.collectedAt ? ` · ${source.collectedAt}` : ''}</Text>{!!source.provenance && <Text selectable style={text}>{source.provenance}</Text>}{evidence(source.url)}</View>)}
            {view === 'techniques' && result.techniques.slice(0, limit).map((item, index) => <View key={index} style={{ gap: 6 }}><Text style={heading}>{item.attackId} {item.name}</Text><Text style={text}>{item.tactic}</Text><Text selectable style={text}>{item.detail}</Text>{!!item.sourceIds.length && <Text selectable style={text}>Sources: {item.sourceIds.join(', ')}</Text>}</View>)}
            {view === 'targets' && result.targets.slice(0, limit).map((item, index) => <View key={index} style={{ gap: 6 }}><Text style={heading}>{item.sector}</Text><Text style={text}>{item.regions.join(', ')}</Text><Text selectable style={text}>{item.rationale}</Text></View>)}
            {result[view].length > limit && <PillButton small label='Show 20 more' onPress={() => setLimit(value => value + 20)} />}
        </GlassCard>
    </>

    if (guestProfile) {
        function toggleSearch() {
            if (searchOpen) {
                Keyboard.dismiss()
                cancel(true)
            }
            setSearchOpen(!searchOpen)
        }
        const actions = <View style={{ flexDirection: 'row', gap: 10 }}>
            <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search'}
                accessibilityState={{ expanded: searchOpen }} hitSlop={5} onPress={toggleSearch}
                style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}>
                {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
            </Pressable>
            {guestProfile}
        </View>
        const panel = searchOpen && <View pointerEvents='box-none' style={{ position: 'absolute', top: viewportTop, left: 0, right: 0, bottom: 0 }}>
            <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md, backgroundColor: theme.background }}>
                {field}
                {busy && <ActivityIndicator style={{ marginTop: spacing.md }} color={theme.accent} />}
                {!!error && <InlineNotice message={error} />}
            </View>
            {results && <ScrollView ref={resultsScroll} keyboardShouldPersistTaps='handled' style={{ backgroundColor: theme.background }}
                contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.md, paddingBottom: 168 }}>
                {results}
            </ScrollView>}
        </View>
        return <Screen title='Feed' right={actions} overlay={panel}
            onViewportLayout={event => { setViewportTop(event.nativeEvent.layout.y); viewportHeight.current = event.nativeEvent.layout.height }}
            onScroll={({ nativeEvent }) => {
                hint.current?.onScroll(true)
                if (!searchOpen && nativeEvent.contentOffset.y + viewportHeight.current >= nativeEvent.contentSize.height - 500) feed.current?.loadMore()
            }}
            refreshing={false} onRefresh={() => { setSavedRevision(revision => revision + 1); setFeedRevision(revision => revision + 1) }}>
            {focused && foreground && <IntelFeed ref={feed} settings={settings} revision={feedRevision} onSearch={search} onLogin={onLogin} />}
        </Screen>
    }

    return <Screen title='Threat search'
        onViewportLayout={event => { viewportHeight.current = event.nativeEvent.layout.height }}
        onScroll={({ nativeEvent }) => {
            hint.current?.onScroll(nativeEvent.contentOffset.y < fieldBottom.current)
            if (nativeEvent.contentOffset.y + viewportHeight.current >= nativeEvent.contentSize.height - 500) feed.current?.loadMore()
        }}
        refreshing={savedBusy} onRefresh={() => { setSavedRevision(revision => revision + 1); setFeedRevision(revision => revision + 1) }}>
        <GlassCard style={{ gap: 12 }}>
            {field}
            {!!error && <InlineNotice message={error} />}
        </GlassCard>
        {saved.length > 0 ? <GlassCard style={{ gap: 10 }}>
            <Text style={heading}>Saved searches</Text>
            {!!savedError && <InlineNotice message={savedError} />}
            <View style={row}>{saved.map(item => <View key={item.query} style={{ gap: 4 }}><PillButton small label={item.query} onPress={() => void search(item.query)} /><PillButton small label={`Remove ${item.query}`} disabled={savedBusy} onPress={() => void changeSaved(item.query, false)} /></View>)}</View>
            <View style={row}><PillButton small label={savedBusy ? 'Updating…' : 'Save current search'} disabled={savedBusy || !result || busy || !!settings.impersonationToken || !!settings.impersonatingUserId} onPress={() => void changeSaved(result?.query || query, true)} /></View>
        </GlassCard> : !result && !query.trim() ? <GlassCard style={{ gap: 10 }}>
            <Text style={heading}>Suggested searches</Text>
            <View style={{ width: '100%', gap: SUGGESTION_GAP }} onLayout={event => {
                const width = event.nativeEvent.layout.width
                setSuggestionAreaWidth(current => Math.abs(current - width) < 0.5 ? current : width)
            }}>
                {!suggestionRows.length && <View
                    pointerEvents='none'
                    accessibilityElementsHidden
                    importantForAccessibility='no-hide-descendants'
                    style={{ position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', flexWrap: 'wrap', opacity: 0 }}
                >
                    {suggestions.map(item => <View key={item} collapsable={false} onLayout={event => {
                        const width = event.nativeEvent.layout.width
                        setSuggestionWidths(current => Math.abs((current[item] || 0) - width) < 0.5 ? current : { ...current, [item]: width })
                    }}><PillButton small singleLine label={item} onPress={() => {}} /></View>)}
                </View>}
                {suggestionRows.map((items, rowIndex) => <View key={`suggestion-row-${rowIndex}`} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: SUGGESTION_GAP }}>
                    {items.map(item => <PillButton key={item} small singleLine label={item} disabled={busy} onPress={() => void search(item.split(' · ')[0])} />)}
                </View>)}
            </View>
            {!!savedError && <InlineNotice message={savedError} />}
        </GlassCard> : null}
        {results}
        {!query.trim() && !result && <IntelFeed ref={feed} settings={settings} revision={feedRevision} onSearch={search} />}
    </Screen>
}
