import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AppState } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { randomUUID } from 'expo-crypto'
import type { AppSettings } from '../../types'
import { VmController, type VmOperation, type VmOperationKind } from './controller'
import { emptySnapshot, preserveVmSnapshot, readVmWorkspace } from './read'
import { acceptsVmResult, freshVmOperation, type FreshVm } from './action'
import { canCreateVm } from './authority'
import { ownAccount, VmError } from './transport'
import type { Vm } from './model'
import type { VmConsole } from './console'
import type { VmServices } from './services'
import { clearVmInventoryCache, loadVmInventoryCache, saveVmInventoryCache, vmInventoryCacheScope } from './inventory-cache'
export function useVmWorkspace(settings: AppSettings, services: VmServices) {
    const ops = useRef(new VmController(settings)).current
    const [snapshot, setSnapshot] = useState(emptySnapshot), [selected, setSelected] = useState('')
    const snapshotRef = useRef(snapshot); snapshotRef.current = snapshot
    const [message, setMessage] = useState(''), [error, setError] = useState(''), [visible, setVisible] = useState(false)
    const [secret, setSecret] = useState(''), [connection, setConnection] = useState(''), [channel, setChannel] = useState<VmConsole | null>(null)
    const [boot, setBoot] = useState(''), [bootStatus, setBootStatus] = useState('')
    const [, render] = useState(0), mounted = useRef(true), focused = useRef(false), foreground = useRef(AppState.currentState === 'active')
    const selection = useRef(''), privateEpoch = useRef(0)
    const completedInventoryCacheScope = useRef('')
    const cacheScope = vmInventoryCacheScope(settings)
    const publish = () => { if (mounted.current) render(n => n + 1) }
    useEffect(() => {
        completedInventoryCacheScope.current = ''
        let cancelled = false
        void loadVmInventoryCache(settings).then(cached => {
            if (cancelled || !cached || completedInventoryCacheScope.current === cacheScope) return
            setSnapshot(current => {
                if (current.accessDenied) return current
                if (current.inventory?.scope === cached.scope && current.inventory.checkedAt > cached.checkedAt) return current
                return { ...current, inventory: cached }
            })
        })
        return () => { cancelled = true }
    }, [cacheScope])
    useEffect(() => ops.onClearPrivate(() => {
        privateEpoch.current++; setSecret(''); setConnection(''); setChannel(null); setBoot(''); setBootStatus('')
    }), [ops])
    const refresh = useCallback(async (generation: number, manual: boolean, target = selection.current, previous = snapshotRef.current) => {
        const read = ops.beginRead(generation, manual, target)
        if (!read) return
        setError(''); publish()
        try {
            const value = await readVmWorkspace(settings, read, services, partial => {
                if (!ops.current(read.generation)) return
                if (partial.accessDenied) {
                    completedInventoryCacheScope.current = cacheScope
                    void clearVmInventoryCache(settings)
                }
                setSnapshot(previous => {
                    const merged = preserveVmSnapshot(previous, partial)
                    if (partial.reads.inventory && merged.inventory) {
                        completedInventoryCacheScope.current = cacheScope
                        void saveVmInventoryCache(settings, merged.inventory.value)
                    }
                    return merged
                })
            }, previous)
            if (!ops.current(read.generation)) return
            if (value.accessDenied) {
                completedInventoryCacheScope.current = cacheScope
                void clearVmInventoryCache(settings)
            }
            setSnapshot(current => {
                const merged = preserveVmSnapshot(current, value)
                if (value.reads.inventory && merged.inventory) {
                    completedInventoryCacheScope.current = cacheScope
                    void saveVmInventoryCache(settings, merged.inventory.value)
                }
                return merged
            })
            if (read.intent && value.vm) { selection.current = read.target; setSelected(read.target) }
            ops.finishRead(read, { target: read.target, authorized: value.reads.inventory && (!read.kind || !['create', 'reprovision', 'setup_plan'].includes(read.kind) || canCreateVm(settings, value.organizations)), reads: value.reads, accessDenied: value.accessDenied })
        } catch {
            if (ops.current(read.generation)) {
                setError('VM information could not be loaded.')
                ops.finishRead(read, { target: read.target, authorized: false, reads: emptySnapshot().reads })
            }
        } finally { publish() }
    }, [cacheScope, ops, settings, services])
    useFocusEffect(useCallback(() => {
        mounted.current = true; focused.current = true; ops.visible = foreground.current; setVisible(ops.visible)
        if (ops.visible) void refresh(ops.generation, false)
        const timer = setInterval(() => {
            if (focused.current && foreground.current && ops.visible && !ops.reading && !ops.writing) void refresh(ops.generation, false)
        }, 30_000)
        return () => { clearInterval(timer); focused.current = false; ops.hide(); setVisible(false); publish() }
    }, [ops, refresh]))
    useEffect(() => {
        const sub = AppState.addEventListener('change', state => {
            foreground.current = state === 'active'
            if (state !== 'active') { ops.hide(); setVisible(false); publish() }
            else if (focused.current) { ops.visible = true; setVisible(true); void refresh(ops.generation, false) }
        })
        return () => { mounted.current = false; ops.hide(); sub.remove() }
    }, [ops, refresh])
    const select = (generation: number, target: string) => {
        const switchedDuringRead = snapshot.reads.inventory && ops.reading && ops.switchTarget(generation)
        if (!switchedDuringRead && !ops.context(generation)) return
        const workspace = { ...snapshot, vm: null, management: null, details: null, metrics: null, errors: [], reads: { ...snapshot.reads, target: false, management: false, details: false, services: false } }
        selection.current = target; setSelected(target); setMessage(''); setSnapshot(workspace); publish(); void refresh(ops.generation, false, target, workspace)
    }
    const request = (generation: number, kind: VmOperationKind, target: string, title: string, explanation: string,
        run: (op: VmOperation, grant: FreshVm) => Promise<string>, possibleStart = false, confirm = true) => {
        const review = ops.review(generation, kind, target, possibleStart)
        if (!review) return
        const dispatch = () => {
            const op = ops.begin(review, randomUUID())
            if (!op) return
            setError(''); setMessage(''); publish()
            void (async () => {
                try {
                    const grant = await freshVmOperation(settings, services, ops, op)
                    const result = await run(op, grant)
                    if (ops.finish(op, true) && kind !== 'console') {
                        setMessage(result)
                        void refresh(ops.generation, false, op.kind === 'batch_power' ? '' : op.target)
                    }
                } catch (cause) {
                    // Only a verified non-dispatch/rejection may clear an intent; transport uncertainty stays scoped across remounts.
                    const definite = cause instanceof VmError ? !cause.uncertain : kind === 'console'
                    if (!definite && kind === 'console') ops.rememberUncertain(op)
                    if (ops.finish(op, definite)) {
                        const failure = !definite && kind === 'console'
                            ? 'The VM could not be started. Please try again.'
                            : !definite && kind === 'delete'
                                ? `Unstable connection. Could not confirm deletion of VM ${op.target}. Refresh before trying again.`
                                : definite
                                    ? cause instanceof Error ? cause.message : 'The VM console could not be opened. Try again.'
                                    : 'The operation outcome is unknown. Refresh current state before trying again.'
                        setError(failure)
                        void refresh(ops.generation, false, op.kind === 'batch_power' ? '' : op.target).finally(() => setError(failure))
                    }
                } finally { publish() }
            })()
        }
        if (!confirm) { dispatch(); return }
        Alert.alert(title, explanation, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: ['delete', 'stop_all'].includes(kind) ? 'destructive' : 'default', onPress: dispatch }])
    }
    const openConsole = (generation: number, target = selected) => request(generation, 'console', target, 'Open VM console', 'Opening the console may start this VM if it is stopped.', async op => {
        const ownedEpoch = privateEpoch.current
        const live = services.openConsole(settings, ops, op, randomUUID(), {
            onBootOutput: data => { if (ops.sessionCurrent(settings) && privateEpoch.current === ownedEpoch) setBoot(value => `${value}${data}`.slice(-32768)) },
            onBootStatus: status => { if (ops.sessionCurrent(settings) && privateEpoch.current === ownedEpoch) setBootStatus(status) },
            onClear: () => { if (privateEpoch.current === ownedEpoch) { setChannel(null); setBoot(''); setBootStatus('') } },
        })
        if (ops.operationCurrent(op)) setChannel(live)
        await live.opened
        return ''
    }, true, false)
    const updateVmStatus = (target: string, status: string, statusCheckedAt?: string | null) => {
        setSnapshot(current => {
            const update = (vm: Vm) => vm.name.toLowerCase() === target.toLowerCase() ? { ...vm, status, status_checked_at: statusCheckedAt || new Date().toISOString() } : vm
            const inventory = current.inventory ? { ...current.inventory, value: current.inventory.value.map(update) } : current.inventory
            const vm = current.vm && update(current.vm.value) !== current.vm.value ? { ...current.vm, value: update(current.vm.value) } : current.vm
            if (inventory) void saveVmInventoryCache(settings, inventory.value)
            return { ...current, inventory, vm }
        })
    }
    return { ops, snapshot, selected, message, error, visible, secret, connection, channel, boot, bootStatus,
        refresh, select, request, openConsole, publish,
        updateVmStatus,
        setSecret: (op: VmOperation, value: string) => { if (acceptsVmResult(ops, op, settings)) setSecret(value) },
        setConnection: (op: VmOperation, value: string) => { if (acceptsVmResult(ops, op, settings)) setConnection(value) },
        dismissPrivate: () => { channel?.close(); setSecret(''); setConnection(''); setChannel(null); setBoot(''); setBootStatus('') },
        writable: ownAccount(settings) && visible && ops.idle(ops.generation) && !ops.locked,
    }
}
export type VmWorkspace = ReturnType<typeof useVmWorkspace>
