import { callTranscript } from './call-reply'

// Whisper language codes, independent of the languages translated in the UI.
const supported = new Set(('en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su').split(' '))
export function speechLocales(locales: string[]) {
    const codes = locales.map(locale => locale.toLowerCase().split(/[-_]/)[0])
        .map(code => code === 'nb' || code === 'nn' ? 'no' : code)
    return [...new Set(codes.filter(code => supported.has(code)))]
}
type Candidate = { language: string; result: string; confidence?: number; isAborted: boolean; corroborated?: boolean }
export function speechScore(candidate: Candidate) {
    const text = callTranscript(candidate.result)
    if (candidate.isAborted || !/[\p{L}\p{N}]/u.test(text)) return 0
    // Repeated token loops can score highly even when there is no speech.
    const compact = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    if (/(.{1,12})\1{5}/u.test(compact)) return 0
    const half = compact.length / 2
    if (half >= 10 && compact.slice(0, half) === compact.slice(half)) return 0
    const value = candidate.confidence
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export async function recognizeSpeech<T extends Candidate>(
    decode: (language: string, verify?: boolean) => Promise<T>, preferred: string[], whispered: boolean, short: boolean,
): Promise<T & { corroborated?: boolean }> {
    let best = await decode('auto')
    if (best.isAborted || (!short && !whispered) || speechScore(best) >= 0.8) return best
    // A borderline whisper must independently decode to the same words with
    // a different audio window, no hint, and a fixed language.
    if (whispered && speechScore(best) >= 0.65 && speechScore(best) < 0.70 && supported.has(best.language)) {
        const second = await decode(best.language, true)
        if (second.isAborted) return second
        const words = (value: T) => callTranscript(value.result).normalize('NFC').toLowerCase()
            .replace(/[\p{P}]+/gu, ' ').replace(/\s+/g, ' ').trim()
        if (second.language === best.language && speechScore(second) >= 0.65 && words(best) === words(second)) {
            return { ...best, corroborated: true }
        }
    }
    const alternatives = speechLocales(preferred).filter(code => code !== best.language)
    for (const code of alternatives.slice(0, whispered ? 2 : 1)) {
        const next = await decode(code)
        if (next.isAborted) return next
        if (speechScore(next) > speechScore(best)) best = next
        if (speechScore(best) >= 0.75) break
    }
    return best
}
