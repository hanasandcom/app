import { expect, test } from 'bun:test'
import { visibleVmIds } from './chat-vm'
test('sends the active VM filter without rewriting the user’s instruction', () => {
    const targets = Array.from({ length: 94 }, (_, i) => ({ type: 'vm' as const, name: 'test-' + i, id: String(i) }))
    const turn = { role: 'assistant', id: 'message', toolActivities: [{ id: 'list', label: 'Checking', targets }] }
    expect(visibleVmIds(turn, new Map())).toHaveLength(94)
    expect(visibleVmIds(turn, new Map([['message:list', targets.slice(10, 12)]]))).toEqual(['10', '11'])
    expect(visibleVmIds(turn, new Map([['message:list', []]]))).toEqual([])
    expect(visibleVmIds({ ...turn, role: 'user' }, new Map())).toBeUndefined()
})
