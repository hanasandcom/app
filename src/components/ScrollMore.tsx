import { createContext, useContext, useEffect, useRef } from 'react'
import { AppState, useWindowDimensions, View } from 'react-native'

// Nested lists can end well before the bottom of the surrounding Screen.
export const ScrollChecks = createContext<Set<() => void> | null>(null)

export function ScrollMore({ load, disabled = false, remote = false }: {
    load: () => void; disabled?: boolean; remote?: boolean
}) {
    const checks = useContext(ScrollChecks)
    const marker = useRef<View>(null)
    const { height } = useWindowDimensions()
    const pending = useRef(false)
    const latest = useRef({ load, disabled })
    latest.current = { load, disabled }
    const layoutPending = useRef(false)
    function check() {
        const node = marker.current
        if (!node || pending.current || latest.current.disabled) return
        pending.current = true
        node.measureInWindow((_x, y, _width, markerHeight) => {
            pending.current = false
            if (remote && AppState.currentState && AppState.currentState !== 'active') return
            if (markerHeight > 0 && marker.current === node && !latest.current.disabled && y >= 0 && y <= height + 160) latest.current.load()
        })
    }
    useEffect(() => {
        checks?.add(check)
        return () => { checks?.delete(check) }
    }, [checks, height, remote])
    // A short first batch cannot emit a downward scroll. Consume each layout
    // once, even if the response arrives before the busy flag clears.
    function checkLayout() {
        if (latest.current.disabled || !layoutPending.current) return
        layoutPending.current = false
        check()
    }
    useEffect(checkLayout, [disabled])

    return <View ref={marker} collapsable={false} style={{ height: 1 }} onLayout={() => { layoutPending.current = true; checkLayout() }} />
}
