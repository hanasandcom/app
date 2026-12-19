import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Easing, Text, View } from 'react-native'
import { useAppTheme } from '../../theme/context'
import { VmResourcePills } from './ResourcePills'

function ScrollingName({ name }: { name: string }) {
    const theme = useAppTheme()
    const offset = useRef(new Animated.Value(0)).current
    const [width, setWidth] = useState(0)
    const [natural, setNatural] = useState(0)
    const [reduced, setReduced] = useState(true)
    const distance = Math.ceil(natural - width)
    useEffect(() => {
        if (!width || distance <= 0) return
        let current = true
        const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { current = false; setReduced(value) })
        void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (current) setReduced(value) })
        return () => { current = false; subscription.remove() }
    }, [width, distance])
    useEffect(() => {
        offset.setValue(0)
        if (reduced || !width || distance <= 0) return
        const duration = Math.max(1200, Math.round(distance * 1000 / 26))
        const slide = (toValue: number, ms: number) => Animated.timing(offset, {
            toValue, duration: ms, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
        })
        const cycle = Animated.loop(Animated.sequence([
            Animated.delay(1500), slide(-distance, duration), Animated.delay(450), slide(0, duration / 5),
        ]))
        cycle.start()
        return () => cycle.stop()
    }, [distance, name, offset, reduced, width])
    const style = { color: theme.text, fontWeight: '600' as const, lineHeight: 21 }
    return <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', flexShrink: 1, overflow: 'hidden' }}>
        <Animated.Text numberOfLines={1} onLayout={e => setNatural(e.nativeEvent.layout.width)}
            style={[style, { flexShrink: 0, transform: [{ translateX: offset }], opacity: reduced ? 0 : 1 }]}
            accessible={!reduced}>{name}</Animated.Text>
        {reduced && <Text numberOfLines={1} accessibilityLabel={name} style={[style, { position: 'absolute', left: 0, right: 0 }]}>{name}</Text>}
    </View>
}

export function VmHeading({ name, status, color, cpu, memory }: {
    name: string; status?: string | null; color: string; cpu?: string | null; memory?: string | null
}) {
    const [available, setAvailable] = useState(0)
    const [pills, setPills] = useState(0)
    const stacked = available > 0 && available - pills < 82
    return <View onLayout={e => setAvailable(e.nativeEvent.layout.width)}
        style={{ flexDirection: stacked ? 'column' : 'row', alignItems: stacked ? 'flex-start' : 'center', gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, maxWidth: '100%', gap: 7 }}>
            <View accessibilityLabel={status || 'Status unavailable'} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
            <ScrollingName key={name} name={name} />
        </View>
        <View onLayout={e => setPills(e.nativeEvent.layout.width)} style={{ maxWidth: '100%' }}>
            <VmResourcePills cpu={cpu} memory={memory} />
        </View>
    </View>
}
