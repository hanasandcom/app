import { View } from 'react-native'
import { GlassCard, SectionTitle } from './ui'
import { AiMetricsText } from './AiMetricsClients'
import { aiValue, type AiMetricsEconomics } from '../lib/ai-metrics'

export function AiMetricsQueue({ economics }: { economics: AiMetricsEconomics }) {
    const queue = economics.queue.filter(row => (row.status === 'queued' || row.status === 'running') && row.count !== 0)
    if (!queue.length && !economics.sampleCount) return null
    return <GlassCard style={{ gap: 12 }}>
        <SectionTitle title={economics.sampleCount ? 'First response' : 'Queue'} />
        {!!economics.sampleCount && <AiMetricsText>p50 {aiValue(economics.firstOutputP50, ' ms', 0)} · p95 {aiValue(economics.firstOutputP95, ' ms', 0)} · {economics.windowDays}d</AiMetricsText>}
        {queue.map((row, index) => <View key={`${row.lane}:${row.model}:${row.kind}:${row.status}:${index}`} style={{ gap: 4 }}>
            <AiMetricsText>{row.lane || 'Lane unavailable'} · {row.model || 'Model unavailable'}</AiMetricsText>
            <AiMetricsText>{row.kind || 'Kind unavailable'} · {row.status} · {aiValue(row.count, ' runs', 0)}</AiMetricsText>
        </View>)}
    </GlassCard>
}
