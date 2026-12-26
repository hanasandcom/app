import { ReadRetry } from '../components/ReadRetry'
import { ScrollMore } from '../components/ScrollMore'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { useEffect, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { IconAction } from '../components/CompactControls'
import { ChevronLeft, Timer, Clock, Search, Globe, X, TriangleAlert, ChevronDown, ChevronUp } from 'lucide-react-native'
import { ActivityIndicator, AppState, Pressable, View, ScrollView } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { appendTrafficPage, loadTrafficDomains, loadTrafficMetrics, loadTrafficRecords, trafficAccountKey, type TrafficMetric, type TrafficMetrics, type TrafficRecord, type TrafficRecords } from '../lib/traffic'

type Mode = 'overview' | 'recent'
type Snapshot = { key: string; loading: boolean; domains: string[] | null; metrics: TrafficMetrics | null; records: TrafficRecords | null; errors: string[] }
export function TrafficScreen({ settings, mode }: { settings: AppSettings; mode: Mode }) { return <TrafficWorkspace key={`${trafficAccountKey(settings)}:${mode}`} settings={settings} mode={mode} /> }
function TrafficWorkspace({ settings, mode }: { settings: AppSettings; mode: Mode }) {
    const theme = useAppTheme(), focused = useIsFocused(), scroll = useRef<ScrollView>(null)
    const [foreground, setForeground] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const view = mode
    const [searchOpen, setSearchOpen] = useState(false)
    const [domain, setDomain] = useState(''), [revision, setRevision] = useState(0)
    const [domainsOpen, setDomainsOpen] = useState(false), [domainQuery, setDomainQuery] = useState('')
    const [showDetailedStats, setShowDetailedStats] = useState(false)
    const [query, setQuery] = useState(''), [method, setMethod] = useState(''), [status, setStatus] = useState(''), [selected, setSelected] = useState<TrafficRecord | null>(null)
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
    const [appending, setAppending] = useState(false)
    const [appendError, setAppendError] = useState(false)
    const append = useRef<AbortController | null>(null)
    const [search, setSearch] = useState('')
    const typing = query.trim() !== search
    useEffect(() => {
        if (!typing) return
        const timer = setTimeout(() => setSearch(query.trim()), 350)
        return () => clearTimeout(timer)
    }, [query, typing])
    const key = JSON.stringify([view, domain, search, method, status])
    const domainCache = useRef<string[] | null>(null)
    domainCache.current = snapshot?.domains ?? null
    const browsingHistory = useRef(false)
    browsingHistory.current = snapshot?.key === key && (snapshot?.records?.page || 1) > 1
    const lastRefresh = useRef(revision)
    const read = useRef<AbortController | null>(null), epoch = useRef(0)
    const current = snapshot?.key === key ? snapshot : null
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 20 }, row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 }
    const loading = typing || !current || current.loading, records = current?.records
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') { epoch.current++; read.current?.abort(); append.current?.abort() }
            setForeground(state === 'active')
        })
        return () => subscription.remove()
    }, [])
    useEffect(() => {
        append.current?.abort()
        append.current = null
        setAppending(false)
        setAppendError(false)
        if (!focused || !foreground) { epoch.current++; read.current?.abort(); return }
        if (typing) return
        // Keep the scroll position and older pages on resume. A pull explicitly starts over.
        if (browsingHistory.current && lastRefresh.current === revision) {
            setSnapshot(old => old?.loading ? { ...old, loading: false } : old)
            return () => { append.current?.abort() }
        }
        lastRefresh.current = revision
        const controller = new AbortController(), generation = ++epoch.current
        read.current = controller
        setSnapshot(previous => ({ key, loading: true, domains: previous?.domains || null, metrics: previous?.key === key ? previous.metrics : null, records: previous?.key === key ? previous.records : null, errors: [] }))
        const domainsRequest = (search || method || status) && domainCache.current
            ? Promise.resolve(domainCache.current) : loadTrafficDomains(settings, controller.signal)
        void Promise.allSettled([domainsRequest, view === 'overview' ? loadTrafficMetrics(settings, domain, controller.signal) : Promise.resolve(null), loadTrafficRecords(settings, { domain, search, method, statusClass: status, limit: view === 'overview' ? 12 : 50, page: 1 }, controller.signal)]).then(([domains, metrics, result]) => {
            if (controller.signal.aborted || generation !== epoch.current) return
            setSnapshot(previous => ({ key, loading: false, domains: domains.status === 'fulfilled' ? domains.value : previous?.domains || null,
                metrics: metrics.status === 'fulfilled' ? metrics.value : previous?.key === key ? previous.metrics : null,
                records: result.status === 'fulfilled' ? result.value : previous?.key === key ? previous.records : null,
                errors: [domains, metrics, result].flatMap((entry, index) => entry.status === 'rejected' ? [`${['Domains', 'Statistics', 'Requests'][index]}: ${message(entry.reason)}`] : []), }))
        })
        return () => { controller.abort(); epoch.current++; append.current?.abort() }
    }, [focused, foreground, key, revision, view, domain, settings, search, method, status, typing])
    useEffect(() => {
        if (!focused || !foreground || loading || (records?.page || 1) > 1 || appending || selected) return
        const timer = setTimeout(() => setRevision(value => value + 1), 30000)
        return () => clearTimeout(timer)
    }, [focused, foreground, loading, records?.page, appending, selected, key, revision])
    const hasMore = view === 'recent' && records && records.result.length > 0 && (records.hasMore ?? (records.total !== null && records.page * records.limit < records.total))
    async function loadMore() {
        if (!hasMore || !records || !focused || !foreground || loading || selected || append.current) return
        const controller = new AbortController()
        append.current = controller
        setAppending(true)
        setAppendError(false)
        try {
            const next = await loadTrafficRecords(settings, { domain, search, method, statusClass: status, limit: records.limit, page: records.page + 1 }, controller.signal)
            if (controller.signal.aborted) return
            setSnapshot(old => old?.key === key && old.records === records
                ? { ...old, records: appendTrafficPage(records, next) } : old)
        } catch {
            if (!controller.signal.aborted) setAppendError(true)
        } finally {
            if (append.current === controller) { append.current = null; setAppending(false) }
        }
    }
    function top() { scroll.current?.scrollTo({ y: 0, animated: false }) }
    function resetFilters() { setSelected(null); setQuery(''); setSearch(''); setMethod(''); setStatus(''); setShowDetailedStats(false); top() }
    function refresh() { setSelected(null); setRevision(value => value + 1); top() }
    const metrics = current?.metrics, visible = typing ? [] : records?.result || []
    const ready = hasMore && !appendError && !selected && focused && foreground && !loading
    const circle = { width: 40, height: 40, borderRadius: 20, alignItems: 'center' as const, justifyContent: 'center' as const, borderWidth: 1, borderColor: theme.surfaceBorder }
    const pullRefresh = useScreenRefresh(loading, false, refresh)
    return <Screen title={selected ? 'Request' : view === 'overview' ? 'Traffic' : 'Recent traffic'}
        left={selected && <IconAction icon={ChevronLeft} label='Back to requests' onPress={() => { setSelected(null); top() }} />} scrollViewRef={scroll}
        right={!selected && <View style={row}>
            {view === 'recent' && <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search requests'} style={circle}
                onPress={() => { setDomainsOpen(false); setSearchOpen(!searchOpen) }}>
                {searchOpen ? <X size={19} color={theme.text} /> : <Search size={19} color={query || status || method ? theme.accent : theme.text} />}
            </Pressable>}
            <Pressable accessibilityRole='button' accessibilityLabel={domainsOpen ? 'Close domains' : domain || 'All domains · Global'} style={circle}
                onPress={() => { setSearchOpen(false); setDomainsOpen(!domainsOpen) }}>
                {domainsOpen ? <X size={19} color={theme.text} /> : <Globe size={19} color={domain ? theme.accent : theme.text} />}
            </Pressable>
        </View>}
        belowHeader={!selected && (searchOpen || domainsOpen) && <View style={{ marginHorizontal: 20, marginBottom: 10, gap: 8 }}>
            {domainsOpen ? <>
                <Input label='Find a domain' value={domainQuery} onChangeText={setDomainQuery} />
                <ScrollView keyboardShouldPersistTaps='handled' style={{ maxHeight: 160 }}>
                    <View style={row}>{['', ...(current?.domains || []).filter(value => value.toLowerCase().includes(domainQuery.toLowerCase()))].map(value =>
                        <PillButton key={value} small label={value || 'All domains · Global'} tone={domain === value ? 'accent' : 'default'}
                            onPress={() => { setDomain(value); setDomainsOpen(false); setDomainQuery(''); resetFilters() }} />)}</View>
                </ScrollView>
            </> : <>
                <Input label='Search requests' value={query} onChangeText={value => { top(); setQuery(value) }} />
                <ScrollView horizontal keyboardShouldPersistTaps='handled' contentContainerStyle={{ gap: 6 }}>
                    {['', ...new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', method, ...(records?.result.map(record => record.method) || [])].filter(Boolean))].map(value => <PillButton key={value} small label={value || 'All methods'} tone={method === value ? 'accent' : 'default'} onPress={() => { top(); setMethod(value) }} />)}
                </ScrollView>
                <View style={{ flexDirection: 'row', gap: 4 }}>{['', '2', '3', '4', '5'].map(value => <Pressable key={value} accessibilityRole='button' accessibilityState={{ selected: status === value }} onPress={() => { top(); setStatus(value) }}
                    style={{ flex: 1, borderRadius: 16, paddingVertical: 9, backgroundColor: status === value ? theme.surfaceStrong : theme.backgroundRaised }}>
                    <Text style={{ textAlign: 'center', color: status === value ? theme.text : theme.textMuted }}>{value ? `${value}xx` : 'All'}</Text>
                </Pressable>)}</View>
            </>}
        </View>}
        {...pullRefresh}>
        {selected ? <>
            <GlassCard style={{ gap: 12 }}>
                <View style={[row, { alignItems: 'center' }]}>
                    <Text style={{ color: theme.text, fontWeight: '700', fontSize: 17 }}>{selected.method} · {selected.status}</Text>
                    <Metric icon={Timer} label='Response time' value={`${selected.request_time} ms`} />
                    {!!selected.country_iso && <Metric icon={Globe} label='Country' value={selected.country_iso} />}
                </View>
                <Text selectable style={{ color: theme.text }}>{selected.domain}{selected.path}</Text>
                <Metric icon={Clock} label='Requested' value={formatDate(selected.timestamp)} />
                {Object.entries({ 'User agent': selected.user_agent, Referrer: selected.referer, 'Record ID': selected.id }).map(([label, value]) =>
                    value != null && value !== '' && <View key={label} style={{ borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingTop: 8 }}>
                        <Text style={meta}>{label}</Text>
                        <Text selectable style={{ color: theme.text, lineHeight: 21 }}>{value}</Text>
                    </View>)}
            </GlassCard>
        </> : <>
            {!!(domain || query || status || method) && <Pressable accessibilityRole='button' accessibilityLabel='Clear filters' onPress={() => { setDomain(''); resetFilters() }} style={row}>
                <Text style={[meta, { flex: 1 }]} numberOfLines={1}>{[domain, query, method, status && status + 'xx'].filter(Boolean).join(' · ')}</Text><X size={16} color={theme.textMuted} />
            </Pressable>}
            {loading && !metrics && !records && <Text accessibilityRole='progressbar' style={meta}>Loading traffic…</Text>}
            {current?.errors.map(error => <InlineNotice key={error} message={error} />)}
            {!!current?.errors.length && (metrics || records) && <Text style={meta}>Available data is shown below. A failed refresh may leave the previous snapshot visible.</Text>}
            {view === 'overview' && metrics && <>
                <GlassCard style={{ gap: 12, padding: 16 }}>
                    <Text style={{ color: theme.text, fontSize: 21, fontWeight: '700' }}>{metrics.total_requests.toLocaleString()} requests</Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                        <Metric icon={Timer} label='Average response time' value={metrics.total_requests ? `${Math.round(metrics.avg_request_time)} ms` : '—'} />
                        <Metric icon={TriangleAlert} label='4xx/5xx share' value={`${(metrics.error_rate * 100).toFixed(1)}%`} />
                        <Metric icon={Clock} label='Sampled' value={shortTime(metrics.sampled_at)} />
                    </View>
                </GlassCard>
                <Pressable accessibilityRole='button' accessibilityState={{ expanded: showDetailedStats }} accessibilityLabel='Hourly traffic and details' onPress={() => setShowDetailedStats(value => !value)}>
                    <Trend entries={metrics.requests_over_time} showPoints={showDetailedStats} />
                </Pressable>
                {showDetailedStats && <GlassCard style={{ gap: 16 }}>
                    <BreakdownRows title='Methods' entries={metrics.top_methods} />
                    <BreakdownRows title='Status codes' entries={metrics.top_status_codes} />
                    <BreakdownRows title='Domains' entries={metrics.top_domains} />
                    <BreakdownRows title='Top paths' entries={metrics.top_paths} />
                    <BreakdownRows title='Top error paths' entries={metrics.top_error_paths} />
                    <BreakdownRows title='Slow paths' unit='ms' entries={metrics.top_slow_paths.map(value => ({ key: value.key, count: value.avg_time }))} />
                    <BreakdownRows title='Operating systems' entries={metrics.top_os} />
                    <BreakdownRows title='Browsers / user agents' entries={metrics.top_browsers} />
                </GlassCard>}
            </>}
            {view === 'overview' && !loading && !metrics && <Text style={meta}>Traffic statistics are unavailable.</Text>}
            {view === 'overview' && <Text style={{ color: theme.text, fontWeight: '700', fontSize: 17 }}>Latest requests</Text>}
            {visible.map(record => <Pressable key={record.id} accessibilityRole='button' onPress={() => { setSelected(record); top() }}>
                <GlassCard style={{ gap: 6, padding: 15 }}>
                    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
                        <Text numberOfLines={1} style={{ flex: 1, color: theme.text, fontWeight: '700' }}>{record.method} · {record.status || '—'}</Text>
                        <Metric icon={Timer} label='Response time' value={`${record.request_time} ms`} />
                        <Metric icon={Clock} label='Requested' value={shortTime(record.timestamp)} />
                    </View>
                    <Text numberOfLines={1} ellipsizeMode='middle' style={meta}>{record.domain}{record.path}</Text>
                </GlassCard>
            </Pressable>)}
            {!loading && records && !visible.length && !hasMore && <Text style={meta}>{search || method || status ? 'No matching requests' : 'No requests'}</Text>}
            {ready && <ScrollMore key={records?.page} remote disabled={appending} load={() => void loadMore()} />}
            {appending && <ActivityIndicator accessibilityLabel='Loading older requests' />}
            {hasMore && !appending && appendError &&
                <ReadRetry disabled={loading} read={() => void loadMore()} />}
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Unavailable. Refresh to try again.' }
function formatDate(value: string) { return new Date(value).toLocaleString() }
function Input({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
    const theme = useAppTheme()
    return <View style={{ gap: 6 }}><VoiceTextInput autoFocus placeholder={label} placeholderTextColor={theme.textMuted} accessibilityLabel={label} value={value} onChangeText={onChangeText} maxLength={200} autoCorrect={false} autoCapitalize='none' style={{ color: theme.text, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.surfaceBorderSoft }} /></View>
}
function BreakdownRows({ title, entries, unit = 'requests' }: { title: string; entries: TrafficMetric[]; unit?: string }) {
    const theme = useAppTheme(), max = Math.max(1, ...entries.map(value => value.count))
    return <View style={{ gap: 10 }}><Text style={{ color: theme.text, fontSize: 15, fontWeight: '700' }}>{title}</Text>{!entries.length && <Text style={{ color: theme.textMuted }}>No recorded breakdown.</Text>}{entries.map((entry, index) => <View key={`${entry.key}:${index}`} style={{ gap: 5 }}><Text selectable style={{ color: theme.text }}>{entry.key}: {entry.count.toLocaleString()} {unit}</Text><View style={{ height: 5, backgroundColor: theme.surfaceBorderSoft, borderRadius: 4 }}><View style={{ width: `${Math.max(1, entry.count / max * 100)}%`, height: 5, backgroundColor: theme.textMuted, borderRadius: 4 }} /></View></View>)}</View>
}
function Trend({ entries, showPoints }: { entries: TrafficMetric[]; showPoints: boolean }) {
    const theme = useAppTheme(), max = Math.max(0, ...entries.map(value => value.count))
    const compact = entries.length <= 3
    const hour = (entry: TrafficMetric) => shortTime(entry.key).slice(0, 5)
    const label = { color: theme.textMuted, fontSize: 12 }
    const Chevron = showPoints ? ChevronUp : ChevronDown
    return <GlassCard style={{ gap: 8, padding: 16 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: theme.text, fontWeight: '600' }}>Requests · 24h</Text>
            <Chevron size={18} color={theme.textMuted} />
        </View>
        {!entries.length ? <Text style={label}>No hourly data</Text> : !max ? <Text style={label}>0 requests</Text> : compact ?
            <View style={{ flexDirection: 'row', gap: 12 }}>
                {entries.map(entry => <View key={entry.key} style={{ flex: 1, gap: 3 }}>
                    <Text style={label}>{hour(entry)}</Text>
                    <Text style={{ color: theme.text, fontWeight: '600' }}>{entry.count.toLocaleString()}</Text>
                </View>)}
            </View> : <>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 52, gap: 2 }}>
                    {entries.map(entry => <View key={entry.key} style={{ flex: 1, borderRadius: 3, backgroundColor: theme.textMuted,
                        height: entry.count ? Math.max(2, entry.count / max * 52) : 0 }} />)}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={label}>{hour(entries[0])}</Text>
                    <Text style={label}>Peak {max.toLocaleString()}/h</Text>
                    <Text style={label}>{hour(entries[entries.length - 1])}</Text>
                </View>
            </>}
        {showPoints && !compact && entries.map((value, index) => <Text key={`${value.key}:${index}`} style={{ color: theme.textMuted, fontSize: 12 }}>{formatDate(value.key)} · {value.count.toLocaleString()} requests</Text>)}
    </GlassCard>
}

function shortTime(value?: string | null) {
    const time = new Date(value || '')
    return Number.isFinite(time.getTime()) ? time.toTimeString().slice(0, 8) : '—'
}

function Metric({ icon: Icon, label, value }: { icon: typeof Timer; label: string; value: string }) {
    const theme = useAppTheme()
    return <View accessible accessibilityLabel={`${label} ${value}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 }}>
        <Icon size={14} color={theme.textMuted} />
        <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: theme.textMuted, fontSize: 13, flexShrink: 1, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
}
