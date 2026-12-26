import { expect, test } from 'bun:test'
import { siteNavigation } from '../data/site-navigation'
import { widgetPage, widgetDiagnostics, layoutPrompt, parseLayout, widgetRequest, type Snapshot } from './widgets'

const data: Snapshot = {
    scope: 'a', updated: 10,
    machines: [{ id: 'a-1', name: 'alpha', status: 'running' }, { id: 'a-2', name: 'beta', status: 'stopped' }],
    layouts: [{ id: 'existing', title: 'Today', tiles: [{ kind: 'page', value: 'Mail' }] }],
    headlines: [{ title: 'Example', detail: 'Today' }],
}
const routes = [{ label: 'Mail', path: '/mail' }, { label: 'Logout', path: '/logout' }]
const parse = (...tiles: unknown[]) => parseLayout(JSON.stringify({ title: 'Today', tiles }), data, routes, 'new')
const tap = (action: string, target: string, scope = 'a', time = 1000) => widgetRequest(JSON.stringify({ id: 'event', action, target, scope, time }), data, 32000)

test('layout updates preserve selection and bind a name to one scoped machine', () => {
    expect(parse({ kind: 'vm', value: 'beta' }, { kind: 'call' }, { kind: 'feed' }, { kind: 'images' })).toEqual({
        id: 'existing', title: 'Today', tiles: [{ kind: 'vm', value: 'a-2' }, { kind: 'call' }, { kind: 'feed' }, { kind: 'images' }],
    })
})
test('reject unknown actions, unsafe routes, missing machines and oversized layouts', () => {
    for (const bad of [{ kind: 'vm', value: 'alph' }, { kind: 'page', value: 'Logout' }, { kind: 'page', value: 'https://example.com' }, { kind: 'shell' }]) {
        expect(parse({ kind: 'call' }, bad)).toBeUndefined()
    }
    expect(parse(...Array(5).fill({ kind: 'feed' }))).toBeUndefined()
    expect(parse()).toBeUndefined()
})
test('design context carries labels without internal identifiers', () => {
    const prompt = layoutPrompt('make a widget', data, routes)
    expect(prompt).toContain('alpha')
    expect(prompt).toContain('Mail')
    for (const secret of ['a-1', 'existing"', 'Logout', 'scope']) expect(prompt).not.toContain(secret)
})
test('dispatch exact fresh targets only', () => {
    expect(tap('start', 'a-2', 'a', 31000)?.action).toBe('start')
    expect(tap('stop', 'a-1', 'a', 31000)?.action).toBe('stop')
    expect(tap('restart', 'a-1', 'a', 31000)?.action).toBe('restart')
    expect(tap('start', 'a-2')).toBeUndefined()
    expect(tap('start', 'a-2', 'other', 31000)).toBeUndefined()
    expect(tap('start', 'a-1', 'a', 31000)).toBeUndefined()
    expect(tap('delete', 'a-1', 'a', 31000)).toBeUndefined()
    expect(tap('restart', 'alpha', 'a', 31000)).toBeUndefined()
})
test('only current headlines, routes and calls can be opened', () => {
    expect(tap('call', '', 'a', 31999)?.action).toBe('call')
    expect(tap('intel', 'Example', 'a', 31999)?.action).toBe('intel')
    expect(tap('page', 'Mail', 'a', 31999)?.action).toBe('page')
    expect(tap('page', 'Other', 'a', 31999)).toBeUndefined()
})

test('designs an automatic monitor or a pinned VM with a bounded log count', () => {
    expect(parse({ kind: 'watch' })?.tiles).toEqual([{ kind: 'watch', lineCount: 3 }])
    expect(parse({ kind: 'vm', value: 'alpha', lineCount: 2 })?.tiles[0]).toEqual({ kind: 'vm', value: 'a-1', lineCount: 2 })
    expect(parse({ kind: 'watch', value: 'alpha' })).toBeUndefined()
    for (const lineCount of [4, -1, 1.5, '3']) expect(parse({ kind: 'watch', lineCount })).toBeUndefined()
})
test('auto selection follows server priority and cannot introduce unauthorized targets', () => {
    const machines = data.machines
    const report = { checkedAt: new Date().toISOString(), partial: false, worst: 'alpha',
        machines: [{ name: 'alpha', severity: 'critical', lines: ['1', '2', '3', '4'] }, { name: 'beta', severity: 'warning', lines: ['5'] }] }
    expect(widgetDiagnostics(report, machines)?.worst).toBe('a-1')
    expect(widgetDiagnostics(report, machines)?.machines[0].lines).toHaveLength(3)
    expect(widgetDiagnostics({ ...report, worst: 'beta' }, machines)?.worst).toBe('a-2')
    expect(widgetDiagnostics(report, machines.slice(1))).toMatchObject({ worst: null, partial: true })
    expect(widgetDiagnostics({ ...report, worst: null }, machines)?.worst).toBeNull()
    expect(widgetDiagnostics({ ...report, checkedAt: 'invalid' }, machines)).toBeUndefined()
})

test('old widget labels resolve only to available native pages', () => {
    const pages = siteNavigation('test')
    for (const [label, path] of Object.entries({
        Repositories: '/projects', 'Actor Profiles': '/findings/actors', Activity: '/organizations/events',
        'Organization Settings': '/organizations', 'Load Testing': '/test', Search: '/logs', Hosts: '/vms',
    })) {
        expect(widgetPage(pages, label)?.path).toBe(path)
        expect(widgetPage(routes, label)).toBeUndefined()
    }
})

test('legacy Overview tiles and Organizations tiles have separate targets', () => {
    const pages = siteNavigation('test')
    expect(widgetPage(pages, 'Overview')?.path).toBe('/organizations')
    expect(widgetPage(pages, 'Organizations')?.path).toBe('/management/organizations')
    expect(widgetPage(siteNavigation('test', {}), 'Organizations')).toBeUndefined()
})
