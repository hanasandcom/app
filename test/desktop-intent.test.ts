import { expect, test } from 'bun:test'
import { desktopControlPromptFromText } from '../src/lib/desktop-intent'

test('ordinary requests stay in the shared assistant', () => {
    for (const text of ['Show me the photoshoot mail', 'Search my inbox', 'Open the email about my Mac',
        'Start VM x', 'Show my hosts', 'Visit example.org', 'Show mail about an issue on this Mac yesterday']) {
        expect(desktopControlPromptFromText(text)).toBe('')
    }
})

test('explicit Mac control still works', () => {
    expect(desktopControlPromptFromText('Mac Codex: open Notes')).toBe('open Notes')
    expect(desktopControlPromptFromText('codex: run tests')).toBe('run tests')
    expect(desktopControlPromptFromText('Open Notes on my Mac')).toBe('Open Notes on my Mac')
})
