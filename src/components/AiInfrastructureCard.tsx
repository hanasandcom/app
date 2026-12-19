import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, View } from 'react-native'
import { Ellipsis, Info, Pencil, Play, RotateCw, Square, Trash2 } from 'lucide-react-native'
import { Text, TextInput } from './LocalizedText'
import type { AiToolTargetSummary as Target, AppSettings } from '../types'
import type { ThemePalette } from '../theme/tokens'
import { ownAccount } from '../features/virtual-machines/transport'
import { useVmDisplayNames } from '../features/virtual-machines/displayNames'
import { changeDeletion, loadPlatformAccess, loadPublicServices, loadVm, power } from '../features/virtual-machines/api'

type Action = 'start' | 'stop' | 'restart' | 'delete' | 'info' | 'rename'
type Props = { onRows: (rows: Target[]) => void; targets: Target[]; theme: ThemePalette; settings: AppSettings; readOnly: boolean; onOpen?: () => void }
export function AiInfrastructureCard({ onRows, targets, theme, settings, onOpen, readOnly }: Props) {
    const [query, setQuery] = useState('')
    const [menu, setMenu] = useState<Target>()
    const [edit, setEdit] = useState<'rename' | 'delete'>()
    const [input, setInput] = useState('')
    const [states, setStates] = useState(new Map<string, string>())
    const [busy, setBusy] = useState('')
    const request = useRef<AbortController | null>(null)
    const names = useVmDisplayNames(settings)
    const label = (row: Target) => row.type === 'vm' ? names.label(row.name) : row.name
    const editable = (row: Target) => row.canManage === true && !readOnly && ownAccount(settings)
    const rows = targets.filter(row => states.get(row.id) !== 'deleted')
    const filtered = rows.filter(row => [label(row), row.name].some(name => name.toLowerCase().includes(query.trim().toLowerCase())))
    useEffect(() => {
        onRows(filtered.map(row => ({ ...row, state: states.get(row.id) ?? row.state })))
    }, [targets, query, states])
    useEffect(() => () => request.current?.abort(), [settings])
    function close() { setMenu(undefined); setEdit(undefined); setInput('') }
    async function run(row: Target, action: Action) {
        if (request.current || row.type !== 'vm' || (action !== 'info' && !editable(row))) return
        const controller = new AbortController()
        request.current = controller
        const { signal } = controller
        setBusy(row.id)
        close()
        const update = (state: string) => setStates(old => new Map(old).set(row.id, state))
        try {
            const vm = await loadVm(settings, row.name, signal)
            const value = vm.value
            if (signal.aborted) return
            if (value.deleted_at) { update('deleted'); throw new Error('This VM is scheduled for deletion.') }
            if (value.status) update(value.status)
            if (action === 'info') {
                Alert.alert(value.name, [
                    ['Owner', value.owner], ['Organization', value.organization_name], ['Host', value.primary_host],
                    ['CPU', value.limits_cpu], ['Memory', value.limits_memory], ['IPv4', value.device_eth0_ipv4_address],
                    ['Image', value.config_image_description],
                ].filter(([, detail]) => detail).map(pair => pair.join(': ')).join('\n'))
                return
            }
            if (action === 'delete') {
                const access = await loadPlatformAccess(settings, signal)
                await changeDeletion(settings, vm, access, 'delete', input, signal)
                update('deleted')
                await names.rename(row.name, row.name)
                return
            }
            const permission = await loadPublicServices(settings, row.name, signal)
            if (action === 'rename') {
                if (!permission.value.canManage) throw new Error('You cannot manage this VM.')
                await names.rename(row.name, input.trim())
                return
            }
            if (!available(value.status).includes(action)) throw new Error('The VM state changed. Check the updated controls.')
            await power(settings, vm, permission, action, signal)
            update('transition')
            for (let i = 0; i < 5 && !signal.aborted; i++) {
                if (i) await new Promise(resolve => setTimeout(resolve, 1500))
                const state = (await loadVm(settings, row.name, signal)).value.status
                if (state) update(state)
                if (state?.toLowerCase() === (action === 'stop' ? 'stopped' : 'running')) return
            }
            if (!signal.aborted) Alert.alert(row.name, 'Request accepted. Open Info to refresh the current state.')
        } catch (error) {
            if (!signal.aborted) Alert.alert(row.name, error instanceof Error ? error.message : 'Could not update VM.')
        } finally {
            request.current = null
            setBusy('')
        }
    }
    const button = { width: 38, height: 40, alignItems: 'center', justifyContent: 'center' } as const
    return <View style={{ width: '100%', padding: 10, borderRadius: 14, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.background }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 7 }}>
            <Text style={{ flex: 1, color: theme.text, fontSize: 13, fontWeight: '700' }}>{targets[0]?.type === 'host' ? 'Hosts' : 'Virtual machines'} · {rows.length}</Text>
            <Pressable accessibilityRole='button' onPress={onOpen} style={{ padding: 8, borderRadius: 12, backgroundColor: theme.surface }}>
                <Text style={{ color: theme.text, fontSize: 12 }}>{settings.language === 'nb' ? 'Åpne Infra' : settings.language === 'es' ? 'Abrir Infra' : 'Open Infra'}</Text>
            </Pressable>
        </View>
        <TextInput accessibilityLabel='Search infrastructure results' value={query} onChangeText={setQuery} placeholder='Search' placeholderTextColor={theme.textSoft} style={{ height: 36, paddingHorizontal: 10, borderRadius: 10, color: theme.text, backgroundColor: theme.surface, marginBottom: 7 }} />
        <ScrollView nestedScrollEnabled keyboardShouldPersistTaps='handled' style={{ maxHeight: 225 }}>
            {filtered.map(row => {
                const state = states.get(row.id) ?? row.state
                const actions = available(state)
                const vm = row.type === 'vm'
                let resources = ''
                try {
                    const detail = JSON.parse(row.detail || '{}')
                    resources = [detail.cpu && detail.cpu + ' CPU', detail.memory].filter(Boolean).join(' · ')
                } catch { /* Older results only have a name. */ }
                return <View key={row.id} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderColor: theme.surfaceBorder }}>
                    <Pressable accessibilityRole='button' accessibilityLabel={[label(row), state, resources].filter(Boolean).join(', ')} onPress={() => vm ? void run(row, 'info') : onOpen?.()} style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: actions.includes('stop') ? theme.success : actions.length ? theme.danger : theme.warning }} />
                        <View style={{ flex: 1 }}>
                            <Text numberOfLines={1} style={{ color: theme.text, fontSize: 13, fontWeight: '600' }}>{label(row)}</Text>
                            {!!resources && <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 11 }}>{resources}</Text>}
                        </View>
                    </Pressable>
                    {busy === row.id ? <ActivityIndicator style={button} /> : vm && editable(row) && actions.map(action => {
                        const Icon = action === 'start' ? Play : action === 'stop' ? Square : RotateCw
                        return <Pressable key={action} disabled={!!busy} accessibilityRole='button' accessibilityLabel={action + ' ' + row.name} onPress={() => void run(row, action)} style={button}>
                            <Icon size={17} color={action === 'start' ? theme.success : action === 'stop' ? theme.danger : theme.textMuted} />
                        </Pressable>
                    })}
                    {vm && <Pressable disabled={!!busy} accessibilityRole='button' accessibilityLabel={'Actions for ' + row.name} onPress={() => setMenu(row)} style={button}><Ellipsis size={18} color={theme.text} /></Pressable>}
                </View>
            })}
            {!filtered.length && <Text style={{ color: theme.textMuted, padding: 8 }}>No matching results.</Text>}
        </ScrollView>
        {menu && <Modal transparent animationType='fade' onRequestClose={close}>
            <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
                <Pressable accessibilityLabel='Cancel' onPress={close} style={{ position: 'absolute', inset: 0, backgroundColor: '#0008' }} />
                <View style={{ padding: 18, borderRadius: 20, gap: 8, backgroundColor: theme.backgroundRaised }}>
                    <Text style={{ color: theme.text, fontWeight: '700' }}>{menu.name}</Text>
                    {edit ? <>
                        <Text style={{ color: theme.textMuted }}>{edit === 'delete' ? 'Enter the VM name to schedule deletion.' : 'Display name on this device'}</Text>
                        <TextInput autoFocus selectTextOnFocus autoCapitalize='none' autoCorrect={false} maxLength={100} value={input} onChangeText={setInput} style={{ color: theme.text, padding: 12, borderRadius: 10, backgroundColor: theme.surface }} />
                        <Pressable disabled={edit === 'delete' ? input !== menu.name : !input.trim()} onPress={() => void run(menu, edit)} style={{ paddingVertical: 12 }}>
                            <Text style={{ color: edit === 'delete' ? theme.danger : theme.text }}>{edit === 'delete' ? 'Delete' : 'Save'}</Text>
                        </Pressable>
                    </> : (['info', 'rename', 'delete'] as const).map(action => {
                        if (action !== 'info' && !editable(menu)) return null
                        const Icon = action === 'info' ? Info : action === 'rename' ? Pencil : Trash2
                        const color = action === 'delete' ? theme.danger : theme.text
                        return <Pressable key={action} accessibilityRole='button' onPress={() => {
                            if (action === 'info') void run(menu, action)
                            else { setInput(action === 'rename' ? label(menu) : ''); setEdit(action) }
                        }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
                            <Icon size={18} color={color} /><Text style={{ color }}>{action === 'info' ? 'Info' : action === 'rename' ? 'Rename' : 'Delete'}</Text>
                        </Pressable>
                    })}
                    <Pressable onPress={close} style={{ paddingVertical: 10 }}><Text style={{ color: theme.textMuted }}>Cancel</Text></Pressable>
                </View>
            </View>
        </Modal>}
    </View>
}

function available(state?: string | null): ('start' | 'stop' | 'restart')[] {
    if (/^(running|online)$/i.test(state || '')) return ['stop', 'restart']
    return /^(stopped|offline|off)$/i.test(state || '') ? ['start'] : []
}
