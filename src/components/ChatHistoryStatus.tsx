import { useEffect, useRef } from 'react'
import { Animated, Pressable, StyleSheet, View } from 'react-native'
import { CloudOff, RefreshCw } from 'lucide-react-native'
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg'
import { useAppTheme } from '../theme/context'
import { Text } from './LocalizedText'

function LoadingDots() {
    const pulse = useRef(new Animated.Value(0)).current
    const theme = useAppTheme()
    useEffect(() => {
        const animation = Animated.loop(Animated.timing(pulse, {
            toValue: 1, duration: 1450, useNativeDriver: true, isInteraction: false,
        }))
        animation.start()
        return () => animation.stop()
    }, [pulse])
    return <View style={{ flexDirection: 'row', gap: 5 }}>
        {[0, 0.16, 0.32].map(start => {
            const inputRange = [start, start + 0.2, start + 0.4]
            return <Animated.View key={start} style={{
                width: 7, height: 7, borderRadius: 4, backgroundColor: theme.text,
                opacity: pulse.interpolate({ inputRange, outputRange: [0.35, 1, 0.35], extrapolate: 'clamp' }),
                transform: [{ translateY: pulse.interpolate({ inputRange, outputRange: [0, -5, 0], extrapolate: 'clamp' }) }],
            }} />
        })}
    </View>
}

export function ChatHistoryStatus({ compact, error, retry, disabled }: {
    compact: boolean; error: string; retry: () => void; disabled: boolean
}) {
    const theme = useAppTheme()
    const tint = error ? theme.warning : theme.success
    return <View pointerEvents='box-none' style={compact
        ? { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }
        : [StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', gap: 12 }]}>
        {compact ? (error ? <CloudOff color={tint} size={18} /> : <LoadingDots />)
            : <View accessible={false} style={{ alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={144} height={120} viewBox='0 0 144 120'>
                    <Defs><RadialGradient id='chatGlow' cx='50%' cy='50%' r='50%'>
                        <Stop offset='0%' stopColor={tint} stopOpacity={0.3} />
                        <Stop offset='100%' stopColor={tint} stopOpacity={0} />
                    </RadialGradient></Defs>
                    <Circle cx={72} cy={60} r={60} fill='url(#chatGlow)' />
                    <Path d='M53 32 H91 Q106 32 106 47 V73 Q106 88 91 88 H68 L51 99 V88 Q38 87 38 73 V47 Q38 32 53 32Z'
                        fill={theme.surface} stroke={tint} strokeWidth={1.6} strokeLinejoin='round' />
                    <Path d='M112 18 L114 25 L121 27 L114 29 L112 36 L110 29 L103 27 L110 25Z M27 67 L29 72 L34 74 L29 76 L27 81 L25 76 L20 74 L25 72Z' fill={tint} />
                </Svg>
                <View style={{ position: 'absolute' }}>{error ? <CloudOff size={26} color={tint} /> : <LoadingDots />}</View>
            </View>}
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
