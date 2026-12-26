import { createContext, useContext, useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import { useIsFocused } from '@react-navigation/native'

export const FailedReads = createContext<((retry: () => void) => () => void) | null>(null)

// Only mount for failed reads. Never repeat an action that might already have succeeded.
export function ReadRetry({ read, disabled = false }: { read: () => void; disabled?: boolean }) {
    const focused = useIsFocused()
    const pending = useContext(FailedReads)
    const latest = useRef(read)
    latest.current = read
    useEffect(() => {
        if (!focused || disabled) return
        const retry = () => {
            if (AppState.currentState === 'active') latest.current()
        }
        const unregister = pending?.(retry)
        const timer = setInterval(retry, 15000)
        return () => { unregister?.(); clearInterval(timer) }
    }, [focused, disabled, pending])
    return null
}
