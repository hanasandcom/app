import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'
import { CloudOff, RefreshCw } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'
import { Text } from './LocalizedText'

export function ChatHistoryStatus({ compact, error, retry, disabled }: {
    compact: boolean; error: string; retry: () => void; disabled: boolean
}) {
    const theme = useAppTheme()
    return <View pointerEvents='box-none' style={compact
        ? { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }
        : [StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 12 }]}>
        {error ? <CloudOff color={theme.textMuted} strokeWidth={1.5} size={compact ? 18 : 36} />
            : <ActivityIndicator color={theme.textMuted} />}
        <Text accessibilityLiveRegion='polite' style={{ flexShrink: 1, color: compact ? theme.textMuted : theme.text,
            fontSize: compact ? 13 : 17, fontWeight: compact ? '400' : '600', textAlign: 'center' }}>
            {error || 'Loading conversations…'}
        </Text>
        {!!error && <Pressable accessibilityRole='button' disabled={disabled} onPress={retry}
            style={({ pressed }) => ({ flexDirection: 'row', gap: 7, alignItems: 'center', minHeight: 40,
                paddingHorizontal: 16, borderRadius: 22, backgroundColor: theme.surface, borderColor: theme.surfaceBorder,
                borderWidth: 1, opacity: disabled || pressed ? 0.55 : 1 })}>
            <RefreshCw size={15} color={theme.text} />
            <Text style={{ color: theme.text, fontWeight: '600' }}>Retry</Text>
        </Pressable>}
    </View>
}
