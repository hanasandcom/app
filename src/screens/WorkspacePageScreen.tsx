import { presentHttpError, presentLog } from '../lib/log-presentation'
import { ReadRetry } from '../components/ReadRetry'
import { ScrollMore } from '../components/ScrollMore'
import { findingTime } from '../lib/findings'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Clock, Timer, ChevronDown, TriangleAlert, Plus, ExternalLink, ChevronLeft, File, HardDrive, Search, User, X } from 'lucide-react-native'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { useIsFocused } from '@react-navigation/native'
import { ActivityIndicator, Animated, AppState, BackHandler, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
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
type SelectedItem = { parent?: SelectedItem; section: WorkspaceSection; row: RecordValue; title: string }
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
    if (url.origin === 'https://api.hanasand.com' && url.pathname === '/api/logs/search') {
        url.hostname = 'logs.hanasand.com'
        if (url.searchParams.get('paginate') === '1') url.searchParams.set('rowsOnly', '1')
    }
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
    const logSearch = definition.endpoint.split('?')[0].replace(/^\//, '') === 'logs/search'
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

export function WorkspacePageScreen(props: { settings: AppSettings; path: string; title: string; service?: string; openWebsite?: (path: string) => void }) {
    if (props.path === '/status') return <PublicStatusScreen />
    return <WorkspaceDataPage {...props} />
}

export function repositoryResultCount(count: number) {
    return `${count} ${count === 1 ? 'result' : 'results'}`
}

function WorkspaceTabs({ sections, index, onSelect }: { sections: SectionState[]; index: number; onSelect: (index: number) => void }) {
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
                <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontWeight: '600', fontSize: sections.length > 2 ? 13 : 15, color: index === i ? theme.text : theme.textMuted }}>{sections.length === 4 ? ['Overview', 'Severity', 'Services', 'Events'][i] : definition.label === 'Repositories' ? 'Projects' : definition.label.replace(/ cases$/, '')}</Text>
            </Pressable>)}
        </View>
    </View>
}

function WorkspaceDataPage({ settings, path, title, service, openWebsite }: { settings: AppSettings; path: string; title: string; service?: string; openWebsite?: (path: string) => void }) {
    const theme = useAppTheme()
    const insets = useSafeAreaInsets()
    const [searchOpen, setSearchOpen] = useState(false)
    const [serverSearch, setServerSearch] = useState('')
    const logSearch = path === '/logs' || path === '/logs/realtime'
    const logs = logSearch || path === '/logs/errors'
    const [serviceFilter, setServiceFilter] = useState(path === '/logs' ? service : undefined)
    const definition = workspacePageDefinition(logSearch && (serverSearch || serviceFilter) ? '/logs/search' : path, serviceFilter)
    const repositories = definition?.path === '/repositories'
    const ListSurface = repositories ? View : GlassCard
    const events = path === '/organizations/events'
    const headerSearch = logs || events || repositories
    const autoRefresh = headerSearch
    const focused = useIsFocused()
    const [pulling, setPulling] = useState(false)
    const [sections, setSections] = useState<SectionState[]>([])
    const [activeSection, setActiveSection] = useState(0)
    const [selected, setSelected] = useState<SelectedItem | null>(null)
    const [detail, setDetail] = useState<RecordValue | null>(null)
    const [detailFiles, setDetailFiles] = useState<RecordValue[]>([])
    const [error, setError] = useState('')
    const [query, setQuery] = useState('')
    const [loading, setLoading] = useState(false)
    const [detailLoading, setDetailLoading] = useState(false)
    const [revision, setRevision] = useState(0)
    const [visibleLimit, setVisibleLimit] = useState(100)
    const [paging, setPaging] = useState(false)
    const accountScope = JSON.stringify([path, settings.apiBaseUrl, settings.siteBaseUrl, settings.userId, settings.authToken, settings.impersonationToken, settings.selectedOrganizationId])
    const currentScope = useRef(accountScope)
    currentScope.current = accountScope
    const pagingRequest = useRef(0)
    const pageController = useRef<AbortController | null>(null)
    const readingHistory = useRef(false)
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
        setSearchOpen(false); setActiveSection(0); setSelected(null); setDetail(null); setQuery(''); setServerSearch(''); setVisibleLimit(100); setPaging(false); pagingRequest.current += 1
    }, [path, settings.apiBaseUrl, settings.siteBaseUrl, settings.userId, settings.impersonationToken, settings.selectedOrganizationId])

    useEffect(() => {
        if (!logSearch || !searchOpen || query.trim() === serverSearch) return
        const timer = setTimeout(() => {
            setActiveSection(0)
            setVisibleLimit(100)
            setServerSearch(query.trim())
        }, 400)
        return () => clearTimeout(timer)
    }, [query, serverSearch, logSearch, searchOpen])

    const refreshList = autoRefresh && focused && authenticated && !selected && !loading && !paging
    useEffect(() => {
        if (!refreshList) return
        const refresh = () => {
            if (!readingHistory.current && !pageController.current && AppState.currentState === 'active') setRevision(value => value + 1)
        }
        const timer = setInterval(refresh, path === '/logs/realtime' && !serverSearch ? 5_000 : 30_000)
        const listener = AppState.addEventListener('change', refresh)
        return () => { clearInterval(timer); listener.remove() }
    }, [refreshList, path, serverSearch])

    useEffect(() => {
        const controller = new AbortController()
        const timeout = setTimeout(() => controller.abort(), Math.max(20_000, ...(definition?.sections.map(section => workspaceRequestTimeoutMs(section)) || [])))
        let active = true
        pageController.current?.abort()
        pageController.current = null
        pagingRequest.current += 1
        setPaging(false)
        const loadKey = JSON.stringify([accountScope, serverSearch, serviceFilter])
        const retainRows = (autoRefresh || path === '/status') && loadedScope.current === loadKey
        loadedScope.current = loadKey
        if (!retainRows) { readingHistory.current = false; setSections([]) }
        setError('')
        if (!definition || needsOrganization || !authenticated) { setLoading(false); setPulling(false); clearTimeout(timeout); return }
        setLoading(true)
        const requests = new Map<string, Promise<unknown>>()
        const work = definition.sections.map(async (section, index) => {
            const url = workspaceRequestUrl(settings, section, undefined, serverSearch)
            let pending = requests.get(url)
            if (!pending) { pending = fetchWorkspaceSection(settings, section, controller.signal, undefined, serverSearch); requests.set(url, pending) }
            const payload = await pending
            const result = { definition: section, rows: workspaceRows(payload, section), notice: workspaceSectionNotice(payload, section), nextCursor: nextCursor(payload, section) }
            // The Events tab can render before either case collection finishes.
            if (events && active) setSections(previous => {
                const next = previous.slice()
                next[index] = result
                return next
            })
            return result
        })
        void Promise.allSettled(work).then(results => {
            if (!active) return
            setSections(previous => results.map((result, index) => {
                if (result.status === 'fulfilled') return result.value
                const denied = result.reason instanceof WorkspaceResponseError && [401, 403, 404].includes(result.reason.status)
                const rows = retainRows && !denied ? previous[index]?.rows || [] : []
                return {
                    definition: definition.sections[index], rows,
                    error: controller.signal.aborted ? 'The service took too long to respond. Try refreshing.' : message(result.reason, logSearch),
                    notice: rows.length ? 'Refresh failed. Showing cached results from the previous request; check their timestamps.' : undefined,
                }
            }))
            setPulling(false)
            setLoading(false)
            clearTimeout(timeout)
        })
        return () => { active = false; controller.abort(); clearTimeout(timeout) }
    }, [path, settings.apiBaseUrl, settings.siteBaseUrl, settings.authToken, settings.userId, settings.impersonationToken, settings.selectedOrganizationId, revision, serverSearch, serviceFilter, events])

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
            if (selected.section.detailTreePath) setDetailFiles(workspaceFiles(workspaceValue(payload, selected.section.detailTreePath)).filter(file => file.id !== row.id))
        }).catch(cause => { if (requestId === sequence.current && !controller.signal.aborted) setError(message(cause)); else if (requestId === sequence.current) setError('The item took too long to load. Try again.') })
            .finally(() => { if (requestId === sequence.current) setDetailLoading(false); clearTimeout(timeout) })
        return () => { sequence.current += 1; controller.abort(); clearTimeout(timeout) }
    }, [selected, settings.apiBaseUrl, settings.siteBaseUrl, settings.authToken, settings.userId, settings.impersonationToken, settings.selectedOrganizationId])

    useEffect(() => {
        const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
            if (!selected) return false
            setSelected(selected.parent || null)
            return true
        })
        return () => subscription.remove()
    }, [selected])

    async function loadMore() {
        const section = sections[activeSection]
        if (loading || paging || pageController.current || !section?.nextCursor || !focused || selected) return
        const requestScope = accountScope
        const requestId = ++pagingRequest.current
        const index = activeSection
        const controller = new AbortController()
        pageController.current = controller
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
            if (pageController.current === controller) pageController.current = null
            if (currentScope.current === requestScope && pagingRequest.current === requestId) setPaging(false)
            clearTimeout(timeout)
        }
    }

    useEffect(() => () => { pagingRequest.current += 1; pageController.current?.abort() }, [])

    function fields(row: RecordValue, definitions: WorkspaceField[], limit?: number, compact = false) {
        return definitions.flatMap(field => {
            const value = workspaceFieldValue(row, field)
            return value === null ? [] : [{ label: field[0], value }]
        }).slice(0, limit).map(field => <View key={field.label} style={[{ gap: 3 }, compact && { width: '47%' }]}><Text style={styles.label}>{field.label}</Text><Text selectable numberOfLines={limit ? 2 : undefined} style={styles.text}>{field.value}</Text></View>)
    }
    const tabs = events ? definition?.sections.map(definition => ({ definition, rows: [] })) || [] : sections
    const section = sections[activeSection]
    const filteredRows = section?.rows.filter(row => path !== '/logs/realtime' ||
        /^(high|critical)$/.test(workspaceFieldValue(row, ['', 'normalized.severity|severity']) || '')
    ).filter(row => logSearch || !query.trim() || [itemTitle(row, section.definition, ''), ...section.definition.fields.map(field => workspaceFieldValue(row, field) || '')].join(' ').toLowerCase().includes(query.trim().toLowerCase())) || []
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
    const logReadError = logs && !selected ? section?.error || error : undefined
    return <Screen key={`${path}:${selected?.title || 'list'}`} title={path === '/status' ? 'Status' : title} subtitle={autoRefresh || path === '/status' ? undefined : selectedOrganization ? 'Organization workspace' : 'Personal workspace'}
        overlay={!!logReadError && <View pointerEvents='box-none' style={{ position: 'absolute', top: insets.top + 84, left: 20, right: 20, zIndex: 1000, elevation: 20 }}>
            <View accessibilityRole='alert' style={{
                flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 14, paddingVertical: 12,
                borderRadius: 18, borderCurve: 'continuous', borderWidth: 1,
                borderColor: 'rgba(226,126,133,0.58)', backgroundColor: 'rgba(92,31,39,0.72)',
                shadowColor: '#8d2632', shadowOpacity: 0.2, shadowRadius: 16, shadowOffset: { width: 0, height: 6 },
            }}>
                <TriangleAlert color='#ffc1c5' size={18} style={{ marginTop: 1 }} />
                <Text style={{ flex: 1, color: '#fff0f1', fontSize: 13, lineHeight: 19, fontWeight: '500' }}>{logReadError}</Text>
                <Pressable accessibilityRole='button' accessibilityLabel='Retry log search' disabled={loading}
                    onPress={() => { readingHistory.current = false; setRevision(value => value + 1) }}
                    style={{ paddingLeft: 4, paddingVertical: 2, opacity: loading ? 0.45 : 1 }}>
                    <Text style={{ color: '#ffd4d6', fontSize: 13, lineHeight: 19, fontWeight: '600' }}>Retry</Text>
                </Pressable>
            </View>
        </View>}
        onScroll={event => {
            if (selected || !autoRefresh) return
            // Keep the current cursor chain intact while reading older records.
            readingHistory.current = event.nativeEvent.contentOffset.y > 8
        }}
        refreshing={pulling || detailLoading} onRefresh={authenticated && definition && !needsOrganization ? () => {
            if (selected && !detailLoading) setSelected({ ...selected })
            else if (!selected && !loading && !paging) { readingHistory.current = false; setPulling(true); setRevision(value => value + 1) }
        } : undefined}
        right={<View style={styles.row}>
            {headerSearch && !selected && <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search ' + title}
                style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}
                onPress={() => {
                    if (searchOpen) { setServerSearch(''); setQuery(''); setVisibleLimit(100) }
                    setSearchOpen(!searchOpen)
                }}>{searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}</Pressable>}
            {repositories && openWebsite && !settings.impersonationToken && !settings.impersonatingUserId && <Pressable
                accessibilityRole='link' accessibilityLabel={selected ? 'Open web editor' : 'Create project on website'}
                style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.surfaceBorder }}
                onPress={() => {
                    if (!selected) return openWebsite('/s')
                    const project = selected.parent || selected
                    const alias = project.row.alias || project.row.id
                    if (typeof alias !== 'string' || !alias || alias === '.' || alias === '..') return
                    openWebsite('/p/' + encodeURIComponent(alias) + (selected.parent ? '?file=' + encodeURIComponent(String(selected.row.id)) : ''))
                }}>
                {selected ? <ExternalLink size={18} color={theme.text} /> : <Plus size={20} color={theme.text} />}
            </Pressable>}
        </View>}
        belowHeader={headerSearch && searchOpen && !selected && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
            <VoiceTextInput accessibilityLabel={'Search ' + title} autoFocus value={query} onChangeText={setQuery} placeholder={repositories ? `Search ${activeSection ? 'files' : 'projects'}` : events ? 'Search…' : logSearch ? 'Search all logs…' : 'Search errors…'}
                autoCapitalize='none' autoCorrect={false} placeholderTextColor={theme.textSoft} returnKeyType='search' style={styles.input} />
        </View>}
        left={selected && headerSearch ? <Pressable accessibilityRole='button' accessibilityLabel='Back' hitSlop={10} onPress={() => setSelected(selected.parent || null)}><ChevronLeft color={theme.text} size={24} /></Pressable> : selected ? <PillButton label='Back' small onPress={() => setSelected(null)} /> : undefined}
    >
        {!!serviceFilter && !selected && <Pressable accessibilityRole='button' accessibilityLabel={'Clear service filter ' + serviceFilter}
            style={[styles.row, { alignItems: 'center', minHeight: 44 }]} onPress={() => {
                pagingRequest.current += 1
                setPaging(false); setVisibleLimit(100); setServiceFilter(undefined)
            }}>
            <Text style={styles.text}>{serviceFilter}</Text><X size={16} color={theme.text} />
        </Pressable>}
        {!autoRefresh && !selected && !!section?.error && <ReadRetry disabled={loading || paging} read={() => setRevision(value => value + 1)} />}
        {!authenticated && <InlineNotice message='Sign in to view your workspace.' />}
        {needsOrganization && <InlineNotice message='Select an organization from Organizations to view this page.' />}
        {unsupported && <InlineNotice message='This service does not have a native workflow yet.' />}
        {!!error && !logs && <InlineNotice message={error} />}
        {loading && !autoRefresh && !sections.length && !pulling && <GlassCard><Text style={styles.text}>Loading {title.toLowerCase()}…</Text></GlassCard>}
        {selected && logs && !['counts', 'services'].includes(selected.section.listPath || '') ? <LogDetail row={selected.row} /> : selected ? <>
            <GlassCard style={styles.card}>
                {!(repositories && selected.section.detailTreePath) && <Text style={styles.heading} accessibilityRole='header'>{selected.title}</Text>}
                {detailLoading && <Text style={styles.text}>Loading details…</Text>}
                {repositories ? <>
                    {selected.section.detailTreePath && <RepositorySummary row={selected.row} title={selected.title} />}
                    {!!detail && typeof detail.content === 'string' && !!detail.content && <Text selectable style={{ color: theme.text, fontFamily: 'Courier', fontSize: 14 }}>{detail.content}</Text>}
                    {detail && !detail.content && !detailFiles.length && <Text style={styles.text}>{detail.type === 'folder' ? 'Empty project' : 'Empty file'}</Text>}
                </> : fields(detail || selected.row, detail ? selectedFields : selected.section.fields)}
                {!!error && <ReadRetry disabled={detailLoading} read={() => setSelected({ ...selected })} />}
            </GlassCard>
            {repositories && detailFiles.map(file =>
                <Pressable key={String(file.id)} accessibilityRole='button'
                    onPress={() => setSelected({ parent: selected, row: file, title: String(file.name || file.id), section: definition!.sections[1] })}>
                    <GlassCard style={[styles.row, { alignItems: 'center' }]}>
                        <File color={theme.textMuted} size={18} />
                        <Text style={[styles.text, { flex: 1 }]}>{String(file.name || file.alias || file.id)}</Text>
                    </GlassCard>
                </Pressable>)}
        </> : <>
            {autoRefresh && tabs.length > 1 && <WorkspaceTabs sections={tabs} index={activeSection} onSelect={index => {
                if (index !== activeSection) { readingHistory.current = false; setActiveSection(index); setQuery(''); setVisibleLimit(100) }
            }} />}
            {autoRefresh && loading && !section && !pulling && <ActivityIndicator accessibilityLabel={'Loading ' + title} color={theme.textMuted} />}
            {!autoRefresh && sections.length > 1 && <View style={styles.row}>{sections.map((item, index) => <PillButton key={`${item.definition.label}:${index}`} label={`${item.definition.label}${item.definition.listPath === undefined ? '' : ` · ${item.rows.length}`}`} small tone={index === activeSection ? 'accent' : 'default'} onPress={() => { setActiveSection(index); setQuery(''); setVisibleLimit(100) }} />)}</View>}
            {section && (logs && section.error ? null : <ListSurface style={styles.card}>
                {!headerSearch && !repositories && <SectionTitle eyebrow={section.definition.statusFeed ? 'Monitoring' : section.definition.listPath === undefined ? 'Overview' : 'Records'} title={section.definition.label} />}
                {!!section.notice && (logs ? <LogNotice notice={section.notice} /> : <InlineNotice message={section.notice} />)}
                {!headerSearch && section.definition.listPath !== undefined && <>
                    <VoiceTextInput accessibilityLabel='Search records' value={query} onChangeText={setQuery} onSubmitEditing={() => { if (section.definition.searchParam) setServerSearch(query.trim()) }} placeholder={repositories ? 'Search…' : section.definition.searchParam ? 'Search records' : 'Filter loaded records'} placeholderTextColor={theme.textSoft} autoCapitalize='none' autoCorrect={false} returnKeyType='search' style={styles.input} />
                    {section.definition.searchParam && <View style={styles.row}><PillButton label='Search service' small disabled={loading} onPress={() => setServerSearch(query.trim())} />{!!serverSearch && <PillButton label='Clear' small onPress={() => { setQuery(''); setServerSearch('') }} />}</View>}
                    {!section.error && <Text style={styles.label}>{repositories ? repositoryResultCount(filteredRows.length) : `${Math.min(visibleLimit, filteredRows.length)} shown · ${filteredRows.length} matching · ${section.rows.length} loaded`}</Text>}
                </>}
                {!section.error && !filteredRows.length && <Text style={styles.text}>{query ? 'No matching records.' : path === '/logs/realtime' ? 'No high or critical events in the last 24 hours.' : 'No records found.'}</Text>}
                {section.definition.listPath === undefined ? <>
                    {section.rows.map((row, index) => logs ? <LogOverview key={index} row={row} /> : <View key={index} style={[styles.card, compactStatusSummary && { flexDirection: 'row', flexWrap: 'wrap' }]}>{fields(row, section.definition.fields, undefined, compactStatusSummary)}</View>)}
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
                    if (logs) return <Pressable key={String(row.id || index)} accessibilityRole='button'
                        style={{ gap: 5, paddingVertical: 6, ...(index ? { borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingTop: 12 } : {}) }}
                        onPress={() => setSelected({ section: section.definition, row, title: rowTitle })}>
                        {section.definition.listPath === 'counts' || section.definition.listPath === 'services'
                            ? <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={styles.text}>{rowTitle}</Text><Text style={styles.heading}>{String(row.count ?? '—')}</Text></View>
                            : <LogRow row={row} title={rowTitle} />}
                    </Pressable>
                    if (repositories && section.definition.label === 'Repositories') {
                        return <Pressable key={rowTitle} accessibilityRole='button' accessibilityLabel={`Open project ${rowTitle}`}
                            onPress={() => setSelected({ section: section.definition, row, title: rowTitle })}>
                            <GlassCard style={{ gap: spacing.sm }}><RepositorySummary row={row} title={rowTitle} /></GlassCard>
                        </Pressable>
                    }
                    if (repositories) return <Pressable key={String(row.id)} accessibilityRole='button'
                        onPress={() => setSelected({ section: row.type === 'folder' ? definition!.sections[0] : section.definition, row: row.type === 'folder' ? { ...row, alias: row.alias || row.id } : row, title: rowTitle })}>
                        <GlassCard style={[styles.row, { alignItems: 'center' }]}>
                            <File size={18} color={theme.textMuted} />
                            <Text style={[styles.text, { flex: 1 }]}>{rowTitle}</Text>
                        </GlassCard>
                    </Pressable>
                    return <Pressable key={`${String(row.id || row.name || row.alias || index)}`} accessibilityRole='button' accessibilityLabel={`View ${rowTitle}`} style={events && !index ? { gap: spacing.sm } : styles.item} onPress={() => setSelected({ section: section.definition, row, title: rowTitle })}>
                        <Text numberOfLines={2} style={styles.heading}>{rowTitle}</Text>
                        {events ? <RecordSummary row={row} title={rowTitle} /> : fields(row, section.definition.fields, 3)}
                        {!headerSearch && <Text style={styles.label}>View details</Text>}
                    </Pressable>
                })}
                {autoRefresh && (filteredRows.length > visibleLimit
                    ? <ScrollMore load={() => setVisibleLimit(visibleLimit + 100)} />
                    : !!section.nextCursor && !section.pageError && <ScrollMore remote disabled={loading || paging || !focused} load={() => void loadMore()} />)}
                {!!section.pageError && <InlineNotice message={section.pageError} />}
                {paging && <ActivityIndicator accessibilityLabel='Loading more records' />}
                {!!section.pageError && !!section.nextCursor && <ReadRetry disabled={paging || loading} read={() => void loadMore()} />}
            </ListSurface>)}
        </>}
    </Screen>
}
function message(cause: unknown, logSearch = false) {
    if (logSearch && cause instanceof WorkspaceResponseError && /database-query-timeout|log search timed out|search took too long|query timed? out/i.test(cause.message)) return 'Log search timed out. Try again.'
    return cause instanceof Error ? cause.message : 'Unable to load this service.'
}

function RepositorySummary({ row, title }: { row: RecordValue, title: string }) {
    const theme = useAppTheme()
    const updated = row.last_updated
    const metrics = [
        { icon: User, label: 'Owner', value: workspaceFieldValue(row, ['Owner', 'owner']) },
        { icon: File, label: 'Files', value: workspaceFieldValue(row, ['Files', 'file_count']) },
        { icon: HardDrive, label: 'Size', value: workspaceFieldValue(row, ['Size', 'total_size', 'bytes'])?.replace(' ', '') },
    ]
    return <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text numberOfLines={1} style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' }}>{title}</Text>
            {typeof updated === 'string' && Number.isFinite(Date.parse(updated)) &&
                <Text style={{ color: theme.textMuted, fontSize: 12 }}>{findingTime(updated)}</Text>}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            {metrics.map(({ icon: Icon, label, value }) => value && <View key={label} accessible accessibilityLabel={label + ', ' + value}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: label === 'Owner' ? 1 : 0 }}>
                <Icon size={15} color={theme.textMuted} />
                <Text numberOfLines={1} style={{ color: theme.textMuted, flexShrink: 1 }}>{value}</Text>
            </View>)}
        </View>
    </>
}

function RecordSummary({ row, title }: { row: RecordValue, title: string }) {
    const theme = useAppTheme()
    const time = workspaceValue(row, 'updatedAt|created_at|createdAt|alertedAt|firstSeenAt')
    const info = [row.status_code, row.service, row.status, row.severity || row.priority, row.path]
        .filter(value => typeof value === 'number' || typeof value === 'string' && value && value !== title)
    const description = workspaceValue(row, 'summary|description')
    return <>
        {typeof description === 'string' && description !== title && <Text numberOfLines={2} style={{ color: theme.textMuted }}>{description}</Text>}
        {(!!info.length || typeof time === 'string' && Number.isFinite(Date.parse(time))) && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {!!info.length && <Text numberOfLines={2} style={{ color: theme.textMuted, flexShrink: 1 }}>{info.join(' · ')}</Text>}
            {typeof time === 'string' && Number.isFinite(Date.parse(time)) && <Text style={{ fontSize: 12, color: theme.textMuted }}>{findingTime(time)}</Text>}
        </View>}
    </>
}

function LogNotice({ notice }: { notice: string }) {
    const theme = useAppTheme()
    const short = notice.replace(/Historical error totals are temporarily unavailable[^\n]*/i, 'Historical totals unavailable')
        .replace(/The historical excluded event count is temporarily unavailable[^\n]*/i, 'Excluded count unavailable')
    return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <TriangleAlert size={15} color={theme.warning} /><Text style={{ color: theme.textMuted, flex: 1, fontSize: 13 }}>{short}</Text>
    </View>
}

function LogOverview({ row }: { row: RecordValue }) {
    const theme = useAppTheme()
    const [open, setOpen] = useState(false)
    const value = (path: string) => workspaceFieldValue(row, ['', path])
    const generated = value('generated_at')
    const error = value('processing.catchup.last_error')
    const delay = value('processing.last_error')
    const muted = { color: theme.textMuted, fontSize: 13 }
    const line = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 8 }
    const metrics = [['Pending', 'pending_commands.count'], ['Backlog', 'catchup.remaining']]
    if (open) metrics.push(['Processed', 'catchup.processed'], ['Excluded', 'skipped_events'], ['Processor', 'updated_at'], ['Catch-up', 'catchup.updated_at'])
    return <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ gap: 10 }}>
        <View style={line}>
            <Timer size={16} color={theme.textMuted} /><Text style={muted}>{value('hours')}h</Text>
            <View style={{ flex: 1 }} />
            {generated && <><Clock size={15} color={theme.textMuted} /><Text style={muted}>{findingTime(generated)}</Text></>}
            <ChevronDown size={17} color={theme.textMuted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
        </View>
        {metrics.map(([label, path]) => {
            const v = workspaceValue(row, 'processing.' + path)
            if (typeof v !== 'number' && typeof v !== 'string') return null
            return <View key={path} style={line}><Text style={[muted, { flex: 1 }]}>{label}</Text>
                <Text style={{ color: theme.text }}>{path.endsWith('updated_at') ? findingTime(String(v)) : v.toLocaleString()}</Text>
            </View>
        })}
        {error && <Text numberOfLines={open ? undefined : 1} style={{ color: theme.warning }}>{!open && /timeout/i.test(error) ? 'Catch-up timed out' : error}</Text>}
        {delay && delay !== error && <Text numberOfLines={open ? undefined : 1} style={{ color: theme.warning }}>{delay}</Text>}
    </Pressable>
}

function LogDetail({ row }: { row: RecordValue }) {
    const theme = useAppTheme()
    const log = presentLog(row)
    const http = presentHttpError(row)
    const details = [log.service, workspaceFieldValue(row, ['', 'normalized.severity|normalized.level|level']),
        workspaceFieldValue(row, ['', 'normalized.host|host'])]
    const at = workspaceFieldValue(row, ['', 'event_timestamp|created_at'])
    const tokens = log.structured ? log.body.split(/("(?:[^"\\]|\\.)*"(?:\s*(?=:))?|\b(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b)/g) : [log.body]
    return <View style={{ gap: 9 }}>
        <Text selectable accessibilityRole='header' style={{ color: theme.text, fontSize: 20, fontWeight: '700' }}>{http.family ? http.title : log.title}</Text>
        <Text style={{ color: theme.textMuted, fontSize: 13 }}>{[...details, at && findingTime(at)].filter(Boolean).join(' · ')}</Text>
        <Text accessibilityRole='header' style={{ color: theme.text, marginTop: 8, fontWeight: '600' }}>Message</Text>
        <Text selectable style={{ color: theme.text, fontFamily: 'Courier', fontSize: 13, lineHeight: 19,
            backgroundColor: theme.backgroundRaised, padding: 12, borderRadius: 12 }}>
            {tokens.map((token, index) => <Text key={index} style={{ color: !log.structured || index % 2 === 0 ? theme.text
                : token.startsWith('"') ? tokens[index + 1]?.startsWith(':') ? theme.accent : theme.success : theme.warning }}>{token}</Text>)}
        </Text>
    </View>
}

function LogRow({ row, title }: { row: RecordValue; title: string }) {
    const theme = useAppTheme()
    const value = (path: string) => workspaceFieldValue(row, ['', path])
    const status = value('status_code|normalized.severity|normalized.level|level')
    const at = value('event_timestamp|created_at')
    const log = presentLog({ ...row, message: row.message ?? title })
    const http = presentHttpError(row)
    const color = http.family ? ({
        1: theme.textMuted, 2: theme.success, 3: theme.isLight ? '#345f95' : '#8cb6ed',
        4: theme.warning, 5: theme.danger,
    }[http.family] || theme.textMuted) : status && /^(critical|error|high)$/i.test(status) ? theme.danger : theme.textMuted
    return <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            {status && <Text style={{ color, fontSize: 12, fontWeight: '600', borderWidth: 1, borderColor: color, borderRadius: 10, paddingHorizontal: 7 }}>{status}</Text>}
            <Text numberOfLines={1} style={{ color: theme.text, flex: 1, fontWeight: '600' }}>{http.family ? http.title : log.title}</Text>
            {at && <Text style={{ color: theme.textMuted, fontSize: 12 }}>{findingTime(at)}</Text>}
        </View>
        <Text numberOfLines={2} style={{ color: theme.textMuted }}>{http.family ? http.request : [log.service, log.message !== log.title && log.message].filter(Boolean).join(' · ')}</Text>
    </>
}
