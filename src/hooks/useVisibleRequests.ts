import { useCallback, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'

// Abort reads on blur. A write may already have reached the server, so only
// defer its completion handler, never the request itself.
export function useVisibleRequests(resume: () => void, pause: () => void, enabled = true) {
    const visible = useRef(false)
    const callbacks = useRef({ resume, pause })
    callbacks.current = { resume, pause }
    const completion = useRef<(() => void) | null>(null)
    useFocusEffect(useCallback(() => {
        if (!enabled) return
        function change(active: boolean) {
            if (visible.current === active) return
            visible.current = active
            if (!active) return callbacks.current.pause()
            const finish = completion.current
            completion.current = null
            if (finish) finish()
            else callbacks.current.resume()
        }
        const listener = AppState.addEventListener('change', state => change(state === 'active'))
        change(AppState.currentState === 'active')
        return () => { listener.remove(); change(false) }
    }, [enabled]))
    function finishWhenVisible(finish: () => void) {
        if (visible.current) finish()
        else completion.current = finish
    }
    return { visible, finishWhenVisible }
}

// Each visible interval owns a distinct signal, even on a rapid blur and refocus.
export function useVisibleSignal(enabled = true) {
    const [signal, setSignal] = useState<AbortSignal | null>(null)
    const current = useRef<AbortController | null>(null)
    useVisibleRequests(() => {
        current.current = new AbortController()
        setSignal(current.current.signal)
    }, () => {
        current.current?.abort()
        current.current = null
        setSignal(null)
    }, enabled)
    return enabled ? signal : null
}
