import { expect, test } from 'bun:test'
import { resolveVmStart } from './chat-vm'
test('positional commands use the visible order and never guess a missing target', () => {
    const rows = Array.from({ length: 94 }, (_, i) => ({ type: 'vm' as const, name: 'test-' + i, id: String(i), state: 'STOPPED' }))
    expect(resolveVmStart('start den øverste', rows)?.prompt).toBe('Start den VM test-0')
    expect(resolveVmStart('start the top one', rows.slice(10))?.prompt).toBe('Start VM test-10')
    expect(resolveVmStart('start the last VM', rows)?.prompt).toBe('Start VM test-93')
    expect(resolveVmStart('start den øverste', [])).toBeNull()
    expect(resolveVmStart('start den øverste', [{ ...rows[0], canManage: false }])).toBeNull()
    expect(resolveVmStart('do not start the top one', rows)).toBeUndefined()
})
