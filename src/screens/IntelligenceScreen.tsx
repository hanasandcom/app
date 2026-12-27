import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ReadRetry } from '../components/ReadRetry'
import { ScrollMore } from '../components/ScrollMore'
import { useCallback, useEffect, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { useFocusEffect } from '@react-navigation/native'
import { Activity, ChevronDown, ChevronRight, LockKeyhole, Search, SearchX, WifiOff, X } from 'lucide-react-native'
import { ActivityIndicator, Alert, AppState, Keyboard, Linking, Pressable, type ScrollView, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { IntelligenceAccessError, refreshDeliveryPages, deliveryIssueLabel, deliveryStages, deliveryStatuses, formatActorActivityTime, intelligenceAccountKey, loadIntelligencePage, loadDeliveryHealth, mergeIntelligencePage, recordDeliveryEvidence, refreshActorPages, sortActorActivity, validateReportEvidence } from '../lib/intelligence'
import type { DeliveryFilter, DeliveryRecord, DeliverySnapshot, ReportEvidence } from '../lib/intelligence'

export type IntelligenceMode = 'profiles' | 'activity' | 'timeliness'
export function IntelligenceScreen({ settings, mode, title }: { settings: AppSettings; mode: IntelligenceMode; title?: string }) {
    return mode === 'profiles' || mode === 'activity'
        ? <Profiles key={JSON.stringify([intelligenceAccountKey(settings), title, mode])} settings={settings} title={title || (mode === 'activity' ? 'Latest Activity' : 'Actor Profiles')} activity={mode === 'activity'} />
        : <DeliveryHealth key={intelligenceAccountKey(settings)} settings={settings} />
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'The intelligence request failed. Try again.' }
function date(value: string) { const parsed = new Date(value); return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString() : value || 'Not reported' }
function label(value: string) { return value.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/Seconds$/, '').trim() }
function duration(value: number | null | undefined) { if (value === undefined || value === null) return '—'; if (value < 60) return `${value.toFixed(1)}s`; return value < 3600 ? `${(value / 60).toFixed(1)}m` : `${(value / 3600).toFixed(1)}h` }
function Body({ children }: { children: React.ReactNode }) { const theme = useAppTheme(); return <Text selectable style={{ color: theme.textMuted, fontSize: 14, lineHeight: 21 }}>{children}</Text> }
function Heading({ children }: { children: React.ReactNode }) { const theme = useAppTheme(); return <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>{children}</Text> }
function InfoPill({ label }: { label: string }) {
    const theme = useAppTheme()
    return <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 14, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }}>
        <Text style={{ color: theme.textMuted, fontSize: 12, lineHeight: 16 }}>{label}</Text>
    </View>
}
function Input({ name, value, onChange, placeholder, disabled = false }: { name: string; value: string; onChange: (value: string) => void; placeholder?: string; disabled?: boolean }) {
    const theme = useAppTheme()
    return <View style={{ gap: 6 }}><Text style={{ color: theme.textMuted, fontSize: 13, fontWeight: '600' }}>{name}</Text><VoiceTextInput accessibilityLabel={name} value={value} editable={!disabled} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.textSoft} autoCapitalize='none' autoCorrect={false} style={{ minHeight: 46, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: theme.surfaceBorderSoft, color: theme.text }} /></View>
}
function SourceLink({ url, title }: { url: string | null; title: string }) {
    return url ? <PillButton small label={title} onPress={() => { void Linking.openURL(url).catch(() => Alert.alert('Unable to open reference', 'Try again when a browser is available.')) }} /> : null
}
function Profiles({ settings, title, activity = false }: { settings: AppSettings; title: string; activity?: boolean }) {
    const [draft, setDraft] = useState(''), [query, setQuery] = useState('')
    const theme = useAppTheme()
    const insets = useSafeAreaInsets()
    const scroll = useRef<ScrollView>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [selected, setSelected] = useState('')
    const [error, setError] = useState('')
    const [pending, setPending] = useState<'initial' | 'manual' | 'more' | null>('initial')
    const [result, setResult] = useState<Awaited<ReturnType<typeof refreshActorPages>> | null>(null)
    const pages = useRef(1)
    const request = useRef<AbortController | null>(null)

    const load = useCallback(async (mode: 'initial' | 'manual' | 'background' | 'more', page = 1) => {
        if (mode === 'background' && request.current) return
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        const timeout = setTimeout(() => controller.abort(), 20000)
        if (mode !== 'background') { setPending(mode); setError('') }
        try {
            const data = mode === 'more'
                ? { ...await loadIntelligencePage(settings, { query, page }, controller.signal, activity), loaded: pages.current + 1 }
                : await refreshActorPages(settings, query, pages.current, controller.signal, activity)
            if (request.current !== controller) return
            pages.current = data.loaded
            setResult(previous => {
                const rows = mode === 'more' && previous ? mergeIntelligencePage(previous.items, data.items) : data.items
                return { ...data, items: activity ? sortActorActivity(rows) : rows }
            })
            setError('')
        } catch (cause) {
            if (request.current === controller && mode !== 'background') {
                setError(controller.signal.aborted ? 'Intelligence request timed out.' : message(cause))
            }
        } finally {
            clearTimeout(timeout)
            if (request.current === controller) { request.current = null; setPending(null) }
        }
    }, [settings, query, activity])

    useFocusEffect(useCallback(() => {
        const cancel = () => { request.current?.abort(); request.current = null }
        if (AppState.currentState === 'active') void load('initial')
        const listener = AppState.addEventListener('change', state => {
            if (state === 'active') void load('initial')
            else cancel()
        })
        const timer = setInterval(() => {
            if (AppState.currentState === 'active') void load('background')
        }, 30_000)
        return () => { clearInterval(timer); listener.remove(); cancel() }
    }, [load]))

    function search(value: string) {
        Keyboard.dismiss()
        scroll.current?.scrollTo({ y: 0, animated: false })
        const next = value.trim()
        if (next === query) { void load('initial'); return }
        request.current?.abort()
        request.current = null
        pages.current = 1
        setSelected('')
        setResult(null)
        setPending('initial')
        setQuery(next)
    }
    function toggleSearch() {
        if (searchOpen) {
            Keyboard.dismiss()
            setDraft('')
            if (query) search('')
        }
        setSearchOpen(!searchOpen)
    }
    const items = result?.items ?? []
    const nextPage = result?.nextPage
    return <Screen title={title} overlay={!!error && <View pointerEvents='box-none' style={{ position: 'absolute', top: insets.top + 84, left: 20, right: 20, zIndex: 20 }}>
        <InlineNotice message={error} />
    </View>} scrollViewRef={scroll} refreshing={pending === 'manual'} onRefresh={() => void load('manual')}
        right={<Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search'}
            accessibilityState={{ expanded: searchOpen }} onPress={toggleSearch} hitSlop={5}
            style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.surfaceBorder }}>
            {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
        </Pressable>}
        belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <VoiceTextInput autoFocus accessibilityLabel={activity ? 'Search incidents' : 'Actor name or alias'} placeholder={activity ? 'Search incidents' : 'Actor name or alias'} placeholderTextColor={theme.textSoft}
                value={draft} onChangeText={setDraft} autoCapitalize='none' autoCorrect={false} maxLength={200}
                returnKeyType='search' onSubmitEditing={() => search(draft)}
                style={{ flex: 1, minWidth: 0, minHeight: 46, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, color: theme.text, backgroundColor: theme.backgroundRaised }} />
            <PillButton label='Search' onPress={() => search(draft)} />
        </View>}
    >
        {!result && pending === 'initial' && <Body>Loading…</Body>}

        {!pending && !error && !items.length && <Body>{activity ? 'No recent actor activity was found.' : 'No actor profiles match this search.'}</Body>}
        {items.map(item => {
            const open = selected === item.id
            const incident = 'title' in item
            const heading = incident ? item.title || item.summary : item.name || item.normalizedName || item.id
            return <Pressable key={item.id} accessibilityRole='button' accessibilityState={{ expanded: open }}
                onPress={() => setSelected(open ? '' : item.id)}>
                <GlassCard style={{ gap: 6, padding: 14 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                        {(!incident || !!item.actor) && <Text style={{ color: theme.textMuted, fontSize: 12 }}>{incident ? item.actor : item.actorType}</Text>}
                        <Text style={{ color: theme.textMuted, fontSize: 12, marginLeft: 'auto' }}>{formatActorActivityTime(item.lastSeenAt)}</Text>
                    </View>
                    <Heading>{heading || item.id}</Heading>
                    {incident ? <>
                        {!!item.summary && item.summary !== heading && <Text numberOfLines={open ? undefined : 2} style={{ color: theme.textMuted, lineHeight: 20 }}>{item.summary}</Text>}
                        {open && <Body>{item.id}</Body>}
                    </> : <>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                            {!!item.actorType && <InfoPill label={item.actorType.replaceAll('_', ' ')} />}
                            {item.evidenceCount !== null && <InfoPill label={`${item.evidenceCount} linked evidence`} />}
                            {item.aliases.length > 1 && <InfoPill label={`${item.aliases.length - 1} aliases`} />}
                            {!!item.sourceIds.length && <InfoPill label={`${item.sourceIds.length} sources`} />}
                        </View>
                        {open && <>
                            {!!item.aliases.length && <Body>Aliases · {item.aliases.join(', ')}</Body>}
                            {!!item.firstSeenAt && <Body>First seen · {formatActorActivityTime(item.firstSeenAt)}</Body>}
                            {!!item.lastSeenAt && <Body>Last seen · {formatActorActivityTime(item.lastSeenAt)}</Body>}
                            {!!item.reviewState && <Body>Profile status · {item.reviewState.replaceAll('_', ' ')}</Body>}
                        </>}
                    </>}
                </GlassCard>
            </Pressable>
        })}
        {nextPage != null && !error && <ScrollMore key={nextPage} remote disabled={!!pending} load={() => void load('more', nextPage)} />}
    </Screen>
}
function DeliveryHealth({ settings }: { settings: AppSettings }) {
    const [query, setQuery] = useState(''), [tenant, setTenant] = useState(settings.selectedOrganizationId === 'personal' ? '' : settings.selectedOrganizationId || '')
    const [filter, setFilter] = useState<DeliveryFilter>({ scope: 'global', tenantId: '', status: '', query: '' })
    const [scope, setScope] = useState<'global' | 'tenant'>('global')
    const [open, setOpen] = useState(false)
    const [status, setStatus] = useState<DeliveryFilter['status']>('')
    function close() { Keyboard.dismiss(); setOpen(false) }
    function toggle() {
        if (open) return close()
        setScope(filter.scope); setQuery(filter.query); setStatus(filter.status)
        if (filter.scope === 'tenant') setTenant(filter.tenantId)
        setOpen(true)
    }
    const controls = open && <GlassCard style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{(['global', 'tenant'] as const).map(value => <PillButton small key={value} label={value === 'global' ? 'Global records' : 'Specific tenant'} tone={scope === value ? 'accent' : 'default'} onPress={() => setScope(value)} />)}</View>
        {scope === 'tenant' && <Input name='Tenant or organization ID' value={tenant} onChange={setTenant} />}
        <Input name='Search delivery records' value={query} onChange={setQuery} placeholder='Actor, source, incident, capture or anomaly' />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{deliveryStatuses.map(option => <PillButton small key={option.value} label={option.label} tone={status === option.value ? 'accent' : 'default'} onPress={() => setStatus(option.value)} />)}</View>
        <PillButton label='Apply filters' disabled={scope === 'tenant' && !tenant.trim() || query.trim().length > 200}
            onPress={() => { close(); setFilter({ scope, status, tenantId: scope === 'tenant' ? tenant.trim() : '', query: query.trim() }) }} />
    </GlassCard>
    return <DeliveryResults key={JSON.stringify(filter)} settings={settings} filter={filter} controls={controls} toggle={toggle} />
}

function DeliveryResults({ settings, filter, controls, toggle }: {
    settings: AppSettings; filter: DeliveryFilter; controls: React.ReactNode; toggle: () => void
}) {
    const theme = useAppTheme(), scroll = useRef<ScrollView>(null)
    const [snapshot, setSnapshot] = useState<DeliverySnapshot | null>(null)
    const [pending, setPending] = useState<'manual' | 'background' | 'more' | null>(null)
    const [error, setError] = useState(''), [notice, setNotice] = useState(''), [selected, setSelected] = useState(''), [metrics, setMetrics] = useState(false)
    const [access, setAccess] = useState(0)
    const read = useRef<AbortController | null>(null), pages = useRef(1)
    const load = useCallback(async (mode: 'manual' | 'background' | 'more', cursor: string | null = null) => {
        if (read.current && mode !== 'manual') return
        read.current?.abort()
        const controller = new AbortController()
        read.current = controller
        const timer = setTimeout(() => controller.abort(), 20000)
        setPending(mode)
        try {
            if (cursor !== null) {
                const data = await loadDeliveryHealth(settings, filter, cursor, controller.signal)
                if (read.current !== controller) return
                pages.current++
                setSnapshot(current => current ? { ...current, items: mergeIntelligencePage(current.items, data.items), nextCursor: data.nextCursor } : data)
            } else {
                const data = await refreshDeliveryPages(settings, filter, pages.current, controller.signal)
                if (read.current !== controller) return
                pages.current = data.loaded
                setSnapshot(data.snapshot)
            }
            setError(''); setAccess(0)
        } catch (cause) {
            if (read.current !== controller) return
            if (cause instanceof IntelligenceAccessError) {
                setSnapshot(null); setSelected(''); setAccess(cause.status); pages.current = 1
            } else setAccess(0)
            setError(controller.signal.aborted ? 'Delivery health took too long to respond.' : message(cause))
        } finally {
            clearTimeout(timer)
            if (read.current === controller) { read.current = null; setPending(null) }
        }
    }, [settings, filter])
    useFocusEffect(useCallback(() => {
        function stop() { read.current?.abort(); read.current = null }
        function update() {
            if (AppState.currentState === 'active') void load('background')
            else stop()
        }
        update()
        const listener = AppState.addEventListener('change', update)
        const timer = setInterval(update, 30_000)
        return () => { clearInterval(timer); listener.remove(); stop() }
    }, [load]))
    const loading = !!pending
    const filtered = !!(filter.query || filter.status || filter.scope === 'tenant')
    function toggleSearch() {
        if (!controls) scroll.current?.scrollTo({ y: 0, animated: true })
        toggle()
    }
    const summary = snapshot?.summary
    const summaryLabels = [['recordCount', 'Retained'], ['unresolvedReferenceCount', 'Needs first report'], ['anomalyCount', 'Anomalies'], ['awaitingAlertCount', 'Awaiting alert'], ['awaitingDeliveryCount', 'Awaiting delivery'], ['completeCount', 'Complete'], ['excludedMetricRecordCount', 'Excluded from metrics']]
    return <Screen title='Delivery Health' scrollViewRef={scroll}
        refreshing={pending === 'manual'} onRefresh={() => void load('manual')}
        right={<Pressable accessibilityRole='button' accessibilityLabel={controls ? 'Close filters' : 'Search delivery records'}
            accessibilityState={{ expanded: !!controls }} onPress={toggleSearch} hitSlop={5}
            style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: filtered ? theme.accent : theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}>
            {controls ? <X size={20} color={theme.text} /> : <Search size={20} color={filtered ? theme.accent : theme.text} />}
        </Pressable>}>
        {controls}
        {filtered && <Body>{[filter.scope === 'tenant' && filter.tenantId, filter.status && deliveryStatuses.find(status => status.value === filter.status)?.label, filter.query].filter(Boolean).join(' · ')}</Body>}
        {!!notice && <InlineNotice message={notice} />}
        {!snapshot && !error && pending !== 'manual' && <ActivityIndicator color={theme.accent} />}
        {!!snapshot && !!error && <InlineNotice message={error} />}
        {(!snapshot && !!error || snapshot && !error && !snapshot.items.length) && <DeliveryState error={error} access={access} filtered={filtered} onSearch={controls ? undefined : toggleSearch} />}
        {!!snapshot?.items.length && <>
            <Pressable accessibilityRole='button' accessibilityState={{ expanded: metrics }} accessibilityLabel='Delivery metrics'
                onPress={() => setMetrics(value => !value)} style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <Text style={{ flex: 1, color: theme.text }}>{snapshot.total.toLocaleString()} {snapshot.total === 1 ? 'record' : 'records'}</Text>
                {!!summary?.anomalyCount && <Text style={{ color: theme.danger }}>{summary.anomalyCount} {summary.anomalyCount === 1 ? 'anomaly' : 'anomalies'}</Text>}
                <Activity color={theme.textMuted} size={17} />
                {metrics ? <ChevronDown size={16} color={theme.textMuted} /> : <ChevronRight size={16} color={theme.textMuted} />}
            </Pressable>
            {metrics && <GlassCard style={{ gap: 10 }}>
                <Body>{formatActorActivityTime(snapshot.generatedAt)}</Body>
                {summaryLabels.map(([key, title]) => summary?.[key] !== undefined && <Body key={key}>{title} · {summary[key]}</Body>)}
                {[['observedCoverage', 'Observed'], ['reviewedCoverage', 'Reviewed'], ['reportToAlertCoverage', 'Report → alert'], ['reportToDeliveredCoverage', 'Report → delivered']].map(([key, title]) => <Body key={key}>{title}: {summary?.[key] === undefined ? '—' : `${Math.round(summary[key] * 100)}%`}</Body>)}
                <DeliveryMetrics snapshot={snapshot} />
            </GlassCard>}
            {snapshot.items.map(item => <GlassCard key={item.id} style={{ gap: 10 }}>
                <Pressable accessibilityRole='button' accessibilityState={{ expanded: selected === item.id }}
                    onPress={() => setSelected(value => value === item.id ? '' : item.id)} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                        <Text style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' }}>{item.actorName || item.title || item.incidentId}</Text>
                        <Text style={{ color: theme.textMuted, fontSize: 12 }}>{formatActorActivityTime(item.updatedAt)}</Text>
                        {selected === item.id ? <ChevronDown size={16} color={theme.textMuted} /> : <ChevronRight size={16} color={theme.textMuted} />}
                    </View>
                    {!!item.actorName && !!item.title && item.actorName !== item.title && <Text style={{ color: theme.text }}>{item.title}</Text>}
                    <Text style={{ color: theme.textMuted }}>{[item.sourceName || item.sourceId, deliveryStatuses.find(status => status.value === item.status)?.label].filter(Boolean).join(' · ')}</Text>
                </Pressable>
                {!!item.anomalies.length && <InlineNotice message={item.anomalies.map(deliveryIssueLabel).join(', ')} />}
                {selected === item.id && <RecordDetail key={item.id} item={item} settings={settings} filter={filter} onSaved={created => { setNotice(created ? 'Public first-report evidence recorded.' : 'This evidence was already recorded.'); void load('background') }} />}
            </GlassCard>)}
            {!!snapshot.nextCursor && !error && <ScrollMore remote disabled={loading} load={() => void load('more', snapshot.nextCursor)} />}
            {pending === 'more' && <ActivityIndicator color={theme.accent} />}
            {!!error && !!snapshot.nextCursor && <ReadRetry disabled={loading} read={() => void load('more', snapshot.nextCursor)} />}
        </>}
    </Screen>
}

function DeliveryState({ error, access, filtered, onSearch }: { error: string; access: number; filtered: boolean; onSearch?: () => void }) {
    const theme = useAppTheme()
    const Icon = access ? LockKeyhole : error ? WifiOff : filtered ? SearchX : Activity
    const title = access === 401 ? 'Sign in again' : access === 403 ? 'Access required' : error ? 'Delivery health unavailable'
        : filtered ? 'No matching deliveries' : 'No deliveries yet'
    const detail = access === 401 ? 'Your session has expired. Sign in again to see delivery health.'
        : error || (filtered ? 'Try a different search or change the delivery status.' : '')
    return <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 54, gap: 12 }}>
        <Icon size={36} strokeWidth={1.5} color={theme.textMuted} />
        <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 17, fontWeight: '600', textAlign: 'center' }}>{title}</Text>
        {!!detail && <Text style={{ textAlign: 'center', color: theme.textMuted, fontSize: 15, lineHeight: 22, maxWidth: 280 }}>{detail}</Text>}
        {!error && filtered && onSearch && <PillButton small label='Edit filters' onPress={onSearch} />}
    </View>
}
function DeliveryMetrics({ snapshot }: { snapshot: DeliverySnapshot }) {
    return <View style={{ gap: 14 }}>
        <Heading>Measured intervals</Heading><Body>Median · p95 · p99 · samples</Body>
        {snapshot.metrics.stages.map(metric => <Body key={metric.name}>{label(metric.name)}: {duration(metric.medianSeconds)} · {duration(metric.p95Seconds)} · {duration(metric.p99Seconds)} · n={metric.sampleSize ?? '—'}</Body>)}
        {(['sources', 'actors'] as const).map(group => <View key={group} style={{ gap: 6 }}><Heading>{group === 'sources' ? 'Source families' : 'Actors'} · report → delivered</Heading>{snapshot.metrics[group].length ? snapshot.metrics[group].map(row => <Body key={row.name}>{row.name}: {duration(row.delivered.medianSeconds)} · {duration(row.delivered.p95Seconds)} · {duration(row.delivered.p99Seconds)} · n={row.delivered.sampleSize ?? '—'}</Body>) : <Body>No eligible measurements.</Body>}</View>)}
        <Heading>Measured data quality</Heading>{snapshot.quality.fields.map(field => <Body key={field.name}>{label(field.name)}: {field.coverage === null ? '—' : `${Math.round(field.coverage * 100)}%`} · {field.missingCount ?? '—'} missing</Body>)}
        {snapshot.quality.issues.map(issue => <Body key={issue.name}>{deliveryIssueLabel(issue.name)}: {issue.count ?? '—'}</Body>)}
        {snapshot.quality.sourceClasses.map(group => <View key={group.name} style={{ gap: 4 }}><Body>{group.name}: {group.recordCount ?? '—'} records</Body><Body>Missing: {Object.entries(group.missing).map(([name, count]) => `${label(name)} ${count}`).join(', ') || 'None reported'}</Body><Body>Issues: {Object.entries(group.issues).map(([name, count]) => `${deliveryIssueLabel(name)} ${count}`).join(', ') || 'None reported'}</Body></View>)}
    </View>
}
function RecordDetail({ item, settings, filter, onSaved }: { item: DeliveryRecord; settings: AppSettings; filter: DeliveryFilter; onSaved: (created: boolean) => void }) {
    const emptyForm: ReportEvidence = { role: 'actor', timestamp: '', referenceUrl: '', referenceTitle: '', evidencePath: '' }
    const [form, setForm] = useState(emptyForm), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
    const attempt = useRef(0), controller = useRef<AbortController | null>(null)
    useEffect(() => () => { attempt.current += 1; controller.current?.abort() }, [])
    async function save() {
        if (busy) return
        try { validateReportEvidence(item.id, form) } catch (cause) { setError(message(cause)); return }
        const id = ++attempt.current, request = new AbortController(), timeout = setTimeout(() => request.abort(), 20000)
        controller.current = request
        setBusy(true); setError('')
        try { const response = await recordDeliveryEvidence(settings, filter, item.id, form, request.signal); if (attempt.current === id) onSaved(response.created) }
        catch (cause) { if (attempt.current === id) setError(request.signal.aborted ? 'No confirmation received. Refresh the record before retrying.' : message(cause)) }
        finally { clearTimeout(timeout); if (attempt.current === id) setBusy(false) }
    }
    return <View style={{ gap: 12 }}>
        {!!item.summary && <Body>{item.summary}</Body>}{item.sources.map((source, index) => <SourceLink key={index} url={source.url} title={source.title || 'Open source'} />)}
        {item.exclusion && <InlineNotice message={`Rejected: ${item.exclusion.reason} · ${item.exclusion.reviewedBy} · ${date(item.exclusion.reviewedAt)}`} />}
        {!item.stages.first_report && <Body>Report lookup: {item.recovery.status || 'Queued'}{item.recovery.attempts === null ? '' : ` · ${item.recovery.attempts} attempts`}{item.recovery.reason ? ` · ${item.recovery.reason}` : ''}{item.recovery.nextAttemptAt ? ` · Next: ${date(item.recovery.nextAttemptAt)}` : ''}</Body>}
        <Heading>Timeline</Heading>
        {deliveryStages.filter(stage => item.stages[stage] || item.provenance[stage].referenceUrl || item.provenance[stage].evidencePath).map(stage => <View key={stage} style={{ gap: 3 }}><Body>{item.provenance[stage].event === 'server_first_seen' ? 'First seen on Hanasand' : label(stage)}: {item.stages[stage] ? date(item.stages[stage]) : 'Not recorded'}</Body>{!!item.provenance[stage].evidencePath && <Body>Source field: {item.provenance[stage].evidencePath}</Body>}<SourceLink url={item.provenance[stage].referenceUrl} title='Open stage reference' /></View>)}
        <Heading>Measured intervals</Heading>{Object.entries(item.latencies).map(([name, value]) => <Body key={name}>{label(name)}: {duration(value)}</Body>)}
        <Body>Incident: {item.incidentId} · Capture: {item.captureId} · Source: {item.sourceId}</Body>
        {!!item.references.length && <Heading>Sources</Heading>}
        {item.references.map((reference, index) => <View key={index} style={{ gap: 4 }}><Body>{reference.role}: {date(reference.timestamp)} · {reference.evidencePath}</Body><Body>{reference.referenceTitle}</Body><SourceLink url={reference.referenceUrl} title='Open public reference' /></View>)}
        <PillButton small label={open ? 'Close evidence form' : 'Add first report'} disabled={busy} onPress={() => setOpen(value => !value)} />
        {open && <View style={{ gap: 12 }}>
            <Body>Use the timestamp exactly as published by the actor, victim, or publisher and identify the source field.</Body>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{(['actor', 'victim', 'publisher'] as const).map(role => <PillButton small key={role} label={role} tone={form.role === role ? 'accent' : 'default'} disabled={busy} onPress={() => setForm(value => ({ ...value, role }))} />)}</View>
            {(['timestamp', 'referenceUrl', 'evidencePath', 'referenceTitle'] as const).map(field => <Input key={field} name={{ timestamp: 'Timestamp with timezone', referenceUrl: 'Public reference URL', evidencePath: 'Source-field path', referenceTitle: 'Reference title (optional)' }[field]} value={form[field]} disabled={busy} onChange={value => setForm(current => ({ ...current, [field]: value }))} placeholder={{ timestamp: '2026-07-22T10:00:00Z', referenceUrl: 'https://…', evidencePath: 'article.time[datetime]', referenceTitle: '' }[field]} />)}
            {!!error && <InlineNotice message={error} />}
            <PillButton label={busy ? 'Recording…' : 'Record public evidence'} tone='accent' disabled={busy} onPress={() => void save()} />
        </View>}
    </View>
}
