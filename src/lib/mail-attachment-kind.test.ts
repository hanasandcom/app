import { expect, test } from 'bun:test'
import { attachmentKind } from './mail-attachment-kind'

test('collapsed mail attachments reflect all local and linked files', () => {
    const file = (name: string, type = 'application/octet-stream') => ({ name, type })
    expect(attachmentKind([], false)).toBeUndefined()
    expect(attachmentKind([], true)).toBe('image')
    expect(attachmentKind([file('a.PNG')], true)).toBe('image')
    expect(attachmentKind([file('a.zip'), file('b', 'application/zip')], false)).toBe('archive')
    expect(attachmentKind([file('a.PDF'), file('b', 'application/pdf')], false)).toBe('pdf')
    expect(attachmentKind([file('b.pdf')], true)).toBe('mixed')
    expect(attachmentKind([file('a.zip'), file('b.pdf')], false)).toBe('mixed')
})
