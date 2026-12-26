import { expect, mock, test } from 'bun:test'

// Simulate native layout independently of scrolling and network completion.
const refs: { current: unknown }[] = []
let index = 0
const effects: (() => void | (() => void))[] = []
const checks = new Set<() => void>()
let limit: number | undefined
const react = { ...await import('react') }
mock.module('react', () => ({
    ...react, createContext: () => checks, useContext: () => checks,
    useState: (initial: number) => [limit ?? initial, (next: number) => { limit = next }],
    useRef: (initial: unknown) => refs[index++] ??= { current: initial },
    useEffect: (effect: () => void | (() => void)) => effects.push(effect),
}))
const state = { currentState: 'active' }
mock.module('react-native', () => ({ AppState: state, View: 'View', useWindowDimensions: () => ({ height: 800 }) }))
const { ScrollMore } = await import('../src/components/ScrollMore')

test('short lists check once when ready, long lists wait for scroll, background reads stop', () => {
    const load = mock(() => {})
    let y = 320
    const node = { measureInWindow: (callback: (...args: number[]) => void) => callback(0, y, 1, 1) }
    function render(disabled: boolean) {
        index = 0
        checks.clear()
        const view = ScrollMore({ load, disabled, remote: true })
        view.props.ref.current = node
        effects.splice(0).forEach(effect => effect())
        return view.props.onLayout
    }
    render(true)()
    expect(load).toHaveBeenCalledTimes(0)
    render(false)
    expect(load).toHaveBeenCalledTimes(1)
    render(true)
    render(false)
    expect(load).toHaveBeenCalledTimes(1)
    y = 1500
    render(false)()
    expect(load).toHaveBeenCalledTimes(1)
    y = 540
    checks.forEach(check => check())
    expect(load).toHaveBeenCalledTimes(2)
    state.currentState = 'background'
    checks.forEach(check => check())
    expect(load).toHaveBeenCalledTimes(2)
})

const { IncrementalRows } = await import('../src/components/IncrementalRows')

test('incremental rows retain earlier batches and stop at the last available row', () => {
    for (const batch of [10, 12, 20, 25]) {
        for (const length of [0, 1, batch, batch * 2, batch * 2 + 1]) {
            limit = undefined
            const rows = Array.from({ length }, (_, i) => i)
            for (let end = batch; end <= length + batch; end += batch) {
                const [visible, marker] = IncrementalRows({ rows, batch, render: row => row }).props.children
                expect(visible).toEqual(rows.slice(0, end))
                expect(!!marker).toBe(end < length)
                if (!marker) break
                marker.props.load()
            }
        }
    }
})

const { usePageReady } = await import('../src/components/usePageReady')

test('filtered reads advance without a layout change and stop when the cursor clears', async () => {
    limit = undefined
    function renderPage(key: string | null, filtered = true) {
        const ready = usePageReady(key, filtered)
        const [cleanup] = effects.splice(0).map(effect => effect())
        return { ready, cleanup }
    }
    expect(renderPage('1', false).ready).toBe(true)
    const first = renderPage('1')
    expect(first.ready).toBe(false)
    await Bun.sleep(480)
    const completed = renderPage('1')
    expect(completed.ready).toBe(true)
    completed.cleanup?.()
    expect(renderPage('2').ready).toBe(false)
    await Bun.sleep(480)
    const next = renderPage('2')
    expect(next.ready).toBe(true)
    next.cleanup?.()
    expect(renderPage(null).ready).toBe(false)
    const changed = renderPage('new search')
    expect(changed.ready).toBe(false)
    changed.cleanup?.()
})
