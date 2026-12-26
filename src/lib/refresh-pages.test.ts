import { expect, test } from 'bun:test'
import { refreshPages } from './refresh-pages'

const rows = (...ids: string[]) => ids.map(id => ({ id }))
const older = rows('a', 'b', 'c', 'd', 'e', 'f')

test('new arrivals shift the gallery offset and keep the mail anchor', () => {
    const first = rows('new', 'a', 'b')
    const merged = refreshPages(older, first, true)
    expect(merged).toEqual(rows('new', 'a', 'b', 'c', 'd', 'e', 'f'))
    expect(merged[1]).toBe(first[1])
    expect(merged.at(-1)).toBe(older.at(-1))
    expect(merged.length).toBe(7)
})

test('deletions, reordered items and a complete response leave no duplicates', () => {
    expect(refreshPages(older, rows('a', 'c', 'd'), true)).toEqual(rows('a', 'c', 'd', 'e', 'f'))
    expect(refreshPages(older, rows('f', 'a', 'b'), true)).toEqual(rows('f', 'a', 'b', 'c', 'd', 'e'))
    expect(refreshPages(older, [], false)).toEqual([])
    expect(refreshPages(older, rows('x', 'y'), true)).toBe(older)
})
