import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Activity, ArrowLeft, CheckCircle2, Circle, MoreHorizontal, Pause, Play, Plus, RotateCw, Search, Terminal, Trash2, RotateCcw, UserRound, X } from 'lucide-react-native'
import { ActivityIndicator, Animated, Modal, Pressable, ScrollView, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { DropdownMenu, GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { vmServices, type VmServices } from '../features/virtual-machines/services'
import { useVmWorkspace } from '../features/virtual-machines/useWorkspace'
import { vmScope, ownAccount } from '../features/virtual-machines/transport'
import { CreatePanel } from '../features/virtual-machines/CreatePanel'
import { DetailPanel } from '../features/virtual-machines/DetailPanel'
import { defaultVmFilter, filterVms } from '../features/virtual-machines/inventory'
import { VmField } from '../features/virtual-machines/Field'
import { VmRow, VmText } from '../features/virtual-machines/ui'
import { VmResourcePills } from '../features/virtual-machines/ResourcePills'
import { InfrastructureHosts } from './InfrastructureHosts'
import { TerminalSurface } from '../features/terminal/TerminalSurface'
import { HostDetailsPanel } from '../features/virtual-machines/HostDetailsPanel'
export type VirtualMachinesScreenProps = { settings: AppSettings; onOpenCheckout: (url: string) => void | Promise<void>; services?: VmServices }
type PowerAction = 'start' | 'stop' | 'restart'
type PowerProgress = { target: string; action: PowerAction; lines: string[] }
type PowerConfirmation = { targets: string[]; action: PowerAction; bulk?: boolean }
type VmToastState = { id: number; message: string }
function deletionCountdown(deleteAfter: string | null, now: number) {
    const date = deleteAfter ? new Date(deleteAfter) : null
    if (!date || !Number.isFinite(date.getTime())) return 'Will be deleted'
    const remaining = date.getTime() - now
    if (remaining <= 0) return 'Deleting…'
    if (remaining < 60_000) return `Will be deleted in ${Math.ceil(remaining / 1000)} seconds`
    if (remaining < 60 * 60_000) return `Will be deleted in ${Math.ceil(remaining / 60_000)} minutes`
    const today = new Date(now); today.setHours(0, 0, 0, 0)
    const deletionDay = new Date(date); deletionDay.setHours(0, 0, 0, 0)
    const calendarDays = Math.round((deletionDay.getTime() - today.getTime()) / 86_400_000)
    if (calendarDays === 1) return 'Will be deleted tomorrow'
    if (calendarDays > 1 && calendarDays <= 7) return `Will be deleted in ${calendarDays} days`
    const day = String(date.getDate()).padStart(2, '0')
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const year = date.getFullYear() === new Date(now).getFullYear() ? '' : `.${String(date.getFullYear()).slice(-2)}`
    return `Will be deleted ${day}.${month}${year}`
}
export function VirtualMachinesScreen(props: VirtualMachinesScreenProps) { return <VmWorkspaceScreen key={vmScope(props.settings)} {...props} /> }
function VmWorkspaceScreen({ settings, onOpenCheckout, services: injected }: VirtualMachinesScreenProps) {
    const theme = useAppTheme()
    const services = useMemo(() => injected || vmServices, [injected])
    const w = useVmWorkspace(settings, services)
    const scrollViewRef = useRef<ScrollView>(null)
    const workspaceRef = useRef(w); workspaceRef.current = w
    const metricsLoadMoreRef = useRef<(() => void) | null>(null)
    const hostDetailsRefreshRef = useRef<(() => Promise<void>) | null>(null)
    const metricsActiveRef = useRef(false)
    const bindMetricsLoadMore = useCallback((loadMore: (() => void) | null) => { metricsLoadMoreRef.current = loadMore }, [])
    const setMetricsActive = useCallback((active: boolean) => { metricsActiveRef.current = active }, [])
    const [mode, setMode] = useState<'inventory' | 'create' | 'details' | 'host-details'>('inventory'), [filter, setFilter] = useState(defaultVmFilter), [limit, setLimit] = useState(30), [showMoreFilters, setShowMoreFilters] = useState(false), [searchOpen, setSearchOpen] = useState(false), [globalSearch, setGlobalSearch] = useState(''), [consoleTarget, setConsoleTarget] = useState('')
    const [selectedHostId, setSelectedHostId] = useState('')
    const [hostInitialTab, setHostInitialTab] = useState<'overview' | 'console'>('overview')
    const [metricsShortcut, setMetricsShortcut] = useState(0)
    const [showDeleted, setShowDeleted] = useState(false)
    const [pullRefreshing, setPullRefreshing] = useState(false)
    const [startingTarget, setStartingTarget] = useState('')
    const [selectionMode, setSelectionMode] = useState(false)
    const [selectedVms, setSelectedVms] = useState<string[]>([])
    const [bulkQueue, setBulkQueue] = useState<{ targets: string[]; action: PowerAction } | null>(null)
    const [consoleModalOpen, setConsoleModalOpen] = useState(false)
    const [powerConfirmation, setPowerConfirmation] = useState<PowerConfirmation | null>(null)
    const [powerProgress, setPowerProgress] = useState<PowerProgress | null>(null)
    const [actionError, setActionError] = useState('')
    const [toast, setToast] = useState<VmToastState | null>(null)
    const [deletionClock, setDeletionClock] = useState(() => Date.now())
    const [deletionBadgeExpanded, setDeletionBadgeExpanded] = useState(true)
    const deletedSurface = theme.isLight ? '#f3e0e0' : 'rgba(150,55,60,0.22)'
    const deletedBorder = theme.isLight ? '#d8aaaa' : 'rgba(210,100,105,0.42)'
    const toastSequence = useRef(0)
    const toastDelay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const deletionBadgeY = useRef<number | null>(null)
    const deletionBadgeViewport = useRef({ y: 0, height: 0 })
    const deletionBadgeSeen = useRef(false)
    const deletionBadgeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const showDeletedRef = useRef(showDeleted); showDeletedRef.current = showDeleted
    const deletionBadgeProgress = useRef(new Animated.Value(1)).current
    const g = w.ops.generation, rows = w.snapshot.inventory?.value
    const hasScheduledDeletion = !!rows?.some(vm => !!(vm.deleted_at || vm.delete_after))
    const deletedCount = rows?.filter(vm => !!(vm.deleted_at || vm.delete_after)).length || 0
    const deletionLabel = `${deletedCount} scheduled for deletion`
    const deletionLabelWidth = Math.max(104, deletionLabel.length * 6.6)
    // Keep the collapsed trash control square. When the label expands, the
    // icon stays centered in this same fixed-width trailing slot.
    const deletionBadgeIconSlotWidth = 38
    const deletionBadgeWidth = deletionBadgeProgress.interpolate({ inputRange: [0, 1], outputRange: [deletionBadgeIconSlotWidth, deletionLabelWidth + deletionBadgeIconSlotWidth + 10] })
    const deletionLabelOpacity = deletionBadgeProgress
    const deletionLabelAnimatedWidth = deletionBadgeProgress.interpolate({ inputRange: [0, 1], outputRange: [0, deletionLabelWidth] })
    const updateDeletionBadgeVisibility = () => {
        const y = deletionBadgeY.current
        const { y: scrollY, height } = deletionBadgeViewport.current
        if (y === null || height <= 0 || deletionBadgeSeen.current) return
        if (y + 38 < scrollY || y > scrollY + height) return
        deletionBadgeSeen.current = true
        clearTimeout(deletionBadgeTimer.current)
        deletionBadgeTimer.current = setTimeout(() => {
            if (!showDeletedRef.current) setDeletionBadgeExpanded(false)
        }, 3000)
    }
    useEffect(() => {
        if (!hasScheduledDeletion) return
        const timer = setInterval(() => setDeletionClock(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [hasScheduledDeletion])
    useEffect(() => {
        Animated.timing(deletionBadgeProgress, { toValue: deletionBadgeExpanded ? 1 : 0, duration: 240, useNativeDriver: false }).start()
    }, [deletionBadgeExpanded, deletionBadgeProgress])
    useEffect(() => () => clearTimeout(deletionBadgeTimer.current), [])
    useEffect(() => {
        if (mode !== 'details' || !w.selected || !w.visible) return
        const controller = new AbortController()
        const checkStatus = async () => {
            try {
                const latest = await services.loadVm(settings, w.selected, controller.signal)
                if (!controller.signal.aborted) workspaceRef.current.updateVmStatus(w.selected, latest.value.status || 'Status unavailable', latest.value.status_checked_at)
            } catch { /* Keep the cached status visible if a quiet background check fails. */ }
        }
        void checkStatus()
        const timer = setInterval(() => void checkStatus(), 5000)
        return () => { clearInterval(timer); controller.abort() }
    }, [mode, w.selected, w.visible, services, settings])
    const needle = globalSearch.trim().toLocaleLowerCase()
    const filtered = rows ? filterVms(rows, { ...filter, lifecycle: showDeleted ? 'all' : 'active' }).filter(vm => !needle || Object.values(vm).some(value => String(value || '').toLocaleLowerCase().includes(needle))).sort((a, b) => Number(!!(b.deleted_at || b.delete_after)) - Number(!!(a.deleted_at || a.delete_after)) || a.name.localeCompare(b.name)) : []
    const selectedRows = (rows || []).filter(vm => selectedVms.includes(vm.name) && !(vm.deleted_at || vm.delete_after))
    const startTargets = selectedRows.filter(vm => vm.status?.toLowerCase() === 'stopped').map(vm => vm.name)
    const stopTargets = selectedRows.filter(vm => vm.status?.toLowerCase() === 'running').map(vm => vm.name)
    const restartTargets = stopTargets
    const input = (change: () => void) => { if (w.ops.idle(g)) change() }
    const stopAll = () => w.request(g, 'stop_all', 'all-vms', 'Schedule all VM shutdowns?', 'This queues shutdowns for all VMs in 20 minutes. It is a global action, not limited by this list or workspace filter.', async (op, grant) => {
        const receipt = await services.stopAll(settings, grant.platform!, op.signal)
        return `${receipt.message} · ${receipt.vms.length} VMs in the receipt. Shutdown is queued, not completed.`
    })
    const showToastAfterDelay = useCallback((message: string) => {
        clearTimeout(toastDelay.current)
        setToast(null)
        const id = ++toastSequence.current
        toastDelay.current = setTimeout(() => setToast({ id, message }), 3000)
    }, [])
    const dismissToast = useCallback((id: number) => setToast(current => current?.id === id ? null : current), [])
    useEffect(() => () => clearTimeout(toastDelay.current), [])
    const requestPower = (target: string, action: PowerAction) => setPowerConfirmation({ targets: [target], action })
    const requestBulkPower = (targets: string[], action: PowerAction) => {
        if (targets.length) setPowerConfirmation({ targets, action, bulk: true })
    }
    const runBulkPower = useCallback((targets: string[], action: 'stop' | 'restart') => {
        const workspace = workspaceRef.current
        if (!workspace.writable || workspace.snapshot.platform?.value.canEdit !== true || !targets.length) return
        setActionError('')
        workspace.request(workspace.ops.generation, 'stop_all', 'selected-batch', '', '', async (op, grant) => {
            const receipt = await services.batchPower(settings, targets, grant.platform!, action, op.signal)
            const checkedAt = new Date().toISOString()
            for (const result of receipt.results) {
                if (result.ok) workspaceRef.current.updateVmStatus(result.name, action === 'stop' ? 'stopped' : 'running', checkedAt)
            }
            if (receipt.failed) {
                const failures = receipt.results.filter(result => !result.ok).map(result => `VM ${result.name}: ${result.message}`).join(' ')
                return `${receipt.succeeded} ${action === 'stop' ? 'stopped' : 'restarted'}; ${receipt.failed} failed. ${failures}`
            }
            return `${receipt.succeeded} VMs ${action === 'stop' ? 'stopped' : 'restarted'}.`
        }, false, false)
    }, [services, settings])
    const runPowerAction = useCallback((target: string, action: PowerAction) => {
        const workspace = workspaceRef.current
        if (!workspace.writable || workspace.snapshot.platform?.value.canEdit !== true) {
            setBulkQueue(null)
            setPowerProgress(null)
            showToastAfterDelay('VM actions are unavailable right now.')
            return
        }
        setActionError('')
        setPowerProgress({ target, action, lines: [`${action === 'start' ? 'Starting' : action === 'stop' ? 'Stopping' : 'Restarting'} VM...`] })
        workspace.request(workspace.ops.generation, 'power', target, '', '', async (op, grant) => {
            await services.power(settings, grant.vm!, grant.management!, action, op.signal)
            setPowerProgress(current => current?.target === target ? { ...current, lines: [...current.lines, `${action === 'stop' ? 'Stop' : action === 'start' ? 'Start' : 'Restart'} request accepted. Checking VM status...`] } : current)
            return ''
        }, false, false)
    }, [services, settings, showToastAfterDelay])
    const confirmPower = () => {
        if (!powerConfirmation) return
        const { targets, action, bulk } = powerConfirmation
        setPowerConfirmation(null)
        if (bulk && action !== 'start') runBulkPower(targets, action)
        else if (targets.length > 1) setBulkQueue({ targets, action })
        else if (targets[0]) runPowerAction(targets[0], action)
    }
    useEffect(() => {
        if (!bulkQueue || powerProgress || w.ops.writing || w.ops.reading) return
        const [target, ...remaining] = bulkQueue.targets
        if (!target) { setBulkQueue(null); return }
        setBulkQueue(remaining.length ? { ...bulkQueue, targets: remaining } : null)
        runPowerAction(target, bulkQueue.action)
    }, [bulkQueue, powerProgress, w.ops.writing, w.ops.reading, runPowerAction])
    useEffect(() => { if (w.channel) scrollViewRef.current?.scrollTo({ y: 0, animated: true }) }, [w.channel])
    useEffect(() => {
        if (!startingTarget || !w.channel) return
        const controller = new AbortController()
        let cancelled = false
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
        void (async () => {
            const deadline = Date.now() + 120_000
            while (!cancelled && Date.now() < deadline) {
                try {
                    const latest = await services.loadVm(settings, startingTarget, controller.signal)
                    if (['running', 'frozen'].includes(latest.value.status?.toLowerCase() || '')) {
                        workspaceRef.current.updateVmStatus(startingTarget, latest.value.status || 'Running', latest.value.status_checked_at)
                        showToastAfterDelay(`VM ${startingTarget} started.`)
                        setStartingTarget(''); setConsoleTarget('')
                        workspaceRef.current.dismissPrivate()
                        void workspaceRef.current.refresh(workspaceRef.current.ops.generation, false)
                        return
                    }
                } catch { /* Keep streaming terminal output while status polling retries. */ }
                await wait(2000)
            }
            if (!cancelled) {
                setStartingTarget(''); setConsoleTarget('')
                workspaceRef.current.dismissPrivate()
                const message = 'The VM could not be started. Please try again.'
                setActionError(message)
                showToastAfterDelay(message)
            }
        })()
        return () => { cancelled = true; controller.abort() }
    }, [startingTarget, w.channel, services, settings, showToastAfterDelay])
    useEffect(() => {
        if (startingTarget && !w.channel && !w.ops.writing) { setStartingTarget(''); setConsoleTarget('') }
    }, [startingTarget, w.channel, w.ops.writing])
    const progressTarget = powerProgress?.target
    const progressAction = powerProgress?.action
    useEffect(() => {
        if (!progressTarget || !progressAction || w.ops.writing || w.ops.reading) return
        if (w.error && w.error !== 'VM information could not be loaded.') {
            setActionError(w.error)
            showToastAfterDelay(w.error)
            setBulkQueue(null)
            setPowerProgress(null)
            return
        }
        let cancelled = false, finishTimer: ReturnType<typeof setTimeout> | undefined
        if (progressAction === 'restart') {
            setPowerProgress(current => current?.target === progressTarget ? { ...current, lines: [...current.lines, 'VM status refreshed.'] } : current)
            showToastAfterDelay(`Restart request accepted for VM ${progressTarget}.`)
            finishTimer = setTimeout(() => {
                if (!cancelled) {
                    setPowerProgress(null)
                    const workspace = workspaceRef.current
                    void workspace.refresh(workspace.ops.generation, false, progressTarget)
                }
            }, 900)
            return () => { cancelled = true; clearTimeout(finishTimer) }
        }
        const controller = new AbortController()
        const wait = (ms: number) => new Promise(resolve => { finishTimer = setTimeout(resolve, ms) })
        void (async () => {
            const deadline = Date.now() + 120_000
            while (!cancelled && Date.now() < deadline) {
                try {
                    const latest = await services.loadVm(settings, progressTarget, controller.signal)
                    if (cancelled) return
                    const status = latest.value.status || 'Status unavailable'
                    workspaceRef.current.updateVmStatus(progressTarget, status, latest.value.status_checked_at)
                    const normalizedStatus = status.toLowerCase()
                    const complete = progressAction === 'stop'
                        ? normalizedStatus === 'stopped'
                        : ['running', 'frozen'].includes(normalizedStatus)
                    if (complete) {
                        const result = `VM ${progressTarget} ${progressAction === 'stop' ? 'stopped' : 'started'}.`
                        setPowerProgress(current => current?.target === progressTarget ? { ...current, lines: [...current.lines, result] } : current)
                        showToastAfterDelay(result)
                        finishTimer = setTimeout(() => {
                            if (!cancelled) {
                                setPowerProgress(null)
                                const workspace = workspaceRef.current
                                void workspace.refresh(workspace.ops.generation, false, progressTarget)
                            }
                        }, 900)
                        return
                    }
                    setPowerProgress(current => current?.target === progressTarget
                        ? { ...current, lines: current.lines.at(-1) === `VM status: ${status}. Checking again...` ? current.lines : [...current.lines, `VM status: ${status}. Checking again...`] }
                        : current)
                } catch { /* Keep the operation visible while a status read retries. */ }
                await wait(2000)
            }
            if (!cancelled) {
                setPowerProgress(null)
                setBulkQueue(null)
                const message = progressAction === 'stop'
                    ? `Could not confirm that VM ${progressTarget} stopped. Refresh to check its status.`
                    : 'The VM could not be started. Please try again.'
                setActionError(message)
                showToastAfterDelay(message)
                void workspaceRef.current.refresh(workspaceRef.current.ops.generation, false, progressTarget)
            }
        })()
        return () => { cancelled = true; controller.abort(); clearTimeout(finishTimer) }
    }, [progressTarget, progressAction, w.ops.writing, w.ops.reading, w.error, services, settings, showToastAfterDelay])
    useEffect(() => {
        if (startingTarget && w.error) {
            setActionError(w.error)
            showToastAfterDelay(w.error)
        }
    }, [startingTarget, w.error, showToastAfterDelay])
    useEffect(() => {
        if (!w.error.startsWith('Unstable connection.')) return
        setActionError(w.error)
        showToastAfterDelay(w.error)
    }, [w.error, showToastAfterDelay])
    useEffect(() => { if (!w.error) setActionError('') }, [w.error])
    const lastMessage = useRef('')
    useEffect(() => {
        if (w.message && w.message !== lastMessage.current) showToastAfterDelay(w.message)
        lastMessage.current = w.message
    }, [w.message, showToastAfterDelay])
    const createVm = () => { if (w.ops.context(g)) { setMode('create'); scrollViewRef.current?.scrollTo({ y: 0, animated: true }); w.publish() } }
    const backToInventory = () => { if (mode === 'details' && !w.ops.context(g)) return; setSelectedHostId(''); setHostInitialTab('overview'); setMode('inventory'); scrollViewRef.current?.scrollTo({ y: 0, animated: true }); w.publish() }
    return <>
        <Screen scrollViewRef={scrollViewRef} overlay={toast ? <VmToast key={toast.id} toast={toast} onDone={dismissToast} /> : undefined} onViewportLayout={event => {
            deletionBadgeViewport.current.height = event.nativeEvent.layout.height
            updateDeletionBadgeVisibility()
        }} onScroll={event => {
            const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
            deletionBadgeViewport.current.y = contentOffset.y
            deletionBadgeViewport.current.height = layoutMeasurement.height
            updateDeletionBadgeVisibility()
            if (mode === 'inventory' && contentOffset.y + layoutMeasurement.height >= contentSize.height - 240 && limit < filtered.length) {
                input(() => setLimit(current => Math.min(filtered.length, current + 30)))
            }
            if (mode === 'details' && metricsActiveRef.current && contentOffset.y + layoutMeasurement.height >= contentSize.height - 220) metricsLoadMoreRef.current?.()
        }} title={mode === 'host-details' ? selectedHostId === 'ovh' ? 'OVH' : 'Inspur' : 'Virtual machines'} left={(mode === 'details' || mode === 'host-details' || !!selectedHostId) ? <Pressable accessibilityRole='button' accessibilityLabel='Back to inventory' onPress={backToInventory} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><ArrowLeft size={18} color={theme.text} /></Pressable> : undefined} right={mode === 'host-details' ? undefined : mode === 'details' ? <Pressable accessibilityRole='button' accessibilityLabel='VM analytics' onPress={() => setMetricsShortcut(value => value + 1)} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><Activity size={18} color={theme.text} /></Pressable> : <View style={{ flexDirection: 'row', gap: 4 }}><Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close infrastructure search and filters' : 'Search infrastructure'} accessibilityState={{ expanded: searchOpen }} onPress={() => { setSearchOpen(value => !value); if (searchOpen) { setGlobalSearch(''); setShowMoreFilters(false) } }} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><Search size={18} color={theme.text} /></Pressable><Pressable accessibilityRole='button' accessibilityLabel='Create VM' accessibilityState={{ disabled: !w.writable }} disabled={!w.writable} onPress={createVm} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface, opacity: w.writable ? 1 : 0.5 }}><Plus size={18} color={theme.text} /></Pressable></View>} refreshing={pullRefreshing} onRefresh={() => {
            if (w.ops.writing || pullRefreshing) return
            setPullRefreshing(true)
            if (mode === 'host-details') {
                const refreshHost = hostDetailsRefreshRef.current
                if (refreshHost) void refreshHost().finally(() => setPullRefreshing(false))
                else setPullRefreshing(false)
            }
            else void w.refresh(g, true).finally(() => setPullRefreshing(false))
        }}>
            <View style={{ gap: 12 }}>
                {searchOpen && <>
                    <VoiceTextInput accessibilityLabel='Search VMs and hosts' autoFocus autoCapitalize='none' autoCorrect={false} value={globalSearch} onChangeText={setGlobalSearch} placeholder='Search VMs and hosts' placeholderTextColor={theme.textMuted} style={{ color: theme.text, backgroundColor: theme.ambientNeutral, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11 }} />
                    <GlassCard style={{ gap: 10 }}>
                        <VmRow>{['', 'running', 'stopped'].map(status => <PillButton key={status} small label={`${filter.status === status ? '✓ ' : ''}${status || 'Any power state'}`} onPress={() => input(() => { setFilter(v => ({ ...v, status })); setLimit(30) })} />)}</VmRow>
                        <PillButton small label={`${showMoreFilters ? 'Hide' : 'More'} VM filters${[filter.lifecycle !== 'all', !!filter.editor, !!filter.cpu, !!filter.memory].filter(Boolean).length ? ` · ${[filter.lifecycle !== 'all', !!filter.editor, !!filter.cpu, !!filter.memory].filter(Boolean).length} active` : ''}`} onPress={() => setShowMoreFilters(value => !value)} />
                        {showMoreFilters && <View style={{ gap: 10 }}>
                            <VmText>Lifecycle, editor access, and minimum resources</VmText>
                            <VmRow>{(['all', 'active', 'deleted'] as const).map(lifecycle => <PillButton key={lifecycle} label={`${filter.lifecycle === lifecycle ? '✓ ' : ''}${lifecycle}`} small onPress={() => input(() => { setFilter(v => ({ ...v, lifecycle })); setLimit(30) })} />)}</VmRow>
                            <VmRow>{['with', 'without', ''].map(editor => <PillButton key={editor} small label={editor === 'with' ? 'Has editors' : editor === 'without' ? 'No editors' : 'Any editors'} onPress={() => input(() => setFilter(v => ({ ...v, editor })))} />)}</VmRow>
                            <VmField label='Editor ID, with, or without' value={filter.editor} onChange={editor => input(() => { setFilter(value => ({ ...value, editor })); setLimit(30) })} />
                            <VmField label='Minimum CPU cores' value={filter.cpu} onChange={cpu => input(() => { setFilter(v => ({ ...v, cpu })); setLimit(30) })} max={5} />
                            <VmField label='Minimum memory (GiB)' value={filter.memory} onChange={memory => input(() => { setFilter(v => ({ ...v, memory })); setLimit(30) })} max={8} />
                        </View>}
                    </GlassCard>
                </>}
                {w.ops.writing && w.ops.activeOperationKind !== 'console' && <InlineNotice message='An operation is in progress. Leaving interrupts observation, so its outcome may need manual reconciliation.' />}
                {!ownAccount(settings) && <InlineNotice message='VM actions and credentials are unavailable while impersonating. Read access remains subject to the server.' />}
                {!!w.error && w.error !== actionError && !w.error.startsWith('Unstable connection.') && <InlineNotice message={w.error} tone='error' />}
                {w.snapshot.errors.map((error, index) => <InlineNotice key={index} message={error} tone='error' />)}
                {w.snapshot.accessDenied && <InlineNotice message='Access to this VM workspace is no longer available. Its cached inventory has been cleared.' tone='error' />}
                {w.ops.unknown && w.ops.unknown.kind !== 'console' && <GlassCard>
                    <VmText strong>Review an uncertain operation</VmText>
                    <VmText>{w.ops.unknown.kind.replaceAll('_', ' ')} · {w.ops.unknown.target}. No automatic retry was made. Refresh reads its exact current target and authority. Acknowledging only permits a new reviewed action; it does not establish the prior outcome.</VmText>
                    <PillButton label='Acknowledge reviewed current state' disabled={!w.ops.canAcknowledge} onPress={() => { const token = w.ops.unknown?.token; if (token && w.ops.acknowledge(g, token)) w.publish() }} />
                </GlassCard>}
                {mode === 'inventory' && <InfrastructureHosts settings={settings} search={globalSearch} status={filter.status} onOpenHostDetails={(id, tab = 'overview') => { setSelectedHostId(id); setHostInitialTab(tab); setMode('host-details'); scrollViewRef.current?.scrollTo({ y: 0, animated: true }) }} />}
                {mode === 'host-details' && !!selectedHostId && <HostDetailsPanel key={`host:${selectedHostId}`} hostId={selectedHostId} settings={settings} initialTab={hostInitialTab} onBindRefresh={refresh => { hostDetailsRefreshRef.current = refresh }} />}
                {mode === 'details' && !!w.selected && <DetailPanel key={w.selected} workspace={w} settings={settings} services={services} onOpenCheckout={onOpenCheckout} onMetricsActiveChange={setMetricsActive} onBindMetricsLoadMore={bindMetricsLoadMore} metricsShortcut={metricsShortcut} />}
                {mode === 'inventory' && <>
                    <View onLayout={event => { deletionBadgeY.current = event.nativeEvent.layout.y; updateDeletionBadgeVisibility() }} style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                            <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>VMs</Text>
                            {selectionMode && <><Text style={{ color: theme.textMuted, fontSize: 13 }}>{selectedVms.length} selected</Text><Pressable accessibilityRole='button' accessibilityLabel='Exit selection mode' onPress={() => { setSelectionMode(false); setSelectedVms([]) }} style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}><X size={16} color={theme.textMuted} /></Pressable></>}
                        </View>
                        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
                            {deletedCount > 0 && <Animated.View style={{ width: deletionBadgeWidth, height: 38, overflow: 'hidden', borderRadius: 14, backgroundColor: deletedSurface, borderWidth: 1, borderColor: deletedBorder }}>
                                <Pressable accessibilityRole='button' accessibilityLabel={showDeleted ? `Hide ${deletionLabel}` : `Show ${deletionLabel}`} accessibilityState={{ selected: showDeleted, expanded: deletionBadgeExpanded }} onPress={() => { const next = !showDeleted; setShowDeleted(next); setDeletionBadgeExpanded(next); setLimit(30) }} style={{ width: '100%', height: '100%', position: 'relative', alignItems: 'center', justifyContent: 'center' }}>
                                    <Animated.Text numberOfLines={1} style={{ position: 'absolute', left: 10, width: deletionLabelAnimatedWidth, opacity: deletionLabelOpacity, overflow: 'hidden', color: theme.danger, fontSize: 13, fontWeight: '600' }}>{deletionLabel}</Animated.Text>
                                    <View style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: deletionBadgeIconSlotWidth, alignItems: 'center', justifyContent: 'center' }}><Trash2 size={16} color={theme.danger} /></View>
                                </Pressable>
                            </Animated.View>}
                            <DropdownMenu title='Actions' label='' icon={<MoreHorizontal size={20} color={theme.text} />} iconOnly items={[
                                ...(!selectionMode ? [{ label: 'Select', onPress: () => { setSelectionMode(true); setSelectedVms([]) } }] : []),
                                ...(selectionMode ? [
                                    { label: 'Select all filtered VMs', onPress: () => setSelectedVms(filtered.filter(vm => !(vm.deleted_at || vm.delete_after)).map(vm => vm.name)) },
                                    { label: 'Start selected', disabled: !w.writable || !startTargets.length || w.snapshot.platform?.value.canEdit !== true, onPress: () => requestBulkPower(startTargets, 'start') },
                                    { label: 'Stop selected', destructive: true, disabled: !w.writable || !stopTargets.length || w.snapshot.platform?.value.canEdit !== true, onPress: () => requestBulkPower(stopTargets, 'stop') },
                                    { label: 'Restart selected', disabled: !w.writable || !restartTargets.length || w.snapshot.platform?.value.canEdit !== true, onPress: () => requestBulkPower(restartTargets, 'restart') },
                                ] : []),
                                { label: 'Stop all', destructive: true, disabled: !w.writable || w.snapshot.platform?.value.canEdit !== true, onPress: stopAll },
                            ]} />
                        </View>
                    </View>
                    {!rows ? <VmText>{w.snapshot.accessDenied ? 'No accessible VMs in this workspace.' : w.ops.reading ? 'Loading VM inventory…' : 'Inventory unavailable.'}</VmText> : <>
                        {!filtered.length && <VmText>No loaded VMs match these filters.</VmText>}
                        {filtered.slice(0, limit).map(vm => {
                            const status = vm.status?.toLowerCase()
                            const stopped = status === 'stopped'
                            const running = status === 'running'
                            const transitioning = /starting|stopping|restarting|deleting|transition|pending/.test(status || '')
                            const statusColor = running ? theme.success : stopped ? theme.danger : transitioning ? theme.warning : theme.textSoft
                            const scheduledForDeletion = !!(vm.deleted_at || vm.delete_after)
                            const canSelect = !scheduledForDeletion
                            const isSelected = selectedVms.includes(vm.name)
                            const canAct = w.writable && w.snapshot.reads.inventory && !scheduledForDeletion
                            const canRestore = w.writable && w.snapshot.reads.inventory && w.snapshot.platform?.value.canEdit === true
                            const consoleOpen = consoleTarget === vm.name && !!w.channel
                            const consoleInline = consoleOpen && !consoleModalOpen
                            const starting = startingTarget === vm.name
                            const stopping = powerProgress?.target === vm.name && powerProgress.action === 'stop'
                            const restarting = powerProgress?.target === vm.name && powerProgress.action === 'restart'
                            const bulkStarting = powerProgress?.target === vm.name && powerProgress.action === 'start'
                            const powerBusy = bulkStarting || stopping || restarting
                            const actionStyle = (disabled: boolean, deletion = false) => ({ width: 36, height: 36, borderRadius: 13, alignItems: 'center' as const, justifyContent: 'center' as const, backgroundColor: deletion ? deletedSurface : theme.backgroundRaised, opacity: disabled ? 0.45 : 1 })
                            return <GlassCard key={vm.name} style={{ gap: 8, paddingVertical: 12, paddingHorizontal: 14, ...(scheduledForDeletion ? { backgroundColor: deletedSurface, borderColor: deletedBorder } : isSelected ? { borderColor: theme.accent } : {}) }}>
                                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                                    <Pressable accessibilityRole='button' accessibilityLabel={selectionMode ? `${isSelected ? 'Deselect' : 'Select'} ${vm.name}` : `Open ${vm.name}`} accessibilityState={{ selected: isSelected }} disabled={!w.visible || w.ops.writing || !w.snapshot.reads.inventory} onPress={() => {
                                        if (selectionMode) {
                                            if (canSelect) setSelectedVms(current => isSelected ? current.filter(name => name !== vm.name) : [...current, vm.name])
                                        } else { w.select(g, vm.name); setMode('details'); scrollViewRef.current?.scrollTo({ y: 0, animated: true }) }
                                    }} style={({ pressed }) => ({ flex: 1, gap: 3, opacity: !w.visible || w.ops.writing || !w.snapshot.reads.inventory ? 0.55 : pressed ? 0.76 : 1 })}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><View accessibilityLabel={vm.status || 'Status unavailable'} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: statusColor }} /><VmText strong>{vm.name}</VmText></View>
                                            <VmResourcePills cpu={vm.limits_cpu} memory={vm.limits_memory} />
                                        </View>
                                        {scheduledForDeletion && <VmText>{deletionCountdown(vm.delete_after, deletionClock)}</VmText>}
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                                            <VmText>{vm.organization_name || w.snapshot.organizations?.find(organization => organization.id === vm.organization_id)?.name || (vm.organization_id ? 'Organization' : 'Personal')}</VmText>
                                            <View accessibilityElementsHidden style={{ width: 1, height: 12, borderRadius: 1, backgroundColor: theme.textMuted, opacity: 0.38 }} />
                                            <UserRound size={13} color={theme.textMuted} />
                                            <VmText>{vm.owner}</VmText>
                                        </View>
                                    </Pressable>
                                    {selectionMode ? <Pressable accessibilityRole='button' accessibilityLabel={`${isSelected ? 'Deselect' : 'Select'} ${vm.name}`} accessibilityState={{ disabled: !canSelect, selected: isSelected }} disabled={!canSelect} onPress={() => setSelectedVms(current => isSelected ? current.filter(name => name !== vm.name) : [...current, vm.name])} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: canSelect ? 1 : 0.35 }}>{isSelected ? <CheckCircle2 size={22} color={theme.accent} /> : <Circle size={22} color={theme.textMuted} />}</Pressable> : <View style={{ flexDirection: 'row', gap: 4 }}>
                                        {scheduledForDeletion ? <Pressable accessibilityRole='button' accessibilityLabel={`Restore ${vm.name}`} disabled={!canRestore} onPress={() => w.request(g, 'restore', vm.name, 'Restore VM record?', `Restore ${vm.name} within its retention period. This does not guarantee the guest exists or is running.`, async (op, grant) => {
                                            const receipt = await services.changeDeletion(settings, grant.vm!, grant.platform!, 'restore', undefined, op.signal)
                                            return `${receipt.message}${receipt.vm.deletion_restore?.instanceMissing ? ' Guest instance is missing; separate setup is required.' : ''}`
                                        })} style={actionStyle(!canRestore, true)}><RotateCcw size={18} color={theme.danger} /></Pressable> : <>
                                            <Pressable accessibilityRole='button' accessibilityLabel={consoleOpen ? `Show ${vm.name} console` : `Open ${vm.name} console`} disabled={!canAct || powerBusy || Boolean(w.channel && !consoleOpen)} onPress={() => {
                                                if (consoleOpen) { setConsoleModalOpen(true) }
                                                else { setConsoleModalOpen(true); setConsoleTarget(vm.name); w.openConsole(g, vm.name) }
                                            }} style={actionStyle(!canAct || Boolean(w.channel && !consoleOpen))}>
                                                <Terminal size={18} color={theme.textMuted} />
                                            </Pressable>
                                            {(stopped || running) && <Pressable accessibilityRole='button' accessibilityLabel={`${stopped ? 'Start' : 'Stop'} ${vm.name}`} disabled={!canAct || starting || powerBusy} onPress={() => {
                                                if (stopped) { setStartingTarget(vm.name); setConsoleTarget(vm.name); w.openConsole(g, vm.name) }
                                                else requestPower(vm.name, 'stop')
                                            }} style={actionStyle(!canAct || starting || powerBusy)}>
                                                {starting || bulkStarting || stopping ? <ActivityIndicator size='small' color={theme.warning} /> : stopped ? <Play size={18} color={theme.success} /> : <Pause size={18} color={theme.danger} />}
                                            </Pressable>}
                                            {running && <Pressable accessibilityRole='button' accessibilityLabel={`Restart ${vm.name}`} disabled={!canAct || powerBusy} onPress={() => requestPower(vm.name, 'restart')} style={actionStyle(!canAct || restarting)}>
                                                {restarting ? <ActivityIndicator size='small' color={theme.warning} /> : <RotateCw size={18} color={theme.warning} />}
                                            </Pressable>}
                                        </>}
                                    </View>}
                                </View>
                                {powerProgress?.target === vm.name && <View style={{ gap: 3, paddingTop: 2 }}>{powerProgress.lines.slice(-5).map((line, index) => <VmText key={`${index}-${line}`}>{line}</VmText>)}</View>}
                                {consoleInline && w.channel && <View style={{ gap: 8 }}>
                                    <Text style={{ color: theme.text, fontWeight: '700' }}>{vm.name} console</Text>
                                    {starting && <VmText strong>Starting VM...</VmText>}
                                    {starting && !!w.bootStatus && <VmText>{w.bootStatus}</VmText>}
                                    {starting && !!w.boot && <VmText>{w.boot}</VmText>}
                                    <TerminalSurface key={w.channel.id} channel={w.channel} active={w.visible} onFailure={() => { w.dismissPrivate(); setConsoleTarget('') }} />
                                </View>}
                            </GlassCard>
                        })}
                    </>}
                </>}
            </View>
            {mode === 'create' && <CreatePanel workspace={w} settings={settings} services={services} />}
        </Screen>
        <Modal visible={!!powerConfirmation} transparent animationType='fade' onRequestClose={() => setPowerConfirmation(null)}>
            <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.72)' }}>
                <Pressable accessibilityRole='button' accessibilityLabel='Cancel power request' style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} onPress={() => setPowerConfirmation(null)} />
                <GlassCard style={{ width: '100%', maxWidth: 440, alignSelf: 'center', gap: 18, padding: 20, backgroundColor: theme.backgroundAlt, borderColor: theme.surfaceBorder }}>
                    <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 20, fontWeight: '700' }}>{powerConfirmation ? `${powerConfirmation.action === 'start' ? 'Start' : powerConfirmation.action === 'stop' ? 'Stop' : 'Restart'} ${powerConfirmation.targets.length > 1 ? `${powerConfirmation.targets.length} VMs` : powerConfirmation.targets[0]}?` : ''}</Text>
                    <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Pressable accessibilityRole='button' onPress={() => setPowerConfirmation(null)} style={{ flex: 1, height: 46, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surface, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: theme.text, fontWeight: '600' }}>Cancel</Text></Pressable>
                        <Pressable accessibilityRole='button' onPress={confirmPower} style={{ flex: 1, height: 46, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: powerConfirmation?.action === 'stop' ? theme.danger : theme.text, fontWeight: '600' }}>Confirm</Text></Pressable>
                    </View>
                </GlassCard>
            </View>
        </Modal>
        <Modal visible={consoleModalOpen && !!consoleTarget && !!w.channel} animationType='slide' presentationStyle='fullScreen' onRequestClose={() => { w.dismissPrivate(); setConsoleTarget(''); setConsoleModalOpen(false) }}>
            <View style={{ flex: 1, padding: 16, paddingTop: 54, paddingBottom: 28, backgroundColor: theme.background }}>
                <GlassCard style={{ flex: 1, minHeight: 0, gap: 12, padding: 14, backgroundColor: theme.backgroundAlt }}>
                    <View style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                        <Text accessibilityRole='header' style={{ flex: 1, color: theme.text, fontSize: 18, fontWeight: '700' }}>{consoleTarget} console</Text>
                        <Pressable accessibilityRole='button' accessibilityLabel='Close console' onPress={() => { w.dismissPrivate(); setConsoleTarget(''); setConsoleModalOpen(false) }} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><X size={18} color={theme.text} /></Pressable>
                    </View>
                    {w.channel && <TerminalSurface key={w.channel.id} channel={w.channel} active={w.visible} fill onFailure={() => { w.dismissPrivate(); setConsoleTarget(''); setConsoleModalOpen(false) }} />}
                </GlassCard>
            </View>
        </Modal>
    </>
}

function VmToast({ toast, onDone }: { toast: VmToastState; onDone: (id: number) => void }) {
    const theme = useAppTheme()
    const progress = useRef(new Animated.Value(1)).current
    useEffect(() => {
        const animation = Animated.timing(progress, { toValue: 0, duration: 3000, useNativeDriver: false })
        animation.start(({ finished }) => { if (finished) onDone(toast.id) })
        return () => animation.stop()
    }, [onDone, progress, toast.id])
    return <View pointerEvents='box-none' style={{ position: 'absolute', left: 16, right: 16, bottom: 104, alignItems: 'center', zIndex: 1000 }}>
        <View accessibilityRole='alert' style={{ width: '100%', maxWidth: 520, overflow: 'hidden', borderRadius: 18, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.backgroundRaised }}>
            <Text style={{ paddingHorizontal: 16, paddingTop: 13, paddingBottom: 11, color: theme.text, fontWeight: '600' }}>{toast.message}</Text>
            <View style={{ height: 2, backgroundColor: theme.ambientNeutral }}><Animated.View style={{ height: 2, width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }), backgroundColor: theme.accent }} /></View>
        </View>
    </View>
}
