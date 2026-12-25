import MaskedView from '@react-native-masked-view/masked-view'
import { LinearGradient } from 'expo-linear-gradient'
import { SymbolView } from 'expo-symbols'
import { Sparkles } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { appText, useAppLanguage } from '../lib/localization'
import { useAppTheme } from '../theme/context'

function ProgressLabel({ label, color }: { label: string, color: string }) {
    return <View style={styles.row}>
        {Platform.OS === 'ios'
            ? <SymbolView name='sparkles' size={12} weight='regular' tintColor={color} />
            : <Sparkles size={12} strokeWidth={2.2} color={color} />}
        <Text style={[styles.label, { color }]}>{label}</Text>
    </View>
}

export function ThinkingIndicator({ label }: { label?: string }) {
    const theme = useAppTheme()
    const language = useAppLanguage()
    const text = label || appText('Thinking', language) + '…'
    const reduced = useReducedMotion()
    const progress = useRef(new Animated.Value(0)).current
    const [width, setWidth] = useState(0)
    const span = Math.max(40, width * 0.42)
    const duration = Math.min(3000, Math.max(1900, Math.round((width + span) * 1000 / 62)))
    useEffect(() => {
        if (reduced || !width) return
        progress.setValue(0)
        const sweep = Animated.loop(Animated.timing(progress, {
            toValue: 1, duration, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
        }))
        sweep.start()
        return () => sweep.stop()
    }, [progress, reduced, width, duration])

    // Desktop AIProgressShimmer measures the label, including the SF Symbol.
    const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [-span, width] })
    return <View accessible accessibilityLabel={text} style={styles.container} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
        <ProgressLabel label={text} color={theme.textSoft} />
        {!reduced && width > 0 && <MaskedView pointerEvents='none' style={StyleSheet.absoluteFill}
            maskElement={<ProgressLabel label={text} color='#fff' />}>
            <Animated.View style={{ width: span, flex: 1, transform: [{ translateX }] }}>
                <LinearGradient style={styles.gradient} colors={[theme.text + '00', theme.text, theme.text + '00']}
                    start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} />
            </Animated.View>
        </MaskedView>}
    </View>
}

const styles = StyleSheet.create({
    container: { alignSelf: 'flex-start', maxWidth: '100%' },
    row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    label: { fontSize: 13, lineHeight: 19, fontWeight: '400', flexShrink: 1 },
    gradient: { flex: 1, opacity: 0.76 },
})
