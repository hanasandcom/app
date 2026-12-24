import { expect, test } from 'bun:test'
import { chatHistoryState, hasChatInput, keyboardOverlap } from './composer-layout'

test('regular and full-screen chat end at the same keyboard gap', () => {
    for (const bottom of [870 - 96 - 12, 870 - 12]) {
        expect(bottom - keyboardOverlap(bottom, 538)).toBe(528)
    }
})
test('dismissal, hardware keyboards and an already resized viewport add no inset', () => {
    expect(keyboardOverlap(762, null)).toBe(0)
    expect(keyboardOverlap(762, 820)).toBe(0)
    expect(keyboardOverlap(526, 538)).toBe(0)
})

test('Return dismisses empty and whitespace drafts but submits photos or text', () => {
    expect(hasChatInput('', 0)).toBe(false)
    expect(hasChatInput('  \n ', 0)).toBe(false)
    expect(hasChatInput('', 1)).toBe(true)
    expect(hasChatInput('ok', 0)).toBe(true)
})

test('only a ready history can show the centered new-chat composer', () => {
    expect(chatHistoryState(true, false, true)).toBe('loading')
    expect(chatHistoryState(false, true, true)).toBe('failed')
    expect(chatHistoryState(true, true, false)).toBe('loading')
    expect(chatHistoryState(false, false, false)).toBe('loading')
    expect(chatHistoryState(false, false, true)).toBe('ready')
})
