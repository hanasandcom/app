import { expect, mock, test } from 'bun:test'
import type { AppSettings } from '../types'

let identity = 'user'
const calls: string[] = []
mock.module('./api', () => ({ apiFetch: async (_settings: AppSettings, url: string) => {
    calls.push(url)
    return Response.json(url.endsWith('/stats') ? { runs24h: 7, darkweb_runs24h: 2 } : {
        runs: [{ id: '1', target: 'https://example.org', reportUrl: 'secret' }, { id: '2', target: 'file:///tmp/' }],
        quota: { active: 1, sessionSeconds: 90, identityKind: identity },
    })
} }))
const { sandboxTarget, sandboxOverview, sandboxCommands, sandboxFrame, SandboxAccessError } = await import('./native-sandbox')

test('native Sandbox refresh reads only history and counters, rejecting anonymous fallback', async () => {
    const settings = {} as AppSettings
    const data = await sandboxOverview(settings, new AbortController().signal)
    expect(calls).toEqual(['https://browsers.hanasand.com/api/browser/runs', 'https://browsers.hanasand.com/api/browser/stats'])
    expect(data.runs).toHaveLength(1)
    expect(JSON.stringify(data)).not.toContain('secret')
    expect(data.total).toBe(7)
    identity = 'anonymous'
    await expect(sandboxOverview(settings, new AbortController().signal)).rejects.toBeInstanceOf(SandboxAccessError)
})
test('allows only web addresses and routes by hostname', () => {
    expect(sandboxTarget('example.org')?.target).toBe('https://example.org/')
    expect(sandboxTarget('example.org/path.onion')?.network).toBe('regular')
    expect(sandboxTarget('test.onion')?.network).toBe('tor')
    for (const target of ['file:///tmp/a', 'https://user:password@example.org', 'javascript:alert(1)', '']) expect(sandboxTarget(target)).toBeNull()
})
test('bounds frames and isolates sessions', () => {
    const frame = { type: 'live_frame', sessionId: 'a', image: '/9j/test', width: 1024, height: 720, url: 'https://example.org' }
    expect(sandboxFrame('a', frame)?.browser.host).toBe('example.org')
    expect(sandboxFrame('b', frame)).toBeNull()
    expect(sandboxFrame('a', { ...frame, width: 99999 })).toBeNull()
})
test('translates only native viewer input to broker commands', () => {
    expect(sandboxCommands({ input: { type: 'scroll', deltaY: 360 } })).toEqual([{ type: 'wheel', deltaY: 360 }])
    expect(sandboxCommands({ input: { type: 'click', x: 45, y: 20 } })).toEqual([{ type: 'click', x: 45, y: 20 }])
    expect(sandboxCommands({ input: { type: 'text', text: 'ok' } })).toHaveLength(2)
    expect(sandboxCommands({ input: { type: 'start' } })).toEqual([])
})
