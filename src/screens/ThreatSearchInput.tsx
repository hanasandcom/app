import { forwardRef, useLayoutEffect, useImperativeHandle, useRef, useState } from 'react'
import { type TextInputProps } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { searchHint, searchHints } from '../lib/search-hints'

export type HintControl = { onScroll: (visible: boolean) => void }

export const ThreatSearchInput = forwardRef<HintControl, TextInputProps & { active: boolean }>(
    function ThreatSearchInput({ active, ...props }, ref) {
        const [focused, setFocused] = useState(false)
        const [hint, setHint] = useState(searchHint)
        const visible = useRef(true)
        const reducedMotion = useReducedMotion()
        const enabled = active && !props.value && !reducedMotion
        const reset = useRef<() => void>(() => {})
        useImperativeHandle(ref, () => ({
            onScroll(inView) {
                visible.current = inView
                reset.current()
            },
        }), [])
        useLayoutEffect(() => {
            if (!enabled) { setHint(searchHint); return }
            let timer: ReturnType<typeof setTimeout>
            function restart() {
                clearTimeout(timer)
                if (!visible.current) { setHint(searchHint); return }
                const frames = searchHints()
                function advance() {
                    const frame = frames.next()
                    if (frame.done) return
                    setHint(frame.value.text)
                    timer = setTimeout(advance, frame.value.delay)
                }
                advance()
            }
            reset.current = restart
            restart()
            return () => {
                clearTimeout(timer)
                reset.current = () => {}
            }
        }, [enabled, focused])
        return <VoiceTextInput {...props} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            placeholder={enabled ? hint : searchHint} />
    },
)
