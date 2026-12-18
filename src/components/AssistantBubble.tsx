import { useEffect, useRef } from 'react'
import { Animated, PanResponder, Pressable, useWindowDimensions } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Sparkles } from 'lucide-react-native'

const size = 50
export function AssistantBubble({ visible, onOpen, color, background, label }: {
    visible: boolean; onOpen: () => void; color: string; background: string; label: string
}) {
    const { width, height } = useWindowDimensions()
    const insets = useSafeAreaInsets()
    const right = width - size - insets.right - 12
    const top = insets.top + 8
    const position = useRef(new Animated.ValueXY({ x: right, y: top })).current
    const last = useRef({ x: right, y: top })
    const progress = useRef(new Animated.Value(0)).current
    const clamp = (x: number, y: number) => ({
        x: Math.max(insets.left + 8, Math.min(right, x)),
        y: Math.max(top, Math.min(height - insets.bottom - size - 8, y)),
    })
    useEffect(() => {
        last.current = clamp(last.current.x, last.current.y)
        position.setValue(last.current)
    }, [width, height, top, right, insets.bottom, insets.left])
    useEffect(() => {
        progress.setValue(0)
        if (visible) Animated.spring(progress, { toValue: 1, damping: 18, stiffness: 190, useNativeDriver: true }).start()
    }, [visible, progress])
    if (!visible) return null
    const drag = PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_, g) => Math.hypot(g.dx, g.dy) > 5,
        onPanResponderMove: (_, g) => position.setValue(clamp(last.current.x + g.dx, last.current.y + g.dy)),
        onPanResponderRelease: (_, g) => { last.current = clamp(last.current.x + g.dx, last.current.y + g.dy); position.setValue(last.current) },
        onPanResponderTerminate: () => position.setValue(last.current),
    })
    return <Animated.View {...drag.panHandlers} style={{ position: 'absolute', ...position.getLayout(), opacity: progress,
        transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [width / 2 - last.current.x - size / 2, 0] }) },
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [height / 2 - last.current.y - size / 2, 0] }) },
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [1.8, 1] }) }] }}>
        <Pressable accessibilityRole='button' accessibilityLabel={label} onPress={onOpen} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: background, alignItems: 'center', justifyContent: 'center', elevation: 8, shadowOpacity: 0.24, shadowRadius: 8 }}>
            <Sparkles color={color} size={22} />
        </Pressable>
    </Animated.View>
}
