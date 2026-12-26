import { nearEnd } from '../lib/near-end'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, AppState, Keyboard, Pressable, ScrollView, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { randomUUID } from 'expo-crypto'
import { Text } from '../components/LocalizedText'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Circle, CircleCheck, ChevronLeft, Filter, Search, X } from 'lucide-react-native'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'
import { caseServices, type CaseServices } from '../features/cases/api'
import { CaseController, caseCallbackAllowed, caseReadComplete, type CaseIntent } from '../features/cases/controller'
import { CaseError, caseId, caseWorkspaceKey, filterCases, keepCasesOnError, toggleCaseSelection, intentScope, own, type CaseChange, type CaseItem, type Repository } from '../features/cases/model'
import { CaseText, Options } from '../features/cases/ui'
import { CaseDetail, type CasePanel } from '../features/cases/CaseDetail'
import { Development, type CommitPage, type DevelopmentPage } from '../features/cases/Development'
export type CasesScreenProps = { settings: AppSettings; initialCaseId?: string; onOpenIntelligence?: () => void; onOpenHealth?: (automationId: string) => void; services?: CaseServices }
export function CasesScreen(props: CasesScreenProps) { return <CasesWorkspace key={caseWorkspaceKey(props.settings, props.initialCaseId)} {...props} /> }
function CaseLabels({ status, severity }: Pick<CaseItem, 'status' | 'severity'>) {
    const theme = useAppTheme()
    const color = severity === 'low' ? theme.success : severity === 'medium' ? theme.warning : theme.danger
    const pill = { fontSize: 12, fontWeight: '600', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, overflow: 'hidden' } as const
    return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Text style={[pill, { backgroundColor: theme.surfaceStrong, color: theme.text }]}>
            {status.charAt(0).toUpperCase() + status.slice(1).replaceAll('_', ' ')}
        </Text>
        <Text style={[pill, { backgroundColor: color + '1A', color }]}>
            {severity.charAt(0).toUpperCase() + severity.slice(1)}
        </Text>
    </View>
}

function activeCaseFilters(status: string, severity: string, owner: string, resolution: string, review: string) {
    return [status !== 'active', severity !== 'all', owner !== 'all', resolution !== 'all', review !== 'all'].filter(Boolean).length
}
function updatedLabel(value: string) {
    const date = new Date(value)
    return Number.isNaN(date.getTime())
        ? 'Update time unavailable'
        : `Updated ${date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
}
function CasesWorkspace({ settings, initialCaseId, onOpenIntelligence, onOpenHealth, services: injected }: CasesScreenProps) {
    const services = useMemo(() => injected || caseServices(settings), [settings, injected])
    const theme = useAppTheme()
    const ops = useRef(new CaseController(intentScope(settings))).current
    const [items, setItems] = useState<CaseItem[] | null>(null), [selected, setSelected] = useState(initialCaseId || ''), [detail, setDetail] = useState<CaseItem | null>(null)
    const [eventView, setEventView] = useState<Pick<CaseItem, 'events' | 'incomplete' | 'eventPage' | 'eventTotal' | 'eventSnapshot'> | null>(null)
    const [panel, setPanel] = useState<CasePanel>('overview'), [repositories, setRepositories] = useState<Repository[] | null>(null), [development, setDevelopment] = useState<DevelopmentPage | null>(null), [canConnect, setCanConnect] = useState(false)
    const [developmentError, setDevelopmentError] = useState(''), [repositoryError, setRepositoryError] = useState('')
    const [commits, setCommits] = useState<CommitPage | null>(null), [repository, setRepository] = useState('')
    const [repoDraft, setRepoDraft] = useState({ url: '', provider: 'forgejo', search: '' }), [secret, setSecret] = useState<{ secret: string; webhookUrl: string } | null>(null)
    const [comment, setComment] = useState(''), [ai, setAi] = useState(false), [query, setQuery] = useState(''), [status, setStatus] = useState('active'), [severity, setSeverity] = useState('all'), [review, setReview] = useState('all')
    const [owner, setOwner] = useState('all'), [resolution, setResolution] = useState('all')
    const drafts = useRef({ comment, ai, repoDraft, mergeSources: [] as string[] })
    const [listLimit, setListLimit] = useState(50)
    const scroll = useRef<ScrollView>(null)
    const [selecting, setSelecting] = useState(false)
    const poll = useRef<AbortController | null>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [refreshing, setRefreshing] = useState(false)
    const [filtersExpanded, setFiltersExpanded] = useState(false)
    const [mergeSources, setMergeSources] = useState<string[]>([]), [error, setError] = useState(''), [notice, setNotice] = useState(''), [, render] = useState(0)
    const mounted = useRef(true), focused = useRef(false), foreground = useRef(AppState.currentState === 'active')
    const current = useRef({ selected, panel, detail, repository }); current.current = { selected, panel, detail, repository }
    drafts.current = { comment, ai, repoDraft, mergeSources }
    const host = ops.generation
    const publish = () => { if (mounted.current) render(n => n + 1) }
    function hide() {
        poll.current?.abort()
        setRefreshing(false); ops.hide(); setSecret(null); setRepoDraft(v => ({ ...v, url: '' })); setCanConnect(false); publish()
    }
    async function refresh(generation: number, manual: boolean) {
        const read = ops.beginRead(generation, manual)
        if (!read) return
        if (manual) setRefreshing(true)
        setError(''); setCanConnect(false); publish()
        let complete = false
        try {
            const unknown = ops.unknown
            const id = manual && unknown && ['update', 'merge', 'link'].includes(unknown.kind) ? unknown.target : current.current.selected
            if (id) caseId(id)
            const [listResult, itemResult, reposResult, changesResult, connectionResult] = await Promise.allSettled([
                services.list(read.controller.signal), id ? services.detail(id, read.controller.signal) : Promise.resolve(null), services.repositories(read.controller.signal),
                id ? services.development(id, 0, read.controller.signal) : Promise.resolve(null), services.connectionAccess(read.controller.signal),
            ])
            if (!ops.current(read.ticket.generation)) return
            if (listResult.status === 'fulfilled') {
                setItems(listResult.value)
                const manageable = new Set(listResult.value.filter(row => row.canManage).map(row => row.id))
                setMergeSources(ids => ids.filter(id => manageable.has(id)))
            } else if (!keepCasesOnError(listResult.reason)) {
                setItems(null); setMergeSources([]); setSelecting(false)
            }
            const item = itemResult.status === 'fulfilled' ? itemResult.value : null
            if (itemResult.status === 'fulfilled' || !keepCasesOnError(itemResult.reason) || id !== current.current.selected) {
                setDetail(item); setEventView(null)
            }
            setRepositories(reposResult.status === 'fulfilled' ? reposResult.value : null)
            if (reposResult.status === 'rejected') setSecret(null)
            setRepositoryError(reposResult.status === 'rejected' ? message(reposResult.reason) : connectionResult.status === 'rejected' ? 'Repository creation access is unavailable. Refresh before connecting.' : '')
            setCanConnect(reposResult.status === 'fulfilled' && connectionResult.status === 'fulfilled' && connectionResult.value)
            setDevelopment(changesResult.status === 'fulfilled' ? changesResult.value : null)
            setDevelopmentError(changesResult.status === 'rejected' ? message(changesResult.reason) : '')
            if (itemResult.status === 'rejected') setError(message(itemResult.reason))
            else if (listResult.status === 'rejected' && !item) setError(message(listResult.reason))
            if (item) {
                if (current.current.selected !== item.id) { setComment(''); setAi(false); setSecret(null); setRepoDraft(v => ({ ...v, url: '' })) }
                current.current.selected = item.id; current.current.detail = item; setSelected(item.id)
            }
            complete = caseReadComplete(unknown?.kind, { list: listResult.status === 'fulfilled', detail: itemResult.status === 'fulfilled' && !item?.incomplete.length, repositories: reposResult.status === 'fulfilled', development: changesResult.status === 'fulfilled', connection: connectionResult.status === 'fulfilled' })
        } catch (cause) { if (ops.current(read.ticket.generation)) { setError(message(cause)); setDetail(null); setDevelopment(null); setCanConnect(false) } }
        finally {
            if (ops.finishRead(read.ticket, complete)) {
                if (manual) setRefreshing(false)
                publish()
            }
        }
    }
    useFocusEffect(useCallback(() => {
        mounted.current = true; focused.current = true; ops.visible = foreground.current
        if (ops.visible) void refresh(ops.generation, false)
        // Poll without remounting the controls or blocking navigation. A manual
        // refresh, workspace change or edit invalidates the captured generation.
        const timer = setInterval(async () => {
            const generation = ops.generation
            if (poll.current || !ops.idle(generation) || ops.unknown || current.current.selected || drafts.current.mergeSources.length) return
            if (ops.needsRead) {
                await refresh(generation, false)
                return
            }
            const controller = new AbortController()
            poll.current = controller
            try {
                const rows = await services.list(controller.signal)
                if (!controller.signal.aborted && ops.idle(generation) && !ops.locked && !drafts.current.mergeSources.length) setItems(rows)
            } catch (cause) {
                if (ops.idle(generation) && !controller.signal.aborted && !keepCasesOnError(cause)) {
                    setItems(null); setError(message(cause)); setSelecting(false); setMergeSources([])
                }
            } finally { if (poll.current === controller) poll.current = null }
        }, 30_000)
        return () => { clearInterval(timer); focused.current = false; hide() }
    }, [services]))
    useEffect(() => {
        mounted.current = true
        const subscription = AppState.addEventListener('change', state => {
            const was = foreground.current; foreground.current = state === 'active'
            if (!foreground.current) hide()
            else if (!was && focused.current) { ops.visible = true; void refresh(ops.generation, false) }
        })
        return () => { mounted.current = false; ops.hide(); subscription.remove() }
    }, [services])
    function navigate(id: string, next: CasePanel = 'overview') {
        if (!id && ops.current(host) && ops.reading && !ops.writing) {
            ops.hide()
            ops.visible = true
            setRefreshing(false)
        } else if (!ops.context(host)) return
        scroll.current?.scrollTo({ y: 0, animated: false })
        current.current.selected = id; current.current.panel = next
        setSelecting(false); setSelected(id); setPanel(next); setSecret(null); setComment(''); setAi(false); setMergeSources([]); setCommits(null); setRepository(''); setRepoDraft(v => ({ ...v, url: '' })); setDetail(null); setEventView(null); setDevelopment(null); publish()
        void refresh(ops.generation, false)
    }
    function tab(next: CasePanel) {
        if (!ops.context(host)) return
        scroll.current?.scrollTo({ y: 0, animated: false })
        current.current.panel = next; setPanel(next); setSecret(null); setRepoDraft(v => ({ ...v, url: '' })); publish()
    }
    async function readPart(task: (signal: AbortSignal) => Promise<() => void>) {
        const read = ops.beginRead(host, false)
        if (!read) return
        setError(''); publish()
        let complete = false
        try { const apply = await task(read.controller.signal); if (ops.current(read.ticket.generation)) { apply(); complete = true } }
        catch (cause) { if (ops.current(read.ticket.generation)) setError(message(cause)) }
        finally { if (ops.finishRead(read.ticket, complete)) publish() }
    }
    function events(page: number) {
        if (!detail) return
        const id = detail.id, snapshot = detail.eventSnapshot
        void readPart(async signal => {
            const next = await services.detail(id, signal, page, snapshot)
            if (next.id !== id) throw new CaseError('Case identity changed. Refresh before paging.')
            return () => {
                setEventView({ incomplete: next.incomplete, events: [...(eventView ?? detail).events, ...next.events],
                    eventPage: next.eventPage, eventTotal: next.eventTotal, eventSnapshot: next.eventSnapshot })
                setDetail(previous => previous ? { ...previous, canManage: next.canManage } : previous)
            }
        })
    }
    function commitsPage(cursor?: string) {
        const id = repository, search = repoDraft.search
        if (!id) return
        void readPart(async signal => {
            const value = await services.commits(id, search, cursor, signal)
            return () => setCommits(cursor && commits ? {
                items: [...commits.items, ...value.items.filter(row => !commits.items.some(old => old.external_id === row.external_id))],
                nextCursor: value.nextCursor === cursor ? undefined : value.nextCursor,
            } : value)
        })
    }
    const writable = own(settings) && ops.idle(host) && !ops.locked
    async function perform(intent: CaseIntent, action: (signal: AbortSignal, current: () => boolean) => Promise<unknown>, successful: (value: unknown) => void) {
        const write = ops.beginWrite(host, intent)
        if (!write) return
        setError(''); setNotice(''); setSecret(null); publish()
        const outcome = { definite: false, succeeded: false }
        try {
            const value = await action(write.controller.signal, () => ops.current(write.generation))
            outcome.definite = true; outcome.succeeded = true
            if (ops.current(write.generation)) { successful(value); setNotice('Change saved.'); setMergeSources([]); setSelecting(false) }
        } catch (cause) {
            outcome.definite = cause instanceof CaseError && !cause.uncertain
            if (ops.current(write.generation)) setError(message(cause))
        } finally {
            if (ops.finishWrite(write.generation, intent, outcome.definite)) { publish(); if (outcome.definite) { await refresh(ops.generation, false); if (outcome.succeeded) publish() } }
        }
    }
    function confirm(title: string, body: string, intent: Omit<CaseIntent, 'token'>, action: (signal: AbortSignal, current: () => boolean) => Promise<unknown>, successful: (value: unknown) => void = () => {}) {
        if (!writable) return
        const generation = host, context = { ...current.current }, fingerprint = JSON.stringify(drafts.current)
        Alert.alert(title, body, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', onPress: () => {
            if (!own(settings) || !caseCallbackAllowed(ops, generation, context, current.current, fingerprint, JSON.stringify(drafts.current))) return
            void perform({ ...intent, token: randomUUID() }, action, successful)
        } }])
    }
    function save(change: CaseChange, title: string) {
        const item = detail
        if (!item?.canManage) return
        confirm(title, 'The case will be updated. Closing this view does not cancel a submitted change.', { kind: 'update', target: item.id }, (signal, valid) => services.update(item.id, change, signal, valid), () => { if (change.comment !== undefined) setComment(''); setAi(false) })
    }
    function acknowledge() {
        const token = ops.unknown?.token, generation = host
        if (!token || !ops.canAcknowledge || !ops.idle(generation)) return
        Alert.alert('Finish reviewing this uncertain change?', 'Current records were loaded after your Refresh. This does not prove whether the previous change succeeded. Check the case history or repository connections before continuing. A lost repository secret cannot be recovered here.', [{ text: 'Keep locked', style: 'cancel' }, { text: 'I have reviewed current records', onPress: () => { if (ops.acknowledge(generation, token)) { setNotice('Review acknowledged; the earlier outcome remains unconfirmed.'); publish() } } }])
    }
    const shown = items ? filterCases(items, query, status, severity, review, owner, resolution) : []
    const filtered = activeCaseFilters(status, severity, owner, resolution, review) > 0
    function toggleSearch() {
        if (searchOpen) {
            Keyboard.dismiss()
            setQuery('')
            setFiltersExpanded(false)
        }
        setSearchOpen(!searchOpen)
    }
    return <Screen
        title='Cases'
        onScroll={event => {
            if (!selected && shown.length > listLimit && nearEnd(event)) setListLimit(listLimit + 50)
        }}
        scrollViewRef={scroll}
        refreshing={refreshing}
        onRefresh={() => { if (ops.idle(host)) void refresh(host, true) }}
        left={!!selected && <Pressable accessibilityRole='button' accessibilityLabel='Back to cases'
            disabled={ops.writing} hitSlop={8} onPress={() => navigate('')}
            style={({ pressed }) => ({ width: 30, height: 32, justifyContent: 'center', opacity: pressed || ops.writing ? 0.45 : 1 })}>
            <ChevronLeft size={23} color={theme.textMuted} />
        </Pressable>}
        right={!selected && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {(selecting || items?.some(item => item.canManage) && own(settings)) && <PillButton
                label={selecting ? 'Cancel' : 'Select'} small disabled={selecting ? ops.writing : !writable}
                onPress={() => {
                    Keyboard.dismiss()
                    setMergeSources([])
                    setSelecting(!selecting)
                }}
            />}
            <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search cases'}
                accessibilityState={{ expanded: searchOpen }} onPress={toggleSearch} hitSlop={5}
                style={{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.surfaceBorder }}>
                {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={filtered ? theme.accent : theme.text} />}
            </Pressable>
        </View>}
        belowHeader={selected ? <ScrollView horizontal showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0, flexShrink: 0, marginBottom: 12 }}
            contentContainerStyle={{ paddingHorizontal: 20, gap: 20 }}>
            {(['overview', 'events', 'comments', 'history', 'notifications', 'development'] as CasePanel[]).map(section => {
                const active = panel === section
                return <Pressable key={section} accessibilityRole='tab' accessibilityState={{ selected: active }}
                    disabled={!ops.idle(host) || active} onPress={() => tab(section)}
                    style={{ minHeight: 44, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: active ? theme.text : 'transparent' }}>
                    <Text style={{ fontSize: 14, fontWeight: active ? '600' : '400', color: active ? theme.text : theme.textMuted }}>
                        {casePanelLabel(section)}
                    </Text>
                </Pressable>
            })}
        </ScrollView> : searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12, paddingLeft: 14, paddingRight: 4,
            flexDirection: 'row', alignItems: 'center', backgroundColor: theme.backgroundRaised, borderWidth: 1, borderColor: theme.surfaceBorder, borderRadius: 16 }}>
            <VoiceTextInput autoFocus placeholder='Search cases' accessibilityLabel='Search cases' placeholderTextColor={theme.textSoft}
                value={query} maxLength={200} autoCorrect={false} returnKeyType='search' onSubmitEditing={Keyboard.dismiss}
                onChangeText={value => { setQuery(value); scroll.current?.scrollTo({ y: 0, animated: false }) }}
                style={{ flex: 1, minHeight: 46, color: theme.text }} />
            <Pressable accessibilityRole='button' accessibilityLabel='Filters' accessibilityState={{ expanded: filtersExpanded, selected: filtered }}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => {
                    Keyboard.dismiss()
                    if (!filtersExpanded) scroll.current?.scrollTo({ y: 0, animated: false })
                    setFiltersExpanded(!filtersExpanded)
                }}>
                <Filter size={19} color={filtersExpanded || filtered ? theme.accent : theme.textMuted} />
            </Pressable>
        </View>}
    >

        {!!error && <InlineNotice message={error} />}
        {!!notice && <InlineNotice message={notice} tone='success' />}

        {!own(settings) && <InlineNotice message='Return to your own account to change cases or repository connections.' />}

        {ops.unknown && <GlassCard>
            <View style={{ gap: 8 }}>
                <CaseText heading>Previous change is unconfirmed</CaseText>
                <CaseText>{ops.unknown.kind} · {ops.unknown.target}{ '\n' }Pull down to refresh, review current records, then acknowledge before another change. No change will be retried automatically.</CaseText>
                <PillButton
                    key={`ack:${host}`}
                    label='Acknowledge after reviewing'
                    disabled={!ops.canAcknowledge || !ops.idle(host)}
                    onPress={acknowledge}
                />
            </View>
        </GlassCard>}

        <View style={{ gap: 12 }}>

            {selected ? <View key={`case-controls:${host}`} style={{ gap: 12 }}>
                {!!detail?.incomplete.length && <CaseText>Some entries are unavailable in {detail.incomplete.map(key => key === 'relatedChecks' ? 'related checks' : key).join(', ')}. Pull down to refresh before editing.</CaseText>}
                {panel === 'events' && !!eventView?.incomplete.includes('events') && <CaseText>Some runs on this page could not be displayed.</CaseText>}
                {detail && panel !== 'development' && <CaseDetail
                    item={panel === 'events' && eventView ? { ...detail, ...eventView } : detail}
                    panel={panel}
                    comment={comment}
                    setComment={v => { drafts.current.comment = v; setComment(v) }}
                    ai={ai}
                    setAi={v => { drafts.current.ai = v; setAi(v) }}
                    ops={ops}
                    host={host}
                    writable={writable && detail.canManage}
                    save={save}
                    eventPage={events}
                    onOpenHealth={onOpenHealth}
                />}
                {!detail && !error && <CaseText>{ops.reading ? 'Loading current case…' : 'Case details are unavailable. Refresh to try again.'}</CaseText>}
                {detail && panel === 'development' && <Development
                    settings={settings}
                    ops={ops}
                    host={host}
                    repositories={repositories}
                    repositoryError={repositoryError}
                    developmentError={developmentError}
                    page={development}
                    canConnect={canConnect}
                    draft={repoDraft}
                    setDraft={v => { if (ops.idle(host) && !ops.unknown) { drafts.current.repoDraft = { ...drafts.current.repoDraft, ...v }; setRepoDraft(old => ({ ...old, ...v })); if (v.search !== undefined) { setCommits(null) } } }}
                    commits={commits}
                    selected={repository}
                    select={id => { if (!ops.context(host)) return; current.current.repository = id; setRepository(id); setCommits(null); setSecret(null); publish() }}
                    loadCommits={commitsPage}
                    developmentPage={offset => { void readPart(async signal => { const page = await services.development(detail.id, offset, signal); return () => { setDevelopment({ ...page, items: [...(development?.items ?? []), ...page.items] }); setDevelopmentError('') } }) }}

                    connect={() => confirm('Connect this repository?', 'A webhook secret will be shown once. Configure the webhook on the repository website after connecting.', { kind: 'connect', target: 'repository-connection' }, (signal, valid) => services.connect(repoDraft.provider, repoDraft.url, signal, valid), value => { setSecret(value as { secret: string; webhookUrl: string }); setRepoDraft(v => ({ ...v, url: '' })) })}

                    disconnect={repo => confirm('Disconnect repository?', 'This removes its case links. The repository itself will not change.', { kind: 'disconnect', target: repo.id }, (signal, valid) => services.disconnect(repo.id, signal, valid))}

                    link={commit => confirm('Link this commit?', `${commit} will be linked to ${detail.id}.`, { kind: 'link', target: detail.id, repository }, (signal, valid) => services.link(detail.id, repository, commit, signal, valid))}
                    secret={secret}
                    hideSecret={() => { if (ops.idle(host)) setSecret(null) }}
                />}
            </View> : <>
                {searchOpen && filtersExpanded && <GlassCard>
                    <View style={{ gap: 10 }}>
                        <Options
                            label='Status'
                            values={['active', 'all', 'open', 'in_progress', 'resolved', 'closed']}
                            value={status}
                            disabled={!ops.idle(host)}
                            choose={v => { if (ops.idle(host)) setStatus(v) }}
                        />

                        <Options
                            label='Severity'
                            values={['all', 'low', 'medium', 'high', 'critical']}
                            value={severity}
                            disabled={!ops.idle(host)}
                            choose={v => { if (ops.idle(host)) setSeverity(v) }}
                        />

                        <Options
                            label='Assigned owner'
                            values={['all', 'unassigned', ...new Set((items || []).map(c => c.assignedOwner).filter(Boolean))]}
                            value={owner}
                            disabled={!ops.idle(host)}
                            choose={v => { if (ops.idle(host)) setOwner(v) }}
                        />

                        <Options
                            label='Resolution method'
                            values={['all', 'human', 'ai', 'automation', 'unknown']}
                            value={resolution}
                            disabled={!ops.idle(host)}
                            choose={v => { if (ops.idle(host)) { setResolution(v); if (v !== 'all') setStatus('all') } }}
                        />

                        <Options
                            label='Human review'
                            values={['all', 'pending', 'confirmed']}
                            value={review}
                            disabled={!ops.idle(host)}
                            choose={v => { if (ops.idle(host)) { setReview(v); if (v !== 'all') setStatus('all') } }}
                        />

                        <PillButton
                            label='Reset filters'
                            disabled={!ops.idle(host)}
                            onPress={() => { if (ops.idle(host)) { setQuery(''); setStatus('active'); setSeverity('all'); setOwner('all'); setResolution('all'); setReview('all') } }}
                        />
                    </View>
                </GlassCard>}
                {selecting && mergeSources.length >= 2 && <GlassCard>
                    <CaseText heading>Merge selected cases</CaseText>
                    <CaseText>Choose the case to keep. Other selected cases must belong to the same health check and organization. Their history and evidence will move to the chosen case.</CaseText>
                    {mergeSources.map(target => <PillButton
                        key={target}
                        label={`Keep ${target} and merge ${mergeSources.length - 1} others`}
                        disabled={!writable}
                        onPress={() => confirm('Merge monitoring cases?', `Keep ${target}; move the other selected cases into it.`, { kind: 'merge', target }, (signal, valid) => services.merge(target, mergeSources.filter(v => v !== target), signal, valid))}
                    />)}
                </GlassCard>}
                {shown.slice(0, listLimit).map(item => {
                    const checked = mergeSources.includes(item.id)
                    const disabled = selecting ? !writable || !item.canManage || (!checked && mergeSources.length >= 50) : !ops.idle(host)
                    const Indicator = checked ? CircleCheck : Circle
                    return <Pressable key={item.id} accessibilityRole={selecting ? 'checkbox' : 'button'}
                        accessibilityState={{ disabled, checked: selecting ? checked : undefined }}
                        disabled={disabled} style={({ pressed }) => ({ opacity: pressed || (selecting && !item.canManage) ? 0.55 : 1 })}
                        onPress={() => {
                            if (!selecting) navigate(item.id)
                            else if (writable) setMergeSources(ids => toggleCaseSelection(ids, item))
                        }}>
                        <GlassCard style={checked ? { borderColor: theme.accent } : undefined}>
                            <View pointerEvents='none' style={{ gap: 8 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                    <View style={{ flex: 1 }}><CaseText heading>{item.title}</CaseText></View>
                                    {selecting && <Indicator size={22} color={checked ? theme.accent : theme.textSoft} />}
                                </View>
                                <CaseLabels status={item.status} severity={item.severity} />
                                <CaseText numberOfLines={3}>{item.summary}</CaseText>
                                <CaseText>{updatedLabel(item.updatedAt)}</CaseText>
                            </View>
                        </GlassCard>
                    </Pressable>
                })}
                {!!items && !shown.length && <CaseText>No monitoring cases match these filters.</CaseText>}
                {onOpenIntelligence && <PillButton
                    label='Open intelligence cases on website'
                    disabled={!ops.idle(host)}
                    onPress={() => { if (ops.idle(host)) onOpenIntelligence() }}
                />}
            </>}

        </View>

    </Screen>
}
function message(cause: unknown) { return cause instanceof CaseError ? cause.message : 'Cases could not be loaded. Refresh to try again.' }
function casePanelLabel(panel: CasePanel) { return panel.charAt(0).toUpperCase() + panel.slice(1) }
