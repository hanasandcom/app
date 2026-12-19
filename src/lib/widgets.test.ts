import { expect, test } from 'bun:test'
import { layoutPrompt, parseLayout, widgetRequest, type Snapshot } from './widgets'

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
