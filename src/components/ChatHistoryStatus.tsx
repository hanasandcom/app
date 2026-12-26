import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { CloudOff } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'
import { Text } from './LocalizedText'

export function ChatHistoryStatus({ compact, error }: {
    compact: boolean; error: string
}) {
    const theme = useAppTheme()
    return <View pointerEvents='none' style={compact
        ? { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }
        : [StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 12 }]}>
        {error ? <CloudOff color={theme.textMuted} strokeWidth={1.5} size={compact ? 18 : 36} />
            : <ActivityIndicator color={theme.textMuted} />}
        <Text accessibilityLiveRegion='polite' style={{ flexShrink: 1, color: compact ? theme.textMuted : theme.text,
            fontSize: compact ? 13 : 17, fontWeight: compact ? '400' : '600', textAlign: 'center' }}>
            {error || 'Loading conversations…'}
        </Text>
    </View>
}
