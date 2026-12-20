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

const local = (result: string, minimum = 0.77) => Promise.resolve({ language: 'no', confidence: '0.82', minimum: String(minimum), result })
test('installed dictation can recover a whisper lost as background music', async () => {
    const text = 'Kan du åpne bildene mine'
    const output = await recognizeSpeech(async () => sample('en', 0.44, '(music)'), ['nb-NO'], true, true, local(text))
    expect(output.result).toBe(text)
    expect(output.language).toBe('no')
})
test('low-confidence dictation or missing assets do not override a language switch', async () => {
    for (const pending of [local('Ring', 0.34), Promise.resolve({}), Promise.resolve(undefined)]) {
        const result = await recognizeSpeech(async () => sample('ja', 0.89, '写真を見せてください'), ['no'], true, true, pending)
        expect(result.language).toBe('ja')
    }
})
test('conflicting actions, names and negations are never corroborated', async () => {
    for (const text of ['ikke start vm-1', 'start vm-2', 'start vm 1', 'stopp vm-1']) {
        const result = await recognizeSpeech(async () => sample('no', 0.9, 'start vm-1'), ['nb'], true, true, local(text))
        expect(speechScore(result)).toBe(0)
        expect(result.corroborated).toBeUndefined()
    }
})
test('a plausible but unstable whisper must not be sent', async () => {
    const result = await recognizeSpeech(async (_, verify) => sample('en', 0.747, verify ? 'venison' : 'any son'), [], true, true)
    expect(result.corroborated).toBeUndefined()
    expect(speechScore(result)).toBeLessThan(0.8)
})
test('a one-word fragment cannot replace a longer whisper on confidence alone', async () => {
    const result = await recognizeSpeech(async () => sample('en', 0.41, 'Hi chat'), ['nb'], true, true, local('Hei', 0.82))
    expect(speechScore(result)).toBeLessThan(0.8)
})
test('a repeated mistake in a long passage does not qualify as brief agreement', async () => {
    const result = await recognizeSpeech(async () => sample('en', 0.747,
        'He frequently exchanges them for cattle or for any son.'), ['en'], true, false)
    expect(result.corroborated).toBeUndefined()
})
