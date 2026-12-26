import { Clock, FileText, PenLine, ArrowDownAZ, CalendarDays, Search, Plus, X } from 'lucide-react-native'
import { Text } from '../../components/LocalizedText'
import { VoiceTextInput } from '../../components/VoiceTextInput'
import { useAppTheme } from '../../theme/context'
import { findingTime } from '../../lib/findings'
import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useIsFocused } from '@react-navigation/native'
import { Alert, AppState, Pressable, ScrollView, View } from 'react-native'
import { Screen, InlineNotice, PillButton } from '../../components/ui'
import { MarkdownView } from '../../components/MarkdownView'
import type { AppSettings } from '../../types'
import { accountScope, filterContent, type ContentKind } from './contracts'
import { createPublishingApi, type PublishingApi } from './api'
import { PublishingDesk } from './desk'
import type { PublishingDigest } from './intents'
import { PublishingEditor } from './PublishingEditor'
import { PublishingText } from './ui'

export type PublishingServices = { api?: PublishingApi; digest?: PublishingDigest }
export function PublishingScreen({ settings, kind, services }: { settings: AppSettings; kind: ContentKind; services?: PublishingServices }) {
    const theme = useAppTheme()
    const articles = kind === 'articles'
    const [searchOpen, setSearchOpen] = useState(false)
    const focused = useIsFocused()
    const scope = accountScope(settings)
    const desk = useMemo(() => new PublishingDesk({ ...settings }, kind, services?.api || createPublishingApi(settings, kind), services?.digest), [scope, kind, services?.api, services?.digest])
    const [, rerender] = useReducer(value => value + 1, 0)
    const [search, setSearch] = useState('')
    const [sort, setSort] = useState<'newest' | 'title'>('newest')
    const [pulling, setPulling] = useState(false)
    const [page, setPage] = useState(0)
    const scroll = useRef<ScrollView>(null)
    const state = desk.state
    const host = state.host
    useEffect(() => desk.subscribe(rerender), [desk])
    useEffect(() => {
        const sync = (active: boolean) => { if (focused && active) desk.activate(); else desk.hide() }
        sync(AppState.currentState === 'active')
        const subscription = AppState.addEventListener('change', next => sync(next === 'active'))
        return () => { subscription.remove(); desk.hide() }
    }, [desk, focused])
    useEffect(() => { setSearch(''); setSearchOpen(false); setPage(0) }, [scope, kind])
    useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }) }, [state.mode, state.selected?.id])
    const filtered = filterContent(state.items, search, sort)
    const pages = Math.max(1, Math.ceil(filtered.length / 20))
    const currentPage = Math.min(page, pages - 1)
    const ready = desk.canRead(host)
    const label = kind === 'articles' ? 'Articles' : 'Thoughts'
    function reviewedUnknown() {
        if (!ready || !state.unknown?.reviewed) return
        Alert.alert('Finish reviewing the uncertain operation?', 'The displayed data does not prove which request saved it. This acknowledgment enables editing; it does not retry the operation or create a save receipt. Keep your draft for comparison.', [
            { text: 'Continue review', style: 'cancel' }, { text: 'I reviewed the result', onPress: () => desk.acknowledge(host) },
        ])
    }
    useEffect(() => {
        if (!focused || state.mode !== 'list' || searchOpen) return
        const timer = setInterval(() => {
            if (AppState.currentState === 'active' && desk.canRead(host) && !state.unknown && !desk.hasDraftChanges()) void desk.refresh(false, host)
        }, 60000)
        return () => clearInterval(timer)
    }, [articles, focused, desk, host, state.mode, searchOpen])
    function action(label: string, Icon: typeof Search, press: () => void, disabled = false) {
        return <Pressable accessibilityRole='button' accessibilityLabel={label} disabled={disabled} onPress={press}
            style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.45 : 1 }}>
            <Icon size={19} color={theme.text} />
        </Pressable>
    }
    return <Screen title={label} scrollViewRef={scroll}
        onRefresh={() => { if (ready) { setPulling(true); void desk.refresh(true, host).finally(() => setPulling(false)) } }}
        refreshing={pulling || (!state.loaded && state.pending === 'read')}
        onScroll={state.mode === 'list' ? ({ nativeEvent: e }) => {
            if (currentPage + 1 < pages && e.contentOffset.y + e.layoutMeasurement.height > e.contentSize.height - 300) setPage(currentPage + 1)
        } : undefined}
        right={state.mode === 'list' && <View key={`toolbar:${host}`} style={{ flexDirection: 'row', gap: 8 }}>
            {action(searchOpen ? 'Close search' : 'Search ' + kind, searchOpen ? X : Search, () => { setSearchOpen(!searchOpen); setSearch(''); setPage(0); scroll.current?.scrollTo({ y: 0 }) })}
            {action(sort === 'newest' ? 'Sort by title' : 'Newest first', sort === 'newest' ? ArrowDownAZ : CalendarDays, () => { setSort(sort === 'newest' ? 'title' : 'newest'); setPage(0); scroll.current?.scrollTo({ y: 0 }) })}
            {action(articles ? 'Create article' : 'Create thought', Plus, () => desk.startCreate(host), !desk.canEdit(host) || desk.hasDraftChanges())}
        </View>}>
        <InlineNotice message={state.error} />
        <InlineNotice tone='info' message={state.access?.warning} />
        <InlineNotice tone='success' message={state.notice} />
        {state.pending === 'write' && <InlineNotice tone='info' message='Saving…' />}
        {state.unknown && <View style={{ gap: 12 }}>
            <InlineNotice message='Save status unknown. Pull down to review the result.' />
            <PublishingText heading>Retained submission</PublishingText>
            <PublishingText muted>{state.unknown.intent.action} · {state.unknown.intent.id || 'Thought ID not received'}</PublishingText>
            {state.unknown.mutation && state.unknown.intent.action !== 'delete' ? <MarkdownView source={state.unknown.mutation.draft.body} /> : <PublishingText muted>Only the unresolved action and content fingerprint were retained after leaving this editor; no full draft is stored.</PublishingText>}
            {state.unknown.reviewed && <>
                <PublishingText heading>Current service result</PublishingText>
                <PublishingText>{state.unknown.missing ? 'The selected record was not found. This is not an original delete receipt.' : state.unknown.matches.length ? 'Matching saved content was found. Its presence is not a receipt for this request.' : 'No matching record was found in this workspace. Another workspace may own a conflicting title.'}</PublishingText>
                {state.unknown.matches.map(item => <View key={item.id} style={{ gap: 8 }}><PublishingText muted>{item.id} · {item.title}</PublishingText><MarkdownView source={item.body || ''} /></View>)}
                <View key={`ack:${host}`}><PillButton label='Acknowledge reviewed result' onPress={reviewedUnknown} disabled={!ready} /></View>
            </>}
        </View>}
        {state.mode !== 'list' ? <PublishingEditor desk={desk} /> : <>
            {searchOpen && <VoiceTextInput key={host} autoFocus accessibilityLabel={'Search ' + kind} placeholder='Search titles or IDs'
                value={search} onChangeText={text => { setSearch(text); setPage(0) }} placeholderTextColor={theme.textSoft}
                style={{ color: theme.text, backgroundColor: theme.surface, borderRadius: 14, padding: 12, minHeight: 46 }} />}
            {state.loaded && !filtered.length && <View style={{ alignItems: 'center', gap: 12, paddingTop: 96 }}>
                {articles ? <FileText size={32} color={theme.textMuted} /> : <PenLine size={32} color={theme.textMuted} />}
                <PublishingText muted>{search ? 'No matching ' + kind : 'No ' + kind + ' yet'}</PublishingText>
            </View>}
            <View style={{ gap: 10 }}>
                {filtered.slice(0, (currentPage + 1) * 20).map(item => {
                    const date = item.updatedAt || item.createdAt
                    return <Pressable key={item.id} accessibilityRole='button' disabled={!ready || !!state.unknown} onPress={() => void desk.select(item.id, host)}
                        style={({ pressed }) => ({ padding: 16, gap: 8, backgroundColor: pressed ? theme.surfaceStrong : theme.surface, borderRadius: 18, borderWidth: 1, borderColor: theme.surfaceBorderSoft })}>
                        <Text numberOfLines={articles ? 3 : 5} style={{ color: theme.text, fontSize: 16, fontWeight: articles ? '600' : '400' }}>{item.title || item.id}</Text>
                        {!!item.description && <Text numberOfLines={2} style={{ color: theme.textMuted, lineHeight: 20 }}>{item.description}</Text>}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            {date && Number.isFinite(Date.parse(date)) && <Text style={{ color: theme.textMuted, fontSize: 12, marginRight: 'auto' }}>{findingTime(date).slice(0, -3)}</Text>}
                            {item.words !== undefined && <><FileText color={theme.textMuted} size={14} /><Text accessibilityLabel={item.words + ' words'} style={{ color: theme.textMuted, fontSize: 12 }}>{item.words}</Text></>}
                            {item.minutes !== undefined && <><Clock color={theme.textMuted} size={14} /><Text style={{ color: theme.textMuted, fontSize: 12 }}>{item.minutes} min</Text></>}
                        </View>
                    </Pressable>
                })}
            </View>
        </>}
    </Screen>
}
