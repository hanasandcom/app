import { useEffect, useRef, useState } from 'react'
import { Image, KeyboardAvoidingView, Modal, Pressable, TextInput, View } from 'react-native'
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context'
import { Keyboard as KeyboardIcon, Globe, X } from 'lucide-react-native'
import Svg, { Circle, Defs, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg'
import { Text } from './LocalizedText'
import type { ThemePalette } from '../theme/tokens'

export type BrowserView = {
    conversationId: string
    assistantMessageId: string
    toolId: string
    browser: {
        id: string; title: string; host: string; favicon?: string
        state: 'live' | 'closed'
        frame: { image: string; width: number; height: number }
        cursor?: { x: number; y: number; clicked: boolean; source: 'ai' | 'user' }
    }
}

export function updateBrowsers(rows: BrowserView[], event: Record<string, unknown>) {
    const { browser, assistantMessageId, conversationId, toolId } = event as unknown as BrowserView
    if (!assistantMessageId || !conversationId) return rows
    const rest = rows.filter(row => row.conversationId !== conversationId || row.assistantMessageId !== assistantMessageId
        || (event.type === 'prompt_browser' && (row.toolId !== toolId || row.browser.id !== browser?.id)))
    if (event.type !== 'prompt_browser' || !browser?.id || !toolId || browser.state !== 'live') return rest
    const frame = browser.frame
    if (!frame || !(frame.width > 0 && frame.width <= 4096 && frame.height > 0 && frame.height <= 4096)
        || typeof frame.image !== 'string' || frame.image.length > 262144 || !frame.image.startsWith('/9j/')) return rows
    const next = { assistantMessageId, conversationId, toolId, browser }
    if (rest.length === rows.length) return [...rows.slice(-7), next]
    return rows.map(row => rest.includes(row) ? row : next)
}

export function LiveBrowser({ row, theme, send, norwegian, focus }: {
    focus?: { id: number; editable: boolean }
    row: BrowserView; theme: ThemePalette; send: (event: object) => void; norwegian: boolean
}) {
    const [open, setOpen] = useState(false)
    const keyboard = useRef<TextInput>(null)
    const clickId = useRef(0)
    const touch = useRef<{ x: number; y: number; previous: number; dragged: boolean; scale: number } | null>(null)
    useEffect(() => {
        if (!open || !focus || clickId.current !== focus.id) return
        if (focus.editable) keyboard.current?.focus()
        else keyboard.current?.blur()
    }, [focus, open])
    const [width, setWidth] = useState(0)
    const [height, setHeight] = useState(0)
    const last = useRef(0)
    const { browser, conversationId, assistantMessageId, toolId } = row
    const { frame, cursor } = browser
    const input = (value: object) => send({ type: 'browser_input', conversationId, assistantMessageId, toolId, browserId: browser.id, input: value })
    const viewport = (expanded: boolean) => <View pointerEvents='none' style={{ width: '100%', aspectRatio: frame.width / frame.height, borderRadius: 10, overflow: 'hidden' }}>
        <Image style={{ width: '100%', height: '100%' }} source={{ uri: 'data:image/jpeg;base64,' + frame.image }} fadeDuration={0} />
        {cursor && Number.isFinite(cursor.x) && Number.isFinite(cursor.y) && <View style={{
            position: 'absolute', left: `${100 * cursor.x / frame.width}%`, top: `${100 * cursor.y / frame.height}%`,
        }}><SharedPointer colors={theme.cursor} expanded={expanded} clicked={cursor.clicked} /></View>}
    </View>
    const heading = <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        {browser.favicon && /^data:image\/(png|jpeg|webp);base64,/.test(browser.favicon)
            ? <Image source={{ uri: browser.favicon }} style={{ width: 22, height: 22 }} />
            : <Globe size={22} color={theme.textMuted} />}
        <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: theme.text, fontWeight: '600' }}>{browser.title || browser.host}</Text>
            <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 12 }}>{browser.host}</Text>
        </View>
    </View>
    const displayWidth = Math.min(width, height * frame.width / frame.height)
    return <>
        <Pressable accessibilityRole='button' onPress={() => setOpen(true)} style={{ width: '100%', maxWidth: 324, padding: 11, gap: 10, backgroundColor: theme.surface, borderRadius: 18 }}>
            {heading}{viewport(false)}
        </Pressable>
        <Modal visible={open} animationType='slide' onRequestClose={() => setOpen(false)}>
            <SafeAreaProvider><SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
                <KeyboardAvoidingView behavior='padding' style={{ flex: 1, gap: 12, padding: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View style={{ flex: 1 }}>{heading}</View>
                        <Pressable accessibilityLabel={norwegian ? 'Tastatur' : 'Keyboard'} style={{ padding: 12 }}
                            onPress={() => keyboard.current?.isFocused() ? keyboard.current.blur() : keyboard.current?.focus()}>
                            <KeyboardIcon color={theme.textMuted} size={21} />
                        </Pressable>
                        <Pressable accessibilityLabel='Close' hitSlop={12} onPress={() => setOpen(false)}><X color={theme.text} /></Pressable>
                    </View>
                    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={({ nativeEvent }) => {
                        setWidth(nativeEvent.layout.width)
                        setHeight(nativeEvent.layout.height)
                    }}>
                        {displayWidth > 0 && <View style={{ width: displayWidth }}
                            onStartShouldSetResponder={() => true}
                            onResponderGrant={({ nativeEvent: e }) => {
                                touch.current = { x: e.locationX, y: e.locationY, previous: e.locationY, dragged: false, scale: frame.width / displayWidth }
                                last.current = 0
                            }}
                            onResponderMove={({ nativeEvent: e }) => {
                                const t = touch.current
                                if (!t || (!t.dragged && Math.hypot(t.x - e.locationX, t.y - e.locationY) < 6)) return
                                t.dragged = true
                                if (Date.now() - last.current < 40) return
                                last.current = Date.now()
                                const deltaY = (t.previous - e.locationY) * t.scale
                                if (deltaY) input({ type: 'scroll', deltaY, x: t.x * t.scale, y: t.y * t.scale })
                                t.previous = e.locationY
                            }}
                            onResponderTerminate={() => { touch.current = null }}
                            onResponderRelease={({ nativeEvent: e }) => {
                                const t = touch.current
                                touch.current = null
                                if (!t) return
                                const x = t.x * t.scale, y = t.y * t.scale
                                if (t.dragged || Math.hypot(t.x - e.locationX, t.y - e.locationY) >= 6) {
                                    const deltaY = (t.previous - e.locationY) * t.scale
                                    if (deltaY) input({ type: 'scroll', deltaY, x, y })
                                } else input({ type: 'click', x, y, inputId: ++clickId.current })
                            }}>
                            {viewport(true)}
                        </View>}
                    </View>
                    <TextInput ref={keyboard} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
                        autoCapitalize='none' autoCorrect={false} autoComplete='off' caretHidden submitBehavior='submit'
                        onChangeText={text => {
                            if (text) input({ type: 'text', text })
                            keyboard.current?.clear()
                        }}
                        onKeyPress={({ nativeEvent }) => {
                            if (nativeEvent.key === 'Backspace') input({ type: 'key', key: 'Backspace' })
                        }}
                        onSubmitEditing={() => input({ type: 'key', key: 'Enter' })} />
                </KeyboardAvoidingView>
            </SafeAreaView></SafeAreaProvider>
        </Modal>
    </>
}

const pointer = 'M2 3 Q1 0.7 3.5 1.6 L21 9.2 Q23.6 10.4 20.8 11.7 L13 14.6 L9.7 23 Q8.6 25.5 7.6 22.8 Z'

function SharedPointer({ colors, expanded, clicked }: { colors: ThemePalette['cursor']; expanded: boolean; clicked: boolean }) {
    const scale = expanded ? 1 : 20 / 24
    return <Svg width={96} height={96} viewBox='0 0 96 96' style={{ position: 'absolute', left: -40, top: -40 }}>
        <Defs>
            <LinearGradient id='graphite' x1='0%' y1='0%' x2='70%' y2='100%'>
                <Stop offset='0' stopColor={colors.start} /><Stop offset='1' stopColor={colors.end} />
            </LinearGradient>
            <RadialGradient id='halo' cx='50%' cy='50%' rx='50%' ry='50%'>
                <Stop offset='0' stopColor={colors.glow} stopOpacity={0.32} />
                <Stop offset='0.45' stopColor={colors.glow} stopOpacity={0.11} />
                <Stop offset='0.71' stopColor={colors.glow} stopOpacity={0} />
            </RadialGradient>
        </Defs>
        <Circle cx={48} cy={49} r={36} fill='url(#halo)' />
        {clicked && <Circle cx={40} cy={40} r={12} fill='none' stroke={colors.edge} strokeWidth={1.5} opacity={0.85} />}
        <Path d={pointer} transform={`translate(${40 - 2 * scale} ${42 - 2 * scale}) scale(${scale})`} stroke='black' strokeWidth={3} opacity={0.16} />
        <Path d={pointer} transform={`translate(${40 - 2 * scale} ${40 - 2 * scale}) scale(${scale})`} fill='url(#graphite)' stroke={colors.edge} strokeWidth={1.4} />
    </Svg>
}
