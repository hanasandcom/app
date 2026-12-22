import { expect, test } from 'bun:test'
import { feedDate } from './feed-date'

const now = new Date(2026, 11, 14, 0, 5)
test('feed uses local calendar days for the three most recent dates', () => {
    expect(feedDate('2026-12-14', now)).toBe('Today')
    expect(feedDate(new Date(2026, 11, 13, 23, 59).toISOString(), now)).toBe('Yesterday')
    expect(feedDate('2026-12-12', now)).toBe('Two days ago')
    expect(feedDate('2025-12-31', new Date(2026, 0, 1))).toBe('Yesterday')
    expect(feedDate('2026-03-28', new Date(2026, 2, 30))).toBe('Two days ago')
})
test('older feed dates use day.month and show the year only outside this year', () => {
    expect(feedDate('2026-12-11', now)).toBe('11.12')
    expect(feedDate('2026-12-07', now)).toBe('07.12')
    expect(feedDate('2025-03-02', now)).toBe('02.03.2025')
    expect(feedDate('', now)).toBe('')
})
