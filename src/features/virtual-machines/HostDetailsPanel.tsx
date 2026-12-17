import { useCallback, useEffect, useRef, useState } from 'react'
import { Activity, Clock, Cpu, FileText, HardDrive, KeyRound, LayoutDashboard, MemoryStick, RefreshCw, Server, Terminal, X, type LucideIcon } from 'lucide-react-native'
import { ActivityIndicator, Modal, Pressable, View } from 'react-native'
import { Text, TextInput } from '../../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { useAppTheme } from '../../theme/context'
import type { AppSettings } from '../../types'
import { loadHostAccess, loadHostMetrics, loadHostPowerImpact, loadHostUpdates, pendingUpdateTiming, requestHostPowerAction, type HostIdentity, type HostMetrics, type HostPowerAction, type HostPowerImpact, type HostUpdates } from '../../lib/account-system-tools'
import { openHostConsole } from '../../lib/host-console'
import { TerminalSurface } from '../terminal/TerminalSurface'
import type { TerminalChannel } from '../terminal/channel'

type HostTab = 'overview' | 'details' | 'metrics' | 'updates' | 'access' | 'console'
type HostData = Awaited<ReturnType<typeof loadHostAccess>>['hosts'][number]
const tabInfo: Array<{ id: HostTab; title: string; Icon: typeof Server }> = [
    { id: 'overview', title: 'Overview', Icon: LayoutDashboard }, { id: 'details', title: 'Details', Icon: FileText },
    { id: 'metrics', title: 'Metrics', Icon: Activity }, { id: 'updates', title: 'Updates', Icon: RefreshCw },
    { id: 'access', title: 'Access', Icon: KeyRound }, { id: 'console', title: 'Console', Icon: Terminal },
]
const nameFromId = (id: string): HostIdentity | null => id === 'inspur' || id === 'ovh' ? id : null
const updateHostFromId = (id: HostIdentity) => id === 'ovh' ? 'ovhcloud' as const : 'inspur' as const
const formatDate = (value: string) => { const date = new Date(value); return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Not reported' }
const bytes = (value: number | null) => value === null ? 'Unavailable' : value >= 1024 ** 3 ? `${(value / 1024 ** 3).toFixed(1)} GiB` : `${(value / 1024 ** 2).toFixed(0)} MiB`

export function HostDetailsPanel({ hostId, settings, initialTab = 'overview', onBindRefresh }: { hostId: string; settings: AppSettings; initialTab?: HostTab; onBindRefresh?: (refresh: (() => Promise<void>) | null) => void }) {
    const theme = useAppTheme()
    const identity = nameFromId(hostId)
    const label = hostId === 'ovh' ? 'OVH' : 'Inspur'
    const [tab, setTab] = useState<HostTab>(initialTab)
    const [host, setHost] = useState<HostData | null>(null)
    const [impact, setImpact] = useState<HostPowerImpact | null>(null)
    const [metrics, setMetrics] = useState<HostMetrics | null>(null)
    const [updates, setUpdates] = useState<HostUpdates | null>(null)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [updateGroup, setUpdateGroup] = useState<'pending' | 'history' | 'installed'>('pending')
    const [powerDialog, setPowerDialog] = useState<HostPowerAction | null>(null)
    const [powerStage, setPowerStage] = useState<1 | 2>(1)
    const [typedName, setTypedName] = useState('')
    const [monitoring, setMonitoring] = useState(false)
    const [monitorAction, setMonitorAction] = useState<HostPowerAction | null>(null)
    const [powerNotice, setPowerNotice] = useState('')
    const [consoleChannel, setConsoleChannel] = useState<(TerminalChannel & { close(): void }) | null>(null)
    const [showAccessInfo, setShowAccessInfo] = useState(false)
    const access = useRef<Awaited<ReturnType<typeof loadHostAccess>> | null>(null)
    const controller = useRef<AbortController | null>(null)
    const alertColor = { online: theme.success, offline: theme.danger, unknown: '#d8ad46' }[impact?.hostStatus || host?.status || 'unknown']
    const canPower = Boolean(settings.authToken && settings.userId && !settings.impersonationToken && !settings.impersonatingUserId && impact?.hostStatus === 'online')

    const refresh = useCallback(async () => {
        if (!identity) { setError('Host details are unavailable.'); return }
        controller.current?.abort()
        const next = new AbortController(); controller.current = next
        setBusy(true); setError('')
        const results = await Promise.allSettled([
            loadHostAccess(settings, next.signal), loadHostPowerImpact(settings, identity, next.signal),
            loadHostMetrics(settings, identity, next.signal), loadHostUpdates(settings, updateHostFromId(identity), next.signal),
        ])
        if (controller.current !== next) return
        const [accessResult, impactResult, metricResult, updatesResult] = results
        if (accessResult.status === 'fulfilled') { access.current = accessResult.value; setHost(accessResult.value.hosts.find(row => row.id === hostId) || null) }
        if (impactResult.status === 'fulfilled') setImpact(impactResult.value)
        if (metricResult.status === 'fulfilled') setMetrics(metricResult.value)
        if (updatesResult.status === 'fulfilled') setUpdates(updatesResult.value)
        const failed = results.filter(result => result.status === 'rejected')
        if (failed.length) setError(failed.map(result => result.status === 'rejected' ? result.reason instanceof Error ? result.reason.message : 'Some host information could not be loaded.' : '').filter(Boolean).join(' '))
        setBusy(false)
    }, [hostId, identity, settings])

    useEffect(() => { void refresh(); return () => controller.current?.abort() }, [refresh])
    useEffect(() => { onBindRefresh?.(refresh); return () => onBindRefresh?.(null) }, [onBindRefresh, refresh])
    useEffect(() => () => consoleChannel?.close(), [consoleChannel])
    useEffect(() => { if (tab !== 'console' && consoleChannel) { consoleChannel.close(); setConsoleChannel(null) } }, [consoleChannel, tab])
    useEffect(() => {
        if (!monitoring || !identity || !monitorAction) return
        let cancelled = false
        let sawOffline = false
        const deadline = Date.now() + 120_000
        const poll = async () => {
            while (!cancelled && Date.now() < deadline) {
                await new Promise(resolve => setTimeout(resolve, 5000))
                if (cancelled) return
                try {
                    const next = await loadHostPowerImpact(settings, identity, new AbortController().signal)
                    setImpact(next)
                    if (next.hostStatus === 'offline') sawOffline = true
                    if (monitorAction === 'poweroff' && next.hostStatus === 'offline') { setPowerNotice(`${label} is offline after the power-off request.`); setMonitoring(false); setMonitorAction(null); return }
                    if (monitorAction === 'reboot' && sawOffline && next.hostStatus === 'online') { setPowerNotice(`${label} is back online after the reboot request.`); setMonitoring(false); setMonitorAction(null); return }
                } catch { /* transient status checks are expected while a host restarts */ }
            }
            if (!cancelled) { setPowerNotice(`The ${monitorAction === 'poweroff' ? 'power-off' : 'reboot'} request was sent. Current host state could not be confirmed.`); setMonitoring(false); setMonitorAction(null) }
        }
        void poll()
        return () => { cancelled = true }
    }, [identity, label, monitoring, monitorAction, settings])

    useEffect(() => {
        if (tab !== 'console' || !identity || consoleChannel || settings.impersonationToken || settings.impersonatingUserId) return
        try { setConsoleChannel(openHostConsole(settings, identity)) }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Host console could not be opened.') }
    }, [tab, identity, consoleChannel, settings])

    const openPower = (action: HostPowerAction) => { setTypedName(''); setPowerStage(1); setPowerNotice(''); setPowerDialog(action) }
    const closePower = () => { if (!monitoring) { setPowerDialog(null); setTypedName('') } }
    const continuePower = async () => {
        if (!identity || !powerDialog || typedName.trim().toLocaleLowerCase() !== label.toLocaleLowerCase()) return
        try {
            const fresh = await loadHostPowerImpact(settings, identity, new AbortController().signal)
            setImpact(fresh)
            setPowerStage(2)
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Host VM activity could not be verified.') }
    }
    const confirmPower = async () => {
        if (!identity || !powerDialog || !impact) return
        try {
            setBusy(true)
            await requestHostPowerAction(settings, identity, powerDialog, typedName.trim(), impact, new AbortController().signal)
            setPowerNotice(`${powerDialog === 'poweroff' ? 'Power off' : 'Reboot'} requested for ${label}. Checking host status…`)
            setMonitorAction(powerDialog)
            setMonitoring(true)
            setPowerDialog(null)
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : 'The host power request could not be confirmed.'
            setError(message)
            try { const fresh = await loadHostPowerImpact(settings, identity, new AbortController().signal); setImpact(fresh); setPowerStage(1) } catch { /* preserve the explicit server error */ }
        } finally { setBusy(false) }
    }
    const closeConsole = () => { consoleChannel?.close(); setConsoleChannel(null) }
    const muted = { color: theme.textMuted, fontSize: 14, lineHeight: 20 }
    const value = (title: string, content: string) => <View key={title} style={{ gap: 3, flex: 1, minWidth: 0 }}><Text style={muted}>{title}</Text><Text selectable style={{ color: theme.text, fontSize: 15, fontWeight: '600' }}>{content || 'Not reported'}</Text></View>
    const infoCard = (title: string, content: string) => <GlassCard key={title}><Text style={{ color: theme.text, fontWeight: '700' }}>{title}</Text><Text style={muted}>{content}</Text></GlassCard>
    const renderMetrics = () => metrics ? <>
        <GlassCard style={{ gap: 12 }}><Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Current snapshot</Text><Text style={muted}>Sampled {formatDate(metrics.sampledAt)}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {([
                    { Icon: Cpu, title: 'CPU', value: metrics.cpuPercent === null ? 'Unavailable' : `${metrics.cpuPercent.toFixed(1)}%` },
                    { Icon: MemoryStick, title: 'Memory', value: metrics.memoryPercent === null ? 'Unavailable' : `${metrics.memoryPercent.toFixed(1)}%` },
                    { Icon: HardDrive, title: 'Memory total', value: bytes(metrics.memoryTotalBytes) },
                ] satisfies Array<{ Icon: LucideIcon; title: string; value: string }>).map(({ Icon, title, value: valueText }) => <View key={title} style={{ backgroundColor: theme.ambientNeutral, borderColor: theme.surfaceBorderSoft, borderWidth: 1, borderRadius: 15, padding: 12, minWidth: '30%', flexGrow: 1, gap: 5 }}><Icon size={16} color={theme.textMuted} /><Text style={muted}>{title}</Text><Text style={{ color: theme.text, fontWeight: '700' }}>{valueText}</Text></View>)}
            </View>
        </GlassCard>
        {metrics.storage.map(row => infoCard(`Storage · ${row.path}`, row.error || `${row.usedPercent === null ? 'Usage unavailable' : `${row.usedPercent.toFixed(1)}% used`} · ${bytes(row.totalBytes)} total · ${bytes(row.availableBytes)} available`))}
        {metrics.storageTargets.map(row => infoCard(`Storage · ${row.name}`, row.error || `${row.path} · ${row.usedPercent === null ? 'Usage unavailable' : `${row.usedPercent.toFixed(1)}% used`} · ${bytes(row.totalBytes)} total`))}
        {metrics.temperatures.map(row => infoCard(`Temperature · ${row.label}`, row.value === null ? 'Unavailable' : `${row.value} ${row.unit}`))}
        {metrics.power.map(row => infoCard(`Power · ${row.label}`, row.value === null ? 'Unavailable' : `${row.value} ${row.unit}`))}
        {metrics.gpus.map(row => infoCard(`GPU · ${row.name}`, row.usedPercent === null ? 'Usage unavailable' : `${row.usedPercent}% used`))}
        {!!metrics.unavailable.length && <InlineNotice message={`Unavailable: ${metrics.unavailable.join(', ')}`} />}
    </> : <GlassCard><Text style={muted}>Host telemetry is unavailable.</Text></GlassCard>

    return <View style={{ gap: 12 }}>
        {!!error && <InlineNotice message={error} tone='error' />}
        {!!powerNotice && <InlineNotice message={powerNotice} />}
        {busy && !host && <GlassCard><ActivityIndicator color={theme.accent} /></GlassCard>}
        <GlassCard style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: alertColor }} /><Text accessibilityRole='header' style={{ color: theme.text, fontSize: 20, fontWeight: '700' }}>{label}</Text></View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Clock size={14} color={theme.textMuted} /><Text style={muted}>{impact?.checkedAt ? formatDate(impact.checkedAt) : 'Not checked'}</Text></View>
            </View>
            <Text style={{ ...muted, color: alertColor, textTransform: 'capitalize' }}>{impact?.hostStatus || host?.status || 'Status unknown'}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{tabInfo.map(({ id, title, Icon }) => <PillButton key={id} small icon={<Icon size={14} color={tab === id ? theme.accent : theme.textMuted} />} label={tab === id ? `✓ ${title}` : title} onPress={() => setTab(id)} />)}</View>
        </GlassCard>
        {tab === 'overview' && <>
            <GlassCard style={{ gap: 10 }}><Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Host overview</Text><Text style={muted}>Last verified {impact?.checkedAt ? formatDate(impact.checkedAt) : 'Not reported'}{busy ? ' · Refreshing in background' : ''}</Text>
                <Text style={{ color: theme.text, fontSize: 15 }}>{impact ? `${impact.runningVmCount} running ${impact.runningVmCount === 1 ? 'VM' : 'VMs'} on this host` : 'Running VM count unavailable'}{impact?.unverifiedVmCount ? ` · ${impact.unverifiedVmCount} VM status${impact.unverifiedVmCount === 1 ? '' : 'es'} unverified` : ''}</Text>
                {impact?.unverifiedVmCount ? <InlineNotice message='Some VM statuses could not be verified. The power action will show this before you confirm.' /> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}><PillButton label='Power off' tone='danger' disabled={!canPower || monitoring} onPress={() => openPower('poweroff')} /><PillButton label='Reboot' disabled={!canPower || monitoring} onPress={() => openPower('reboot')} /><PillButton label='Refresh status' disabled={busy} onPress={() => void refresh()} /></View>
                {!canPower && <Text style={muted}>Power controls require owner or editor access, a verified online host, and your own signed-in account.</Text>}
            </GlassCard>
            {metrics && <GlassCard><Text style={{ color: theme.text, fontWeight: '700' }}>Current resources</Text><Text style={muted}>CPU {metrics.cpuPercent === null ? 'Unavailable' : `${metrics.cpuPercent.toFixed(1)}%`} · Memory {metrics.memoryPercent === null ? 'Unavailable' : `${metrics.memoryPercent.toFixed(1)}%`}</Text><PillButton small label='View metrics' onPress={() => setTab('metrics')} /></GlassCard>}
        </>}
        {tab === 'details' && <GlassCard style={{ gap: 14 }}>
            <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Connection details</Text>
            <View style={{ flexDirection: 'row', gap: 14 }}>{value('Address', host?.address || '')}{value('SSH user', host?.username || '')}</View>
            <View style={{ flexDirection: 'row', gap: 14 }}>{value('Hostname', host?.hostname || '')}{value('Operating system', host?.operatingSystem || '')}</View>
            <Text style={muted}>Connection fields are supplied by the configured host inventory.</Text>
        </GlassCard>}
        {tab === 'metrics' && renderMetrics()}
        {tab === 'updates' && <>
            <GlassCard style={{ gap: 10 }}><Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Host updates</Text><Text style={muted}>Last checked {updates?.checkedAt ? formatDate(updates.checkedAt) : 'Not reported'} · {updates?.status || 'Unavailable'}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{(['pending', 'history', 'installed'] as const).map(group => <PillButton key={group} small label={`${updateGroup === group ? '✓ ' : ''}${group === 'pending' ? `Pending${updates ? ` · ${updates.pending.length}` : ''}` : group === 'history' ? `History${updates ? ` · ${updates.history.length}` : ''}` : `Installed${updates ? ` · ${updates.installed.length}` : ''}`}`} onPress={() => setUpdateGroup(group)} />)}</View>
            </GlassCard>
            {!updates ? <GlassCard><Text style={muted}>Update information is unavailable.</Text></GlassCard> : updateGroup === 'pending' ? updates.pending.length ? updates.pending.map(item => <GlassCard key={`${item.name}:${item.version}`}><Text style={{ color: theme.text, fontWeight: '700' }}>{item.name} · {item.version}</Text><Text style={muted}>{item.repository || item.origin || 'Repository unavailable'} · {pendingUpdateTiming(item, updates.policy.delayHours)}</Text>{item.security && <Text style={{ color: theme.warning }}>Security update</Text>}</GlassCard>) : <GlassCard><Text style={muted}>No pending updates reported.</Text></GlassCard> : updateGroup === 'history' ? updates.history.length ? updates.history.map(row => <GlassCard key={row.id}><Text style={{ color: theme.text, fontWeight: '700' }}>{row.status} · {formatDate(row.occurredAt)}</Text><Text style={muted}>{row.packages.join(', ') || row.error || 'No package details reported'}</Text></GlassCard>) : <GlassCard><Text style={muted}>No update history reported.</Text></GlassCard> : updates.installed.length ? <GlassCard>{updates.installed.map(item => <Text key={`${item.name}:${item.version}`} style={{ color: theme.text, fontSize: 14 }}>{item.name} · {item.version}</Text>)}</GlassCard> : <GlassCard><Text style={muted}>Installed package details are unavailable.</Text></GlassCard>}
            {!!updates?.error && <InlineNotice message={updates.error} tone='error' />}
        </>}
        {tab === 'access' && <GlassCard style={{ gap: 10 }}>
            <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>SSH access</Text><Text style={muted}>SSH keys are managed by the host access service.</Text>
            <PillButton label={`${showAccessInfo ? 'Hide' : 'Show'} connection information`} icon={<KeyRound size={15} color={theme.textMuted} />} onPress={() => setShowAccessInfo(value => !value)} />
            {showAccessInfo && <><Text style={muted}>{host?.username || 'SSH user unavailable'} · {host?.address || 'Address unavailable'}</Text>{(access.current?.users || []).map(user => <View key={user.id} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}><Text style={{ color: theme.text, flex: 1 }}>{user.name} · @{user.username}{user.id === settings.userId ? ' · You' : ''}</Text><Text style={muted}>{user.keyCount === null ? 'Key count unavailable' : `${user.keyCount} ${user.keyCount === 1 ? 'key' : 'keys'}`}</Text></View>)}</>}
            <PillButton label='Open SSH console' icon={<Terminal size={15} color={theme.textMuted} />} disabled={Boolean(settings.impersonationToken || settings.impersonatingUserId)} onPress={() => setTab('console')} />
        </GlassCard>}
        {tab === 'console' && <GlassCard style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>{label} console</Text>{consoleChannel && <PillButton small label='Close' icon={<X size={14} color={theme.textMuted} />} onPress={closeConsole} />}</View>
            {consoleChannel ? <TerminalSurface key={consoleChannel.id} channel={consoleChannel} active onFailure={() => { closeConsole(); setError('Host console display stopped. Reopen it to reconnect.') }} /> : <Text style={muted}>Console is closed. Reopen it when needed.</Text>}
            {!consoleChannel && <PillButton label='Connect to console' disabled={Boolean(settings.impersonationToken || settings.impersonatingUserId)} onPress={() => { try { setConsoleChannel(openHostConsole(settings, identity || '')) } catch (cause) { setError(cause instanceof Error ? cause.message : 'Host console could not be opened.') } }} />}
        </GlassCard>}
        <Modal visible={Boolean(powerDialog)} transparent animationType='fade' onRequestClose={closePower}>
            <View style={{ flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0,0,0,0.64)' }}>
                <GlassCard style={{ gap: 14, backgroundColor: theme.surface, borderColor: theme.surfaceBorder }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ color: theme.text, fontSize: 18, fontWeight: '700', flex: 1 }}>{powerStage === 1 ? `Are you sure you want to ${powerDialog === 'poweroff' ? 'power off' : 'reboot'} ${label}?` : 'This could interrupt production. Are you absolutely sure?'}</Text><Pressable accessibilityRole='button' accessibilityLabel='Cancel' disabled={monitoring} onPress={closePower}><X color={theme.textMuted} size={20} /></Pressable></View>
                    {powerStage === 1 ? <><Text style={muted}>Type {label} to continue.{impact && ` ${impact.runningVmCount} running ${impact.runningVmCount === 1 ? 'VM' : 'VMs'} will be affected.`}{impact?.unverifiedVmCount ? ` ${impact.unverifiedVmCount} more VM status${impact.unverifiedVmCount === 1 ? '' : 'es'} could not be verified.` : ''}</Text><TextInput accessibilityLabel={`Type ${label} to confirm`} value={typedName} onChangeText={setTypedName} autoCapitalize='words' autoCorrect={false} placeholder={label} placeholderTextColor={theme.textSoft} style={{ color: theme.text, backgroundColor: theme.ambientNeutral, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 }} /><View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}><PillButton label='Cancel' disabled={busy} onPress={closePower} /><PillButton label='Continue' disabled={busy || typedName.trim().toLocaleLowerCase() !== label.toLocaleLowerCase()} onPress={() => void continuePower()} /></View></> : <><Text style={muted}>This sends a {powerDialog === 'poweroff' ? 'power-off' : 'reboot'} request to the {label} host. Status is checked afterward; the request may interrupt production workloads.{impact && ` ${impact.runningVmCount} running ${impact.runningVmCount === 1 ? 'VM' : 'VMs'} are currently on this host.`}</Text>{impact?.unverifiedVmCount ? <InlineNotice message={`${impact.unverifiedVmCount} VM status${impact.unverifiedVmCount === 1 ? '' : 'es'} could not be verified.`} tone='error' /> : null}<View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}><PillButton label='Cancel' disabled={busy} onPress={closePower} /><PillButton label='Confirm' tone={powerDialog === 'poweroff' ? 'danger' : undefined} disabled={busy || !impact || !canPower} onPress={() => void confirmPower()} /></View></>}
                    {busy && <ActivityIndicator color={theme.accent} />}
                </GlassCard>
            </View>
        </Modal>
    </View>
}
