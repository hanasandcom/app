import { useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { useIsFocused } from '@react-navigation/native'
import { Animated, AppState, BackHandler, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { apiFetch } from '../lib/api'
import { workspaceRequestTimeoutMs } from '../lib/workspace-timeout'
import { workspacePageDefinition, type WorkspaceField, type WorkspaceSection } from '../data/site-navigation'
import { GlassCard, InlineNotice, PillButton, Screen, SectionTitle } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { spacing } from '../theme/tokens'
import { PublicStatusScreen } from './PublicStatusScreen'

type RecordValue = Record<string, unknown>
type SectionState = { definition: WorkspaceSection; rows: RecordValue[]; error?: string; notice?: string; nextCursor?: string; pageError?: string }
type SelectedItem = { section: WorkspaceSection; row: RecordValue; title: string }
const object = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {}

/** Reads only explicitly described fields; response objects and secrets are never serialized into UI. */
export function workspaceValue(value: unknown, path: string): unknown {
    for (const alternative of path.split('|')) {
        const result = alternative.split('.').reduce<unknown>((current, key) => object(current)[key], value)
        if (result !== null && result !== undefined && result !== '') return result
    }
    return undefined
}
export function workspaceFieldValue(row: RecordValue, [, path, format]: WorkspaceField): string | null {
    const value = workspaceValue(row, path)
    if (value === null || value === undefined || value === '') return null
    if (format === 'updates') return Array.isArray(value) ? value.map(item => {
        const update = object(item)
        return [typeof update.at === 'string' ? update.at : '', typeof update.status === 'string' ? update.status : '', typeof update.message === 'string' ? update.message : ''].filter(Boolean).join(' · ')
    }).filter(Boolean).join('\n\n') || null : null
    if (format === 'masked') return typeof value === 'string' ? `${value.slice(0, 6)}••••••••` : '••••••••'
    if (Array.isArray(value)) return value.every(item => ['string', 'number'].includes(typeof item)) ? value.join(', ') : null
    if (typeof value === 'boolean') return value ? 'Yes' : 'No'
    if (!['string', 'number'].includes(typeof value)) return null
    if (format === 'date') {
        const date = new Date(String(value))
        return Number.isNaN(date.getTime()) ? null : date.toLocaleString()
    }
    if (format === 'bytes') {
        const bytes = Number(value)
        if (!Number.isFinite(bytes) || bytes < 0) return null
        const unit = bytes > 0 ? Math.max(0, Math.min(4, Math.floor(Math.log(bytes) / Math.log(1024)))) : 0
        return `${(bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: unit ? 1 : 0 })} ${['B', 'KB', 'MB', 'GB', 'TB'][unit]}`
    }
    if (format === 'percent') return `${String(value).replace(/%$/, '')}%`
    return typeof value === 'number' ? value.toLocaleString() : value as string
}
export function workspaceRequestUrl(settings: AppSettings, definition: WorkspaceSection, detailId?: string, search?: string, cursor?: string) {
    const organizationId = settings.selectedOrganizationId && settings.selectedOrganizationId !== 'personal' ? settings.selectedOrganizationId : ''
    const endpoint = (detailId === undefined ? definition.endpoint : definition.detailEndpoint || definition.endpoint)
        .replace(':userId', encodeURIComponent(settings.impersonatingUserId || settings.userId))
        .replace(':organizationId', encodeURIComponent(organizationId))
        .replace(':id', encodeURIComponent(detailId || ''))
    const base = definition.origin === 'status' ? 'https://status.hanasand.com' : definition.origin === 'site' ? settings.siteBaseUrl : settings.apiBaseUrl
    const url = new URL(`${base.replace(/\/+$/, '')}/${endpoint.replace(/^\/+/, '')}`)
    if (url.protocol !== 'https:') throw new Error('Workspace services require a secure HTTPS connection.')
    if (organizationId && definition.origin !== 'status') url.searchParams.set('organizationId', organizationId)
    if (search && definition.searchParam) url.searchParams.set(definition.searchParam, search)
    if (cursor && definition.cursorParam) { url.searchParams.delete('page'); url.searchParams.set(definition.cursorParam, cursor) }
    return url.toString()
}

function retryableWorkspaceReadFailure(error: unknown, definition: WorkspaceSection, signal: AbortSignal) {
    if (signal.aborted) return false
    if (error instanceof TypeError) return true
    if (!(error instanceof WorkspaceResponseError)) return false
    if (error.status !== 429 && error.status < 500) return false
    const logSearch = definition.endpoint.split('?')[0].replace(/^\//, '') === 'api/backend/logs/search'
    return !(logSearch && /database-query-timeout|search took too long|query timed? out/i.test(error.message))
}

class WorkspaceResponseError extends Error {
    constructor(message: string, readonly status: number) { super(message) }
}

function waitForWorkspaceRetry(signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        if (signal.aborted) { reject(signal.reason || new Error('Workspace lookup was cancelled.')); return }
        const timer = setTimeout(() => { signal.removeEventListener('abort', cancel); resolve() }, 300)
        const cancel = () => { clearTimeout(timer); reject(signal.reason || new Error('Workspace lookup was cancelled.')) }
        signal.addEventListener('abort', cancel, { once: true })
    })
}

export async function fetchWorkspaceSection(settings: AppSettings, definition: WorkspaceSection, signal: AbortSignal, detailId?: string, search?: string, cursor?: string) {
    const url = workspaceRequestUrl(settings, definition, detailId, search, cursor)
    for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
            const response = definition.origin === 'status'
                ? await fetch(url, { signal, credentials: 'omit', headers: { Accept: 'application/json' } })
                : await apiFetch(settings, url, {
                    signal,
                    headers: {
                        Authorization: `Bearer ${settings.authToken}`, id: settings.userId,
                        ...(settings.impersonationToken ? { 'x-impersonation-token': settings.impersonationToken } : {}),
                    },
                })
            const payload: unknown = await response.json().catch(() => null)
            if (!response.ok) {
                const error = workspaceValue(payload, 'error.message|error')
                const failure = new WorkspaceResponseError(typeof error === 'string' ? error : `Unable to load this service (${response.status}).`, response.status)
                if (attempt === 0 && retryableWorkspaceReadFailure(failure, definition, signal)) {
                    await waitForWorkspaceRetry(signal)
                    continue
                }
                throw failure
            }
            if (payload === null) throw new Error('The service returned an invalid response.')
            return payload
        } catch (error) {
            if (attempt === 0 && retryableWorkspaceReadFailure(error, definition, signal)) {
                await waitForWorkspaceRetry(signal)
                continue
            }
            throw error
        }
    }
    throw new Error('Unable to load this service. Retry to continue.')
}
export function workspaceRows(payload: unknown, definition: WorkspaceSection): RecordValue[] {
    if (definition.listPath === undefined) {
        const row = object(payload)
        if (!Object.keys(row).length) throw new Error('The service returned an invalid summary.')
        return [row]
    }
    const value = definition.listPath === '' ? payload : workspaceValue(payload, definition.listPath)
    if (!Array.isArray(value)) throw new Error('The service returned an invalid list.')
    return value.filter(item => item && typeof item === 'object' && !Array.isArray(item)) as RecordValue[]
}
export function workspaceChecksNeedingAttention(rows: RecordValue[]) {
    return rows.filter(row => ['down', 'degraded'].includes(String(row.status || '').toLowerCase()))
        .sort((left, right) => {
            const severity = (row: RecordValue) => String(row.status || '').toLowerCase() === 'down' ? 0 : 1
            return severity(left) - severity(right) || Number(right.latency_ms || 0) - Number(left.latency_ms || 0)
        })
}
export function workspaceFiles(value: unknown): RecordValue[] {
    if (!Array.isArray(value)) return []
    return value.flatMap(item => {
        const file = object(item)
        if (typeof file.id !== 'string') return []
        return file.type === 'folder' ? workspaceFiles(file.children) : [file]
    })
}

export function workspaceDetailRow(payload: unknown, definition: WorkspaceSection, id: string): RecordValue {
    const data = definition.detailObjectPath ? workspaceValue(payload, definition.detailObjectPath) : payload
    if (Array.isArray(data) && definition.statusFeed) {
        // The standalone monitor may return the full incident collection.
        return object(data.find(item => {
            const row = object(item)
            return row.id === id || (Array.isArray(row.aliases) && row.aliases.includes(id))
        }))
    }
    return Array.isArray(data) ? object(data[0]) : object(data)
}

export function workspaceSectionNotice(payload: unknown, definition: WorkspaceSection, now = Date.now()): string | undefined {
    const notices: string[] = []
    const value = object(payload)
    if (typeof value.unavailable_reason === 'string') notices.push(value.unavailable_reason)
    if (Array.isArray(value.warnings)) notices.push(...value.warnings.filter((warning): warning is string => typeof warning === 'string'))
    if (definition.statusFeed) {
        const checks = Array.isArray(value.checks) ? value.checks.map(object) : []
        const fresh = checks.length > 0 && checks.every(check => {
            const age = now - Date.parse(String(check.checked_at || ''))
            return Number.isFinite(age) && age >= -60_000 && age <= 5 * 60_000 && ['up', 'degraded', 'down'].includes(String(check.status))
        })
        if (value.monitoring === 'unavailable' || !fresh) notices.push('Live monitoring is unavailable. Displayed results are the last received evidence; check their timestamps.')
        if (definition.listPath === 'incidents' || definition.listPath === 'history') {
            if (value.history_available === false) notices.push('Incident history is temporarily unavailable.')
        }
    }
    return notices.length ? notices.join('\n') : undefined
}

function nextCursor(payload: unknown, definition: WorkspaceSection) {
    const value = definition.cursorPath ? workspaceValue(payload, definition.cursorPath) : undefined
    return typeof value === 'string' && value ? value : undefined
}

function itemTitle(row: RecordValue, definition: WorkspaceSection, fallback: string) {
    const title = workspaceValue(row, definition.titlePath || 'name|title|id')
    return typeof title === 'string' || typeof title === 'number' ? String(title) : fallback
}

export function WorkspacePageScreen(props: { settings: AppSettings; path: string; title: string }) {
    if (props.path === '/status') return <PublicStatusScreen />
    return <WorkspaceDataPage {...props} />
}

export function repositoryResultCount(count: number) {
    return `${count} ${count === 1 ? 'result' : 'results'}`
}

function RepositoryTabs({ sections, index, onSelect }: { sections: SectionState[]; index: number; onSelect: (index: number) => void }) {
    const theme = useAppTheme()
    const [width, setWidth] = useState(0)
    const position = useRef(new Animated.Value(index)).current
    useEffect(() => {
        const slide = Animated.timing(position, { toValue: index, duration: 180, useNativeDriver: true })
        slide.start()
        return () => slide.stop()
    }, [index, position])
    return <View style={{ padding: 4, borderRadius: 32, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }}>
        <View accessibilityRole='tablist' onLayout={event => setWidth(event.nativeEvent.layout.width / sections.length)} style={{ flexDirection: 'row' }}>
            <Animated.View pointerEvents='none' style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width, borderRadius: 28,
                backgroundColor: theme.surfaceStrong, borderColor: theme.surfaceBorder, borderWidth: 1, transform: [{ translateX: Animated.multiply(position, width) }] }} />
            {sections.map(({ definition }, i) => <Pressable key={definition.label} accessibilityRole='tab' accessibilityState={{ selected: index === i }}
                onPress={() => onSelect(i)} style={{ flex: 1, minHeight: 44, justifyContent: 'center', alignItems: 'center' }}>
                <Text style={{ fontWeight: '600', fontSize: 15, color: index === i ? theme.text : theme.textMuted }}>{definition.label}</Text>
            </Pressable>)}
        </View>
    </View>
}

function WorkspaceDataPage({ settings, path, title }: { settings: AppSettings; path: string; title: string }) {
    const theme = useAppTheme()
    const definition = workspacePageDefinition(path)
    const repositories = definition?.path === '/repositories'
    const focused = useIsFocused()
    const [pulling, setPulling] = useState(false)
    const [sections, setSections] = useState<SectionState[]>([])
    const [activeSection, setActiveSection] = useState(0)
    const [selected, setSelected] = useState<SelectedItem | null>(null)
    const [detail, setDetail] = useState<RecordValue | null>(null)
    const [detailFiles, setDetailFiles] = useState<RecordValue[]>([])
    const [error, setError] = useState('')
    const [query, setQuery] = useState('')
    const [serverSearch, setServerSearch] = useState('')
    const [loading, setLoading] = useState(false)
    const [detailLoading, setDetailLoading] = useState(false)
    const [revision, setRevision] = useState(0)
    const [visibleLimit, setVisibleLimit] = useState(100)
    const [paging, setPaging] = useState(false)
    const accountScope = JSON.stringify([path, settings.apiBaseUrl, settings.siteBaseUrl, settings.userId, settings.authToken, settings.impersonationToken, settings.selectedOrganizationId])
    const currentScope = useRef(accountScope)
    currentScope.current = accountScope
    const pagingRequest = useRef(0)
    const loadedScope = useRef('')
    const sequence = useRef(0)
    const selectedOrganization = settings.selectedOrganizationId && settings.selectedOrganizationId !== 'personal'
    const needsOrganization = definition?.requiresOrganization && !selectedOrganization
    const authenticated = Boolean(settings.authToken && settings.userId)
    const styles = useMemo(() => ({
        row: { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: spacing.sm },
        card: { gap: spacing.md },
        heading: { color: theme.text, fontWeight: '700' as const, fontSize: 16 },
        text: { color: theme.textMuted, fontSize: 14, lineHeight: 21 },
        label: { color: theme.textSoft, fontSize: 12 },
        input: { minHeight: 46, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, color: theme.text, backgroundColor: theme.backgroundRaised, paddingHorizontal: 14 },
        item: { borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingVertical: spacing.md, gap: spacing.sm },
    }), [theme])

    useEffect(() => {
        setActiveSection(0); setSelected(null); setDetail(null); setQuery(''); setServerSearch(''); setVisibleLimit(100); setPaging(false); pagingRequest.current += 1
    }, [path, settings.apiBaseUrl, settings.siteBaseUrl, settings.userId, settings.impersonationToken, settings.selectedOrganizationId])

    const refreshList = repositories && focused && authenticated && !selected && !loading && !paging
    useEffect(() => {
        if (!refreshList) return
        const refresh = () => {
            if (AppState.currentState === 'active') setRevision(value => value + 1)
        }
        const timer = setInterval(refresh, 30_000)
        const listener = AppState.addEventListener('change', refresh)
        return () => { clearInterval(timer); listener.remove() }
    }, [refreshList])

    useEffect(() => {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), Math.max(20_000, ...(definition?.sections.map(section => workspaceRequestTimeoutMs(section)) || [])))
        let active = true
        const loadKey = JSON.stringify([accountScope, serverSearch])
        const retainRows = (repositories || path === '/status') && loadedScope.current === loadKey
        loadedScope.current = loadKey
        if (!retainRows) setSections([])
        setError('')
        if (!definition || needsOrganization || !authenticated) { setLoading(false); setPulling(false); clearTimeout(timeout); return }
        setLoading(true)
        const requests = new Map<string, Promise<unknown>>()
        const work = definition.sections.map(async section => {
            const url = workspaceRequestUrl(settings, section, undefined, serverSearch)
            let pending = requests.get(url)
            if (!pending) { pending = fetchWorkspaceSection(settings, section, controller.signal, undefined, serverSearch); requests.set(url, pending) }
            const payload = await pending
            return { definition: section, rows: workspaceRows(payload, section), notice: workspaceSectionNotice(payload, section), nextCursor: nextCursor(payload, section) }
        })
        void Promise.allSettled(work).then(results => {
            if (!active) return
            setSections(previous => results.map((result, index) => {
                if (result.status === 'fulfilled') return result.value
                const denied = result.reason instanceof WorkspaceResponseError && [401, 403, 404].includes(result.reason.status)
                const rows = retainRows && !denied ? previous[index]?.rows || [] : []
                return {
                    definition: definition.sections[index], rows,
                    error: controller.signal.aborted ? 'The service took too long to respond. Try refreshing.' : message(result.reason),
                    notice: rows.length ? 'Refresh failed. Showing cached results from the previous request; check their timestamps.' : undefined,
                }
            }))
            setPulling(false)
            setLoading(false)
            clearTimeout(timeout)
        })
        return () => { active = false; controller.abort(); clearTimeout(timeout) }
    }, [path, settings.apiBaseUrl, settings.siteBaseUrl, settings.authToken, settings.userId, settings.impersonationToken, settings.selectedOrganizationId, revision, serverSearch])

    useEffect(() => {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), selected ? workspaceRequestTimeoutMs({ ...selected.section, endpoint: selected.section.detailEndpoint || selected.section.endpoint }) : 20_000)
        const requestId = ++sequence.current
        setDetail(null); setDetailFiles([]); setError('')
        if (!selected?.section.detailEndpoint) { setDetailLoading(false); clearTimeout(timeout); return }
        const key = workspaceValue(selected.row, selected.section.detailKey || 'id')
        if (typeof key !== 'string' && typeof key !== 'number') { setError('This item has no detail identifier.'); setDetailLoading(false); clearTimeout(timeout); return }
        setDetailLoading(true)
        void fetchWorkspaceSection(settings, selected.section, controller.signal, String(key)).then(payload => {
            if (requestId !== sequence.current) return
            const row = workspaceDetailRow(payload, selected.section, String(key))
            if (!Object.keys(row).length) throw new Error('The service returned an invalid item.')
            setDetail(row)
            if (selected.section.detailTreePath) setDetailFiles(workspaceFiles(workspaceValue(payload, selected.section.detailTreePath)))
        }).catch(cause => { if (requestId === sequence.current && !controller.signal.aborted) setError(message(cause)); else if (requestId === sequence.current) setError('The item took too long to load. Try again.') })
            .finally(() => { if (requestId === sequence.current) setDetailLoading(false); clearTimeout(timeout) })
        return () => { sequence.current += 1; controller.abort(); clearTimeout(timeout) }
    }, [selected, settings.apiBaseUrl, settings.siteBaseUrl, settings.authToken, settings.userId, settings.impersonationToken, settings.selectedOrganizationId])

    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            if (!selected) return false
            setSelected(null)
            return true
        })
        return () => subscription.remove()
    }, [selected])

    async function loadMore() {
        const section = sections[activeSection]
        if (paging || !section?.nextCursor) return
        const requestScope = accountScope
        const requestId = ++pagingRequest.current
        const index = activeSection
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), workspaceRequestTimeoutMs(section.definition))
        setPaging(true)
        try {
            const payload = await fetchWorkspaceSection(settings, section.definition, controller.signal, undefined, serverSearch, section.nextCursor)
            if (currentScope.current !== requestScope || pagingRequest.current !== requestId) return
            const rows = workspaceRows(payload, section.definition)
            const incomingCursor = nextCursor(payload, section.definition)
            setSections(current => current.map((item, position) => position === index && item === section ? { ...item, rows: [...item.rows, ...rows], nextCursor: incomingCursor !== section.nextCursor ? incomingCursor : undefined, pageError: undefined } : item))
            setVisibleLimit(limit => limit + 100)
        } catch (cause) {
            if (currentScope.current === requestScope && pagingRequest.current === requestId) setSections(current => current.map((item, position) => position === index && item === section ? { ...item, pageError: message(cause) } : item))
        } finally {
            if (currentScope.current === requestScope && pagingRequest.current === requestId) setPaging(false)
            clearTimeout(timeout)
        }
    }

    useEffect(() => () => { pagingRequest.current += 1 }, [])

    function fields(row: RecordValue, definitions: WorkspaceField[], limit?: number, compact = false) {
        return definitions.flatMap(field => {
            const value = workspaceFieldValue(row, field)
            return value === null ? [] : [{ label: field[0], value }]
        }).slice(0, limit).map(field => <View key={field.label} style={[{ gap: 3 }, compact && { width: '47%' }]}><Text style={styles.label}>{field.label}</Text><Text selectable numberOfLines={limit ? 2 : undefined} style={styles.text}>{field.value}</Text></View>)
    }
    const section = sections[activeSection]
    const filteredRows = section?.rows.filter(row => !query.trim() || [itemTitle(row, section.definition, ''), ...section.definition.fields.map(field => workspaceFieldValue(row, field) || '')].join(' ').toLowerCase().includes(query.trim().toLowerCase())) || []
    const selectedFields = selected?.section.detailFields || selected?.section.fields || []
    const compactStatusSummary = path === '/status' && section?.definition.label === 'Overview'
    const statusChecks = path === '/status' ? sections.find(item => item.definition.listPath === 'checks') : undefined
    const attentionChecks = workspaceChecksNeedingAttention(statusChecks?.rows || [])
    const attentionColor = attentionChecks.some(check => String(check.status).toLowerCase() === 'down') ? theme.danger : theme.warning
    const statusSummary = statusChecks?.error
        ? 'Service checks could not be loaded.'
        : statusChecks?.notice
            ? 'Monitoring data may be stale.'
            : attentionChecks.length
                ? `${attentionChecks.length} service${attentionChecks.length === 1 ? '' : 's'} need attention`
                : statusChecks
                    ? 'All monitored services are healthy.'
                    : 'Loading service checks…'
    const unsupported = !definition
    return <Screen key={`${path}:${selected ? 'detail' : 'list'}`} title={path === '/status' ? 'Status' : title} subtitle={repositories || path === '/status' ? undefined : selectedOrganization ? 'Organization workspace' : 'Personal workspace'}
        refreshing={pulling} onRefresh={repositories && !selected && authenticated ? () => {
            if (refreshList) { setPulling(true); setRevision(value => value + 1) }
        } : undefined}
        left={selected ? <PillButton label='Back' small onPress={() => setSelected(null)} /> : undefined}
    >
        {!repositories && !selected && definition && <View style={styles.row}><PillButton label={loading ? 'Loading…' : 'Refresh'} small disabled={loading || paging || needsOrganization || !authenticated} onPress={() => { pagingRequest.current += 1; setVisibleLimit(100); setRevision(value => value + 1) }} /></View>}
        {!authenticated && <InlineNotice message='Sign in to view your workspace.' />}
        {needsOrganization && <InlineNotice message='Select an organization from Organizations to view this page.' />}
        {unsupported && <InlineNotice message='This service does not have a native workflow yet.' />}
        {!!error && <InlineNotice message={error} />}
        {loading && (!repositories || !sections.length && !pulling) && <GlassCard><Text style={styles.text}>Loading {title.toLowerCase()}…</Text></GlassCard>}
        {selected ? <GlassCard style={styles.card}>
            <Text style={styles.heading} accessibilityRole='header'>{selected.title}</Text>
            {detailLoading && <Text style={styles.text}>Loading details…</Text>}
            {fields(detail || selected.row, detail ? selectedFields : selected.section.fields)}
            {detailFiles.length > 0 && <Text style={styles.heading}>Files</Text>}
            {detailFiles.map(file => <PillButton key={String(file.id)} label={String(file.name || file.alias || file.id)} small onPress={() => setSelected({ row: file, title: String(file.name || file.id), section: { ...selected.section, detailEndpoint: 'share/:id', detailKey: 'id', detailObjectPath: undefined, detailTreePath: undefined } })} />)}
            {!!error && <PillButton label='Retry details' small onPress={() => setSelected({ ...selected })} />}
        </GlassCard> : <>
            {repositories && sections.length > 1 && <RepositoryTabs sections={sections} index={activeSection} onSelect={index => {
                if (index !== activeSection) { setActiveSection(index); setQuery(''); setVisibleLimit(100) }
            }} />}
            {!repositories && sections.length > 1 && <View style={styles.row}>{sections.map((item, index) => <PillButton key={`${item.definition.label}:${index}`} label={`${item.definition.label}${item.definition.listPath === undefined ? '' : ` · ${item.rows.length}`}`} small tone={index === activeSection ? 'accent' : 'default'} onPress={() => { setActiveSection(index); setQuery(''); setVisibleLimit(100) }} />)}</View>}
            {section && <GlassCard style={styles.card}>
                <SectionTitle eyebrow={repositories ? undefined : section.definition.statusFeed ? 'Monitoring' : section.definition.listPath === undefined ? 'Overview' : 'Records'} title={section.definition.label} />
                {!!section.error && <InlineNotice message={section.error} />}
                {!!section.notice && <InlineNotice message={section.notice} />}
                {section.definition.listPath !== undefined && <>
                    <VoiceTextInput accessibilityLabel='Search records' value={query} onChangeText={setQuery} onSubmitEditing={() => { if (section.definition.searchParam) setServerSearch(query.trim()) }} placeholder={repositories ? 'Search…' : section.definition.searchParam ? 'Search records' : 'Filter loaded records'} placeholderTextColor={theme.textSoft} autoCapitalize='none' autoCorrect={false} returnKeyType='search' style={styles.input} />
                    {section.definition.searchParam && <View style={styles.row}><PillButton label='Search service' small disabled={loading} onPress={() => setServerSearch(query.trim())} />{!!serverSearch && <PillButton label='Clear' small onPress={() => { setQuery(''); setServerSearch('') }} />}</View>}
                    {!section.error && <Text style={styles.label}>{repositories ? repositoryResultCount(filteredRows.length) : `${Math.min(visibleLimit, filteredRows.length)} shown · ${filteredRows.length} matching · ${section.rows.length} loaded`}</Text>}
                </>}
                {!section.error && !filteredRows.length && <Text style={styles.text}>{query ? 'No matching records.' : 'No records found.'}</Text>}
                {section.definition.listPath === undefined ? <>
                    {section.rows.map((row, index) => <View key={index} style={[styles.card, compactStatusSummary && { flexDirection: 'row', flexWrap: 'wrap' }]}>{fields(row, section.definition.fields, undefined, compactStatusSummary)}</View>)}
                    {compactStatusSummary && statusChecks && <View style={{ borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingTop: spacing.md, gap: spacing.sm }}>
                        <Text style={[styles.heading, attentionChecks.length > 0 && { color: attentionColor }]}>{statusSummary}</Text>
                        {attentionChecks.slice(0, 2).map((check, index) => <View key={`${String(check.id || check.check_name || check.service || index)}`} style={{ gap: 3 }}>
                            <Text style={styles.text}>{String(check.check_name || check.service || 'Service')} · {String(check.status).toLowerCase()}{typeof check.latency_ms === 'number' ? ` · ${check.latency_ms.toLocaleString()} ms` : ''}</Text>
                            {typeof check.message === 'string' && !!check.message && <Text numberOfLines={2} style={styles.label}>{check.message}</Text>}
                        </View>)}
                        {attentionChecks.length > 2 && <Text style={styles.label}>And {attentionChecks.length - 2} more affected services</Text>}
                        <PillButton label='View service checks' small onPress={() => setActiveSection(sections.findIndex(item => item.definition.listPath === 'checks'))} />
                    </View>}
                </> : filteredRows.slice(0, visibleLimit).map((row, index) => {
                    const rowTitle = itemTitle(row, section.definition, `${section.definition.label} ${index + 1}`)
                    return <Pressable key={`${String(row.id || row.name || row.alias || index)}`} accessibilityRole='button' accessibilityLabel={`View ${rowTitle}`} style={styles.item} onPress={() => setSelected({ section: section.definition, row, title: rowTitle })}>
                        <Text numberOfLines={2} style={styles.heading}>{rowTitle}</Text>
                        {fields(row, section.definition.fields, 3)}
                        <Text style={styles.label}>View details</Text>
                    </Pressable>
                })}
                {!!section.pageError && <InlineNotice message={section.pageError} />}
                {filteredRows.length > visibleLimit && <PillButton label='Show 100 more' small onPress={() => setVisibleLimit(value => value + 100)} />}
                {!!section.nextCursor && <PillButton label={paging ? 'Loading more…' : section.pageError ? 'Retry loading more' : 'Load more from service'} small disabled={paging || loading} onPress={() => void loadMore()} />}
            </GlassCard>}
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Unable to load this service.' }
