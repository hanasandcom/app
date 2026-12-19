import { expect, mock, test } from 'bun:test'

mock.module('react-native-svg', () => ({ default: null, Circle: null, Defs: null, LinearGradient: null, Path: null, RadialGradient: null, Stop: null }))
mock.module('react-native', () => ({ Image: null, KeyboardAvoidingView: null, Modal: null, Pressable: null, TextInput: null, View: null }))
mock.module('react-native-safe-area-context', () => ({ SafeAreaView: null }))
mock.module('lucide-react-native', () => ({ ArrowDown: null, ArrowUp: null, CornerDownLeft: null, Globe: null, X: null }))
mock.module('../src/components/LocalizedText', () => ({ Text: null }))
const { updateBrowsers } = await import('../src/components/LiveBrowser')

function event(id: string, conversationId = 'one', x = 0) {
    return {
        type: 'prompt_browser', conversationId, assistantMessageId: 'answer', toolId: 'browse',
        browser: { id, state: 'live', title: id, host: id, cursor: { x, y: 1, clicked: false, source: 'ai' },
            frame: { width: 800, height: 600, image: '/9j/2Q==' } },
    }
}

test('two pages keep independent positions and close only in the correct conversation', () => {
    let rows = updateBrowsers([], event('example.com'))
    rows = updateBrowsers(rows, event('example.org'))
    rows = updateBrowsers(rows, event('example.com', 'two'))
    rows = updateBrowsers(rows, event('example.com', 'one', 17))
    expect(rows.map(row => row.browser.cursor?.x)).toEqual([17, 0, 0])
    const close = event('example.org')
    close.browser.state = 'closed'
    rows = updateBrowsers(rows, close)
    expect(rows.map(row => row.browser.id)).toEqual(['example.com', 'example.com'])
    rows = updateBrowsers(rows, { type: 'prompt_complete', conversationId: 'one', assistantMessageId: 'answer' })
    expect(rows.map(row => row.conversationId)).toEqual(['two'])
})

test('invalid frames cannot replace the current view and active memory stays bounded', () => {
    let rows = updateBrowsers([], event('a'))
    const invalid = event('a')
    invalid.browser.frame.image = 'https://example.com'
    expect(updateBrowsers(rows, invalid)).toBe(rows)
    for (let i = 0; i < 12; i++) rows = updateBrowsers(rows, event(String(i)))
    expect(rows).toHaveLength(8)
})
