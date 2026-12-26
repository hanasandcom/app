import { nearEnd } from '../lib/near-end'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, AppState, Pressable, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { randomUUID } from 'expo-crypto'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { SystemController, type SystemIntent } from '../features/system/controller'
import { applyLive, bytes, systemTime, intentScope, measured, ownAccount, staleTelemetry, systemScope, SystemError, type Access, type Container, type RuntimeLogs, type Storage, type Telemetry } from '../features/system/model'
import { systemServices, type SystemServices } from '../features/system/services'
import { StoragePanel } from '../features/system/StoragePanel'
import { ContainersPanel } from '../features/system/ContainersPanel'
import { StorageObservation } from '../features/system/storage-observation'
import { pollStorage } from '../features/system/storage-poll'
import { ChevronRight, Pause, Play } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'
import { Fact, Meter, SystemText } from '../features/system/ui'
export type SystemScreenProps = { settings: AppSettings; mode: 'overview' | 'containers'; onOpenLogs: (service?: string) => void; onOpenVms: () => void; services?: SystemServices }
export function SystemScreen(props: SystemScreenProps) { return <SystemWorkspace key={`${systemScope(props.settings)}:${props.mode}`} {...props} /> }
function SystemWorkspace({ settings, mode, onOpenLogs, onOpenVms, services: injected }: SystemScreenProps) {
    const theme = useAppTheme()
    const services = useMemo(() => injected || systemServices(settings), [injected, settings])
    const ops = useRef(new SystemController(intentScope(settings))).current
    const [limit, setLimit] = useState(30)
    const [showImages, setShowImages] = useState(false)
    const storageObservation = useRef(new StorageObservation()).current
    const [access, setAccess] = useState<Access | null>(null), [snapshot, setSnapshot] = useState<Telemetry | null>(null), [storage, setStorage] = useState<Storage | null>(null)
    const [telemetryError, setTelemetryError] = useState('')
    const [error, setError] = useState(''), [notice, setNotice] = useState(''), [storageError, setStorageError] = useState('')
    const [visible, setVisible] = useState(false), [auto, setAuto] = useState(true), [liveStatus, setLiveStatus] = useState('Not connected')
    const [selected, setSelected] = useState(''), [logs, setLogs] = useState<RuntimeLogs | null>(null), [logsError, setLogsError] = useState(''), [logsBusy, setLogsBusy] = useState(false)
    const [, render] = useState(0)
    const mounted = useRef(true), focused = useRef(false), foreground = useRef(AppState.currentState === 'active'), logRequest = useRef<AbortController | null>(null)
    const latest = useRef({ access, snapshot, storage, selected }); latest.current = { access, snapshot, storage, selected }
    const publish = () => { if (mounted.current) render(n => n + 1) }
    const captured = ops.generation
    function hide() { storageObservation.unavailable(); ops.hide(); logRequest.current?.abort(); logRequest.current = null; setVisible(false); setAccess(null); setLogsBusy(false); publish() }
    async function refresh(generation: number, manual: boolean) {
        const read = ops.beginRead(generation, manual)
        if (!read) return
        storageObservation.unavailable(); logRequest.current?.abort(); setLogsError(''); setError(''); setTelemetryError(''); setStorageError(''); setAccess(null); publish()
        let complete = false, canRead = false
        try {
            const permission = await services.access(read.controller.signal)
            if (!ops.current(read.ticket.generation)) return
            setAccess(permission)
            canRead = permission.canRead && permission.scope === systemScope(settings)
            if (!canRead) { setSnapshot(null); setStorage(null); setLogs(null); return }
            const [telemetry, disk] = await Promise.allSettled([services.telemetry(read.controller.signal), mode === 'overview' || ops.unknown?.kind === 'cleanup' ? services.storage(read.controller.signal) : Promise.resolve(null)])
            if (!ops.current(read.ticket.generation)) return
            if (telemetry.status === 'fulfilled') {
                setSnapshot(telemetry.value)
                latest.current.snapshot = telemetry.value
            } else if (telemetry.reason instanceof SystemError && [401, 403].includes(telemetry.reason.status)) {
                canRead = false
                setAccess(null); setSnapshot(null); setLogs(null); setStorage(null)
                setError(message(telemetry.reason))
                return
            } else setTelemetryError(message(telemetry.reason))
            if (disk.status === 'fulfilled' && disk.value) { storageObservation.observe(disk.value); setStorage(disk.value) }
            else if (disk.status === 'rejected') { storageObservation.unavailable(); setStorageError(message(disk.reason)) }
            const unknown = ops.unknown
            complete = telemetry.status === 'fulfilled' && (!unknown || unknown.kind !== 'cleanup' || disk.status === 'fulfilled' && disk.value !== null)
        } catch (cause) { if (ops.current(read.ticket.generation)) { if (cause instanceof SystemError && [401, 403].includes(cause.status)) { setSnapshot(null); setStorage(null); setLogs(null) }; setError(message(cause)) } }
        finally {
            if (ops.finishRead(read.ticket, complete, canRead)) {
                publish()
                if (mode === 'containers' && canRead && complete && latest.current.selected) {
                    void runtimeLogs(latest.current.selected, ops.generation)
                }
            }
        }
    }
    useFocusEffect(useCallback(() => {
        mounted.current = true; focused.current = true; ops.visible = foreground.current; setVisible(ops.visible)
        if (ops.visible) void refresh(ops.generation, false)
        return () => { focused.current = false; hide() }
    }, [services]))
    useEffect(() => {
        mounted.current = true
        const subscription = AppState.addEventListener('change', state => {
            const previous = foreground.current; foreground.current = state === 'active'
            if (!foreground.current) hide()
            else if (!previous && focused.current) { ops.visible = true; setVisible(true); void refresh(ops.generation, false) }
        })
        return () => { mounted.current = false; ops.hide(); logRequest.current?.abort(); subscription.remove() }
    }, [services])
    useEffect(() => {
        if (!visible || !auto || !access?.canRead || access.scope !== systemScope(settings) || !ownAccount(settings)) return
        const controller = new AbortController()
        let stop = () => {}
        const current = () => mounted.current && ops.visible && !controller.signal.aborted
        void services.live(controller.signal, {
            data: value => { if (!current() || ops.reading || ops.writing) return; try {
                const next = applyLive(latest.current.snapshot, value)
                latest.current.snapshot = next
                setSnapshot(next)
                setTelemetryError('')
            } catch (cause) { setTelemetryError(message(cause)); controller.abort(); stop() } },
            status: value => { if (current()) setLiveStatus(value) },
            error: cause => { if (!current()) return; setError(message(cause)); if (cause.status === 403) { setAccess(null); setSnapshot(null); setStorage(null); setLogs(null) } },
        }).then(close => { if (controller.signal.aborted) close(); else stop = close }).catch(cause => { if (current()) setError(message(cause)) })
        return () => { controller.abort(); stop() }
    }, [visible, auto, access?.canRead, access?.scope, services])
    useEffect(() => {
        if (!visible || mode !== 'overview' || !access?.canRead || access.scope !== systemScope(settings)) return
        return pollStorage({
            load: services.storage,
            current: () => mounted.current && ops.current(captured),
            busy: () => ops.reading || ops.writing,
            value: () => latest.current.storage,
            data: value => { storageObservation.observe(value); latest.current.storage = value; setStorage(value); setStorageError('') },
            error: cause => {
                storageObservation.unavailable(); ops.forgetReview()
                setStorageError(message(cause))
                if (cause instanceof SystemError && [401, 403].includes(cause.status)) { ops.needsReview = true; setAccess(null); publish() }
            },
        })
    }, [visible, mode, access, captured, services, settings])
    async function runtimeLogs(id: string, generation: number) {
        if (!ops.usable(generation)) return
        const container = latest.current.snapshot?.containers.find(c => c.id === id)
        if (!container) return
        logRequest.current?.abort(); const controller = new AbortController(); logRequest.current = controller
        setLogsBusy(true); setLogsError('')
        try { const value = await services.logs(container.name, controller.signal); if (!controller.signal.aborted && ops.current(generation) && latest.current.selected === id) setLogs(value) }
        catch (cause) { if (!controller.signal.aborted && ops.current(generation)) {
            if (cause instanceof SystemError && [401, 403].includes(cause.status)) setLogs(null)
            setLogsError(message(cause))
        } }
        finally { if (logRequest.current === controller) { logRequest.current = null; if (mounted.current) setLogsBusy(false) } }
    }
    function select(id: string) {
        if (!ops.context(captured)) return
        logRequest.current?.abort(); latest.current.selected = id; setSelected(id); setLogs(null); setLogsBusy(false); publish()
        if (id) void runtimeLogs(id, ops.generation)
    }
    const writable = ops.usable(captured) && !ops.locked && !!access?.canWrite && ownAccount(settings) && !!snapshot && !staleTelemetry(snapshot)
    function review(kind: SystemIntent['kind'], container?: Container) {
        if (!writable || kind === 'restart' && (!container || selected !== container.id) || kind === 'cleanup' && (!storage || storage.stale || storage.running || storage.queued || !!storage.error)) return
        const generation = captured, target = container?.id || 'docker-storage', name = container?.name, storageRevision = storageObservation.revision
        if (kind === 'cleanup' && !storageObservation.current(storageRevision)) return
        Alert.alert(kind === 'restart' ? `Restart ${name}?` : 'Clear unused Docker storage?', kind === 'restart' ? 'Active requests may be interrupted. Closing this screen does not cancel the restart.' : 'The host cleanup service will clear eligible build cache and unused images, preserving its rollback policy.', [
            { text: 'Cancel', style: 'cancel' }, { text: kind === 'restart' ? 'Restart' : 'Queue cleanup', style: 'destructive', onPress: () => {
                const current = latest.current
                if (!ops.usable(generation) || ops.locked || !current.access?.canWrite || !current.snapshot || staleTelemetry(current.snapshot)) {
                    if (ops.current(generation)) { setError('System state changed while the confirmation was open. Refresh and review before acting.'); publish() }
                    return
                }
                if (kind === 'cleanup' && !storageObservation.current(storageRevision)) {
                    setError('Storage figures changed while the confirmation was open. Refresh and review cleanup again.'); publish(); return
                }
                if (kind === 'restart' && (current.selected !== target || !current.snapshot.containers.some(c => c.id === target && c.name === name))) {
                    setError('The selected container changed while the confirmation was open. Refresh and select it again.'); publish(); return
                }
                void perform({ token: randomUUID(), kind, target }, generation, storageRevision)
            } },
        ])
    }
    async function perform(intent: SystemIntent, generation: number, storageRevision: number) {
        const current = latest.current
        if (!current.access || !current.snapshot || !ownAccount(settings)) return
        const write = ops.beginWrite(generation, intent)
        if (!write) { setError('A previous action remains unresolved, or the unresolved action limit was reached.'); return }
        logRequest.current?.abort(); setLogsBusy(false); setError(''); setNotice(''); publish()
        try {
            const permission = await services.access(write.controller.signal)
            if (!ops.current(write.generation) || !permission.canWrite || permission.scope !== systemScope(settings)) throw new SystemError('Current editing access could not be verified.', 403)
            if (intent.kind === 'restart') await services.restart(permission, current.snapshot, intent.target, write.controller.signal)
            else {
                const observed = storageObservation.current(storageRevision)
                if (!observed) throw new SystemError('Storage changed or became unavailable. Refresh and review cleanup again.')
                await services.cleanup(permission, observed, write.controller.signal)
            }
            if (ops.finishWrite(write.generation, intent, true)) {
                setNotice(intent.kind === 'restart' ? 'Restart requested.' : 'Cleanup queued.')
                await refresh(ops.generation, false)
            }
        } catch (cause) {
            const confirmedNoWrite = cause instanceof SystemError && !cause.uncertain
            if (ops.finishWrite(write.generation, intent, confirmedNoWrite)) setError(message(cause))
        } finally { publish() }
    }
    function acknowledge() {
        const intent = ops.unknown, generation = captured
        if (!intent || !ops.canAcknowledge || !ops.usable(generation)) return
        Alert.alert('Finish reviewing the uncertain action?', 'A fresh read cannot prove whether the previous action ran. Review the current state. This clears the local barrier for a new action; it does not retry or confirm the previous action.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'I reviewed the state', onPress: () => { if (ops.acknowledge(generation, intent.token)) { setNotice('Review acknowledged. No previous action was repeated.'); publish() } } },
        ])
    }
    const pullRefresh = useScreenRefresh(ops.reading, !ops.usable(captured), () => void refresh(captured, true), auto && !ops.unknown && (!access?.canRead || !ownAccount(settings) || !snapshot || snapshot.vmCount === null || !!telemetryError || ops.needsReview || staleTelemetry(snapshot)) ? () => void refresh(captured, false) : undefined)
    const total = mode === 'containers' ? snapshot?.containers.length : showImages ? storage?.images.length : 0
    return <Screen onScroll={event => {
        if (limit < (total ?? 0) && nearEnd(event)) setLimit(limit + 30)
    }} title={mode === 'overview' ? 'System' : 'Containers'} refreshKey={`refresh:${captured}`} right={ownAccount(settings) ? <Pressable accessibilityRole='button' accessibilityLabel={auto ? 'Pause live telemetry' : 'Resume live telemetry'}
        style={{ width: 40, height: 40, borderRadius: 20, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' }}
        onPress={() => setAuto(!auto)}>{auto ? <Pause color={theme.text} size={18} /> : <Play color={theme.text} size={18} />}</Pressable> : undefined} {...pullRefresh}>
        {!!telemetryError && !error && <InlineNotice message={telemetryError} />}
        {!!error && <InlineNotice message={error} />}{!!notice && <InlineNotice tone='info' message={notice} />}
        {ops.unknown && !ops.writing && <GlassCard>
            <View style={{ gap: 10 }}>
                <SystemText>{`Couldn’t confirm ${ops.unknown.kind} for ${ops.unknown.target}. Pull down to check its status.`}</SystemText>{ops.canAcknowledge && <PillButton key={`ack:${captured}`} label='Review uncertain action' onPress={acknowledge} />}</View>
        </GlassCard>}
        {access?.canRead === false ? <GlassCard>
            <View style={{ gap: 10 }}>
                <SystemText>Your session does not have internal system visibility. Continue to your virtual machines.</SystemText>
                <PillButton label='Open virtual machines' onPress={() => { if (ops.usable(captured)) onOpenVms() }} />
            </View>
        </GlassCard> : <>
            {snapshot && <>
                {staleTelemetry(snapshot) && <InlineNotice message='The system snapshot is stale. Refresh before taking action.' />}
                {!!snapshot.reason && <InlineNotice message={snapshot.reason} />}{!!snapshot.dockerReason && <InlineNotice message={snapshot.dockerReason} />}
                {mode === 'overview' && <>
                    <GlassCard style={{ gap: 12 }}>
                        <SystemText heading>Memory</SystemText>
                        <Fact label={measured(snapshot.memoryPercent, '%')} value={`${bytes(snapshot.memoryUsed)} / ${bytes(snapshot.memoryTotal)}`} />
                        <Meter percent={snapshot.memoryPercent} />
                    </GlassCard>
                    <GlassCard style={{ gap: 12 }}>
                        <SystemText heading>CPU load</SystemText>
                        <View style={{ flexDirection: 'row' }}>{[1, 5, 15].map((minutes, i) => <View key={minutes} style={{ flex: 1 }}>
                            <SystemText heading>{measured(snapshot.load[i] ?? null)}</SystemText>
                            <SystemText>{minutes} min</SystemText>
                        </View>)}</View>
                    </GlassCard>
                    <Pressable accessibilityRole='button' accessibilityHint='Open virtual machines'
                        onPress={() => { if (ops.usable(captured)) onOpenVms() }}
                        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                        <GlassCard style={{ gap: 10 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                <SystemText heading>Workloads</SystemText>
                                <ChevronRight size={18} color={theme.textMuted} />
                            </View>
                            <Fact label='Running containers' value={String(snapshot.containers.filter(c => c.state === 'running').length)} />
                            <Fact label='Virtual machines' value={measured(snapshot.vmCount)} />
                            <Fact label='Running' value={measured(snapshot.runningVms)} />
                            <Fact label='Stopped' value={measured(snapshot.stoppedVms)} />
                            <Fact label='Updated' value={systemTime(snapshot.generatedAt)} />
                        </GlassCard>
                    </Pressable>
                </>}
            </>}
            {auto && liveStatus.startsWith('Reconnecting') && <SystemText>Reconnecting…</SystemText>}
            {(settings.impersonationToken || settings.impersonatingUserId) && <InlineNotice message='Actions and live telemetry are unavailable while impersonating.' />}
            {snapshot && <>
                {mode === 'containers' && <ContainersPanel limit={limit} snapshot={snapshot} selected={selected} logs={logs} logsBusy={logsBusy} logsError={logsError} host={captured} canWrite={writable} onSelect={select} onRestart={c => review('restart', c)} onOpenLogs={service => { if (ops.usable(captured)) onOpenLogs(service) }} />}
            </>}
            {mode === 'overview' && <>
                <InlineNotice message={storageError} />{storage && <StoragePanel limit={limit} showImages={showImages} setShowImages={setShowImages} value={storage} host={captured} canWrite={writable && !!storageObservation.current(storageObservation.revision)} onCleanup={() => review('cleanup')} />}</>}
        </>}
    </Screen>
}
function message(e: unknown) { return e instanceof SystemError ? e.message : 'System operations are unavailable. Refresh to try again.' }
