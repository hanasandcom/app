import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { BlurView } from 'expo-blur'
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Svg, { Defs, Path, RadialGradient, Rect, Stop } from 'react-native-svg'
import { useAppTheme } from '../theme/context'
import { spacing } from '../theme/tokens'

const Stroke = Animated.createAnimatedComponent(Path)
const path = 'M2 20 C8 20 14 16 14 12 C14 8 8 8 8 12 C8 18 19 19 19 4 L16.5 6.5 L19 4 L21.5 6.5'
const hold = 3000
const wipe = 490
const erase = 650
const lifetime = 480

function fraction(value: number) {
    'worklet'
    return Math.min(1, Math.max(0, value))
}

// Sample the same three cubic curves by distance so the dust tracks the dash,
// including at the crossing, where a horizontal wipe would cut both strokes.
function traceArrow() {
    const points = [{ x: 2, y: 20, distance: 0 }]
    function line(x: number, y: number) {
        const prev = points[points.length - 1]
        points.push({ x, y, distance: prev.distance + Math.hypot(x - prev.x, y - prev.y) })
    }
    for (const [a, b, c, d, e, f] of [[8, 20, 14, 16, 14, 12], [14, 8, 8, 8, 8, 12], [8, 18, 19, 19, 19, 4]]) {
        const start = points[points.length - 1]
        for (let i = 1; i <= 40; i++) {
            const t = i / 40
            const u = 1 - t
            line(u ** 3 * start.x + 3 * u * u * t * a + 3 * u * t * t * c + t ** 3 * e,
                u ** 3 * start.y + 3 * u * u * t * b + 3 * u * t * t * d + t ** 3 * f)
        }
    }
    for (const [x, y] of [[16.5, 6.5], [19, 4], [21.5, 6.5]]) {
        const start = points[points.length - 1]
        for (let i = 1; i <= 8; i++) line(start.x + (x - start.x) * i / 8, start.y + (y - start.y) * i / 8)
    }
    return points
}
const trace = traceArrow()
const length = trace[trace.length - 1].distance
type Motion = { clock: SharedValue<number>; color: string }

function Grain({ clock, color, start, seed, x, y }: Motion & { start: number; seed: number; x: number; y: number }) {
    // Fixed variation keeps each grain on its trajectory across chat updates.
    const drift = 4 + 10 * Math.sin(seed * 74.9)
    const lift = 6 + 14 * Math.cos(seed * 12.1)
    const diameter = 1.5 + 0.65 * Math.sin(seed * 4.1)
    const speed = lifetime * (0.74 + 0.25 * Math.sin(seed * 1.43))
    const style = useAnimatedStyle(() => {
        const t = fraction((clock.value - start) / speed)
        const travel = t * (2 - t)
        return {
            opacity: Math.min(t * 12, (1 - t) ** 1.6),
            transform: [{ translateX: drift * travel }, { translateY: -lift * travel + t * t * 4 }, { scale: 1 - t * 0.96 }],
        }
    })
    return <Animated.View style={[{ position: 'absolute', left: x - diameter / 2, top: y - diameter / 2, backgroundColor: color,
        width: diameter, height: diameter, borderRadius: diameter, shadowColor: color, shadowOpacity: 0.55, shadowRadius: 1.1, shadowOffset: { width: 0, height: 0 } }, style]} />
}

function Letter({ clock, color, shadow, char, index, count, dust, reduced }: Motion & { shadow: string; char: string; index: number; count: number; dust: boolean; reduced: boolean }) {
    const start = hold + wipe * index / count
    const style = useAnimatedStyle(() => {
        const t = reduced ? 0 : fraction((clock.value - start) / 105)
        return { opacity: 1 - t, transform: [{ translateY: -1.8 * t }, { scale: 1 - 0.25 * t }] }
    })
    return <View>
        <Animated.Text allowFontScaling={false} style={[{ color, fontSize: 13, fontWeight: '700', lineHeight: 18, textShadowColor: shadow, textShadowRadius: 3 }, style]}>{char}</Animated.Text>
        {dust && char !== ' ' && Array.from({ length: 7 }, (_, i) => <Grain key={i} clock={clock} color={color} seed={index * 7 + i}
            start={start + 12 + i * 7} x={1 + (i * 3 + index) % 6} y={5 + (i * 5 + index) % 9} />)}
    </View>
}

export function ChatOnboardingTip({ label, onPress, history }: { label: string; onPress: () => void; history: boolean }) {
    const theme = useAppTheme()
    const size = history ? 46 : 72
    const arrowRight = 19 + (history ? 38 + spacing.xs : 0) - 5 * size / 24
    const arrowTop = 38 + 2 - 43 - 4 * size / 24 + (history ? 3 : 0)
    const clock = useSharedValue(0)
    const reduced = useReducedMotion()
    const [dust, setDust] = useState(false)
    const [width, setWidth] = useState(0)
    const done = useRef(onPress)
    done.current = onPress
    useEffect(() => {
        const end = hold + (reduced ? 180 : wipe + erase + lifetime)
        const dismiss = () => done.current()
        const timer = reduced ? undefined : setTimeout(() => setDust(true), hold - 500)
        clock.value = 0
        clock.value = withTiming(end, { duration: end, easing: Easing.linear, reduceMotion: ReduceMotion.Never }, finished => {
            if (finished) scheduleOnRN(dismiss)
        })
        return () => { clearTimeout(timer); cancelAnimation(clock) }
    }, [clock, reduced])
    const stroke = useAnimatedProps(() => {
        const draw = fraction(clock.value / 1500)
        const remove = fraction((clock.value - hold - wipe) / erase)
        return { strokeDashoffset: reduced ? 0 : length * ((1 - draw) ** 3 - remove), opacity: remove >= 1 && !reduced ? 0 : 1 }
    })
    const backdrop = useAnimatedStyle(() => ({ opacity: reduced ? 1 : 1 - fraction((clock.value - hold) / (wipe + 100)) }))
    const fade = useAnimatedStyle(() => ({ opacity: reduced ? 1 - fraction((clock.value - hold) / 180) : 1 }))
    const letters = Array.from(label)
    const scale = Math.min(1, (history ? 81 : 112) / (width || 1))
    return <Pressable accessibilityRole='button' accessibilityLabel={label + '. Tap to dismiss'} onPress={onPress}
        style={{ position: 'absolute', zIndex: 50, top: 43, right: 0, width: 186, height: 116 }}>
        <Animated.View pointerEvents='none' accessibilityElementsHidden style={[StyleSheet.absoluteFill, fade]}>
            <View style={{ position: 'absolute', right: arrowRight, top: arrowTop, zIndex: 1, width: size, height: size }}>
                <Svg width={size} height={size} viewBox='0 0 24 24'>
                    <Stroke d={path} fill='none' stroke={theme.text} strokeWidth={history ? 1 : 0.7} strokeLinecap='round' strokeLinejoin='round'
                        strokeDasharray={[length, length]} animatedProps={stroke} />
                </Svg>
                {dust && trace.map(({ x, y, distance }, i) => i % 3 === 0 && <Grain key={i} clock={clock} color={theme.text}
                    seed={i + 200} x={x * size / 24} y={y * size / 24} start={hold + wipe + erase * distance / length} />)}
            </View>
            <View style={{ position: 'absolute', left: history ? 5 : 10, top: history ? 21 : 18, flexDirection: 'row', transformOrigin: 'left center', transform: [{ scale }] }}
                onLayout={event => setWidth(event.nativeEvent.layout.width)}>
                <Animated.View style={[{ position: 'absolute', left: -16, right: -16, top: -11, bottom: -11 }, backdrop]}>
                    <BlurView intensity={32} tint={theme.isLight ? 'light' : 'dark'} style={{ position: 'absolute', inset: 11, opacity: 0.34, borderRadius: 9, overflow: 'hidden' }} />
                    <Svg width='100%' height='100%'>
                        <Defs><RadialGradient id='shade' cx='50%' cy='50%' rx='50%' ry='50%'>
                            <Stop offset='0' stopColor={theme.background} stopOpacity={0.98} />
                            <Stop offset='0.7' stopColor={theme.background} stopOpacity={0.91} />
                            <Stop offset='0.86' stopColor={theme.background} stopOpacity={0.48} />
                            <Stop offset='1' stopColor={theme.background} stopOpacity={0} />
                        </RadialGradient></Defs>
                        <Rect width='100%' height='100%' fill='url(#shade)' />
                    </Svg>
                </Animated.View>
                {letters.map((char, i) => <Letter shadow={theme.background} reduced={reduced} key={i} char={char} index={i} count={letters.length} color={theme.text} clock={clock} dust={dust} />)}
            </View>
        </Animated.View>
    </Pressable>
}
