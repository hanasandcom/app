import { createContext, memo, useCallback, useContext, type ReactNode, useMemo, useRef, useState } from 'react'
import { Alert, Modal, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useFocusEffect } from '@react-navigation/native'
import { CalendarDays, Clock3, Filter, X } from 'lucide-react-native'
import { Screen, PillButton } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { spacing } from '../theme/tokens'
import { useAppLanguage } from '../lib/localization'
import { checkAge, headline, normalizeFeed, type Check, type Feed } from '../lib/public-status'

const categoryLabels: Record<string, string> = { api: 'API', website: 'Website', content: 'Content', ai: 'AI', security: 'Security', infrastructure: 'Infrastructure' }

// One timer for all labels. The uptime charts do not need to redraw on ticks.
const StatusTime = createContext(0)

function StatusClock({ children }: { children: ReactNode }) {
    const [now, setNow] = useState(Date.now)
    useFocusEffect(useCallback(() => {
        setNow(Date.now())
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
    }, []))
    return <StatusTime.Provider value={now}>{children}</StatusTime.Provider>
}

const CheckedAt = memo(function CheckedAt({ value, size = 12 }: { value?: string; size?: number }) {
    const color = useAppTheme().textMuted
    const label = checkAge(value, useContext(StatusTime), useAppLanguage())
    return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Clock3 size={size} color={color} />
        <Text style={{ color, fontSize: size, fontVariant: ['tabular-nums'] }}>{label}</Text>
    </View>
})

export function PublicStatusScreen() {
    const theme = useAppTheme()
    const [pulling, setPulling] = useState(false)
    const [feed, setFeed] = useState<Feed | null>(null)
    const feedRef = useRef<Feed | null>(null)
    const request = useRef<AbortController | null>(null)
    const [error, setError] = useState(false)
    const [filterOpen, setFilterOpen] = useState(false)
    const [selectedCategories, setSelectedCategories] = useState<string[]>([])
    const [incidentsOpen, setIncidentsOpen] = useState(false)

    const refresh = useCallback(async (includeHistory = false) => {
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        const timer = setTimeout(() => {
            if (request.current === controller && !controller.signal.aborted) { controller.abort(); setError(true) }
        }, 15000)
        try {
            const response = await fetch(`https://status.hanasand.com/api/status?${includeHistory ? 'history=true' : 'summary=true'}`, { signal: controller.signal, cache: 'no-store', credentials: 'omit', headers: { Accept: 'application/json' } })
            if (!response.ok) throw new Error(`Status request failed (${response.status}).`)
            const raw = await response.json() as Partial<Feed>
            if (!Array.isArray(raw.checks)) throw new Error('Invalid status response.')
            if (controller.signal.aborted) return
            const previous = feedRef.current
            const next = normalizeFeed(includeHistory ? raw : { ...raw, history: previous?.history || [], incidents: previous?.incidents || [] }, previous)
            feedRef.current = next
            setFeed(next)
            setError(false)
        } catch {
            if (!controller.signal.aborted) setError(true)
        } finally { clearTimeout(timer) }
    }, [])

    useFocusEffect(useCallback(() => {
        void refresh(!feedRef.current)
        const interval = setInterval(() => void refresh(!feedRef.current), 30_000)
        return () => { clearInterval(interval); request.current?.abort() }
    }, [refresh]))

    const categories = useMemo(() => [...new Set((feed?.checks || []).map(check => categoryFor(check)))].sort(), [feed])
    const visibleChecks = useMemo(() => (feed?.checks || []).filter(check => !selectedCategories.length || selectedCategories.includes(categoryFor(check))), [feed, selectedCategories])
    const background = theme.backgroundRaised
    const border = theme.surfaceBorderSoft
    const muted = theme.textMuted

    return <StatusClock><Screen title='Status' right={!incidentsOpen && (
        <Pressable accessibilityRole='button' accessibilityLabel='Filter services by category' accessibilityState={{ expanded: filterOpen }} hitSlop={5} onPress={() => setFilterOpen(true)} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: border, borderRadius: 19 }}><Filter size={17} color={muted} /></Pressable>
    )} refreshing={pulling} onRefresh={() => { setPulling(true); void refresh(incidentsOpen || !feedRef.current).finally(() => setPulling(false)) }} contentStyle={{ gap: spacing.lg, paddingBottom: 36 }}>
        {incidentsOpen ? <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ color: theme.text, fontSize: 20, fontWeight: '600' }}>Incident history</Text>
                <PillButton small label='Current status' onPress={() => setIncidentsOpen(false)} />
            </View>
            <View style={{ borderWidth: 1, borderColor: border, borderRadius: 8, backgroundColor: background, paddingHorizontal: 16 }}>
                {feed?.incidents?.length ? feed.incidents.map((incident, index) => <View key={incident.id} style={{ paddingVertical: 14, borderBottomWidth: index === feed.incidents.length - 1 ? 0 : 1, borderColor: border, gap: 6 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}><Text style={{ color: theme.text, fontWeight: '600', flex: 1 }}>{displayName(incident.title, incident.service)}</Text><Text style={{ color: theme.textMuted }}>{incident.impact} · {incident.status === 'resolved' ? 'Resolved' : 'Investigating'}</Text></View>
                    <Text style={{ color: muted }}>{incident.summary}</Text>
                    <Text style={{ color: muted, fontSize: 12 }}>{dateLabel(incident.started_at)}{incident.resolved_at ? ` · ${dateLabel(incident.resolved_at)}` : ''}</Text>
                </View>) : <Text style={{ color: muted, paddingVertical: 22 }}>No incidents reported in the current status data.</Text>}
            </View>
        </> : <>
            {feed && <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, borderLeftWidth: 2, borderLeftColor: overallColor(feed.overall), borderRadius: 5, backgroundColor: background, paddingHorizontal: 16, paddingVertical: 15 }}>
                <Text style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '500' }}>{headline(feed)}</Text>
                <PillButton small label='Incident history' onPress={() => setIncidentsOpen(true)} />
            </View>}
            <View style={{ gap: spacing.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 10 }}>
                    <View accessible accessibilityLabel='90-day uptime' style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        <CalendarDays size={15} color={muted} />
                        <Text style={{ color: muted, fontSize: 13 }}>90d</Text>
                    </View>
                    <CheckedAt value={feed?.last_verified_at} size={13} />
                </View>
                {error && feed && <Text style={{ color: muted, fontSize: 12 }}>Showing saved results</Text>}
                {!feed && <Text style={{ color: muted, paddingVertical: 24, textAlign: 'center' }}>{error ? 'Status is temporarily unavailable.' : 'Loading status…'}</Text>}
                {!!feed && <View style={{ overflow: 'hidden', borderWidth: 1, borderColor: border, borderRadius: 8, backgroundColor: background }}>
                    {visibleChecks.map((check, index) => <StatusRow key={`${check.sourceService || check.service}:${check.check_name}`} check={check} feed={feed} theme={theme} last={index === visibleChecks.length - 1} />)}
                    {!visibleChecks.length && <Text style={{ color: muted, padding: 20 }}>No services match the selected categories.</Text>}
                </View>}
                {!!feed && feed.history_available === false && <Text style={{ color: muted, fontSize: 12 }}>Recent uptime history is temporarily unavailable.</Text>}
            </View>
        </>}
        <Modal transparent visible={filterOpen} animationType='fade' onRequestClose={() => setFilterOpen(false)}>
            <Pressable onPress={() => setFilterOpen(false)} style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.6)' }}>
                <Pressable onPress={event => event.stopPropagation()} style={{ padding: 18, borderRadius: 16, borderWidth: 1, borderColor: border, backgroundColor: theme.backgroundRaised, gap: 12 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: theme.text, fontSize: 17, fontWeight: '700' }}>Filter by category</Text><Pressable accessibilityRole='button' accessibilityLabel='Close filters' onPress={() => setFilterOpen(false)}><X size={20} color={muted} /></Pressable></View>
                    {categories.map(category => <Pressable key={category} accessibilityRole='checkbox' accessibilityState={{ checked: selectedCategories.includes(category) }} onPress={() => setSelectedCategories(value => value.includes(category) ? value.filter(item => item !== category) : [...value, category])} style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 10 }}><Text style={{ color: theme.text, fontSize: 15 }}>{selectedCategories.includes(category) ? '✓' : '○'}</Text><Text style={{ color: theme.text }}>{category}</Text></Pressable>)}
                    <PillButton label='Clear filters' onPress={() => { setSelectedCategories([]); setFilterOpen(false) }} />
                </Pressable>
            </Pressable>
        </Modal>
    </Screen></StatusClock>
}

function StatusRow({ check, feed, theme, last }: { check: Check; feed: Feed; theme: ReturnType<typeof useAppTheme>; last: boolean }) {
    const name = displayName(check.check_name, check.sourceService || check.service)
    const sourceService = check.sourceService || check.service
    const historyName = check.check_name.replace(/^Container ·\s*/i, '')
    const values = new Map(feed.history.filter(row => row.service === sourceService && row.check_name.replace(/^Container ·\s*/i, '') === historyName).map(row => [row.date, row]))
    const days = daysAgo90()
    const status = check.fresh === false ? 'unknown' : check.status || 'unknown'
    const colors: Record<string, string> = { up: '#7de0a2', degraded: '#d29922', partial: '#f0883e', down: '#f85149', unknown: '#747d88' }
    const history = days.map(date => {
        const row = values.get(date)
        return { date, status: !row?.samples ? 'unknown' : ['up', 'degraded', 'partial', 'down'].includes(row.status) ? row.status : 'up', row }
    })
    const uptime = check.uptime_90d !== undefined && check.uptime_90d !== null ? `${String(check.uptime_90d).replace(/%$/, '')}%` : 'unverified'
    return <View style={{ padding: 14, borderBottomWidth: last ? 0 : 1, borderColor: theme.surfaceBorderSoft, gap: 9 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1 }}><Text numberOfLines={1} style={{ color: theme.text, fontSize: 15, fontWeight: '600', flexShrink: 1 }}>{name}</Text><Text style={{ color: theme.textMuted, fontSize: 12 }}>{categoryFor(check)}</Text></View>
            <View style={{ paddingHorizontal: 11, paddingVertical: 4, borderRadius: 999, backgroundColor: status === 'up' ? '#7de0a2' : theme.surfaceStrong }}><Text style={{ color: status === 'up' ? '#101010' : theme.textMuted, fontSize: 12, fontWeight: '600', textTransform: 'capitalize' }}>{status === 'up' ? 'Normal' : status === 'unknown' ? 'Unverified' : status}</Text></View>
        </View>
        <View accessibilityRole='image' accessibilityLabel={`${name} daily uptime history, newest day shown first`} style={{ flexDirection: 'row', height: 32, gap: 1.5 }}>
            {history.map(({ date, status: dayStatus, row }) => <Pressable key={date} accessibilityRole='button' accessibilityLabel={`${date}: ${historyLabel(dayStatus)}${row?.samples ? `, ${row.samples} checks` : ''}`} onPress={() => Alert.alert(`${date} · ${name}`, `${historyLabel(dayStatus)}${row?.samples ? ` · ${((Number(row.healthy_samples) / Number(row.samples)) * 100).toFixed(2)}% healthy across ${row.samples} checks` : ''}${row?.history_backfilled ? '\nOwner-provided historical reconstruction; original monitor samples are missing.' : ''}`)} style={{ flex: 1, borderRadius: 2, backgroundColor: colors[dayStatus] || colors.unknown }} />)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, columnGap: 14 }}>
            <Text style={{ color: theme.textMuted, fontSize: 12 }}>−90d</Text><Text style={{ color: theme.textMuted, fontSize: 12 }}>{uptime} uptime</Text><Text style={{ color: theme.textMuted, fontSize: 12 }}>Today</Text>
            <CheckedAt value={check.checked_at} />
            {check.service !== 'docker' && status !== 'unknown' && check.latency_ms !== undefined && <Text style={{ color: theme.textMuted, fontSize: 12 }}>{Number(check.latency_ms) < 1 ? '<1ms' : `${Math.round(Number(check.latency_ms))}ms`}</Text>}
        </View>
    </View>
}

function categoryFor(check: Check) {
    const name = check.check_name.replace(/^Container ·\s*/i, '')
    const key = ['core', 'Core platform'].includes(check.service) || check.sourceService === 'core' ? 'api'
        : check.service === 'website' || check.sourceService === 'website' ? 'website'
            : check.service === 'ai' || check.sourceService === 'ai' ? 'ai'
                : ['content', 'repositories', 'shares', 'projects'].includes(check.service) || ['content', 'repositories'].includes(check.sourceService || '') ? 'content'
                    : name === 'Onion' ? 'security'
                        : ['threat-intelligence', 'dark-web-monitoring'].includes(check.sourceService || '') ? 'security' : 'infrastructure'
    return categoryLabels[key] || 'Infrastructure'
}
function displayName(name: string, service: string) { return service === 'docker' ? name.replace(/^Container ·\s*/i, '') : name }
function daysAgo90() {
    const today = new Date(); today.setUTCHours(0, 0, 0, 0)
    return Array.from({ length: 90 }, (_, index) => { const date = new Date(today); date.setUTCDate(today.getUTCDate() - 89 + index); return date.toISOString().slice(0, 10) })
}
function historyLabel(status: string) { return ({ up: 'Operational', degraded: 'Brief degradation', partial: 'Intermittent outage', down: 'Major outage', unknown: 'No verified history' } as Record<string, string>)[status] || 'No verified history' }
function dateLabel(value?: string) {
    if (!value || !Number.isFinite(Date.parse(value))) return 'unavailable'
    return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Oslo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value))
}
function overallColor(status: string) { return status === 'up' ? '#7de0a2' : status === 'down' ? '#ffb8b0' : '#d29922' }
