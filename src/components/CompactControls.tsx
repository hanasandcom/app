import { Pressable, View } from 'react-native'
import { Plus, Search, X } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'
import { Text } from './LocalizedText'

export function roundIconStyle(borderColor: string, size = 38) {
    return { width: size, height: size, borderRadius: size / 2, borderWidth: 1, borderColor, alignItems: 'center', justifyContent: 'center' } as const
}

export function ListActions({ search, open, toggle, create, add }: {
    search: string, open: boolean, toggle: () => void, create?: string, add?: () => void
}) {
    const theme = useAppTheme()
    const style = roundIconStyle(theme.surfaceBorder)
    return <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} accessibilityLabel={open ? 'Close search' : search} style={style} onPress={toggle}>
            {open ? <X color={theme.text} size={20} /> : <Search color={theme.text} size={20} />}
        </Pressable>
        {add && <Pressable accessibilityRole='button' accessibilityLabel={create} style={style} onPress={add}><Plus color={theme.text} size={21} /></Pressable>}
    </View>
}

export function CompactTabs({ labels, selected, onSelect }: { labels: string[], selected: number, onSelect: (index: number) => void }) {
    const theme = useAppTheme()
    return <View accessibilityRole='tablist' style={{ flexDirection: 'row', padding: 4, borderRadius: 26, backgroundColor: theme.backgroundRaised }}>
        {labels.map((label, i) => <Pressable key={label} accessibilityRole='tab' accessibilityState={{ selected: i === selected }} onPress={() => onSelect(i)}
            style={{ flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: i === selected ? theme.surfaceStrong : 'transparent' }}>
            <Text adjustsFontSizeToFit numberOfLines={1} style={{ fontWeight: '600', color: i === selected ? theme.text : theme.textMuted }}>{label}</Text>
        </Pressable>)}
    </View>
}

export function Metric({ icon: Icon, label, value }: { icon: typeof Search, label: string, value: string | number }) {
    const theme = useAppTheme()
    return <View accessible accessibilityLabel={label + ', ' + value} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
        <Icon size={16} color={theme.textMuted} />
        <Text style={{ color: theme.text, fontSize: 14, fontVariant: ['tabular-nums'], flexShrink: 1 }}>{value}</Text>
    </View>
}

export function IconAction({ icon: Icon, label, onPress, disabled, danger }: {
    icon: typeof Search, label: string, onPress: () => void, disabled?: boolean, danger?: boolean
}) {
    const theme = useAppTheme()
    return <Pressable accessibilityRole='button' accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }}
        disabled={disabled} onPress={onPress} hitSlop={3}
        style={({ pressed }) => ({ opacity: disabled ? 0.35 : pressed ? 0.6 : 1, ...roundIconStyle(theme.surfaceBorder) })}>
        <Icon size={18} color={danger ? theme.danger : theme.text} />
    </Pressable>
}
