import { test, expect } from 'bun:test'
import { pageSwipe } from './page-swipe'
test('edge goes back, interior switches tabs, short and vertical movements stay local', () => {
    expect(pageSwipe(12, 84, 7)).toBe('back')
    expect(pageSwipe(100, 84, 7)).toBe(-1)
    expect(pageSwipe(320, -92, 5)).toBe(1)
    expect(pageSwipe(12, 54, 0)).toBeNull()
    expect(pageSwipe(12, 90, 68)).toBeNull()
})
