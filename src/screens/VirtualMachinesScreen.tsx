import { useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { ArrowLeft, MoreHorizontal, Plus, Search } from 'lucide-react-native'
import { Pressable, ScrollView, Text, View } from 'react-native'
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
import { InfrastructureHosts } from './InfrastructureHosts'
export type VirtualMachinesScreenProps = { settings: AppSettings; onOpenCheckout: (url: string) => void | Promise<void>; services?: VmServices }
export function VirtualMachinesScreen(props: VirtualMachinesScreenProps) { return <VmWorkspaceScreen key={vmScope(props.settings)} {...props} /> }
function VmWorkspaceScreen({ settings, onOpenCheckout, services: injected }: VirtualMachinesScreenProps) {
    const theme = useAppTheme()
    const services = useMemo(() => injected || vmServices, [injected])
    const w = useVmWorkspace(settings, services)
    const scrollViewRef = useRef<ScrollView>(null)
    const [mode, setMode] = useState<'inventory' | 'create' | 'details'>('inventory'), [filter, setFilter] = useState(defaultVmFilter), [limit, setLimit] = useState(30), [showMoreFilters, setShowMoreFilters] = useState(false), [searchOpen, setSearchOpen] = useState(false), [globalSearch, setGlobalSearch] = useState('')
    const g = w.ops.generation, rows = w.snapshot.inventory?.value
    const needle = globalSearch.trim().toLocaleLowerCase()
    const filtered = rows ? filterVms(rows, filter).filter(vm => !needle || Object.values(vm).some(value => String(value || '').toLocaleLowerCase().includes(needle))) : []
    const input = (change: () => void) => { if (w.ops.idle(g)) change() }
    const stopAll = () => w.request(g, 'stop_all', 'all-vms', 'Schedule all VM shutdowns?', 'This queues shutdowns for all VMs in 20 minutes. It is a global action, not limited by this list or workspace filter.', async (op, grant) => {
        const receipt = await services.stopAll(settings, grant.platform!, op.signal)
        return `${receipt.message} · ${receipt.vms.length} VMs in the receipt. Shutdown is queued, not completed.`
    })
    useEffect(() => { if (w.channel) scrollViewRef.current?.scrollTo({ y: 0, animated: true }) }, [w.channel])
    const createVm = () => { if (w.ops.context(g)) { setMode('create'); scrollViewRef.current?.scrollTo({ y: 0, animated: true }); w.publish() } }
    const backToInventory = () => { if (w.ops.context(g)) { setMode('inventory'); scrollViewRef.current?.scrollTo({ y: 0, animated: true }); w.publish() } }
    return <Screen scrollViewRef={scrollViewRef} onScroll={event => {
        const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
        if (mode === 'inventory' && contentOffset.y + layoutMeasurement.height >= contentSize.height - 240 && limit < filtered.length) {
            input(() => setLimit(current => Math.min(filtered.length, current + 30)))
        }
    }} title='Virtual machines' left={mode === 'details' ? <Pressable accessibilityRole='button' accessibilityLabel='Back to inventory' onPress={backToInventory} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><ArrowLeft size={18} color={theme.text} /></Pressable> : undefined} right={<View style={{ flexDirection: 'row', gap: 6 }}><Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close infrastructure search and filters' : 'Search infrastructure'} accessibilityState={{ expanded: searchOpen }} onPress={() => { setSearchOpen(value => !value); if (searchOpen) { setGlobalSearch(''); setShowMoreFilters(false) } }} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><Search size={18} color={theme.text} /></Pressable><Pressable accessibilityRole='button' accessibilityLabel='Create VM' accessibilityState={{ disabled: !w.writable }} disabled={!w.writable} onPress={createVm} style={{ width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface, opacity: w.writable ? 1 : 0.5 }}><Plus size={19} color={theme.text} /></Pressable></View>} refreshing={w.ops.reading} onRefresh={() => { if (!w.ops.writing) void w.refresh(g, true) }}>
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
            {!!w.error && <InlineNotice message={w.error} tone='error' />}
            {!!w.message && <InlineNotice message={w.message} />}
            {w.snapshot.errors.map((error, index) => <InlineNotice key={index} message={error} tone='error' />)}
            {w.snapshot.accessDenied && <InlineNotice message='Access to this VM workspace is no longer available. Its cached inventory has been cleared.' tone='error' />}
            {w.ops.unknown && w.ops.unknown.kind !== 'console' && <GlassCard>
                <VmText strong>Review an uncertain operation</VmText>
                <VmText>{w.ops.unknown.kind.replaceAll('_', ' ')} · {w.ops.unknown.target}. No automatic retry was made. Refresh reads its exact current target and authority. Acknowledging only permits a new reviewed action; it does not establish the prior outcome.</VmText>
                <PillButton label='Acknowledge reviewed current state' disabled={!w.ops.canAcknowledge} onPress={() => { const token = w.ops.unknown?.token; if (token && w.ops.acknowledge(g, token)) w.publish() }} />
            </GlassCard>}
            {mode === 'inventory' && <InfrastructureHosts settings={settings} search={globalSearch} status={filter.status} />}
            {mode === 'details' && !!w.selected && <DetailPanel key={w.selected} workspace={w} settings={settings} services={services} onOpenCheckout={onOpenCheckout} />}
            {mode === 'inventory' && <>
                <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>VMs</Text>
                <GlassCard>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}><DropdownMenu title='Inventory actions' label='' icon={<MoreHorizontal size={20} color={theme.text} />} items={[{ label: 'Stop all', destructive: true, disabled: !w.writable || w.snapshot.platform?.value.canEdit !== true, onPress: stopAll }]} /></View>
                    {!rows ? <VmText>{w.snapshot.accessDenied ? 'No accessible VMs in this workspace.' : w.ops.reading ? 'Loading VM inventory…' : 'Inventory unavailable.'}</VmText> : <>
                        <VmText>{filtered.length} matching / {rows.length} loaded VMs{w.snapshot.reads.inventory ? '' : ' · partial inventory; actions remain locked until a complete refresh'}.</VmText>
                        {!filtered.length && <VmText>No loaded VMs match these filters.</VmText>}
                        <View>
                            {filtered.slice(0, limit).map(vm => <Pressable key={vm.name} accessibilityRole='button' accessibilityLabel={`Open ${vm.name}`} disabled={!w.visible || w.ops.writing || !w.snapshot.reads.inventory} onPress={() => { w.select(g, vm.name); setMode('details'); scrollViewRef.current?.scrollTo({ y: 0, animated: true }) }} style={({ pressed }) => ({ gap: 3, paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: theme.surfaceBorderSoft, backgroundColor: pressed ? theme.accentSoft : 'transparent', opacity: !w.visible || w.ops.writing || !w.snapshot.reads.inventory ? 0.55 : 1 })}>
                                <VmText strong>{vm.name}</VmText>
                                <VmText>{vm.deleted_at ? 'Scheduled deletion' : vm.status || 'Status unavailable'} · {vm.limits_cpu || '?'} CPU · {vm.limits_memory || 'Memory unavailable'}</VmText>
                                <VmText>{vm.organization_name || vm.organization_id || 'Personal'} · Owner {vm.owner}</VmText>
                            </Pressable>)}
                        </View>
                    </>}
                </GlassCard>
            </>}
        </View>
        {mode === 'create' && <CreatePanel workspace={w} settings={settings} services={services} />}
    </Screen>
}
