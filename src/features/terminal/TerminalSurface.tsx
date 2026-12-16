import { useEffect, useRef, useState } from 'react'
import { VoiceTextInput } from '../../components/VoiceTextInput'
import { AppState, Platform, StyleSheet, View, type GestureResponderEvent, type TextInput } from 'react-native'
import { Text } from '../../components/LocalizedText'
import { useAppTheme } from '../../theme/context'
import type { TerminalChannel } from './channel'
import { CELL_BACKGROUND, type TerminalCell } from './cells'
import { TerminalInputFence } from './input'
import { TerminalEngine, type TerminalSnapshot } from './engine'

const FONT_SIZE = 13
const LINE_HEIGHT = 18
const INITIAL_CELL_WIDTH = 7.8
const MONOSPACE = Platform.OS === 'ios' ? 'Menlo' : 'monospace'

export interface TerminalSurfaceProps {
    channel: TerminalChannel
    active: boolean
    onFailure: (message: string) => void
    fill?: boolean
}

/** A fixed cell viewport: output never shares a native host with the keyboard composer. */
export function TerminalSurface({ channel, active, onFailure, fill = false }: TerminalSurfaceProps) {
    const theme = useAppTheme()
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [snapshot, setSnapshot] = useState<TerminalSnapshot | null>(null)
    const [draft, setDraft] = useState('')
    const [inputRevision, setInputRevision] = useState(0)
    const inputFence = useRef(new TerminalInputFence())
    const [blink, setBlink] = useState(true)
    const [cellWidth, setCellWidth] = useState(INITIAL_CELL_WIDTH)
    const [bounds, setBounds] = useState({ width: 0, height: 360 })
    const engine = useRef<TerminalEngine | null>(null)
    const inputRef = useRef<TextInput | null>(null)
    const keyboardRequested = useRef(false)
    const preserveKeyboardOnBlur = useRef(false)
    const scrollTouchY = useRef<number | null>(null)
    const scrollGestureStart = useRef<{ x: number, y: number } | null>(null)
    const scrollRemainder = useRef(0)
    const failure = useRef(onFailure)
    failure.current = onFailure
    const visible = active && foreground
    const context = `${channel.id}:${snapshot?.generation ?? -1}`
    const host = `${context}:${inputRevision}`
    const current = useRef({ visible, context, host, draft, channel })
    current.current = { visible, context, host, draft, channel }

    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') {
                // Invalidate synchronously, before a queued native input event or React commit.
                current.current.visible = false
                engine.current?.dispose(); engine.current = null
                setDraft(''); setSnapshot(null)
            }
            setForeground(state === 'active')
        })
        return () => subscription.remove()
    }, [])

    useEffect(() => {
        setDraft(''); setSnapshot(null)
        if (!visible) return
        let owned: TerminalEngine | null = null
        let firstSnapshot: TerminalSnapshot | null = null
        let failed = false
        try {
            owned = new TerminalEngine(channel, next => {
                firstSnapshot = next
                if (engine.current === owned && current.current.visible && current.current.channel === channel) setSnapshot(next)
            }, message => {
                failed = true
                if (current.current.channel === channel && current.current.visible) {
                    engine.current = null; setDraft(''); setSnapshot(null)
                    failure.current(message)
                }
            })
            if (!failed) { engine.current = owned; setSnapshot(firstSnapshot ?? owned.snapshot()) }
        } catch {
            owned?.dispose()
            failure.current('This device could not start the terminal. Close this console and try again.')
        }
        return () => {
            owned?.dispose()
            if (engine.current === owned) engine.current = null
        }
    }, [channel, visible])

    useEffect(() => { setDraft('') }, [context, visible])
    useEffect(() => {
        if (!visible || !preserveKeyboardOnBlur.current) return
        preserveKeyboardOnBlur.current = false
        keyboardRequested.current = true
        inputRef.current?.focus()
    }, [host, visible])
    useEffect(() => {
        if (!visible) return
        const timer = setInterval(() => setBlink(value => !value), 500)
        return () => clearInterval(timer)
    }, [visible])
    useEffect(() => {
        if (visible && bounds.width > 0) engine.current?.resize(Math.floor(bounds.width / cellWidth), Math.floor(bounds.height / LINE_HEIGHT))
    }, [bounds, cellWidth, visible, channel])

    const owned = () => {
        const live = current.current
        const instance = engine.current
        return live.visible && live.context === context && live.channel === channel && snapshot && instance?.matches(channel) && instance.owns(snapshot.generation) ? instance : null
    }
    const renewInput = (clearDraft = true, preserveKeyboard = false) => {
        current.current.host = 'retired'
        if (clearDraft) { current.current.draft = ''; setDraft('') }
        preserveKeyboardOnBlur.current = preserveKeyboard && keyboardRequested.current
        setInputRevision(inputFence.current.retire())
    }
    const editable = () => inputFence.current.permits(inputRevision, current.current.host === host) ? owned() : null
    const sendEnter = () => {
        const instance = editable()
        if (!instance || !instance.send('\r', snapshot!.generation)) return
        renewInput(true, true)
    }
    const streamDraft = (text: string) => {
        const previous = current.current.draft
        if (text === previous) return
        let prefix = 0
        while (prefix < previous.length && prefix < text.length && previous[prefix] === text[prefix]) prefix++
        let previousEnd = previous.length, textEnd = text.length
        while (previousEnd > prefix && textEnd > prefix && previous[previousEnd - 1] === text[textEnd - 1]) { previousEnd--; textEnd-- }
        const removed = previous.slice(prefix, previousEnd)
        const inserted = text.slice(prefix, textEnd)
        const instance = editable()
        if (!instance) { renewInput(); return }
        const generation = snapshot!.generation
        const deleted = !removed || instance.send('\x7f'.repeat(Array.from(removed).length), generation)
        const accepted = deleted && (!inserted || (/[\r\n]/.test(inserted) ? instance.paste(inserted, generation) : instance.send(inserted, generation)))
        if (!accepted) { renewInput(); return }
        current.current.draft = text
        setDraft(text)
    }
    const pointer = (event: GestureResponderEvent, action: 'press' | 'release' | 'move') => {
        const instance = owned()
        if (!instance || !snapshot?.mouse) return
        instance.mouse(Math.floor(event.nativeEvent.locationX / cellWidth), Math.floor(event.nativeEvent.locationY / LINE_HEIGHT), action, snapshot.generation)
    }
    const frame = visible && engine.current?.matches(channel) ? snapshot?.frame : null

    return (
        <View style={[styles.container, fill && { flex: 1, minHeight: 0 }]}>
            <Text style={{ color: theme.textMuted }}>{snapshot?.state === 'ready' ? 'Connected' : snapshot?.state === 'closed' ? 'Closed' : 'Connecting'}{snapshot?.message ? ` · ${snapshot.message}` : ''}</Text>
            <Text
                pointerEvents='none'
                allowFontScaling={false}
                style={styles.measure}
                onLayout={event => {
                    const width = event.nativeEvent.layout.width / 10
                    if (width > 3 && width < 30) setCellWidth(width)
                }}
            >MMMMMMMMMM</Text>
            <View
                key={`viewport:${context}`}
                accessibilityLabel='Terminal output. Tap to type; swipe to scroll history.'
                style={[styles.viewport, fill && { flex: 1, height: undefined, minHeight: 240 }]}
                onLayout={event => setBounds({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })}
                onStartShouldSetResponder={() => !!owned()}
                onMoveShouldSetResponder={() => !!owned()}
                onResponderGrant={event => {
                    if (snapshot?.mouse) pointer(event, 'press')
                    else {
                        scrollTouchY.current = event.nativeEvent.locationY
                        scrollGestureStart.current = { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY }
                        scrollRemainder.current = 0
                    }
                }}
                onResponderMove={event => {
                    if (snapshot?.mouse) { pointer(event, 'move'); return }
                    const previous = scrollTouchY.current
                    if (previous === null) return
                    const currentY = event.nativeEvent.locationY
                    scrollRemainder.current += currentY - previous
                    scrollTouchY.current = currentY
                    const lines = Math.trunc(scrollRemainder.current / LINE_HEIGHT)
                    if (lines) { owned()?.scroll(lines, snapshot!.generation); scrollRemainder.current -= lines * LINE_HEIGHT }
                }}
                onResponderRelease={event => {
                    if (snapshot?.mouse) pointer(event, 'release')
                    else {
                        const start = scrollGestureStart.current
                        if (start && Math.hypot(event.nativeEvent.locationX - start.x, event.nativeEvent.locationY - start.y) < 10) inputRef.current?.focus()
                    }
                    scrollTouchY.current = null
                    scrollGestureStart.current = null
                }}
                onResponderTerminate={event => {
                    if (snapshot?.mouse) pointer(event, 'release')
                    scrollTouchY.current = null
                    scrollGestureStart.current = null
                }}
            >
                {frame?.lines.map((cells, row) => (
                    <View key={row} style={{ position: 'absolute', top: row * LINE_HEIGHT, left: 0, width: frame.cols * cellWidth, height: LINE_HEIGHT }}>
                        {cells.map(cell => <Cell key={cell.column} cell={cell} width={cellWidth} blink={blink} />)}
                    </View>
                ))}
                {frame && snapshot?.cursorVisible && (!snapshot.cursorBlink || blink) && snapshot.state === 'ready' && frame.cursorY >= 0 && frame.cursorY < frame.rows && <View pointerEvents='none' style={[
                    styles.cursor,
                    { left: frame.cursorX * cellWidth, top: frame.cursorY * LINE_HEIGHT, width: snapshot.cursorStyle === 'bar' ? 2 : cellWidth, height: snapshot.cursorStyle === 'underline' ? 2 : LINE_HEIGHT },
                    snapshot.cursorStyle === 'underline' && { transform: [{ translateY: LINE_HEIGHT - 2 }] },
                ]} />}
            </View>
            <VoiceTextInput
                voiceInput={false}
                key={`keyboard:${host}:${visible}`}
                ref={inputRef}
                accessibilityLabel='Terminal keyboard input'
                value={owned() ? draft : ''}
                editable={!!owned()}
                autoCapitalize='none'
                autoCorrect={false}
                spellCheck={false}
                caretHidden
                selection={{ start: draft.length, end: draft.length }}
                maxLength={16000}
                returnKeyType='send'
                blurOnSubmit={false}
                onFocus={() => { keyboardRequested.current = true }}
                onBlur={() => { if (!preserveKeyboardOnBlur.current) keyboardRequested.current = false }}
                onChangeText={streamDraft}
                onSubmitEditing={sendEnter}
                pointerEvents='none'
                style={styles.keyboardInput}
            />
        </View>
    )
}

function Cell({ cell, width, blink }: { cell: TerminalCell; width: number; blink: boolean }) {
    return (
        <View pointerEvents='none' style={{ position: 'absolute', left: cell.column * width, width: cell.width * width, height: LINE_HEIGHT, backgroundColor: cell.background, overflow: 'hidden' }}>
            <Text allowFontScaling={false} style={{ fontFamily: MONOSPACE, fontSize: FONT_SIZE, lineHeight: LINE_HEIGHT, includeFontPadding: false,
                color: cell.foreground, opacity: cell.blink && !blink ? 0 : cell.dim ? 0.5 : 1, fontWeight: cell.bold ? 'bold' : 'normal', fontStyle: cell.italic ? 'italic' : 'normal',
                textDecorationLine: cell.underline && cell.strike ? 'underline line-through' : cell.underline ? 'underline' : cell.strike ? 'line-through' : 'none' }}>
                {cell.text}
            </Text>
            {cell.overline && <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 1, backgroundColor: cell.foreground }} />}
        </View>
    )
}

const styles = StyleSheet.create({
    container: { gap: 10 },
    viewport: { height: 360, width: '100%', backgroundColor: CELL_BACKGROUND, overflow: 'hidden' },
    measure: { position: 'absolute', opacity: 0, fontFamily: MONOSPACE, fontSize: FONT_SIZE, lineHeight: LINE_HEIGHT, alignSelf: 'flex-start' },
    cursor: { position: 'absolute', borderWidth: 1, borderColor: '#e5e5e5', backgroundColor: '#e5e5e533' },
    keyboardInput: { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0, color: 'transparent' },
})
