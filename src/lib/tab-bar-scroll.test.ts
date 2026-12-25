import { expect, test } from 'bun:test'
import { tabBarCollapseChange } from './tab-bar-scroll'

test('the Menu bar stays open for every frame of a top bounce', () => {
    let previous = 120
    for (const offset of [35, 4, -28, -94, -67, -12, 0, 10, 0]) {
        expect(tabBarCollapseChange(previous, offset, false)).toBe(false)
        previous = offset
    }
})

test('real scrolling collapses and expands the bar while small movements preserve it', () => {
    expect(tabBarCollapseChange(null, 60, false)).toBeUndefined()
    expect(tabBarCollapseChange(0, 28, false)).toBe(true)
    expect(tabBarCollapseChange(28, 30, false)).toBeUndefined()
    expect(tabBarCollapseChange(30, 20, false)).toBe(false)
    expect(tabBarCollapseChange(20, 0, true)).toBe(true)
    expect(tabBarCollapseChange(0, 20, true)).toBe(false)
})
