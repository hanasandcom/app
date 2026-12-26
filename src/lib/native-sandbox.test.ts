import { expect, mock, test } from 'bun:test'
import type { AppSettings } from '../types'

let identity = 'user'
const calls: string[] = []
const run = (id: number) => ({ id: String(id), target: 'https://example.org' })
let page: { runs: ReturnType<typeof run>[]; nextOffset: number | null } = { runs: [run(1), { id: '2', target: 'file:///tmp/' }], nextOffset: null }
mock.module('./api', () => ({ apiFetch: async (_settings: AppSettings, url: string) => {
    calls.push(url)
    if (url.includes('?history=all')) return Response.json(page)
    return Response.json(url.endsWith('/stats') ? { runs24h: 7, darkweb_runs24h: 2 } : {
        runs: [{ id: '1', target: 'https://example.org', title: 'Example', reportUrl: 'secret' }, { id: '2', target: 'file:///tmp/' }],
        quota: { active: 1, sessionSeconds: 90, identityKind: identity },
    })
} }))
const { appendSandboxHistory, refreshSandboxHistory, sandboxHistory, sandboxTarget, sandboxOverview, sandboxCommands, sandboxFrame, SandboxAccessError } = await import('./native-sandbox')

test('native Sandbox refresh reads only history and counters, rejecting anonymous fallback', async () => {
    const settings = {} as AppSettings
    const data = await sandboxOverview(settings, new AbortController().signal)
    expect(calls).toEqual(['https://browsers.hanasand.com/api/browser/runs', 'https://browsers.hanasand.com/api/browser/stats', 'https://browsers.hanasand.com/api/browser/runs?history=all&offset=0'])
    expect(data.runs).toHaveLength(1)
    expect(JSON.stringify(data)).not.toContain('secret')
    expect(data.runs[0].title).toBe('Example')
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
    expect(sandboxCommands({ input: { type: 'text', text: 'ok' } })).toEqual([{ type: 'insert_text', text: 'ok' }])
    expect(sandboxCommands({ input: { type: 'start' } })).toEqual([])
})

test('full Sandbox history follows server offsets, removes overlaps and preserves the tail across refreshes', async () => {
    const read = (offset: number) => sandboxHistory({} as AppSettings, offset, new AbortController().signal)
    page = { runs: Array.from({ length: 50 }, (_, i) => run(100 - i)), nextOffset: 50 }
    const first = await read(0)
    expect(first.runs).toHaveLength(50)
    page = { runs: Array.from({ length: 50 }, (_, i) => run(50 - i)), nextOffset: 100 }
    const older = await read(50)
    expect(calls.at(-1)).toEndWith('runs?history=all&offset=50')
    const combined = appendSandboxHistory(first, older)
    const refreshed = refreshSandboxHistory(combined, { ...first, runs: [{ ...first.runs[0], id: '101' }, ...first.runs.slice(0, 49)] })
    expect(refreshed.runs).toHaveLength(101)
    expect(refreshed.nextOffset).toBe(101)
    expect(refreshed.runs.at(-1)?.id).toBe('1')
    page = { runs: [run(1), run(0)], nextOffset: null }
    const last = appendSandboxHistory(refreshed, await read(101))
    expect(last.runs).toHaveLength(102)
    expect(last.nextOffset).toBeNull()
    expect(refreshSandboxHistory(last, first).nextOffset).toBeNull()
    page = { runs: [], nextOffset: 50 }
    await expect(read(50)).rejects.toThrow('Invalid history offset')
})
