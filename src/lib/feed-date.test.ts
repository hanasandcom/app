import { expect, test } from 'bun:test'
import { feedDate } from './feed-date'

const now = new Date(2026, 11, 14, 0, 5)
test('feed uses local calendar days for the three most recent dates', () => {
    expect(feedDate('2026-12-14', now)).toBe('Today')
    expect(feedDate(new Date(2026, 11, 13, 23, 59).toISOString(), now)).toBe('Yesterday 23:59')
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

test('distinguishes updates minutes apart, including within the same hour of age', () => {
    const at = new Date(2026, 11, 14, 16, 10)
    const label = (minutes: number) => feedDate(new Date(at.getTime() - minutes * 60000).toISOString(), at)
    expect(label(0)).toBe('Just now')
    expect(label(3)).toBe('3 min ago')
    expect(label(5)).toBe('5 min ago')
    expect(label(60)).toBe('1 hour ago')
    expect(label(120)).toBe('2 hours ago')
    expect(label(125)).toBe('2 hours 5 min ago')
    expect(label(1560)).toBe('Yesterday 14:10')
})

test('uses the device clock and app language for timestamps', () => {
    const at = new Date(2026, 11, 14, 16, 10)
    const previous = new Date(2026, 11, 13, 9, 3).toISOString()
    expect(feedDate(previous, at, 'nb')).toBe('I går 09:03')
    expect(feedDate(previous, at, 'es')).toBe('Ayer 09:03')
    expect(feedDate('2026-12-07T07:01:00', at)).toBe('07.12 07:01')
})
