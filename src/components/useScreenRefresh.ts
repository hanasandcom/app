import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from '@react-navigation/native'

// Only manual pulls get the native spinner. Live screens supply their own update loop.
export function useScreenRefresh(reading: boolean, blocked: boolean, pull: () => void, background?: () => void) {
    const focused = useIsFocused()
    const [manual, setManual] = useState(false)
    const started = useRef(false)
    const update = useRef(background)
    update.current = background
    const enabled = focused && !reading && !blocked && !!background
    useEffect(() => {
        if (!enabled) return
        const timer = setInterval(() => {
            if (AppState.currentState === 'active') update.current?.()
        }, 30_000)
        return () => clearInterval(timer)
    }, [enabled])
    useEffect(() => {
        if (!manual) return
        if (reading) started.current = true
        if (!focused || (!reading && started.current)) setManual(false)
        if (!reading && !started.current) {
            const timer = setTimeout(() => setManual(false), 500)
            return () => clearTimeout(timer)
        }
    }, [focused, reading, manual])
    return {
        refreshing: manual && reading,
        onRefresh: () => {
            if (blocked || reading || !focused) return
            started.current = false
            setManual(true)
            pull()
        },
    }
}
