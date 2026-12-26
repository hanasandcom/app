import { findingTime as date } from '../lib/findings'
import { IconAction } from './CompactControls'
import { ChevronDown, ChevronRight, RotateCw } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from './LocalizedText'
import { GlassCard } from './ui'
import { useAppTheme } from '../theme/context'
import type { DeliveryAttempt as Attempt } from '../lib/delivery-history'

export function DeliveryAttempt({ attempt, disabled, onRetry }: { attempt: Attempt; disabled: boolean; onRetry: () => void }) {
    const theme = useAppTheme()
    const [expanded, setExpanded] = useState(false)
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 20 }
    return <GlassCard style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable accessibilityRole='button' accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={{ gap: 6, flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ color: theme.text, fontWeight: '600', flex: 1 }}>{attempt.dryRun ? 'Test · ' : ''}{attempt.title || 'Notification'}</Text>
                    {expanded ? <ChevronDown size={17} color={theme.textMuted} /> : <ChevronRight size={17} color={theme.textMuted} />}
                </View>
                {!!attempt.body && <Text numberOfLines={expanded ? undefined : 3} style={meta}>{attempt.body}</Text>}
                {!!attempt.error && <Text style={{ ...meta, color: theme.text }}>{attempt.error}</Text>}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ ...meta, flex: 1, color: attempt.status === 'failed' ? theme.danger : theme.textMuted }}>{attempt.status === 'delivered' ? '' : attempt.status}</Text>
                    <Text style={meta}>{date(attempt.attemptedAt)}</Text>
                </View>
            </Pressable>
            {attempt.canRetry && <IconAction icon={RotateCw} label='Retry delivery' disabled={disabled} onPress={onRetry} />}
        </View>
        {expanded && <View style={{ gap: 5 }}>
            <Text style={meta}>{[attempt.status, attempt.httpStatus != null && 'HTTP ' + attempt.httpStatus].filter(Boolean).join(' · ')}</Text>
            {attempt.attemptCount != null && <Text style={meta}>Attempt #{attempt.attemptCount}</Text>}
            <Text selectable style={meta}>Delivery: {attempt.id}</Text>
            <Text style={meta}>Destination: {attempt.destinationId ? 'Saved destination' : 'Redacted destination'}</Text>
            <Text style={meta}>Next retry: {attempt.nextRetryAt ? date(attempt.nextRetryAt) : 'Not scheduled'}</Text>
            {!!attempt.errorClass && <Text style={meta}>Failure class: {attempt.errorClass}</Text>}
            <Text selectable style={meta}>Request: {attempt.requestId || 'Not recorded'}</Text>
            <Text selectable style={meta}>Audit: {attempt.auditEventId || 'Not recorded'}</Text>
            <Text style={meta}>Alert deduplication: {attempt.dedupeKey ? 'Linked' : 'Not recorded'}</Text>
            <Text style={meta}>Payload hash: {attempt.payloadHash ? 'Recorded' : 'Not recorded'}</Text>
        </View>}
    </GlassCard>
}
