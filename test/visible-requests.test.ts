import { expect, mock, test } from 'bun:test'

let signal: AbortSignal | null = null
let focus: () => () => void
let change: (state: string) => void
const state = { currentState: 'active', addEventListener: (_: string, listener: typeof change) => {
    change = listener
    return { remove: () => { change = () => {} } }
} }
mock.module('react-native', () => ({ AppState: state }))
mock.module('react', () => ({ useState: () => [signal, (next: AbortSignal | null) => { signal = next }], useRef: (current: unknown) => ({ current }), useCallback: (callback: unknown) => callback }))
mock.module('@react-navigation/native', () => ({ useFocusEffect: (callback: typeof focus) => { focus = callback } }))
const { useVisibleRequests, useVisibleSignal } = await import('../src/hooks/useVisibleRequests')

test('blur and app inactivity pause reads and resume only once', () => {
    const resume = mock(() => {}), pause = mock(() => {})
    const { visible } = useVisibleRequests(resume, pause)
    const blur = focus()
    expect(visible.current).toBe(true)
    change('inactive')
    change('background')
    expect(visible.current).toBe(false)
    expect(pause).toHaveBeenCalledTimes(1)
    change('active')
    change('active')
    expect(resume).toHaveBeenCalledTimes(2)
    blur()
    change('active')
    expect(visible.current).toBe(false)
    expect(pause).toHaveBeenCalledTimes(2)
})

test('a completed write applies once when focused again, without restarting the request', () => {
    const resume = mock(() => {}), apply = mock(() => {})
    const { finishWhenVisible } = useVisibleRequests(resume, () => {})
    focus()()
    finishWhenVisible(apply)
    expect(apply).not.toHaveBeenCalled()
    const blur = focus()
    expect(apply).toHaveBeenCalledTimes(1)
    expect(resume).toHaveBeenCalledTimes(1)
    change('inactive')
    change('active')
    expect(apply).toHaveBeenCalledTimes(1)
    blur()
})

test('an old request stays cancelled after a rapid return or a tab switch', () => {
    useVisibleSignal()
    const blur = focus()
    const first = signal
    expect(first?.aborted).toBe(false)
    change('inactive')
    expect(first?.aborted).toBe(true)
    change('active')
    expect(signal).not.toBe(first)
    const next = signal
    expect(next?.aborted).toBe(false)
    blur()
    expect(next?.aborted).toBe(true)
    expect(signal).toBeNull()
})

test('hiding a list cancels its interval and leaves no active signal until it returns', () => {
    useVisibleSignal(true)
    const hide = focus()
    const inbox = signal
    hide()
    expect(inbox?.aborted).toBe(true)
    expect(useVisibleSignal(false)).toBeNull()
    expect(focus()).toBeUndefined()
    useVisibleSignal(true)
    const leave = focus()
    expect(signal?.aborted).toBe(false)
    expect(signal).not.toBe(inbox)
    leave()
})
