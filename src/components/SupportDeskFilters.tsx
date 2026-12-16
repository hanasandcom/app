import { Pressable, View, type TextInputProps } from 'react-native'
import { Text } from './LocalizedText'
import { Star } from 'lucide-react-native'
import { VoiceTextInput } from './VoiceTextInput'
import { emptyDeskFilters, type DeskFilters } from '../lib/support-desk'
import { GlassCard, PillButton, SectionTitle } from './ui'
import { useAppTheme } from '../theme/context'

export function SupportDeskInput({ label, ...props }: TextInputProps & { label: string }) {
    const theme = useAppTheme()
    return <View style={{ gap: 6 }}>
        {!!label && <Text style={{ color: theme.textMuted, fontSize: 13 }}>{label}</Text>}
        <VoiceTextInput {...props} accessibilityLabel={label} autoCapitalize='none' autoCorrect={false}
            spellCheck={false} autoComplete='off' placeholderTextColor={theme.textSoft}
            style={{ color: theme.text, borderWidth: 1, borderColor: theme.surfaceBorderSoft,
                borderRadius: 12, padding: 12, minHeight: props.multiline ? 88 : 44 }} />
    </View>
}
export function SupportDeskFilters({ filters, disabled, onChange, onApply }: {
    filters: DeskFilters; disabled: boolean; onChange: (filters: DeskFilters) => void; onApply: () => void
}) {
    const theme = useAppTheme()
    const choices = (field: 'status' | 'stars' | 'feedback', values: Array<[string, string]>) =>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {values.map(([value, label]) => <PillButton small key={value} label={label} disabled={disabled}
                tone={filters[field] === value ? 'accent' : 'default'}
                onPress={() => onChange({ ...filters, [field]: value })} />)}
        </View>
    return <GlassCard style={{ gap: 12 }}>
        <SectionTitle title='Find conversations' />
        <SupportDeskInput label='' placeholder='Search conversations' value={filters.search} maxLength={160}
            editable={!disabled} onChangeText={search => onChange({ ...filters, search })} />
        <View accessibilityRole='radiogroup' accessibilityLabel='Conversation status'
            style={{ flexDirection: 'row', padding: 3, gap: 3, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundAlt }}>
            {(['open', 'resolved'] as const).map(value => <Pressable key={value} accessibilityRole='radio'
                accessibilityState={{ checked: filters.status === value, disabled }} disabled={disabled}
                onPress={() => onChange({ ...filters, status: value })}
                style={{ flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13,
                    backgroundColor: filters.status === value ? theme.surface : 'transparent' }}>
                <Text style={{ color: filters.status === value ? theme.text : theme.textMuted, fontWeight: '600', fontSize: 14 }}>
                    {value === 'open' ? 'Open' : 'Resolved'}
                </Text>
            </Pressable>)}
        </View>
        <View style={{ gap: 7 }}>
            <Text style={{ color: theme.textMuted, fontSize: 13 }}>Customer rating</Text>
            <View accessibilityRole='radiogroup' accessibilityLabel='Minimum customer rating' style={{ flexDirection: 'row', gap: 12 }}>
                {[1, 2, 3, 4, 5].map(value => {
                    const selected = filters.stars === 'all' ? 0 : Number(filters.stars)
                    const filled = value <= selected
                    return <Pressable key={value} accessibilityRole='radio' accessibilityLabel={`${value} stars`}
                        accessibilityState={{ checked: value === selected, disabled }} disabled={disabled}
                        onPress={() => onChange({ ...filters, stars: value === selected ? 'all' : String(value) })}
                        hitSlop={6}>
                        <Star size={25} color={filled ? theme.accent : theme.textMuted} fill={filled ? theme.accent : 'transparent'} strokeWidth={1.8} />
                    </Pressable>
                })}
            </View>
        </View>
        {choices('feedback', [['all', 'All feedback'], ['comment', 'With comment'], ['none', 'No comment']])}
        <SupportDeskInput label='Created from (YYYY-MM-DD)' value={filters.from} maxLength={10}
            editable={!disabled} onChangeText={from => onChange({ ...filters, from })} />
        <SupportDeskInput label='Created through (YYYY-MM-DD)' value={filters.to} maxLength={10}
            editable={!disabled} onChangeText={to => onChange({ ...filters, to })} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <PillButton label='Apply' disabled={disabled} onPress={onApply} />
            <PillButton label='Clear' disabled={disabled} onPress={() => onChange({ ...emptyDeskFilters })} />
        </View>
    </GlassCard>
}
