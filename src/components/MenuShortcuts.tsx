import { BlurView } from 'expo-blur'
import { SwipeContext } from './PageSwipe'
import { menuLabels } from '../lib/menu-labels'
import { useContext, useEffect, useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { FadeInLeft, FadeInRight, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
    Activity, AlarmClock, Archive, Bell, BookOpen, Bot, Boxes, Briefcase, Building2, ChartLine, CircleAlert,
    ClipboardList, Code, CreditCard, Database, FileText, Gauge, Globe, HardDrive, History, Images, KeyRound,
    Layers, ListFilter, Lock, Mail, Map, Menu, Monitor, Network, Newspaper, Notebook, Pen, Radar, Radio,
    ScanLine, Server, Shield, SlidersHorizontal, SquareTerminal, Users, Workflow, Zap,
} from 'lucide-react-native'
import { Text } from './LocalizedText'
import { matchesRoute, nextGroup, type MenuGroup } from '../lib/menu-groups'
import type { SiteNavigationItem } from '../data/site-navigation'
import { useAppTheme } from '../theme/context'
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'

const icons: Record<string, typeof Menu> = {
    '/timeline': History, '/deployments': Layers, '/infrastructure': Network,
    '/ti': Newspaper, '/images': Images, '/mail': Mail, '/vms': Server, '/cases': Briefcase, '/findings': Radar,
    '/watchlists': Bell, '/logs': ChartLine, '/logs/realtime': Radio, '/logs/errors': CircleAlert,
    '/system': Monitor, '/system/containers': Boxes, '/ti/activity': Activity, '/findings/actors': Users,
    '/traffic': Network, '/traffic/recent': History, '/traffic/map': Map, '/traffic/blocklist': Lock,
    '/rules/match': ListFilter, '/rules/analysis': Workflow, '/rules/detection': Radar, '/rules/tuning': SlidersHorizontal,
    '/sandbox': Globe, '/scanner': Shield, '/pwned': KeyRound, '/ti/sources': Layers, '/ti/runs': History,
    '/ti/timeliness': Activity, '/findings/actions': History, '/findings/delivery': Workflow, '/organizations/events': Bell,
    '/automation/health': Activity, '/automation/cron': AlarmClock, '/status': Radio, '/system/ai': Bot, '/system/rates': Gauge,
    '/load-testing': Zap, '/db': Database, '/db/backups': Archive, '/system/updates': HardDrive, '/scan': ScanLine,
    '/projects': Code, '/studio': Layers, '/test': Gauge, '/notes': Notebook, '/content/articles': FileText, '/content/thoughts': Pen,
    '/organizations': Building2,
    '/organizations/team': Users, '/organizations/api-keys': KeyRound, '/management/service-accounts': SquareTerminal,
    '/management/organizations': Building2, '/management/users': Users, '/organizations/privacy': Lock,
    '/subscription': CreditCard, '/thesis': BookOpen,
}
export const menuHoldMs = 200

export type ShortcutProps = Pick<BottomTabBarProps, 'state' | 'navigation'> & {
    groups: MenuGroup[], onOpen: (item: SiteNavigationItem) => void, chatGesture: ReturnType<typeof Gesture.LongPress>,
    onChatHold: () => void, collapsed: boolean, onExpand: () => void,
}

export function MenuShortcuts({ state, navigation, groups, onOpen, chatGesture, onChatHold, stack, showStack }: Omit<ShortcutProps, 'collapsed' | 'onExpand'> & {
    stack: boolean, showStack: (visible: boolean) => void,
}) {
    const theme = useAppTheme()
    const barWidth = useRef(0)
    const active = state.routes[state.index]
    const selected = groups.findIndex(group => group.pages.some(page => matchesRoute(page, active.name, active.params)))
    const [index, setIndex] = useState(Math.max(0, selected))
    const [forward, setForward] = useState(true)
    const current = index < groups.length ? index : 0
    const pageSlots = groups[current].pages.length
    useEffect(() => {
        if (selected >= 0) setIndex(selected)
    }, [active.key, active.params, selected])

    function switchGroup(delta: number) {
        setForward(delta < 0)
        setIndex(nextGroup(current, groups.length, delta))
    }
    function openStack() {
        showStack(true)
    }
    function fixed(name: 'Home' | 'Explore') {
        const target = state.routes.find(route => route.name === name)!
        const event = navigation.emit({ type: 'tabPress', target: target.key, canPreventDefault: true })
        if (!event.defaultPrevented && active.key !== target.key) navigation.navigate(name)
    }
    const swipe = useContext(SwipeContext)
    useEffect(() => {
        if (!swipe || stack) return
        swipe.move = delta => {
            const pages = groups[current].pages
            const from = active.name === 'Home' ? pages.length : active.name === 'Explore' ? pages.length + 1
                : pages.findIndex(page => matchesRoute(page, active.name, active.params))
            if (from < 0) return
            const next = from + delta
            if (pages[next]) onOpen(pages[next].item)
            else if (next === pages.length) fixed('Home')
            else if (next === pages.length + 1) fixed('Explore')
        }
        return () => { delete swipe.move }
    })
    const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    useEffect(() => () => clearTimeout(idleTimer.current), [])
    const lensCenter = useSharedValue(0)
    const lensWidth = useSharedValue(43)
    const lensVisibility = useSharedValue(0)
    const lens = useAnimatedStyle(() => ({
        opacity: lensVisibility.value,
        width: lensWidth.value,
        left: lensCenter.value - lensWidth.value / 2,
        borderRadius: 23,
    }))
    const selectedHighlight = useAnimatedStyle(() => ({ opacity: lensVisibility.value > 0.01 ? 0 : 1 }))
    function positionLens(x: number, moving: boolean) {
        const width = moving ? 60 : 46
        lensWidth.value = withTiming(width, { duration: moving ? 220 : 300 })
        lensCenter.value = withTiming(Math.max(30, Math.min(barWidth.current - 30, x)), { duration: 70 })
    }
    const pan = Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-16, 16]).runOnJS(true)
        .onBegin(event => {
            positionLens(event.x, false)
            lensVisibility.value = withSpring(1, { overshootClamping: true })
        })
        .onUpdate(event => {
            clearTimeout(idleTimer.current)
            positionLens(event.x, Math.abs(event.velocityX) > 120)
            idleTimer.current = setTimeout(() => positionLens(event.x, false), 240)
        })
        .onFinalize(() => {
            clearTimeout(idleTimer.current)
            lensVisibility.value = withSpring(0, { overshootClamping: true })
        })
        .onEnd(event => { if (Math.abs(event.translationX) > 30 || Math.abs(event.velocityX) > 350) switchGroup(event.translationX) })
    const hold = Gesture.LongPress().minDuration(menuHoldMs).maxDistance(12).blocksExternalGesture(chatGesture).runOnJS(true)
        .onStart(event => {
            if (event.x >= barWidth.current * pageSlots / (pageSlots + 2) && event.x < barWidth.current * (pageSlots + 1) / (pageSlots + 2)) {
                if (active.name === 'Home') navigation.emit({ type: 'tabLongPress', target: active.key })
                else onChatHold()
            } else openStack()
        })

    function button(label: string, Icon: typeof Menu, focused: boolean, press: () => void, path?: string) {
        const color = focused ? theme.text : theme.textSoft
        return <Pressable key={path ?? label} accessibilityRole='tab' accessibilityLabel={label} accessibilityState={{ selected: focused }}
            accessibilityActions={stack ? [] : [{ name: 'groups', label: 'Show all groups' }, { name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === 'groups') openStack()
                else switchGroup(nativeEvent.actionName === 'increment' ? -1 : 1)
            }}
            style={styles.button} onPress={press}>
            {focused && <Animated.View pointerEvents='none' style={[styles.selected, { backgroundColor: theme.isLight ? '#0000000b' : '#ffffff12' }, selectedHighlight]} />}
            <Icon size={19} strokeWidth={2.1} color={color} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color, fontSize: 10, fontWeight: '600' }}>
                {(path && menuLabels[path]) || label}
            </Text>
        </Pressable>
    }
    function links(group: MenuGroup, position: number) {
        return group.pages.map(page => button(page.item.label, icons[page.item.path] ?? ClipboardList,
            matchesRoute(page, active.name, active.params), () => {
                showStack(false)
                setIndex(position)
                onOpen(page.item)
            }, page.item.path))
    }
    return <>
        <GestureDetector gesture={Gesture.Race(pan, hold)}>
            <View style={styles.row} onLayout={event => { barWidth.current = event.nativeEvent.layout.width }}>
                <Animated.View pointerEvents='none' style={[styles.lens, { borderColor: theme.isLight ? '#ffffffdb' : '#ffffff6b' }, lens]}>
                    <BlurView intensity={30} tint={theme.isLight ? 'light' : 'dark'} style={StyleSheet.absoluteFill} />
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.isLight ? '#ffffff49' : '#ffffff27' }]} />
                </Animated.View>
                <View style={{ flex: pageSlots, overflow: 'hidden' }}>
                    <Animated.View key={current} entering={(forward ? FadeInRight : FadeInLeft).duration(180)} style={styles.row}>
                        {links(groups[current], current)}
                    </Animated.View>
                </View>
                {button('AI', Bot, active.name === 'Home', () => fixed('Home'))}
                {button('Menu', Menu, active.name === 'Explore', () => fixed('Explore'))}
            </View>
        </GestureDetector>
        <Modal visible={stack} transparent animationType='fade' onRequestClose={() => showStack(false)}>
            <GestureHandlerRootView style={{ flex: 1 }}>
                <Pressable accessibilityLabel='Close groups' style={[StyleSheet.absoluteFill, { backgroundColor: '#0009' }]} onPress={() => showStack(false)} />
                <SafeAreaView pointerEvents='box-none' style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: '5%' }}>
                    <ScrollView style={{ flexGrow: 0, maxHeight: '84%' }} contentContainerStyle={{ gap: 6, paddingVertical: 8 }} showsVerticalScrollIndicator>
                        {groups.map((group, i) => i !== current && <View key={group.pages[0].item.path} style={[styles.row, { height: 'auto',
                            backgroundColor: theme.backgroundRaised, borderColor: theme.surfaceBorder,
                            borderWidth: 1, borderRadius: 26, minHeight: 64, paddingHorizontal: 10,
                        }]}>
                            <Pressable accessibilityRole='button' onPress={() => { setIndex(i); showStack(false) }}
                                style={{ flex: 1.45, justifyContent: 'center', padding: 8 }}>
                                <Text style={{ fontSize: 13, fontWeight: '600', color: theme.text }}>{group.title}</Text>
                            </Pressable>
                            {links(group, i)}
                        </View>)}
                    </ScrollView>
                    <View style={{ flexDirection: 'row', height: 64, borderRadius: 30, backgroundColor: theme.backgroundRaised,
                        borderColor: theme.surfaceBorder, borderWidth: 1 }}>
                        <View style={{ flexDirection: 'row', flex: pageSlots }}>{links(groups[current], current)}</View>
                        {button('AI', Bot, active.name === 'Home', () => { showStack(false); fixed('Home') })}
                        {button('Menu', Menu, active.name === 'Explore', () => { showStack(false); fixed('Explore') })}
                    </View>
                </SafeAreaView>
            </GestureHandlerRootView>
        </Modal>
    </>
}
const styles = StyleSheet.create({
    row: { flexDirection: 'row', height: '100%' },
    lens: { position: 'absolute', top: 3, height: 43, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth },
    selected: { position: 'absolute', top: 1, bottom: 1, left: 1, right: 1, borderRadius: 21 },
    button: { flex: 1, alignSelf: 'center', height: 44, alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 22, paddingHorizontal: 2 },
})
