import { expect, test } from 'bun:test'
import { callLanguage, callStyle, callTranscript, spokenReply } from './call-reply'

test('speech omits code blocks, link destinations and markdown without editing the chat', () => {
    const reply = { message: '**Done**. [Details](https://example.org)\n```sh\nls\n```' }
    expect(spokenReply(reply, 'en')).toBe('Done. Details')
    expect(reply.message).toContain('https://example.org')
})

test('a long answer stays readable in chat and speech stops at a sentence', () => {
    expect(spokenReply({ message: 'Ferdig. ' + 'Mer tekst. '.repeat(100) }, 'nb')).toMatch(/^Ferdig\..{1,360} Detaljene ligger i chatten\.$/)
})

test('a card-only answer does not read out a private message body', () => {
    expect(spokenReply({ message: '', artifacts: [{ type: 'mail_message', data: { messageId: 'a', mailboxUser: 'b', from: [], to: [], subject: 'Photos', text: 'Private', attachments: [] } }] }, 'en')).toBe('Photos')
    expect(spokenReply({ message: '' }, 'es')).toBe('Dejé los detalles en el chat.')
})

test('each turn uses the detected language independently of the UI', () => {
    expect(['en', 'no', 'nb-NO', 'es', 'fr', ''].map(code => callLanguage(code, 'es'))).toEqual(['en', 'nb', 'nb', 'es', 'fr', 'es'])
    expect(callTranscript('[Music]')).toBe('')
    expect(callTranscript('  Stopp den øverste.  ')).toBe('Stopp den øverste.')
})

test('localized speech uses confirmed VM replies and never upgrades an uncertain result', () => {
    const toolUses = [{ name: 'VM', state: 'completed' as const, targets: [{ id: '1', name: 'Demo', type: 'vm' as const }] }]
    expect(spokenReply({ message: 'Started VM Demo.\n\nDetails', toolUses }, 'nb')).toBe('Startet Demo.')
    expect(spokenReply({ message: 'Stopped Demo.', toolUses }, 'es')).toBe('He detenido Demo.')
    expect(spokenReply({ message: 'Could not confirm the state of Demo.', toolUses }, 'en')).toContain('Could not confirm')
})

test('voice output follows explicit call preferences without reacting to mentions', () => {
    for (const request of ['Please whisper back.', 'Kan du hviske?', 'Susurra, por favor.']) expect(callStyle(request)).toBe('whisper')
    for (const request of ['Stop whispering!', 'Snakk normalt.', 'Habla normal.']) expect(callStyle(request)).toBe('normal')
    for (const request of ['Match my voice', 'Hvisk når jeg hvisker', 'Susurra cuando susurre']) expect(callStyle(request)).toBe('auto')
    expect(callStyle('What does whisper mean?')).toBeUndefined()
    expect(callStyle('Do not speak normally')).toBeUndefined()
})
