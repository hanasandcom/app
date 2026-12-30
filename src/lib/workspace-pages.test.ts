import { beforeEach, describe, expect, it, mock } from 'bun:test'
import type { AppSettings } from '../types'
import { workspacePageDefinition, type WorkspaceSection } from '../data/site-navigation'

const originalFetch = globalThis.fetch
const publicRequests: Array<{ url: string; init?: RequestInit }> = []
const requests: Array<{ settings: AppSettings; url: string; init: RequestInit }> = []
let response = () => Response.json({ checks: [] })
mock.module('lucide-react-native', () => ({ Timer: () => null, Clock: () => null, ChevronDown: () => null, TriangleAlert: () => null, Plus: () => null, ExternalLink: () => null, File: () => null, User: () => null, HardDrive: () => null, Search: () => null, X: () => null, ChevronLeft: () => null }))
mock.module('./api', () => ({ apiFetch: async (settings: AppSettings, url: string, init: RequestInit) => { requests.push({ settings, url, init }); return response() } }))
mock.module('@react-navigation/native', () => ({ useIsFocused: () => true }))
mock.module('react-native', () => ({ ActivityIndicator: () => null, useWindowDimensions: () => ({ height: 800 }), Animated: {}, AppState: {}, BackHandler: {}, Pressable: () => null, Text: () => null, TextInput: () => null, View: () => null }))
mock.module('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, left: 0, right: 0, bottom: 0 }) }))
mock.module('../components/LocalizedText', () => ({ Text: () => null }))
mock.module('../components/VoiceTextInput', () => ({ VoiceTextInput: () => null }))
mock.module('../screens/PublicStatusScreen', () => ({ PublicStatusScreen: () => null }))
mock.module('../components/ui', () => ({ GlassCard: () => null, InlineNotice: () => null, PillButton: () => null, Screen: () => null, SectionTitle: () => null }))
mock.module('../theme/context', () => ({ useAppTheme: () => ({}) }))
const { workspaceFiles, repositoryResultCount, workspaceRequestUrl, fetchWorkspaceSection, workspaceRows, workspaceChecksNeedingAttention, workspaceSectionNotice, workspaceFieldValue, workspaceDetailRow } = await import('../screens/WorkspacePageScreen')
const settings = { apiBaseUrl: 'https://api.example.test/api', siteBaseUrl: 'https://site.example.test', userId: 'synthetic-user', authToken: 'synthetic-token', selectedOrganizationId: 'synthetic-org', impersonationToken: '' } as AppSettings
beforeEach(() => { globalThis.fetch = originalFetch; publicRequests.length = 0; requests.length = 0; response = () => Response.json({ checks: [] }) })

describe('maintained workspace API contracts', () => {
    it('selects the requested incident and aliases from the full standalone response', () => {
        const section = workspacePageDefinition('/status')!.sections.find(item => item.listPath === 'incidents')!
        const first = { id: 'first', title: 'First' }
        const second = { id: 'second', title: 'Second', aliases: ['previous-id'] }
        expect(workspaceDetailRow({ incidents: [first, second] }, section, 'second')).toEqual(second)
        expect(workspaceDetailRow({ incidents: [first, second] }, section, 'previous-id')).toEqual(second)
        expect(workspaceDetailRow({ incidents: [first, second] }, section, 'absent')).toEqual({})
    })
    it('requests the full status API, deduplicatable across all sections, and preserves more than seven checks', async () => {
        const sections = workspacePageDefinition('/status')!.sections
        const checks = Array.from({ length: 23 }, (_, index) => ({ service: `service-${index}`, check_name: `Check ${index}`, status: 'up', checked_at: new Date().toISOString() }))
        globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => { publicRequests.push({ url: String(url), init }); return Response.json({ checks }) }) as typeof fetch
        expect(new Set(sections.map(section => workspaceRequestUrl(settings, section))).size).toBe(1)
        const services = sections.find(section => section.listPath === 'checks')!
        const payload = await fetchWorkspaceSection(settings, services, new AbortController().signal)
        expect(new URL(publicRequests[0].url).pathname).toBe('/api/status')
        expect(new URL(publicRequests[0].url).searchParams.get('dashboard')).toBe('true')
        expect(publicRequests[0].init?.signal).toBeInstanceOf(AbortSignal)
        expect(new URL(publicRequests[0].url).origin).toBe('https://status.hanasand.com')
        expect(new URL(publicRequests[0].url).searchParams.has('organizationId')).toBe(false)
        expect(publicRequests[0].init?.credentials).toBe('omit')
        expect(new Headers(publicRequests[0].init?.headers).get('Authorization')).toBeNull()
        expect(workspaceRows(payload, services)).toHaveLength(23)
        expect(services.titlePath).toBe('check_name')
    })

    it('reports unavailable and stale monitoring honestly without discarding last evidence', () => {
        const definition = workspacePageDefinition('/status')!.sections[1]
        const now = Date.parse('2026-10-22T12:00:00Z')
        const check = { service: 'core', check_name: 'API', status: 'up', checked_at: '2026-10-22T11:59:00Z' }
        expect(workspaceSectionNotice({ monitoring: 'live', checks: [check] }, definition, now)).toBeUndefined()
        const stale = { monitoring: 'live', checks: [{ ...check, checked_at: '2026-10-22T11:50:00Z' }] }
        expect(workspaceSectionNotice(stale, definition, now)).toContain('last received evidence')
        expect(workspaceRows(stale, definition)).toHaveLength(1)
        expect(workspaceSectionNotice({ monitoring: 'unavailable', checks: [check] }, definition, now)).toContain('unavailable')
        expect(workspaceSectionNotice({ monitoring: 'live', checks: [] }, definition, now)).toContain('unavailable')
    })

    it('prioritizes down and degraded checks for the status overview', () => {
        const checks = workspaceChecksNeedingAttention([
            { check_name: 'Healthy', status: 'up', latency_ms: 3 },
            { check_name: 'Slow warning', status: 'degraded', latency_ms: 800 },
            { check_name: 'Down API', status: 'down', latency_ms: 300 },
            { check_name: 'Slow down', status: 'down', latency_ms: 900 },
        ])
        expect(checks.map(check => check.check_name)).toEqual(['Slow down', 'Down API', 'Slow warning'])
    })

    it('retries one transient idempotent menu read and keeps authorization failures final', async () => {
        let calls = 0
        response = () => ++calls === 1
            ? Response.json({ error: 'Temporarily unavailable.' }, { status: 503 })
            : Response.json({ items: [{ id: 'recovered' }] })
        const section: WorkspaceSection = { label: 'Records', endpoint: 'records', listPath: 'items', fields: [] }
        await expect(fetchWorkspaceSection(settings, section, new AbortController().signal)).resolves.toEqual({ items: [{ id: 'recovered' }] })
        expect(requests).toHaveLength(2)

        requests.length = 0
        response = () => Response.json({ error: 'Denied' }, { status: 403 })
        await expect(fetchWorkspaceSection(settings, section, new AbortController().signal)).rejects.toThrow('Denied')
        expect(requests).toHaveLength(1)
    })

    it('does not retry an expensive log query that already timed out', async () => {
        const section = workspacePageDefinition('/logs')!.sections[0]
        response = () => Response.json({ error: 'Search took too long. Narrow the time range or add a service filter.' }, { status: 503 })
        await expect(fetchWorkspaceSection(settings, section, new AbortController().signal)).rejects.toThrow('Search took too long')
        expect(requests).toHaveLength(1)
    })

    it('retries one transient network failure for a read-only menu section', async () => {
        let calls = 0
        response = () => {
            if (++calls === 1) throw new TypeError('Network request failed')
            return Response.json({ items: [] })
        }
        const section: WorkspaceSection = { label: 'Records', endpoint: 'records', listPath: 'items', fields: [] }
        await expect(fetchWorkspaceSection(settings, section, new AbortController().signal)).resolves.toEqual({ items: [] })
        expect(requests).toHaveLength(2)
    })

    it('loads an incident by its encoded ID and shows only explicit timeline fields', () => {
        const incident = workspacePageDefinition('/status')!.sections.find(section => section.listPath === 'incidents')!
        const url = new URL(workspaceRequestUrl(settings, incident, 'incident/a?b'))
        expect(url.searchParams.get('incident')).toBe('incident/a?b')
        expect(incident.detailObjectPath).toBe('incidents')
        expect(workspaceFieldValue({ updates: [{ at: '2026-10-22', status: 'resolved', message: 'Recovered', token: 'do-not-render' }] }, ['Updates', 'updates', 'updates'])).toBe('2026-10-22 · resolved · Recovered')
    })

    it('uses signed direct API requests and rows/cursor/query contracts for all log views', async () => {
        for (const path of ['/logs', '/logs/realtime', '/logs/search']) {
            const definition = workspacePageDefinition(path)!.sections.find(section => section.listPath === 'rows')!
            const url = new URL(workspaceRequestUrl(settings, definition, undefined, 'synthetic search', 'cursor/next'))
            expect(url.origin).toBe('https://api.example.test')
            expect(url.pathname).toBe('/api/logs/search')
            expect(url.searchParams.get('organizationId')).toBe(settings.selectedOrganizationId!)
            await fetchWorkspaceSection(settings, definition, new AbortController().signal, undefined, 'synthetic search', 'cursor/next')
            expect(requests.at(-1)?.url).toBe(url.toString())
            expect(requests.at(-1)?.init.headers).toMatchObject({ Authorization: 'Bearer synthetic-token', id: 'synthetic-user' })
            expect(url.searchParams.get('search')).toBe('synthetic search')
            expect(url.searchParams.get('cursor')).toBe('cursor/next')
            expect(url.searchParams.get('paginate')).toBe('1')
            expect(definition.listPath).toBe('rows')
            expect(workspaceRows({ rows: [{ id: 'log' }], next_cursor: 'next' }, definition)).toEqual([{ id: 'log' }])
            if (path === '/logs/realtime') {
                expect(url.searchParams.get('severity')).toBe('high,critical')
                expect(url.searchParams.has('realtime')).toBe(false)
            }
        }
    })

    it('renders dashboard counters and processing evidence even when the recent event sample is empty', () => {
        const sections = workspacePageDefinition('/logs')!.sections
        const payload = {
            rows: [], counts: [{ severity: 'high', count: 12 }, { severity: 'critical', count: 0 }],
            services: [{ service: 'synthetic-api', count: 12 }], hours: 24,
            generated_at: '2026-10-23T10:00:00Z',
            processing: { updated_at: '2026-10-23T09:59:00Z', last_error: 'Synthetic processing delay', skipped_events: 3, pending_commands: { count: 2 }, catchup: { remaining: 4, processed: 8, last_error: 'Synthetic catchup delay' } },
            secret: 'never-render',
        }
        expect(sections.map(section => section.label)).toEqual(['Overview', 'Severity counts', 'Most active services', 'Recent events'])
        expect(new Set(sections.map(section => workspaceRequestUrl(settings, section, undefined, 'synthetic search'))).size).toBe(2)
        expect(sections[3].endpoint).not.toContain('stats=1')
        for (const section of sections.slice(0, 3)) {
            const params = new URL(workspaceRequestUrl(settings, section, undefined, undefined, 'unused')).searchParams
            expect(params.get('stats')).toBe('1')
            expect(params.has('paginate')).toBe(false)
            expect(params.has('cursor')).toBe(false)
        }
        const overview = workspaceRows(payload, sections[0])[0]
        const fields = Object.fromEntries(sections[0].fields.map(field => [field[0], workspaceFieldValue(overview, field)]))
        expect(fields['Window (hours)']).toBe('24')
        expect(fields['Processing delay']).toBe('Synthetic processing delay')
        expect(fields['Excluded from detection']).toBe('3')
        expect(fields['Pending commands']).toBe('2')
        expect(fields['Catchup remaining']).toBe('4')
        expect(fields['Catchup error']).toBe('Synthetic catchup delay')
        expect(Object.values(fields)).not.toContain('never-render')
        const counts = workspaceRows(payload, sections[1])
        expect(counts).toEqual(payload.counts)
        expect(workspaceFieldValue(counts[1], sections[1].fields[1])).toBe('0')
        expect(workspaceRows(payload, sections[2])).toEqual(payload.services)
        expect(workspaceRows(payload, sections[3])).toEqual([])
        expect(workspaceFieldValue({}, sections[0].fields[2])).toBeNull()
    })

    it('keeps case collection cursors separate and exposes partial-source warnings', () => {
        const sections = workspacePageDefinition('/cases')!.sections
        expect(sections).toHaveLength(2)
        const url = new URL(workspaceRequestUrl(settings, sections[0], undefined, undefined, 'next'))
        expect(url.searchParams.get('collection')).toBe('intelligence')
        expect(url.searchParams.has('page')).toBe(false)
        expect(url.searchParams.get('cursor')).toBe('next')
        expect(workspaceSectionNotice({ warnings: ['Monitoring unavailable', { secret: 'ignored' }] }, sections[0])).toBe('Monitoring unavailable')
    })

    it('preserves tenant scope and intelligence pagination in organization case views', () => {
        for (const path of ['/organizations/events']) {
            const sections = workspacePageDefinition(path)!.sections.filter(section => section.endpoint.startsWith('api/cases'))
            for (const section of sections) {
                const url = new URL(workspaceRequestUrl(settings, section, undefined, undefined, 'next'))
                expect(url.origin).toBe('https://site.example.test')
                expect(url.pathname).toBe('/api/cases')
                expect(url.searchParams.get('organizationId')).toBe('synthetic-org')
                if (url.searchParams.get('collection') === 'intelligence') {
                    expect(url.searchParams.get('page')).toBeNull()
                    expect(url.searchParams.get('cursor')).toBe('next')
                    expect(workspaceRows({ items: [{ id: 'case' }], nextCursor: 'next' }, section)).toEqual([{ id: 'case' }])
                } else {
                    expect(url.searchParams.get('collection')).toBe('monitoring')
                    expect(url.searchParams.get('view')).toBe('summary')
                    expect(url.searchParams.get('cursor')).toBeNull()
                }
            }
        }
    })

    it('preserves organization and impersonation scope and rejects plaintext and malformed payloads', async () => {
        const definition: WorkspaceSection = { label: 'Scoped records', endpoint: 'organizations/:organizationId/items/:userId', listPath: 'items', fields: [] }
        const impersonated = { ...settings, impersonatingUserId: 'other/user', impersonationToken: 'synthetic-impersonation' }
        const url = new URL(workspaceRequestUrl(impersonated, definition))
        expect(url.pathname).toBe('/api/organizations/synthetic-org/items/other%2Fuser')
        expect(url.searchParams.get('organizationId')).toBe('synthetic-org')
        response = () => Response.json({ error: { message: 'Denied' } }, { status: 403 })
        await expect(fetchWorkspaceSection(impersonated, definition, new AbortController().signal)).rejects.toThrow('Denied')
        expect(requests).toHaveLength(1)
        expect(new Headers(requests[0].init.headers).get('x-impersonation-token')).toBe('synthetic-impersonation')
        expect(() => workspaceRequestUrl({ ...settings, apiBaseUrl: 'http://api.example.test' }, definition)).toThrow('HTTPS')
        expect(() => workspaceRows({ items: {} }, definition)).toThrow('invalid list')
        expect(workspaceRows({ items: [{ id: 1 }, null, 2] }, definition)).toEqual([{ id: 1 }])
    })
})

it('uses the same repository tabs and concise counts for both entry paths', () => {
    for (const path of ['/projects', '/repositories', '/shares']) {
        const page = workspacePageDefinition(path)
        expect(page?.path).toBe('/repositories')
        expect(page?.sections.map(section => section.label)).toEqual(['Repositories', 'Files'])
    }
    expect([0, 1, 20].map(repositoryResultCount)).toEqual(['0 results', '1 result', '20 results'])
})

it('loads Errors from the signed API with the selected organization', async () => {
    const section = workspacePageDefinition('/logs/errors')!.sections[0]
    response = () => Response.json({ errors: [{ message: 'Synthetic' }] }) as ReturnType<typeof response>
    const data = await fetchWorkspaceSection(settings, section, new AbortController().signal)
    expect(requests[0].settings).toBe(settings)
    expect(requests[0].url).toBe('https://api.example.test/api/logs/errors?limit=150&organizationId=synthetic-org')
    expect(workspaceRows(data, section)).toEqual([{ message: 'Synthetic' }])
})

it('loads project trees and files using scoped API requests', async () => {
    const [projects, files] = workspacePageDefinition('/projects')!.sections
    const signal = new AbortController().signal
    const file = { id: 'file1', name: 'main.ts', type: 'file' }
    response = () => Response.json({ share: { id: 'root' }, tree: [{ id: 'dir', type: 'folder', children: [file] }] })
    const data = await fetchWorkspaceSection(settings, projects, signal, 'my project') as { tree: unknown }
    expect(workspaceFiles(data.tree)).toEqual([file])
    expect(requests[0].url).toBe('https://api.example.test/api/project/my%20project?organizationId=synthetic-org')
    await fetchWorkspaceSection(settings, files, signal, file.id)
    expect(requests[1].url).toBe('https://api.example.test/api/share/file1?organizationId=synthetic-org')
})

it('polls dedicated Logs for new events with the selected organization and high and critical only', async () => {
    const production = { ...settings, apiBaseUrl: 'https://api.hanasand.com/api' }
    const section = workspacePageDefinition('/logs/realtime')!.sections[0]
    for (const id of ['older', 'newer']) {
        response = () => Response.json({ rows: [{ id, normalized: { severity: 'high' } }] })
        const payload = await fetchWorkspaceSection(production, section, new AbortController().signal)
        const url = new URL(requests.at(-1)!.url)
        expect(url.origin).toBe('https://logs.hanasand.com')
        expect(url.searchParams.get('organizationId')).toBe(settings.selectedOrganizationId!)
        expect(url.searchParams.get('rowsOnly')).toBe('1')
        expect(url.searchParams.get('severity')).toBe('high,critical')
        expect(workspaceRows(payload, section)).toMatchObject([{ id }])
    }
})
