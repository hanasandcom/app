import { expect, test } from 'bun:test'
import { recognizeSpeech, speechLocales, speechScore } from './whisper-recognition'

const sample = (language: string, confidence: number, result = 'speech') => ({ language, confidence, result, isAborted: false })
test('accepts device speech languages independently of UI language', () => {
    expect(speechLocales(['nb-NO', 'no', 'nn', 'ja-JP', 'zh-Hant', 'fr_CA', 'ar', 'xx'])).toEqual(['no', 'ja', 'zh', 'fr', 'ar'])
})
test('a high-confidence language switch does not require a retry', async () => {
    const calls: string[] = []
    const result = await recognizeSpeech(async code => { calls.push(code); return sample('ja', 0.92) }, ['en'], true, false)
    expect(result.language).toBe('ja')
    expect(calls).toEqual(['auto'])
})
test('low confidence long whispers consider both previous language and phone preferences', async () => {
    const result = await recognizeSpeech(async code => sample(code, code === 'fr' ? 0.9 : 0.25), ['en', 'fr-CA'], true, false)
    expect(result.language).toBe('fr')
})
test('never promotes an empty candidate or a non-speech annotation', async () => {
    expect(speechScore(sample('en', 1, '[Music]'))).toBe(0)
    const result = await recognizeSpeech(async code => code === 'auto' ? sample('de', 0.65) : sample('en', 0.99, ''), ['en'], true, true)
    expect(result.language).toBe('de')
})

test('rejects hallucination loops and punctuation while allowing non-Latin speech', () => {
    for (const text of ['...', '♪', 'Kandeeveveveveveveveveve', 'Hva er det du skatt? -Hva er det du skatt?']) {
        expect(speechScore(sample('no', 0.95, text))).toBe(0)
    }
    for (const text of ['写真を見せてください', 'افتح الصور', 'मेरी तस्वीरें', '你好']) {
        expect(speechScore(sample('auto', 0.95, text))).toBe(0.95)
    }
})

test('accepts borderline whispers only with matching words in the second window', async () => {
    const run = (other: string) => recognizeSpeech(async (_, verify) =>
        sample('en', 0.68, verify ? other : 'Open my photos.'), ['en'], true, true)
    expect((await run('open my photos!')).corroborated).toBe(true)
    expect((await run('open my files!')).corroborated).toBeUndefined()
    expect((await run('')).corroborated).toBeUndefined()
})
