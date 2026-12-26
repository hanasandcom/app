import { View } from 'react-native'
import { Text } from '../../components/LocalizedText'
import { useAppTheme } from '../../theme/context'
export function SystemText({ children, heading = false }: { children: React.ReactNode; heading?: boolean }) {
    const theme = useAppTheme()
    return <Text selectable style={{ color: heading ? theme.text : theme.textMuted, lineHeight: 22, fontSize: heading ? 18 : 14, fontWeight: heading ? '700' : '400' }}>{children}</Text>
}
export function SystemActions({ children }: { children: React.ReactNode }) { return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View> }

export function Fact({ label, value }: { label: string; value: string }) {
    const theme = useAppTheme()
    return <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 12 }}>
        <Text style={{ color: theme.textMuted, fontSize: 13 }}>{label}</Text>
        <Text selectable style={{ flex: 1, color: theme.text, textAlign: 'right', fontSize: 14, fontVariant: ['tabular-nums'] }}>{value}</Text>
    </View>
}

export function Meter({ percent }: { percent: number | null }) {
    const theme = useAppTheme()
    if (percent === null) return null
    return <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.surfaceBorderSoft }}>
        <View style={{ height: 6, borderRadius: 3, width: `${Math.max(0, Math.min(100, percent))}%`, backgroundColor: percent >= 90 ? theme.accent : theme.success }} />
    </View>
}
