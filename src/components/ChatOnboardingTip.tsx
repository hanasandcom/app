import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated, { cancelAnimation, Easing, ReduceMotion, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import Svg, { G, Path } from 'react-native-svg'
import { useAppTheme } from '../theme/context'
import { spacing } from '../theme/tokens'

const styles = StyleSheet.create({ glyph: { fontSize: 13, fontWeight: '700', lineHeight: 18 } })
// Two soft edges around the actual glyph contours, leaving the rest of the header clear.
const shadowOffsets = Array.from({ length: 8 }, (_, i) => {
    const angle = Math.PI * i / 4
    return { left: 2.35 * Math.cos(angle), top: 2.75 * Math.sin(angle) }
})
const StrokeGroup = Animated.createAnimatedComponent(G)
const path = 'M2 20 C8 20 14 16 14 12 C14 8 8 8 8 12 C8 18 19 19 19 4 L16.5 6.5 L19 4 L21.5 6.5'
const hold = 3000
const wipe = 490
const erase = 650
const lifetime = 480

// Concentric copies of the exact animated stroke approximate a Gaussian falloff
// on both platforms, with no rectangular filter bounds around the loop.
const halo = [[11, 0.03], [9, 0.075], [7.5, 0.15], [6, 0.28], [5, 0.42], [4, 0.62], [3, 0.72], [2, 0.58], [1, 0.88]]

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

function Letter({ clock, color, silhouette, char, index, count, dust, reduced }: Motion & { silhouette: boolean; char: string; index: number; count: number; dust: boolean; reduced: boolean }) {
    const start = hold + wipe * index / count
    const style = useAnimatedStyle(() => {
        const t = reduced ? 0 : fraction((clock.value - start) / 105)
        return { opacity: 1 - t, transform: [{ translateY: -1.8 * t }, { scale: (silhouette ? 1.22 : 1) * (1 - 0.25 * t) }] }
    })
    return <View>
        <Animated.View style={style}>
            {silhouette && char !== ' ' && shadowOffsets.map(({ left, top }, i) =>
                <Animated.Text key={i} allowFontScaling={false} style={[styles.glyph, { color, position: 'absolute', left, top,
                    textShadowColor: color, textShadowRadius: 4.5, textShadowOffset: { width: 0, height: 0 } }]}>{char}</Animated.Text>)}
            <Animated.Text allowFontScaling={false} style={[styles.glyph, { color }]}>{char}</Animated.Text>
        </Animated.View>
        {dust && char !== ' ' && Array.from({ length: 7 }, (_, i) => <Grain key={i} clock={clock} color={color} seed={index * 7 + i}
            start={start + 12 + i * 7} x={1 + (i * 3 + index) % 6} y={5 + (i * 5 + index) % 9} />)}
    </View>
}

export function ChatOnboardingTip({ label, onPress, history }: { label: string; onPress: () => void; history: boolean }) {
    const theme = useAppTheme()
    const size = 46
    const arrowRight = 19 + (history ? 38 + spacing.xs : 0) - 5 * size / 24
    const arrowTop = -4 * size / 24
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
    const fade = useAnimatedStyle(() => ({ opacity: reduced ? 1 - fraction((clock.value - hold) / 180) : 1 }))
    const letters = Array.from(label)
    const scale = Math.min(1, 81 / (width || 1))
    return <Pressable accessibilityRole='button' accessibilityLabel={label + '. Tap to dismiss'} onPress={onPress}
        style={{ position: 'absolute', zIndex: 1, top: 43, right: 0, width: 186, height: 116 }}>
        <Animated.View pointerEvents='none' accessibilityElementsHidden style={[StyleSheet.absoluteFill, fade]}>
            <View style={{ position: 'absolute', right: arrowRight, top: arrowTop, width: size, height: size }}>
                {/* Expand the viewport, keeping the original stroke coordinates and anchor. */}
                <Svg width={size + 24} height={size + 24} style={{ left: -12, top: -12 }}
                    viewBox={[-288 / size, -288 / size, 24 + 576 / size, 24 + 576 / size].join(' ')}>
                    <StrokeGroup strokeDashoffset={length} animatedProps={stroke} fill='none' strokeLinecap='round' strokeLinejoin='round' strokeDasharray={[length, length]}>
                        {halo.map(([spread, opacity]) => <Path key={spread} d={path} stroke={theme.background}
                            strokeOpacity={opacity} strokeWidth={1 + spread * 48 / size} />)}
                        <Path d={path} stroke={theme.text} strokeWidth={1} />
                    </StrokeGroup>
                </Svg>
                {dust && trace.map(({ x, y, distance }, i) => i % 3 === 0 && <Grain key={i} clock={clock} color={theme.text}
                    seed={i + 200} x={x * size / 24} y={y * size / 24} start={hold + wipe + erase * distance / length} />)}
            </View>
            <View style={{ position: 'absolute', left: history ? 5 : 5 + 38 + spacing.xs + 81 - Math.min(width, 81), top: 21, flexDirection: 'row', transformOrigin: 'left center', transform: [{ scale }] }}
                onLayout={event => setWidth(event.nativeEvent.layout.width)}>
                {/* Paint all shadows first so adjacent characters never obscure one another. */}
                {[true, false].map(silhouette => <View key={String(silhouette)} style={[{ flexDirection: 'row' },
                    silhouette && { position: 'absolute', left: 0, top: 0, shadowColor: theme.background, shadowOpacity: 1,
                        shadowRadius: 4.5, shadowOffset: { width: 0, height: 0 } }]}>
                    {letters.map((char, i) => <Letter silhouette={silhouette} reduced={reduced} key={i} char={char} index={i}
                        count={letters.length} color={silhouette ? theme.background : theme.text} clock={clock} dust={!silhouette && dust} />)}
                </View>)}
            </View>
        </Animated.View>
    </Pressable>
}
