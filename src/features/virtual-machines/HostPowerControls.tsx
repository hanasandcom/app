import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react-native'
import { ActivityIndicator, Modal, Pressable, View } from 'react-native'
import { Text, TextInput } from '../../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { useAppTheme } from '../../theme/context'
import type { AppSettings } from '../../types'
import { loadHostPowerImpact, requestHostPowerAction, type HostIdentity, type HostPowerAction, type HostPowerImpact } from '../../lib/account-system-tools'

export function HostPowerControls({ settings, identity, only, disabled, onRequested }: {
    settings: AppSettings; identity: HostIdentity; only?: HostPowerAction; disabled?: boolean; onRequested?: (action: HostPowerAction) => void
}) {
    const theme = useAppTheme()
    const label = identity === 'ovh' ? 'OVH' : 'Inspur'
    const muted = { color: theme.textMuted, fontSize: 14, lineHeight: 20 }
    const [impact, setImpact] = useState<HostPowerImpact | null>(null)
    const [powerDialog, setPowerDialog] = useState<HostPowerAction | null>(null)
    const [powerStage, setPowerStage] = useState<1 | 2>(1)
    const [typedName, setTypedName] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [sent, setSent] = useState(false)
    const lock = useRef<AbortController | null>(null)
    useEffect(() => () => lock.current?.abort(), [identity, settings.userId])
    const closePower = () => { if (!busy) setPowerDialog(null) }
    const continuePower = () => { if (typedName === label) setPowerStage(2) }
    const blocked = Boolean(disabled || busy || sent || !settings.authToken || settings.impersonationToken || settings.impersonatingUserId)
    const execute = async (action: HostPowerAction, confirmed?: HostPowerImpact) => {
        if (blocked || lock.current) return
        const controller = new AbortController()
        lock.current = controller
        setBusy(true)
        setNotice('')
        try {
            const fresh = confirmed ?? await loadHostPowerImpact(settings, identity, controller.signal)
            if (controller.signal.aborted) return
            if (fresh.unverifiedVmCount || fresh.hostStatus !== 'online') throw new Error('Unable to verify all host workloads.')
            if (!confirmed && (fresh.runningVmCount || fresh.runningServiceCount)) {
                setImpact(fresh)
                setPowerDialog(action)
                setTypedName('')
                setPowerStage(1)
                return
            }
            await requestHostPowerAction(settings, identity, action, confirmed ? typedName : '', fresh, controller.signal)
            setPowerDialog(null)
            setSent(Boolean(only))
            if (onRequested) onRequested(action)
            else setNotice(`${action === 'poweroff' ? 'Power off' : 'Reboot'} requested for ${label}.`)
        } catch (error) {
            setPowerDialog(null)
            setNotice(error instanceof Error ? error.message : 'Check host status before retrying.')
        } finally {
            lock.current = null
            setBusy(false)
        }
    }
    const confirmPower = () => powerDialog && impact && typedName === label && execute(powerDialog, impact)
    return <>
        {only !== 'reboot' && <PillButton label='Power off' tone='danger' disabled={blocked} onPress={() => void execute('poweroff')} />}
        {only !== 'poweroff' && <PillButton label='Reboot' disabled={blocked} onPress={() => void execute('reboot')} />}
        {busy && !powerDialog && <ActivityIndicator color={theme.accent} />}
        {!!notice && <InlineNotice message={notice} />}
        <Modal visible={Boolean(powerDialog)} transparent animationType='fade' onRequestClose={closePower}>
            <View style={{ flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0,0,0,0.64)' }}>
                <GlassCard style={{ gap: 14, backgroundColor: theme.surface, borderColor: theme.surfaceBorder }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: theme.text, fontSize: 18, fontWeight: '700', flex: 1 }}>{powerStage === 1 ? `Are you sure you want to ${powerDialog === 'poweroff' ? 'power off' : 'reboot'} ${label}?` : 'This could interrupt production. Are you absolutely sure?'}</Text><Pressable accessibilityRole='button' accessibilityLabel='Cancel' disabled={busy} onPress={closePower}><X color={theme.textMuted} size={20} /></Pressable></View>
                    {powerStage === 1 ? <><Text style={muted}>Type {label} to continue. {impact?.runningServiceCount} running services will be interrupted.{impact && ` ${impact.runningVmCount} running ${impact.runningVmCount === 1 ? 'VM' : 'VMs'} will be affected.`}{impact?.unverifiedVmCount ? ` ${impact.unverifiedVmCount} more VM status${impact.unverifiedVmCount === 1 ? '' : 'es'} could not be verified.` : ''}</Text><TextInput accessibilityLabel={`Type ${label} to confirm`} value={typedName} onChangeText={setTypedName} autoCapitalize='words' autoCorrect={false} placeholder={label} placeholderTextColor={theme.textSoft} style={{ color: theme.text, backgroundColor: theme.ambientNeutral, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 }} /><View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}><PillButton label='Cancel' disabled={busy} onPress={closePower} /><PillButton label='Continue' disabled={busy || typedName !== label} onPress={() => void continuePower()} /></View></> : <><Text style={muted}>This sends a {powerDialog === 'poweroff' ? 'power-off' : 'reboot'} request to the {label} host. Status is checked afterward; the request may interrupt production workloads. {impact?.runningServiceCount} services will stop.{impact && ` ${impact.runningVmCount} running ${impact.runningVmCount === 1 ? 'VM' : 'VMs'} are currently on this host.`}</Text>{impact?.unverifiedVmCount ? <InlineNotice message={`${impact.unverifiedVmCount} VM status${impact.unverifiedVmCount === 1 ? '' : 'es'} could not be verified.`} tone='error' /> : null}<View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}><PillButton label='Cancel' disabled={busy} onPress={closePower} /><PillButton label='Confirm' tone={powerDialog === 'poweroff' ? 'danger' : undefined} disabled={busy || !impact} onPress={() => void confirmPower()} /></View></>}
                    {busy && <ActivityIndicator color={theme.accent} />}
                </GlassCard>
            </View>
        </Modal>
    </>
}
