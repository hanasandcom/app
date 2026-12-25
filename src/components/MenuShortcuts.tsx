import { useEffect, useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import Animated, { FadeInLeft, FadeInRight } from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
    Activity, AlarmClock, Archive, Bell, BookOpen, Bot, Boxes, Briefcase, Building2, ChartLine, CircleAlert,
    ClipboardList, Code, CreditCard, Database, FileText, Gauge, Globe, HardDrive, History, Images, KeyRound,
    Layers, ListFilter, Lock, Mail, Map, Menu, Monitor, Network, Newspaper, Notebook, Pen, Radar, Radio,
    ScanLine, Search, Server, Settings, Shield, SlidersHorizontal, SquareTerminal, User, Users, Workflow, Zap,
} from 'lucide-react-native'
import { Text } from './LocalizedText'
import { matchesRoute, nextGroup, type MenuGroup } from '../lib/menu-groups'
import type { SiteNavigationItem } from '../data/site-navigation'
import { useAppTheme } from '../theme/context'
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs'

const icons: Record<string, typeof Menu> = {
    '/ti': Newspaper, '/images': Images, '/mail': Mail, '/vms': Server, '/cases': Briefcase, '/findings': Radar,
    '/watchlists': Bell, '/logs': ChartLine, '/logs/realtime': Radio, '/logs/search': Search, '/logs/errors': CircleAlert,
    '/system': Monitor, '/system/containers': Boxes, '/ti/activity': Activity, '/findings/actors': Users, '/ti/profiles': User,
    '/traffic': Network, '/traffic/recent': History, '/traffic/map': Map, '/traffic/blocklist': Lock,
    '/rules/match': ListFilter, '/rules/analysis': Workflow, '/rules/detection': Radar, '/rules/tuning': SlidersHorizontal,
    '/sandbox': Globe, '/scanner': Shield, '/pwned': KeyRound, '/ti/sources': Layers, '/ti/runs': History,
    '/ti/timeliness': Activity, '/findings/actions': History, '/findings/delivery': Workflow, '/organizations/events': Bell,
    '/automation/health': Activity, '/automation/cron': AlarmClock, '/status': Radio, '/system/ai': Bot, '/system/rates': Gauge,
    '/load-testing': Zap, '/db': Database, '/db/backups': Archive, '/system/updates': HardDrive, '/scan': ScanLine,
    '/repositories': Code, '/test': Gauge, '/notes': Notebook, '/content/articles': FileText, '/content/thoughts': Pen,
    '/organizations': Building2, '/organizations/settings': Settings, '/organizations/activity': Activity,
    '/organizations/team': Users, '/organizations/api-keys': KeyRound, '/management/service-accounts': SquareTerminal,
    '/management/organizations': Building2, '/management/users': Users, '/organizations/privacy': Lock,
    '/subscription': CreditCard, '/thesis': BookOpen,
}
const short: Record<string, string> = {
    '/system': 'System', '/traffic': 'Traffic', '/organizations': 'Org', '/thesis': 'Thesis', '/logs': 'Logs', '/ti/activity': 'Activity', '/ti/profiles': 'Profiles', '/pwned': 'Password', '/scanner': 'Scanner',
    '/traffic/recent': 'Recent', '/rules/match': 'Match', '/rules/analysis': 'Analysis', '/rules/detection': 'Detection',
    '/ti/timeliness': 'Health', '/organizations/events': 'Events', '/automation/health': 'Health', '/status': 'Status',
    '/system/rates': 'Limits', '/system/updates': 'Updates', '/scan': 'Scan', '/repositories': 'Repos',
    '/organizations/settings': 'Settings', '/management/service-accounts': 'Accounts', '/organizations/privacy': 'Privacy',
    '/management/organizations': 'Orgs', '/load-testing': 'Load test',
}

export type ShortcutProps = Pick<BottomTabBarProps, 'state' | 'navigation'> & {
    groups: MenuGroup[], onOpen: (item: SiteNavigationItem) => void, chatGesture: ReturnType<typeof Gesture.LongPress>,
    onChatHold: () => void, collapsed: boolean, onExpand: () => void,
}

export function MenuShortcuts({ state, navigation, groups, onOpen, chatGesture, onChatHold, collapsed, onExpand }: ShortcutProps) {
    const theme = useAppTheme()
    const barWidth = useRef(0)
    const active = state.routes[state.index]
    const selected = groups.findIndex(group => group.pages.some(page => matchesRoute(page, active.name, active.params)))
    const [index, setIndex] = useState(Math.max(0, selected))
    const [stack, showStack] = useState(false)
    const [forward, setForward] = useState(true)
    const current = index < groups.length ? index : 0
    useEffect(() => {
        if (selected >= 0) setIndex(selected)
    }, [active.key, active.params, selected])
    useEffect(() => { if (collapsed) showStack(false) }, [collapsed])

    function switchGroup(delta: number) {
        setForward(delta < 0)
        setIndex(nextGroup(current, groups.length, delta))
    }
    function openStack() {
        onExpand()
        showStack(true)
    }
    function fixed(name: 'Home' | 'Explore') {
        const target = state.routes.find(route => route.name === name)!
        const event = navigation.emit({ type: 'tabPress', target: target.key, canPreventDefault: true })
        if (!event.defaultPrevented && active.key !== target.key) navigation.navigate(name)
    }
    const pan = Gesture.Pan().activeOffsetX([-12, 12]).failOffsetY([-16, 16]).runOnJS(true)
        .onEnd(event => { if (Math.abs(event.translationX) > 30 || Math.abs(event.velocityX) > 350) switchGroup(event.translationX) })
    const hold = Gesture.LongPress().minDuration(400).maxDistance(12).blocksExternalGesture(chatGesture).runOnJS(true)
        .onStart(event => {
            if (event.x >= barWidth.current * 0.6 && event.x < barWidth.current * 0.8) {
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
            style={({ pressed }) => [styles.button, pressed && { backgroundColor: theme.accentSoft }]} onPress={press}>
            <Icon size={19} strokeWidth={2.1} color={color} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ color, fontSize: 10, fontWeight: '600' }}>
                {(path && short[path]) || label}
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
                <View style={{ flex: 3, overflow: 'hidden' }}>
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
                        <View style={{ flexDirection: 'row', flex: 3 }}>{links(groups[current], current)}</View>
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
    button: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 22, paddingHorizontal: 2 },
})
