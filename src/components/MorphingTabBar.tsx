import { menuHoldMs, MenuShortcuts, type ShortcutProps } from './MenuShortcuts'
import { BlurView } from 'expo-blur'
import { Menu } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { Platform, Pressable, StyleSheet, useWindowDimensions } from 'react-native'
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated'
import { useAppTheme } from '../theme/context'

const height = Platform.OS === 'ios' ? 66 : 62
const bottom = Platform.OS === 'ios' ? 24 : 20
const compactBottom = Platform.OS === 'ios' ? 20 : 18
const diameter = 54

export function MorphingTabBar({ collapsed, onExpand, ...props }: ShortcutProps) {
    const theme = useAppTheme()
    const { width } = useWindowDimensions()
    const [stack, showStack] = useState(false)
    function openGroups() {
        onExpand()
        showStack(true)
    }
    const iconHold = Gesture.LongPress().enabled(collapsed).minDuration(menuHoldMs).maxDistance(12)
        .blocksExternalGesture(props.chatGesture).runOnJS(true).onStart(openGroups)
    const progress = useSharedValue(collapsed ? 1 : 0)
    useEffect(() => {
        if (collapsed) showStack(false)
        progress.value = withSpring(collapsed ? 1 : 0, { stiffness: 310, damping: 30, mass: 0.85, overshootClamping: true })
    }, [collapsed, progress])

    const shell = useAnimatedStyle(() => {
        const t = progress.value
        return {
            left: width * 0.05 * (1 - t) + 14 * t,
            bottom: bottom + (compactBottom - bottom) * t,
            width: width * 0.9 * (1 - t) + diameter * t,
            height: height + (diameter - height) * t,
            borderRadius: 30 + (diameter / 2 - 30) * t,
        }
    })
    const tabs = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0, 0.55, 1], [1, 0, 0]),
        transform: [{ scale: 1 - progress.value * 0.28 }],
    }))
    const icon = useAnimatedStyle(() => ({
        opacity: interpolate(progress.value, [0, 0.45, 1], [0, 0, 1]),
        transform: [{ scale: 0.7 + progress.value * 0.3 }],
    }))

    return (
        <Animated.View style={[styles.shell, { borderColor: theme.surfaceBorder }, shell]}>
            <BlurView pointerEvents='none' intensity={72} tint={theme.isLight ? 'light' : 'dark'} style={[StyleSheet.absoluteFill, {
                backgroundColor: theme.isLight ? 'rgba(246,246,242,0.82)' : 'rgba(18,18,17,0.86)',
            }]} />
            <Animated.View pointerEvents={collapsed ? 'none' : 'auto'} accessibilityElementsHidden={collapsed}
                importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
                style={[styles.tabs, { width: width * 0.9 }, tabs]}>
                <MenuShortcuts {...props} stack={stack} showStack={showStack} />
            </Animated.View>
            <Animated.View pointerEvents={collapsed ? 'auto' : 'none'} accessibilityElementsHidden={!collapsed}
                importantForAccessibility={collapsed ? 'auto' : 'no-hide-descendants'} style={[styles.icon, icon]}>
                <GestureDetector gesture={iconHold}>
                    <Pressable accessibilityRole='button' accessibilityLabel='Show navigation' onPress={onExpand} style={styles.expand}
                        accessibilityHint='Hold to show all groups' accessibilityActions={[{ name: 'groups', label: 'Show all groups' }]}
                        onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'groups') openGroups() }}>
                        <Menu color={theme.text} size={21} strokeWidth={2.1} />
                    </Pressable>
                </GestureDetector>
            </Animated.View>
        </Animated.View>
    )
}

const styles = StyleSheet.create({
    shell: { position: 'absolute', overflow: 'hidden', borderWidth: 1, justifyContent: 'center' },
    tabs: { position: 'absolute', left: -1, height, transformOrigin: 'left center' },
    icon: { position: 'absolute', left: 0, width: diameter - 2, height: diameter - 2 },
    expand: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
