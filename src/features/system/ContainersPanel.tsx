import { IconAction } from '../../components/CompactControls'
import { ActivityIndicator, Pressable, View } from 'react-native'
import { ChevronDown, ChevronRight, Cpu, MemoryStick, Logs, RotateCcw } from 'lucide-react-native'
import { GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { Text } from '../../components/LocalizedText'
import { useAppTheme } from '../../theme/context'
import { bytes, isProtectedLogsContainerName, measured, systemTime, type Container, type RuntimeLogs, type Telemetry } from './model'
import { Fact, SystemText } from './ui'

export function ContainersPanel({ limit, snapshot, selected, logs, logsBusy, logsError, host, canWrite, onSelect, onRestart, onOpenLogs }: {
    limit: number; snapshot: Telemetry; selected: string; logs: RuntimeLogs | null; logsBusy: boolean; logsError: string; host: number; canWrite: boolean
    onSelect: (id: string) => void; onRestart: (value: Container) => void; onOpenLogs: (service?: string) => void
}) {
    const theme = useAppTheme()
    const rows = snapshot.containers.filter(c => !['exited', 'dead', 'removing'].includes(c.state.toLowerCase()))
    return <View style={{ gap: 12 }}>
        <Fact label={`${rows.length} active`} value={systemTime(snapshot.dockerAt)} />
        {!rows.length && !snapshot.dockerReason && <SystemText>No active containers</SystemText>}
        {rows.slice(0, limit).map(c => {
            const open = selected === c.id
            const healthy = c.health === 'healthy', failed = c.health === 'unhealthy'
            const Chevron = open ? ChevronDown : ChevronRight
            return <GlassCard key={c.id} style={{ gap: 12, padding: 16 }}>
                <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} style={{ gap: 9 }}
                    onPress={() => onSelect(open ? '' : c.id)}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={{ height: 8, width: 8, borderRadius: 4, backgroundColor: failed ? theme.accent : healthy ? theme.success : theme.textSoft }} />
                        <Text numberOfLines={open ? undefined : 1} style={{ flex: 1, fontSize: 16, color: theme.text, fontWeight: '600' }}>{c.name}</Text>
                        <Chevron size={17} color={theme.textMuted} />
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={{ color: failed ? theme.accent : theme.textMuted, fontSize: 13, marginRight: 6 }}>{c.health || c.state}</Text>
                        <Cpu size={14} color={theme.textMuted} /><Text accessibilityLabel={`CPU ${measured(c.cpu, '%')}`} style={{ color: theme.text }}>{measured(c.cpu, '%')}</Text>
                        <MemoryStick size={14} color={theme.textMuted} /><Text accessibilityLabel={`Memory ${bytes(c.memory)}`} style={{ color: theme.text }}>{bytes(c.memory)}</Text>
                    </View>
                </Pressable>
                {open && <>
                    <Fact label='State' value={c.state} />
                    <Fact label='Image' value={c.image || '—'} />
                    <Fact label='Memory limit' value={bytes(c.memoryLimit)} />
                    <Fact label='Uptime' value={measured(c.uptime, ' s')} />
                    <Fact label='Restarts' value={measured(c.restarts)} />
                    <Fact label='Created' value={systemTime(c.createdAt)} />
                    <Fact label='Updated' value={systemTime(c.statsAt)} />
                    {!!c.reason && <InlineNotice message={c.reason} />}
                    {!!c.ports.length && <Fact label='Ports' value={c.ports.map(p => `${p.ip || '*'}:${p.publicPort ?? 'private'} → ${p.privatePort}/${p.type}`).join('\n')} />}
                    <View key={host} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>Logs</Text>
                        {logsBusy && <ActivityIndicator accessibilityLabel='Loading logs' />}
                        <IconAction icon={Logs} label={`Open logs for ${c.name}`} onPress={() => onOpenLogs(c.name)} />
                        {canWrite && !isProtectedLogsContainerName(c.name) && <IconAction icon={RotateCcw} danger label={`Restart ${c.name}`} onPress={() => onRestart(c)} />}
                    </View>
                    {!!logsError && <InlineNotice message={logsError} />}
                    {logs && <>
                        <Text style={{ color: theme.textMuted, fontSize: 12 }}>{systemTime(logs.generatedAt)}</Text>
                        {!!logs.reason && <InlineNotice message={logs.reason} />}
                        {!logs.logs.length && <SystemText>{logs.runtime || logs.native ? 'No recent entries' : 'Logs unavailable'}</SystemText>}
                        {logs.logs.map((log, index) => <View key={`${log.id}:${index}`} style={{ gap: 4 }}>
                            <Fact label={log.level} value={systemTime(log.createdAt)} />
                            <SystemText>{log.message}</SystemText>
                        </View>)}
                    </>}
                    <Text selectable style={{ color: theme.textSoft, fontSize: 12 }}>{c.id}</Text>
                </>}
            </GlassCard>
        })}
        <PillButton label='Open logs' onPress={() => onOpenLogs()} />
    </View>
}
