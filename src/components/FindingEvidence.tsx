import { ChevronDown, ChevronUp } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from './LocalizedText'
import { findingTime as time, type FindingEvidence as Evidence } from '../lib/findings'
import { IncrementalRows } from './IncrementalRows'
import { GlassCard } from './ui'
import { useAppTheme } from '../theme/context'

export function FindingEvidence({ items }: { items: Evidence[] }) {
    const theme = useAppTheme()
    const [expanded, setExpanded] = useState('')
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 20 }
    if (!items.length) return <Text style={meta}>No retained evidence is attached to this finding.</Text>
    return <View style={{ gap: 12 }}>
        <IncrementalRows rows={items} batch={10} render={item => {
            const open = expanded === item.id
            const Chevron = open ? ChevronUp : ChevronDown
            const date = item.observedAt || item.publishedAt || item.collectedAt
            return <GlassCard key={item.id} style={{ gap: 8 }}>
                <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? '' : item.id)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>{item.sourceName}</Text>
                    {!!date && <Text style={meta}>{time(date).slice(0, 14)}</Text>}
                    <Chevron size={16} color={theme.textMuted} />
                </Pressable>
                <Text selectable style={{ color: theme.text, lineHeight: 21 }}>{item.safeToShow ? item.excerpt : 'The excerpt is restricted.'}</Text>
                {!!item.redactionState && <Text style={meta}>{label(item.redactionState)}</Text>}
                {open && <>
                    {!!item.captureMode && <Text style={meta}>{label(item.captureMode)}</Text>}
                    {Object.entries({ Observed: item.observedAt, Published: item.publishedAt, Collected: item.collectedAt }).map(([name, value]) =>
                        value ? <Text key={name} style={meta}>{name} · {time(value)}</Text> : null)}
                    {!!item.captureId && <Text selectable style={meta}>Capture · {item.captureId}</Text>}
                    {!!item.contentHash && <Text selectable style={meta}>Hash · {item.contentHash}</Text>}
                </>}
            </GlassCard>
        }} />
    </View>
}
function label(value: string) { return value.replaceAll('_', ' ') }
