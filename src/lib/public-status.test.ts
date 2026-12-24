import { expect, test } from 'bun:test'
import { checkAge, headline, normalizeFeed } from './public-status'

const now = Date.parse('2026-12-23T22:20:05Z')
const generated = '2026-12-23T22:20:02Z'
const old = '2026-12-23T15:17:11Z'
const base = [['core', 'API'], ['website', 'Website'], ['threat-intelligence', 'TI']].map(([service, check_name]) =>
    ({ service, check_name, status: 'up', checked_at: generated }))
const regions = { service: 'infrastructure', check_name: 'Regions', status: 'up', fresh: true, checked_at: old }

function report(check = regions, generated_at = generated) {
    return normalizeFeed({ checks: [...base, check], generated_at }, null, now)
}

test('healthy Regions stays verified across history and summary refreshes', () => {
    const initial = report()
    expect(headline(initial)).toBe('Everything operational')
    expect(initial.checks.at(-1)?.fresh).toBe(true)
    const summary = normalizeFeed({ checks: [...base, regions], last_verified_at: generated }, initial, now)
    expect(summary.overall).toBe('up')
    expect(headline(summary)).toBe('Everything operational')
})

test('preserves stale, missing and unhealthy region warnings', () => {
    expect(headline(report(regions, old))).toBe('Regions unverified')
    expect(headline(report({ ...regions, fresh: false }))).toBe('Regions unverified')
    expect(headline(report({ ...regions, status: 'unknown' }))).toBe('Regions unverified')
    expect(headline(report({ ...regions, status: 'down' }))).toBe('Regions unavailable')
    expect(headline(report({ ...regions, status: 'degraded' }))).toBe('Regions degraded')
})

test('ordinary probes still expire independently of the report', () => {
    expect(headline(report({ ...regions, check_name: 'Network' }))).toBe('Network unverified')
})

test('check ages use a single unit and roll over at local midnight', () => {
    const local = new Date(2026, 11, 23, 14, 10).getTime()
    const age = (seconds: number) => checkAge(new Date(local - seconds * 1000).toISOString(), local, 'en')
    expect(age(3)).toBe('3s ago')
    expect(age(59)).toBe('59s ago')
    expect(age(60)).toBe('1m ago')
    expect(age(3599)).toBe('59m ago')
    expect(age(7265)).toBe('2h ago')
    expect(age(-1)).toBe('0s ago')
    expect(checkAge('2026-12-22T23:59:59', local, 'en')).toBe('22.12')
    expect(checkAge('2025-12-22T23:59:59', local, 'en')).toBe('22.12.2025')
    expect(checkAge(undefined, local, 'en')).toBe('—')
})
