import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, mock } from 'bun:test'
import type { AppSettings } from '../types'
const calls: Array<{ settings: AppSettings | undefined; url: string; init: RequestInit }> = []
let response = () => Response.json({})
mock.module('./api', () => ({ apiFetch: async (settings: AppSettings, url: string, init: RequestInit) => { calls.push({ settings, url, init }); return response() } }))
const api = await import('./threat-search')
const settings = { siteBaseUrl: 'https://hanasand.com', apiBaseUrl: 'https://api.hanasand.com/api', userId: 'synthetic-user', authToken: 'synthetic-token', impersonationToken: '', selectedOrganizationId: 'personal' } as AppSettings
const signal = () => new AbortController().signal
const result = (extra: Record<string, unknown> = {}) => ({ query: 'Example actor', summary: 'Source-reported activity.', status: 'partial', sources: [{ id: 's1', name: 'Public source', url: 'https://example.test/report', secret: 'not-rendered' }], recentActivity: [{ title: 'Source claim', detail: 'Unverified claim', sourceIds: ['s1'], url: 'javascript:alert(1)' }], ...extra })
beforeEach(() => { calls.length = 0; response = () => Response.json(result()) })

describe('native threat search contract', () => {
    it('uses the standalone public TI API route without sending an app session', async () => {
        const data = await api.searchThreatIntel(settings, ' Example actor ', signal())
        const url = new URL(calls[0].url)
        expect(url.hostname).toBe('ti.hanasand.com')
        expect(url.pathname).toBe('/api/v1/ti/search')
        expect(url.search).toBe('')
        expect(calls[0].settings).toBeUndefined()
        expect(calls[0].init.method).toBe('POST')
        expect(calls[0].init.credentials).toBe('omit')
        expect(calls[0].init.redirect).toBe('error')
        expect(JSON.parse(String(calls[0].init.body))).toEqual({ query: 'Example actor' })
        expect(data.activity[0].sourceIds).toEqual(['s1'])
        expect(data.activity[0].url).toBeNull()
        expect(data.sources[0].url).toBe('https://example.test/report')
        expect(JSON.stringify(data)).not.toContain('not-rendered')
        expect(calls[0].init.signal).toBeInstanceOf(AbortSignal)
    })
    it('loads the shared feed through the Hanasand API with the current session for quota enforcement', async () => {
        response = () => Response.json({ data: [{ id: 'incident-1', title: 'New report', firstSeenAt: '2026-12-20T12:00:00Z' }], pagination: { page: 1, limit: 25, nextPage: 2 }, access: { authenticated: true, maxResults: 500, loginRequired: false } })
        const page = await api.loadPublicThreatFeedPage(settings, 1, signal())
        expect(calls[0].settings).toBe(settings)
        expect(calls[0].url).toBe('https://api.hanasand.com/api/v1/feed?page=1')
        expect(page.data[0].id).toBe('incident-1')
        expect(page.pagination.nextPage).toBe(2)
    })
    it('merges refreshed incidents at the top while retaining previously loaded cards', () => {
        const old = [
            { id: 'old-2', title: 'Older report', firstSeenAt: '2026-12-19T12:00:00Z' },
            { id: 'same', title: 'Prior version', firstSeenAt: '2026-12-18T12:00:00Z' },
        ]
        const refreshed = [
            { id: 'new', title: 'Newest report', firstSeenAt: '2026-12-21T12:00:00Z' },
            { id: 'same', title: 'Updated report', firstSeenAt: '2026-12-20T12:00:00Z' },
        ]
        expect(api.mergePublicThreatFeedItems(old, refreshed)).toEqual([
            refreshed[0], refreshed[1], old[0],
        ])
        const feed = readFileSync(new URL('../screens/IntelFeed.tsx', import.meta.url).pathname, 'utf8')
        expect(feed).toContain('const cached = feedSnapshots.get(cacheKey)')
        expect(feed).toContain('void loadPage(1)')
        expect(feed).not.toContain('setSnapshot({ items: [], nextPage: 1, access: null })')
    })
    it('rejects invalid queries and stale/malformed responses instead of mislabeling them', async () => {
        for (const query of ['', 'x', 'x'.repeat(201)]) await expect(api.searchThreatIntel(settings, query, signal())).rejects.toThrow('2 and 200')
        expect(calls).toHaveLength(0)
        response = () => Response.json(result({ query: 'Different actor' }))
        await expect(api.searchThreatIntel(settings, 'Example actor', signal())).rejects.toThrow('invalid response')
        response = () => Response.json({ query: 'Example actor', summary: 'incomplete' })
        await expect(api.searchThreatIntel(settings, 'Example actor', signal())).rejects.toThrow('invalid response')
    })
    it('keeps catalog-only identity distinct from current activity and bounds refresh cadence', () => {
        const data = api.normalizeThreatResult(result({ actorIdentity: { catalogMatched: true, activityEvidenceAvailable: false, candidates: [{ canonicalName: 'Example', sourceUrl: 'https://example.test/catalog' }] }, refreshAfterSeconds: 0 }), 'Example actor')
        expect(data.catalogOnly).toBe(true)
        expect(data.candidates[0].url).toBe('https://example.test/catalog')
        expect(data.refreshAfterSeconds).toBe(3)
        expect(api.normalizeThreatResult(result({ mode: 'unavailable', status: undefined }), 'Example actor').status).toBe('unavailable')
    })
    it('uses maintained TI account-saved search CRUD and keeps it isolated from impersonation', async () => {
        response = () => Response.json({ savedSearches: [{ query: 'Example actor', saved_at: '2026-10-22' }] })
        expect(await api.loadSavedThreatSearches(settings, signal())).toEqual([{ query: 'Example actor', savedAt: '2026-10-22' }])
        expect(calls[0].url).toBe('https://hanasand.com/api/backend/ti/saved-searches')
        await api.changeSavedThreatSearch(settings, 'Example actor', true, signal())
        expect(calls[1].init.method).toBe('POST')
        expect(JSON.parse(String(calls[1].init.body))).toEqual({ query: 'Example actor' })
        await api.changeSavedThreatSearch(settings, 'Example actor', false, signal())
        expect(calls[2].init.method).toBe('DELETE')
        expect(new URL(calls[2].url).searchParams.get('query')).toBe('Example actor')
        await expect(api.changeSavedThreatSearch({ ...settings, impersonationToken: 'synthetic-other-view' }, 'Example actor', true, signal())).rejects.toThrow('own account')
        expect(calls).toHaveLength(3)
        expect(api.threatAccountKey(settings)).not.toBe(api.threatAccountKey({ ...settings, userId: 'other-user' }))
    })
    it('caps automatic refresh at five attempts per explicit query and cancels pending budgets', () => {
        const budget = new api.ThreatRefreshBudget()
        expect(budget.take('Example actor')).toBe(false)
        budget.start('Example actor')
        expect(budget.take('Different actor')).toBe(false)
        for (let attempt = 0; attempt < 5; attempt++) expect(budget.take(' example ACTOR ')).toBe(true)
        expect(budget.take('Example actor')).toBe(false)
        budget.start('Example actor')
        expect(budget.take('Example actor')).toBe(true)
        budget.cancel()
        expect(budget.take('Example actor')).toBe(false)
        budget.start('Different actor')
        expect(budget.take('Example actor')).toBe(false)
        expect(budget.take('Different actor')).toBe(true)
    })
    it('rejects insecure URLs and reports service errors without raw response rendering', async () => {
        await expect(api.searchThreatIntel({ ...settings, siteBaseUrl: 'http://example.test' }, 'Example actor', signal())).rejects.toThrow('secure TI website')
        response = () => Response.json({ error: { message: 'Access denied' } }, { status: 403 })
        await expect(api.searchThreatIntel(settings, 'Example actor', signal())).rejects.toThrow('Access denied')
        response = () => Response.json({ message: 'Route not found' }, { status: 404 })
        await expect(api.searchThreatIntel(settings, 'Example actor', signal())).rejects.toThrow('temporarily unavailable')
        for (const url of ['javascript:alert(1)', 'https://user:password@example.test', 'http://example.test', 'not a url']) expect(api.safeEvidenceUrl(url)).toBeNull()
    })
})

it('native actor handoffs prefill without submitting and hidden searches stop refreshing', () => {
    const source = readFileSync(new URL('../screens/ThreatSearchScreen.tsx', import.meta.url).pathname, 'utf8')
    expect(source).toContain('useState(initialQuery)')
    expect(source).toContain('active.current = focused && foreground')
    expect(source).toContain('AppState.addEventListener(\'change\'')
    expect(source).toContain('if (!active.current) return')
    expect(source).toContain('request.current?.abort(); mutation.current?.abort()')
    expect(source.slice(source.indexOf('function pause()'), source.indexOf('useEffect(', source.indexOf('function pause()')))).not.toMatch(/setResult|setSaved\(/)
    expect(source).not.toContain('void search(initialQuery)')
})

it('saved-search feedback reports current timeouts but ignores callbacks from hidden or previous visits', () => {
    const current = { visible: true, generation: 2, currentGeneration: 2, currentRequest: true, aborted: false }
    expect(api.savedSearchMutationOutcome(current)).toBe('apply')
    expect(api.savedSearchMutationOutcome({ ...current, aborted: true })).toBe('unconfirmed')
    for (const change of [{ visible: false }, { currentGeneration: 3 }, { currentRequest: false }])
        expect(api.savedSearchMutationOutcome({ ...current, ...change, aborted: true })).toBe('ignore')
})
it('actor search scope changes with either impersonation state, session, API or account', async () => {
    for (const change of [{ siteBaseUrl: 'https://other.invalid' }, { apiBaseUrl: 'https://other.invalid/api' }, { userId: 'other' }, { authToken: 'other' }, { selectedOrganizationId: 'org' }, { impersonationToken: 'imp' }, { impersonatingUserId: 'other' }])
        expect(api.threatAccountKey({ ...settings, ...change })).not.toBe(api.threatAccountKey(settings))
    await expect(api.changeSavedThreatSearch({ ...settings, impersonatingUserId: 'other' }, 'Example actor', true, new AbortController().signal)).rejects.toThrow('own account')
    expect(calls).toHaveLength(0)
})
