import { useCallback, useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'

/** Refresh a screen when it returns from the background or navigation, then every 30 seconds while active. */
export function useRefreshOnReentry(refresh: () => void, enabled = true) {
    const refreshRef = useRef(refresh)
    const enabledRef = useRef(enabled)
    const focused = useRef(false)
    const foreground = useRef(AppState.currentState === 'active')
    const focusedOnce = useRef(false)
    refreshRef.current = refresh
    enabledRef.current = enabled

    useFocusEffect(useCallback(() => {
        focused.current = true
        if (focusedOnce.current && foreground.current && enabledRef.current) refreshRef.current()
        focusedOnce.current = true
        const timer = setInterval(() => {
            if (focused.current && foreground.current && enabledRef.current) refreshRef.current()
        }, 30_000)
        return () => { focused.current = false; clearInterval(timer) }
    }, []))

    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            const returning = !foreground.current && state === 'active'
            foreground.current = state === 'active'
            if (returning && focused.current && enabledRef.current) refreshRef.current()
        })
        return () => subscription.remove()
    }, [])
}
