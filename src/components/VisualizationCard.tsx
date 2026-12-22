import { VisualMedia } from './VisualMedia'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import Svg, { Circle, Line, Polyline } from 'react-native-svg'
import type { ChartSection, Visualization } from '../lib/visualization'
import type { ThemePalette } from '../theme/tokens'

type Props = { section: ChartSection; theme: ThemePalette }

function Section({ section, theme }: Props) {
    const [selected, select] = useState(0)
    const [width, resize] = useState(260)
    const { type, items, title, unit } = section
    const color = (index: number) => {
        const tone = items[index].tone
        return tone === 'negative' ? theme.danger : tone === 'positive' ? theme.success : tone === 'warning' ? theme.warning : theme.text
    }
    const value = (index: number) => {
        const number = items[index].value
        return number === undefined ? '' : [number.toLocaleString(undefined, { maximumSignificantDigits: 13 }), unit].filter(Boolean).join(' ')
    }
    const values = items.map(item => item.value ?? 0)
    const low = Math.min(...values, ...(type === 'bars' ? [0] : []))
    const high = Math.max(...values, ...(type === 'bars' ? [0] : []))
    const fraction = (n: number) => high === low ? 0.5 : (n - low) / (high - low)
    const active = Math.min(selected, items.length - 1)
    const x = (i: number) => items.length === 1 ? width / 2 : 7 + i * (width - 14) / (items.length - 1)
    const y = (i: number) => 84 - fraction(values[i]) * 76
    const metric = type === 'metrics'
    return <View onLayout={e => resize(e.nativeEvent.layout.width)} style={{ gap: 6, borderTopWidth: 1, borderColor: theme.surfaceBorder, paddingTop: 10 }}>
        {!!title && <Text style={{ color: theme.textMuted, fontSize: 13, fontWeight: '600' }}>{title}</Text>}
        {type === 'line' ? <>
            <Pressable accessibilityRole='adjustable' accessibilityLabel={title || 'Trend'}
                accessibilityValue={{ text: items[active].label + ' ' + value(active) }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={e => select(Math.max(0, Math.min(items.length - 1, active + (e.nativeEvent.actionName === 'increment' ? 1 : -1))))}
                onLayout={e => resize(e.nativeEvent.layout.width)}
                onPress={e => select(Math.max(0, Math.min(items.length - 1, Math.round((e.nativeEvent.locationX - 7) / Math.max(1, width - 14) * (items.length - 1)))))}>
                <Svg pointerEvents='none' width='100%' height={92}>
                    {[8, 46, 84].map(h => <Line key={h} x2={width} y1={h} y2={h} stroke={theme.surfaceBorder} />)}
                    <Polyline fill='none' stroke={theme.accent} strokeWidth={2.5} strokeLinejoin='round' points={items.map((_, i) => x(i) + ',' + y(i)).join(' ')} />
                    {items.map((_, i) => <Circle key={i} cx={x(i)} cy={y(i)} r={active === i ? 5 : 3} fill={color(i)} />)}
                </Svg>
            </Pressable>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                {[...new Set([0, active, items.length - 1])].map(i => <Pressable key={i} onPress={() => select(i)} style={{ flexShrink: 1, paddingVertical: 7 }}>
                    <Text style={{ color: i === active ? theme.text : theme.textMuted }}>{items[i].label} {value(i)}</Text>
                </Pressable>)}
            </View>
            {!!items[active].detail && <Text style={{ color: theme.textMuted }}>{items[active].detail}</Text>}
        </> : <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
            {items.map((item, i) => <Pressable key={i} accessibilityRole='button' accessibilityState={{ selected: active === i }}
                onPress={() => select(i)} style={{ width: metric && width >= 300 && items.length > 1 ? '49%' : '100%', padding: 8, gap: 5,
                    borderRadius: 9, backgroundColor: active === i ? theme.accentSoft : 'transparent' }}>
                <View style={{ flexDirection: metric ? 'column' : 'row', alignItems: metric ? 'flex-start' : 'center', gap: 6 }}>
                    {type === 'steps' && <Text style={{ color: color(i), fontWeight: '700' }}>{i + 1}.</Text>}
                    <Text style={{ flexShrink: 1, flexGrow: 1, color: metric ? theme.textMuted : theme.text }}>{item.label}</Text>
                    {item.value !== undefined && <Text style={{ color: color(i), maxWidth: metric ? '100%' : '55%', fontVariant: ['tabular-nums'], fontWeight: '700', fontSize: metric ? 24 : 14 }}>{value(i)}</Text>}
                </View>
                {type === 'bars' && <View style={{ height: 7, borderRadius: 4, backgroundColor: theme.surfaceBorder }}>
                    <View style={{ position: 'absolute', height: 7, borderRadius: 4, left: `${Math.min(fraction(0), fraction(values[i])) * 100}%`,
                        width: `${Math.abs(fraction(values[i]) - fraction(0)) * 100}%`, backgroundColor: item.tone && item.tone !== 'neutral' ? color(i) : theme.accent }} />
                </View>}
                {!!item.detail && (active === i || type === 'table' || type === 'steps') && <Text selectable style={{ color: theme.textMuted, fontSize: 13 }}>{item.detail}</Text>}
            </Pressable>)}
        </View>}
    </View>
}

export function VisualizationCard({ artifact, theme }: { artifact: Visualization; theme: ThemePalette }) {
    return <View style={{ marginTop: 8, padding: 14, gap: 12, borderWidth: 1, borderRadius: 18, backgroundColor: theme.surface, borderColor: theme.surfaceBorder }}>
        <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>{artifact.title}</Text>
        {!!artifact.data.subtitle && <Text style={{ color: theme.textMuted }}>{artifact.data.subtitle}</Text>}
        {artifact.data.sections.map((section, i) => section.type === 'drawing' || section.type === 'scene3d' ? <VisualMedia key={i} section={section} color={theme.text} /> : <Section key={i} section={section} theme={theme} />)}
    </View>
}
