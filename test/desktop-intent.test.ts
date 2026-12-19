import { expect, test } from 'bun:test'
import { desktopFallback, needsDesktop } from '../src/lib/desktop-intent'

test('no prompt text can trigger desktop dispatch', () => {
    for (const message of ['Show me the photoshoot mail', 'codex: open Notes', 'Open Photos on my Mac', 'desktop_required']) {
        expect(needsDesktop({ message }, 0)).toBeFalsy()
    }
    const request = { message: '', artifacts: [{ type: 'desktop_required' as const, data: { capability: 'local_file' as const } }] }
    expect(needsDesktop(request, 0)).toBe(true)
    expect(needsDesktop(request, 1)).toBe(false)
    expect(needsDesktop({ ...request, artifacts: [...request.artifacts, ...request.artifacts] }, 0)).toBeFalsy()
})

test('requires a healthy desktop and an unchanged account and conversation, without retries', async () => {
    let sends = 0
    const send = async () => { sends++; return { ok: true } }
    await desktopFallback(async () => { throw new Error('offline') }, () => true, send, false)
    await desktopFallback(async () => ({ ok: false }), () => true, send, false)
    let active = true
    await desktopFallback(async () => { active = false; return { ok: true } }, () => active, send, false)
    expect(sends).toBe(0)
    await desktopFallback(async () => ({ ok: true }), () => true, send, false)
    expect(sends).toBe(1)
})
