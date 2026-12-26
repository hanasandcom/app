import { useScreenRefresh } from '../components/useScreenRefresh'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, Globe, MapPin, Radio, Timer, X } from 'lucide-react-native'
import { AppState, Pressable, ScrollView, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { TrafficMap, type TrafficPing } from '../components/TrafficMap'
import { useAppTheme } from '../theme/context'
import { countryCentroids, locatedTrafficCountries } from '../data/traffic-geography'
import { loadTrafficDomains, loadTrafficMetrics, loadTrafficRecords, trafficAccountKey, type TrafficMetrics, type TrafficRecord } from '../lib/traffic'
import { openTrafficStream, TrafficStreamError, trafficStreamingFetch } from '../lib/traffic-stream'

type Status = 'Connecting' | 'Live' | 'Reconnecting' | 'Polling snapshots' | 'Access refresh required'
export function TrafficMapScreen({ settings, streamTransport = trafficStreamingFetch }: { settings: AppSettings; streamTransport?: typeof fetch }) {
    return <TrafficMapWorkspace key={trafficAccountKey(settings)} settings={settings} streamTransport={streamTransport} />
}
function TrafficMapWorkspace({ settings, streamTransport }: { settings: AppSettings; streamTransport: typeof fetch }) {
    const theme = useAppTheme(), focused = useIsFocused(), generation = useRef(0), running = useRef<AbortController | null>(null)
    const [foreground, setForeground] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const [domain, setDomain] = useState(''), [domains, setDomains] = useState<string[]>([]), [showDomains, setShowDomains] = useState(false), [revision, setRevision] = useState(0), [blocked, setBlocked] = useState(false)
    const [snapshot, setSnapshot] = useState<{ domain: string; records: TrafficRecord[]; at: number } | null>(null), [metrics, setMetrics] = useState<TrafficMetrics | null>(null)
    const [error, setError] = useState(''), [streamNotice, setStreamNotice] = useState(''), [status, setStatus] = useState<Status>('Connecting'), [loading, setLoading] = useState(true)
    const [selected, setSelected] = useState('NO'), [pings, setPings] = useState<TrafficPing[]>([]), [now, setNow] = useState(Date.now()), [lastBatch, setLastBatch] = useState<{ count: number; at: number } | null>(null)
    const cursor = useRef(''), sequence = useRef(0)
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 20 }
    useEffect(() => {
        const subscription = AppState.addEventListener('change', value => { if (value !== 'active') { generation.current++; running.current?.abort() }; setForeground(value === 'active') })
        return () => subscription.remove()
    }, [])
    useEffect(() => {
        if (!foreground || !focused || blocked) { running.current?.abort(); return }
        const controller = new AbortController(), own = ++generation.current; running.current = controller
        let streamTimer: ReturnType<typeof setTimeout>, snapshotTimer: ReturnType<typeof setTimeout>, failures = 0
        const active = () => !controller.signal.aborted && own === generation.current
        cursor.current = ''; setPings([]); setLoading(true); setError(''); setStreamNotice('')
        async function snapshots() {
            const results = await Promise.allSettled([loadTrafficDomains(settings, controller.signal), loadTrafficMetrics(settings, domain, controller.signal), loadTrafficRecords(settings, { domain, limit: 200, page: 1 }, controller.signal)])
            if (!active()) return
            const [choices, summary, records] = results
            if (choices.status === 'fulfilled') setDomains(choices.value)
            if (summary.status === 'fulfilled') setMetrics(summary.value)
            // Only live batches advance the stream cursor. A snapshot can arrive ahead of the stream.
            if (records.status === 'fulfilled') setSnapshot({ domain, records: records.value.result, at: Date.now() })
            const failures = results.filter(result => result.status === 'rejected').map(result => result.status === 'rejected' ? message(result.reason) : '')
            setError(failures.join(' ')); setLoading(false)
            if (failures.some(value => /Sign in again|Traffic access is unavailable/.test(value))) { setSnapshot(null); setMetrics(null); setBlocked(true); setStatus('Access refresh required'); return }
            snapshotTimer = setTimeout(() => { if (active()) void snapshots() }, 15000)
        }
        async function connect() {
            if (!active()) return
            setStatus(failures ? 'Reconnecting' : 'Connecting')
            try {
                await openTrafficStream(settings, { domain, ...(cursor.current ? { after: cursor.current } : {}) }, {
                    onReady: () => { if (active()) { setStatus('Live'); setStreamNotice('') } },
                    onBatch: batch => {
                        if (!active()) return
                        failures = 0
                        const at = Date.now(), known = batch.filter(item => countryCentroids[item.iso])
                        cursor.current = String(Math.max(Number(cursor.current || 0), ...batch.map(item => Number(item.max_id))))
                        setLastBatch({ count: batch.reduce((sum, item) => sum + item.count, 0), at })
                        setPings(previous => [...previous.filter(item => at - item.at < 2200), ...known.map(item => ({ id: ++sequence.current, iso: item.iso, count: item.count, at }))].slice(-40))
                    },
                }, controller.signal, streamTransport)
            } catch (cause) {
                if (!active()) return
                if (cause instanceof TrafficStreamError && [401, 403].includes(cause.status)) { setSnapshot(null); setMetrics(null); setBlocked(true); setStatus('Access refresh required'); setStreamNotice(cause.message); return }
                failures++; setStreamNotice('Live updates interrupted. Retrying…')
                const polling = failures >= 5
                setStatus(polling ? 'Polling snapshots' : 'Reconnecting')
                streamTimer = setTimeout(() => { if (active()) void connect() }, polling ? 30000 : Math.min(15000, 1000 * 2 ** failures))
            }
        }
        void snapshots(); void connect()
        return () => { controller.abort(); generation.current++; clearTimeout(streamTimer); clearTimeout(snapshotTimer) }
    }, [settings, streamTransport, domain, revision, focused, foreground, blocked])
    useEffect(() => {
        if (!foreground || !focused) return
        const timer = setInterval(() => { const time = Date.now(); setNow(time); setPings(previous => previous.filter(item => time - item.at < 2200)) }, 200)
        return () => clearInterval(timer)
    }, [foreground, focused])
    const current = snapshot?.domain === domain ? snapshot : null, records = current?.records || [], countries = locatedTrafficCountries(records), located = countries.reduce((sum, item) => sum + item.count, 0)
    const selectedCountry = countries.some(item => item.iso === selected) ? selected : countries[0]?.iso || selected
    const country = countries.find(item => item.iso === selectedCountry), selectedRecords = useMemo(() => records.filter(item => item.country_iso === selectedCountry), [records, selectedCountry])
    const pullRefresh = useScreenRefresh(loading, false, () => { setBlocked(false); setRevision(value => value + 1) })
    return <Screen title='Live traffic map' {...pullRefresh}
        right={<Pressable accessibilityRole='button' accessibilityLabel={showDomains ? 'Close domains' : domain || 'All domains · Global'}
            onPress={() => setShowDomains(value => !value)} style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}>
            {showDomains ? <X size={19} color={theme.text} /> : <Globe size={19} color={domain ? theme.accent : theme.text} />}
        </Pressable>}
        belowHeader={showDomains && <ScrollView horizontal style={{ flexGrow: 0, marginBottom: 10 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
            {['', ...domains].map(value => <PillButton small key={value} tone={domain === value ? 'accent' : 'default'} label={value || 'All domains · Global'} onPress={() => {
                setShowDomains(false)
                if (domain === value) return
                setDomain(value); setSelected('NO'); setSnapshot(null); setMetrics(null); setLastBatch(null)
            }} />)}
        </ScrollView>}>
        <InlineNotice message={error} /><InlineNotice message={streamNotice} />
        <GlassCard style={{ gap: 10, padding: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Radio size={16} color={status === 'Live' ? theme.success : theme.textMuted} />
                <Text numberOfLines={1} style={[meta, { flex: 1 }]}>{status === 'Live' ? domain || 'Global' : status}</Text>
                {lastBatch && <Text accessibilityLabel={`Latest batch: ${lastBatch.count} requests`} style={meta}>+{lastBatch.count} · {new Date(lastBatch.at).toTimeString().slice(0, 8)}</Text>}
                {current && <View accessible accessibilityLabel={`${located} of ${records.length} requests located`} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <MapPin size={14} color={theme.textMuted} /><Text style={meta}>{located}/{records.length}</Text>
                </View>}
            </View>
            <TrafficMap key={domain} countries={countries} selected={selectedCountry} onSelect={iso => { setSelected(iso) }} pings={pings} now={now} />
        </GlassCard>
        {country && <GlassCard style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ color: theme.text, fontWeight: '700' }}>{selectedCountry}</Text>
                <Text style={meta}>{country.count} · {(country.count / located * 100).toFixed(1)}% · {new Date(country.lastSeen).toTimeString().slice(0, 8)}</Text>
            </View>
            <CountryRequests key={domain + ':' + selectedCountry} records={selectedRecords} />
        </GlassCard>}
        {metrics && <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Text style={meta}>{metrics.total_requests.toLocaleString()} requests</Text>
            <Text accessibilityLabel='Average response time' style={meta}>{Math.round(metrics.avg_request_time)} ms</Text>
            <Text style={meta}>{(metrics.error_rate * 100).toFixed(1)}% errors</Text>
        </View>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Traffic snapshots are unavailable. Refresh to try again.' }

const CountryRequests = memo(function CountryRequests({ records }: { records: TrafficRecord[] }) {
    const theme = useAppTheme()
    const [expanded, setExpanded] = useState<string | null>(null)
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 19 }
    return <View>{records.map(item => {
        const open = expanded === item.id
        return <View key={item.id} style={{ borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingVertical: 10 }}>
            <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? null : item.id)} style={{ gap: 5 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ color: theme.text, fontWeight: '600' }}>{item.method}</Text>
                    <Text style={{ color: item.status >= 400 ? theme.danger : theme.textMuted }}>{item.status}</Text>
                    <Text style={[meta, { flex: 1 }]}>{new Date(item.timestamp).toTimeString().slice(0, 8)}</Text>
                    <Timer size={14} color={theme.textMuted} />
                    <Text style={meta}>{item.request_time} ms</Text>
                    <ChevronDown size={16} color={theme.textMuted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
                </View>
                <Text numberOfLines={open ? undefined : 1} ellipsizeMode='middle' style={meta}>{item.domain}{item.path}</Text>
            </Pressable>
            {open && <View style={{ gap: 4, marginTop: 6 }}>
                <Text selectable style={meta}>{new Date(item.timestamp).toLocaleString()}</Text>
                {!!item.user_agent && <Text selectable style={meta}>{item.user_agent}</Text>}
                {!!item.referer && <Text selectable style={meta}>{item.referer}</Text>}
            </View>}
        </View>
    })}</View>
})
