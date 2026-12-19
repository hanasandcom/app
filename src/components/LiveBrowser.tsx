import { useRef, useState } from 'react'
import { Image, KeyboardAvoidingView, Modal, Pressable, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ArrowDown, ArrowUp, CornerDownLeft, Globe, X } from 'lucide-react-native'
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

export function LiveBrowser({ row, theme, send, norwegian }: {
    row: BrowserView; theme: ThemePalette; send: (event: object) => void; norwegian: boolean
}) {
    const [open, setOpen] = useState(false)
    const [draft, setDraft] = useState('')
    const [width, setWidth] = useState(0)
    const [height, setHeight] = useState(0)
    const last = useRef(0)
    const { browser, conversationId, assistantMessageId, toolId } = row
    const { frame, cursor } = browser
    const input = (value: object) => send({ type: 'browser_input', conversationId, assistantMessageId, toolId, browserId: browser.id, input: value })
    const viewport = <View pointerEvents='none' style={{ width: '100%', aspectRatio: frame.width / frame.height, borderRadius: 10, overflow: 'hidden' }}>
        <Image style={{ width: '100%', height: '100%' }} source={{ uri: 'data:image/jpeg;base64,' + frame.image }} fadeDuration={0} />
        {cursor && <View style={{ position: 'absolute', left: `${100 * cursor.x / frame.width}%`, top: `${100 * cursor.y / frame.height}%`,
            margin: cursor.clicked ? -10 : -5, width: cursor.clicked ? 20 : 10, height: cursor.clicked ? 20 : 10,
            backgroundColor: cursor.source === 'ai' ? '#5865ef' : '#17996d', borderRadius: 15, borderColor: 'white', borderWidth: 2 }} />}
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
            {heading}{viewport}
        </Pressable>
        <Modal visible={open} animationType='slide' onRequestClose={() => setOpen(false)}>
            <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }}>
                <KeyboardAvoidingView behavior='padding' style={{ flex: 1, gap: 12, padding: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View style={{ flex: 1 }}>{heading}</View>
                        <Pressable accessibilityLabel='Close' hitSlop={12} onPress={() => setOpen(false)}><X color={theme.text} /></Pressable>
                    </View>
                    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={({ nativeEvent }) => {
                        setWidth(nativeEvent.layout.width)
                        setHeight(nativeEvent.layout.height)
                    }}>
                        {displayWidth > 0 && <Pressable style={{ width: displayWidth }} onTouchMove={({ nativeEvent }) => {
                            if (Date.now() - last.current < 100) return
                            last.current = Date.now()
                            input({ type: 'move', x: nativeEvent.locationX * frame.width / displayWidth, y: nativeEvent.locationY * frame.width / displayWidth })
                        }} onPress={({ nativeEvent }) => input({ type: 'click', x: nativeEvent.locationX * frame.width / displayWidth, y: nativeEvent.locationY * frame.width / displayWidth })}>
                            {viewport}
                        </Pressable>}
                    </View>
                    <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
                        <TextInput value={draft} onChangeText={setDraft} maxLength={1024} autoCapitalize='none' autoCorrect={false}
                            placeholder={norwegian ? 'Skriv tekst' : 'Type text'} placeholderTextColor={theme.textMuted}
                            style={{ flex: 1, backgroundColor: theme.surface, padding: 12, color: theme.text, borderRadius: 15 }}
                            onSubmitEditing={() => { if (draft) input({ type: 'text', text: draft }); setDraft('') }} />
                        <Pressable accessibilityLabel='Enter' onPress={() => input({ type: 'key', key: 'Enter' })}><CornerDownLeft color={theme.text} /></Pressable>
                        <Pressable accessibilityLabel='Scroll up' onPress={() => input({ type: 'scroll', deltaY: -360 })}><ArrowUp color={theme.text} /></Pressable>
                        <Pressable accessibilityLabel='Scroll down' onPress={() => input({ type: 'scroll', deltaY: 360 })}><ArrowDown color={theme.text} /></Pressable>
                    </View>
                </KeyboardAvoidingView>
            </SafeAreaView>
        </Modal>
    </>
}
