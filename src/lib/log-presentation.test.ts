import { expect, test } from 'bun:test'
import { presentHttpError, presentLog } from './log-presentation'

test('titles historical JSON by request and preserves its full structured message', () => {
    const message = { req: { method: 'GET', url: '/api/auth/token/eirikhanasand?debug=1' }, msg: 'incoming request' }
    const log = presentLog({ normalized: { service: 'identity', message: JSON.stringify(message) } })
    expect(log.title).toBe('Token Authentication • eirikhanasand')
    expect(log.body).toBe(JSON.stringify(message, null, 2))
    expect(log.structured).toBe(true)
})

test('keeps malformed JSON and plain messages readable', () => {
    expect(presentLog({ message: '{incomplete' })).toMatchObject({ body: '{incomplete', structured: false })
    expect(presentLog({ normalized: { message: 'Worker restarted' } }).title).toBe('Worker restarted')
})

test('describes the failing operation and preserves HTTP families for earlier errors', () => {
    expect(presentHttpError({ status_code: 409, method: 'GET', path: '/api/vms/internal/minecraft-dev/status' }))
        .toMatchObject({ family: 4, title: 'Virtual machine status • minecraft-dev' })
    expect(presentHttpError({ status_code: 503, method: 'POST', path: '/api/vm' }))
        .toMatchObject({ family: 5, title: 'Create virtual machine' })
})
