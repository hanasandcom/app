import { useState } from 'react'
import { Gauge, Zap, ChevronDown, ChevronRight, FlaskConical } from 'lucide-react-native'
import { IconAction, Metric } from './CompactControls'
import { Pressable, View } from 'react-native'
import { Text } from './LocalizedText'
import { GlassCard } from './ui'
import { useAppTheme } from '../theme/context'
import { aiPercent, aiValue, type AiMetricsClient, type AiSensor } from '../lib/ai-metrics'

export function AiMetricsText({ children }: { children: React.ReactNode }) {
    const theme = useAppTheme()
    return <Text selectable style={{ color: theme.textMuted, lineHeight: 20 }}>{children}</Text>
}
function Sensors({ title, sensors }: { title: string; sensors: AiSensor[] | null }) {
    return <View style={{ gap: 8 }}>
        <AiMetricsText>{title}: {sensors === null ? 'Unavailable' : `${sensors.length} sensors`}</AiMetricsText>
        {sensors?.map((sensor, index) => <View key={`${sensor.name}:${index}`} style={{ gap: 3 }}>
            <AiMetricsText>{sensor.name || `${title} ${index + 1}`} · {aiPercent(sensor.load)}</AiMetricsText>
            {title === 'GPU' && <AiMetricsText>
                Memory {aiValue(sensor.memoryUsedMb, ' MB')} / {aiValue(sensor.memoryTotalMb, ' MB')}
                {'\n'}Power {aiValue(sensor.powerDrawWatts, ' W')} · Temperature {aiValue(sensor.temperatureC, '°C')}
            </AiMetricsText>}
        </View>)}
    </View>
}
export function AiMetricsClients({ clients, selected, disabled, onTest }: {
    clients: AiMetricsClient[]; selected: string; disabled: boolean; onTest: (name: string) => void
}) {
    const theme = useAppTheme()
    const [expanded, setExpanded] = useState('')
    return <View style={{ gap: 14 }}>
        {!clients.length && <AiMetricsText>No connected clients.</AiMetricsText>}
        {clients.map(client => <GlassCard key={client.name} style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pressable accessibilityRole='button' accessibilityState={{ expanded: expanded === client.name }}
                    style={{ flex: 1, gap: 5 }} onPress={() => setExpanded(expanded === client.name ? '' : client.name)}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={{ flexShrink: 1, color: selected === client.name ? theme.accent : theme.text, fontSize: 17, fontWeight: '600' }}>{client.displayName || client.name}</Text>
                        {expanded === client.name ? <ChevronDown size={15} color={theme.textMuted} /> : <ChevronRight size={15} color={theme.textMuted} />}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                        <ReadingStatus status={client.model.status} />
                        {client.model.tps != null && <Metric icon={Gauge} label="Tokens per second" value={aiValue(client.model.tps, ' TPS')} />}
                        {client.watts != null && <Metric icon={Zap} label="Power" value={aiValue(client.watts, ' W')} />}
                    </View>
                </Pressable>
                <IconAction icon={FlaskConical} label={'Test ' + (client.displayName || client.name)} disabled={disabled} onPress={() => onTest(client.name)} />
            </View>
            {expanded === client.name && <View style={{ gap: 14 }}>
                <AiMetricsText>{[client.modelId, client.profile, client.monthlyKwh != null && aiValue(client.monthlyKwh, ' kWh/mo')].filter(Boolean).join(' · ')}</AiMetricsText>
                <AiMetricsText>{client.model.currentTokens != null && client.model.maximumTokens != null ? client.model.currentTokens + '/' + client.model.maximumTokens + ' tokens\n' : ''}Client identifier: {client.name}{'\n'}Model sample: {client.model.lastUpdated || 'Unavailable'}{'\n'}Prompt tokens: {aiValue(client.model.promptTokens, '', 0)} · Generated: {aiValue(client.model.generatedTokens, '', 0)}</AiMetricsText>
                {!!client.model.lastError && <AiMetricsText>Model reported: {client.model.lastError}</AiMetricsText>}
                <Sensors title='RAM' sensors={client.ram} />
                <Sensors title='CPU' sensors={client.cpu} />
                <Sensors title='GPU' sensors={client.gpu} />
                <AiMetricsText>Model lanes: {client.lanes === null ? 'Unavailable' : client.lanes.length}</AiMetricsText>
                {client.lanes?.map(lane => <View key={lane.id} style={{ gap: 4 }}>
                    <AiMetricsText>{lane.label} · {lane.tier || 'Tier unavailable'} · {lane.model || lane.gpuName || 'Model unavailable'}</AiMetricsText>
                    <AiMetricsText>Active {aiValue(lane.active, '', 0)} · Queued {aiValue(lane.queued, '', 0)} · Available {aiValue(lane.available, '', 0)} / {aiValue(lane.maximum, '', 0)}</AiMetricsText>
                    <AiMetricsText>Context limit {aiValue(lane.context, '', 0)} · Memory {aiValue(lane.memoryUsedMb, ' MB')} / {aiValue(lane.memoryTotalMb, ' MB')}{'\n'}Power {aiValue(lane.watts, ' W')} · Temperature {aiValue(lane.temperatureC, '°C')}</AiMetricsText>
                </View>)}
            </View>}
        </GlassCard>)}
    </View>
}

export function ReadingStatus({ status }: { status?: string | null }) {
    const theme = useAppTheme()
    const value = status?.toLowerCase() || 'unknown'
    const color = ['healthy', 'active', 'running', 'online', 'busy', 'generating'].includes(value) ? theme.success
        : ['unhealthy', 'failed', 'offline', 'error', 'exited'].includes(value) ? theme.danger
        : ['idle', 'unknown'].includes(value) ? theme.textMuted : theme.warning
    return <View accessible accessibilityLabel={value} style={{ backgroundColor: color, width: 9, height: 9, borderRadius: 5 }} />
}
