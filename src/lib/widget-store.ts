import AsyncStorage from '@react-native-async-storage/async-storage'
import { CryptoDigestAlgorithm, digestStringAsync, randomUUID } from 'expo-crypto'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { useEffect, useRef } from 'react'
import { Alert, AppState } from 'react-native'
import type { AppSettings } from '../types'
import type { SiteNavigationItem } from '../data/site-navigation'
import { loadInventory, loadPublicServices, loadVm, power } from '../features/virtual-machines/api'
import type { Vm } from '../features/virtual-machines/model'
import { loadActorProfiles, sortActorActivity } from './intelligence'
import { layoutPrompt, parseLayout, widgetRequest, type Snapshot } from './widgets'

const bridge = requireOptionalNativeModule<{
    snapshot(): string | null
    publish(json: string | null): void
    consume(): string | null
}>('HanasandWidgets')
const digest = (values: unknown[]) => digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify(values))
const machineId = (scope: string, vm: Vm) => digest([scope, vm.name, vm.owner, vm.organization_id, vm.created])
const key = (scope: string) => 'widget-layouts-v1:' + scope
function read(scope: string): Snapshot | undefined {
    try {
        const data = JSON.parse(bridge?.snapshot() || 'null')
        if (data?.scope === scope) return data
    } catch { return }
}
let active = ''
export function widgetDesign(text: string, routes: SiteNavigationItem[]) {
    if (!active || !/\bwidgets?\w*\b/i.test(text)) return
    const scope = active
    const data = read(scope)
    if (!data) return
    return {
        prompt: layoutPrompt(text, data, routes),
        async apply(raw: string) {
            const current = read(scope)
            if (!current || active !== scope) return 'Workspace changed. No widget saved.'
            const layout = parseLayout(raw, current, routes, randomUUID())
            if (!layout) return /^[`{[]/.test(raw.trim()) ? 'Could not match the widget controls. Check the page or VM name.' : raw
            const existing = current.layouts.some(item => item.id === layout.id)
            if (!existing && current.layouts.length >= 32) return 'Please update an existing widget by title.'
            const layouts = [layout, ...current.layouts.filter(item => item.id !== layout.id)]
            await AsyncStorage.setItem(key(scope), JSON.stringify(layouts))
            const latest = read(scope)
            if (!latest || active !== scope) return 'Workspace changed. Open the original workspace to see your layout.'
            bridge?.publish(JSON.stringify({ ...latest, layouts }))
            return existing ? 'Updated “' + layout.title + '”.' : 'Saved “' + layout.title + '”. Add Hanasand → AI layout on your Home Screen, then choose “' + layout.title + '” in Edit Widget.'
        },
    }
}

type Handlers = { ready(): boolean; call(): void; intel(query: string): void; page(label: string): void; vms(): void }
export function useWidgets(settings: AppSettings, ready: boolean, handlers: Handlers) {
    const callbacks = useRef(handlers)
    callbacks.current = handlers
    const { apiBaseUrl, userId, authToken, selectedOrganizationId, impersonationToken, impersonatingUserId } = settings
    useEffect(() => {
        if (!bridge || !ready) return
        if (!authToken || !userId || impersonationToken || impersonatingUserId) {
            bridge.publish(null)
            return
        }
        const controller = new AbortController()
        const signal = controller.signal
        let scope = ''
        let busy = false
        let refreshing = false
        let lastRefresh = 0
        function publish(update: Partial<Snapshot>) {
            const data = read(scope)
            if (!signal.aborted && data) bridge?.publish(JSON.stringify({ ...data, ...update }))
        }
        async function refresh() {
            if (refreshing || signal.aborted || !scope || AppState.currentState !== 'active') return
            refreshing = true
            lastRefresh = Date.now()
            await Promise.allSettled([
                loadInventory(settings, signal).then(async result => {
                    const org = selectedOrganizationId && selectedOrganizationId !== 'personal' ? selectedOrganizationId : null
                    const rows = result.value.filter(vm => !vm.deleted_at && !vm.delete_after && vm.organization_id === org)
                    const machines = await Promise.all(rows.map(async vm => ({
                        id: await machineId(scope, vm), name: vm.name, status: vm.status?.toLowerCase() || 'unknown',
                    })))
                    publish({ machines, updated: Date.now() })
                }),
                loadActorProfiles(settings, { query: '', page: 1 }, signal).then(result => {
                    publish({ headlines: sortActorActivity(result.items).slice(0, 6).map(actor => ({
                        title: actor.name, detail: actor.lastSeenAt.slice(0, 10),
                    })) })
                }),
            ])
            refreshing = false
        }
        async function consume() {
            if (!scope || signal.aborted || busy || AppState.currentState !== 'active' || !callbacks.current.ready()) return
            const raw = bridge?.consume()
            if (!raw) return
            const data = read(scope)
            const request = data && widgetRequest(raw, data, Date.now())
            if (!request) return
            if (request.action === 'call') return callbacks.current.call()
            if (request.action === 'intel') return callbacks.current.intel(request.target)
            if (request.action === 'page') return callbacks.current.page(request.target)
            busy = true
            callbacks.current.vms()
            const { machine, action } = request
            try {
                const [vm, permission] = await Promise.all([loadVm(settings, machine.name, signal), loadPublicServices(settings, machine.name, signal)])
                if (machine.id !== await machineId(scope, vm.value) || vm.value.status?.toLowerCase() !== machine.status || vm.value.delete_after) {
                    throw new Error('The VM changed. Check its current state in Infra.')
                }
                if (signal.aborted) return
                await power(settings, vm, permission, action, signal)
                if (!signal.aborted) Alert.alert(machine.name, 'Sent the ' + action + ' request.')
            } catch (error) {
                if (!signal.aborted) Alert.alert(machine.name, error instanceof Error ? error.message : 'Check VM status in Infra.')
            } finally {
                busy = false
                lastRefresh = 0
                void refresh()
            }
        }
        function tick() {
            void consume()
            if (Date.now() - lastRefresh > 300000) void refresh()
        }
        void digest([apiBaseUrl, userId, selectedOrganizationId || 'personal']).then(async id => {
            if (signal.aborted) return
            const cached = read(id)
            if (!cached) bridge.publish(null)
            const layouts = JSON.parse(await AsyncStorage.getItem(key(id)) || '[]')
            if (signal.aborted) return
            bridge.publish(JSON.stringify({ scope: id, updated: 0, machines: [], headlines: [], ...cached, layouts }))
            active = scope = id
            tick()
        }).catch(() => { if (!signal.aborted) bridge.publish(null) })
        const subscription = AppState.addEventListener('change', state => { if (state === 'active') tick() })
        const timer = setInterval(tick, 500)
        return () => {
            active = ''
            controller.abort()
            subscription.remove()
            clearInterval(timer)
        }
    }, [ready, apiBaseUrl, userId, authToken, selectedOrganizationId, impersonationToken, impersonatingUserId])
}
