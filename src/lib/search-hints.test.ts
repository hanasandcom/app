import { expect, test } from 'bun:test'
import { searchHints } from './search-hints'

test('idle hint types the first example, holds it and backspaces before switching', () => {
    const frames = searchHints()
    const next = () => frames.next().value
    expect(next()).toEqual({ text: 'Threat actor, company or CVE', delay: 3000 })
    for (const text of ['A', 'AP', 'APT', 'APT2', 'APT29']) expect(next()).toEqual({ text, delay: 55 })
    expect(next()).toEqual({ text: 'APT29...', delay: 3000 })
    for (const text of ['APT29', 'APT2', 'APT', 'AP', 'A', '']) expect(next()).toEqual({ text, delay: 32 })
    expect(next()).toEqual({ text: 'M', delay: 55 })
})

test('examples cycle through actors, companies and CVEs, then repeat', () => {
    const examples = []
    for (const frame of searchHints()) {
        if (frame.text.endsWith('...')) examples.push(frame.text)
        if (examples.length === 7) break
    }
    expect(examples).toEqual(['APT29...', 'Microsoft...', 'CVE-2021-44228...', 'Lazarus Group...', 'Apple...', 'CVE-2024-3094...', 'APT29...'])
})
