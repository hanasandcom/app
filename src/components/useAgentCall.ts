import { useEffect, useRef, useState } from 'react'
import { Alert, Keyboard, Platform } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { requireOptionalNativeModule } from 'expo-modules-core'
import type { WhisperContext } from 'whisper.rn/index'
import { recognizeSpeech, speechScore } from '../lib/whisper-recognition'
import { callLanguage, callStyle, callTranscript } from '../lib/call-reply'
import type { AppSettings } from '../types'
import { synthesizeCall, transcribeCall } from '../lib/ai-workspace'
import type { AppLanguage } from '../lib/localization'

type Phase = 'connecting' | 'listening' | 'muted' | 'thinking' | 'speaking'
type Event = { id: string; state: Phase | 'ended' | 'preview'; text: string; whispered?: boolean }
const native = Platform.OS === 'ios' ? requireOptionalNativeModule<{
    recognizeWhisper?(audio: string, preferred: string[]): Promise<Record<string, string>>
    preferredLanguages(): string[]
    start(id: string, locale: string): Promise<void>
    end(id: string): Promise<void>
    style(id: string, mode: string): Promise<void>
    cue(id: string, language: string): Promise<void>
    progress(id: string, text: string, language: string): Promise<void>
    audioReply(id: string, text: string, language: string, pcm: string): Promise<void>
    reply(id: string, text: string, language: string): Promise<void>
    addListener(name: 'callState', handler: (event: Event) => void): { remove(): void }
}>('HanasandCall') : null

const labels = {
    en: { connecting: 'Calling…', listening: 'Listening…', muted: 'Muted', thinking: 'Thinking…', speaking: 'Speaking…' },
    nb: { connecting: 'Ringer…', listening: 'Lytter…', muted: 'Dempet', thinking: 'Tenker…', speaking: 'Snakker…' },
    es: { connecting: 'Llamando…', listening: 'Escuchando…', muted: 'Silenciado', thinking: 'Pensando…', speaking: 'Hablando…' },
}

export function useAgentCall(scope: string, language: AppLanguage, send: (text: string, lang: string, vmName?: string) => Promise<string | undefined>, vocabulary: () => Promise<string>, settings: AppSettings) {
    const remote = process.env.EXPO_PUBLIC_SERVER_VOICE === '1'
    const session = useRef(settings)
    session.current = settings
    const transport = useRef<AbortController | undefined>(undefined)
    const [phase, setPhase] = useState<Phase>()
    const call = useRef('')
    const model = useRef<Promise<WhisperContext> | undefined>(undefined)
    function releaseModel() {
        transport.current?.abort()
        transport.current = undefined
        const previous = model.current
        model.current = undefined
        void previous?.then(context => context.release()).catch(() => {})
    }
    const report = useRef<((label: string) => void) | undefined>(undefined)
    const hints = useRef('')
    const latest = useRef(send)
    latest.current = send
    useEffect(() => {
        if (!native) return
        let previousLanguage: string | undefined
        const locales = native.preferredLanguages?.() ?? []
        async function transcribe(context: WhisperContext, audio: string, whispered = false) {
            // 16 kHz mono PCM16, 320 samples per encoder frame and extra context for low-energy speech.
            const audioCtx = Math.min(1500, Math.max(whispered ? 512 : 256, Math.ceil(audio.length * 3 / 2560) + (whispered ? 240 : 50)))
            const short = audio.length < 100000
            const options = {
                audioCtx, noTimestamps: whispered,
                prompt: (whispered ? audio.length < 72000 : short)
                    ? 'Hanasand AI, Chat, VM.' : whispered ? undefined : hints.current || undefined,
                ...(whispered || short ? { beamSize: 3 } : {}), temperature: 0, temperatureInc: 0, bestOf: 1, maxThreads: 5,
            }
            const preferences = [previousLanguage || '', ...locales, language]
            const local = whispered ? native?.recognizeWhisper?.(audio, preferences).catch(() => undefined) : undefined
            return recognizeSpeech((code, verify) => context.transcribeData(audio, {
                ...options, language: code,
                ...(verify ? { audioCtx: Math.max(384, audioCtx - 128) } : {}),
                ...(whispered && code !== 'auto' ? { prompt: undefined } : {}),
            }).promise, preferences, whispered, short, local)
        }
        let draft: { audio: string; result: ReturnType<typeof transcribe> } | undefined
        let decoding = false
        const subscription = native.addListener('callState', async ({ id, state, text, whispered }) => {
            if (!id || id !== call.current) return
            if (state === 'preview') {
                if (remote || decoding) return
                const context = await model.current?.catch(() => undefined)
                if (!context || call.current !== id || decoding) return
                decoding = true
                const result = transcribe(context, text, whispered)
                draft = { audio: text, result }
                void result.catch(() => { if (draft?.result === result) draft = undefined }).finally(() => { decoding = false })
                return
            }
            if (state === 'ended') {
                draft = undefined
                call.current = ''
                previousLanguage = undefined
                releaseModel()
                setPhase(undefined)
                if (text) Alert.alert('Hanasand AI', text)
                return
            }
            setPhase(state)
            if (state !== 'thinking') return
            let lang = ''
            const cue = setTimeout(() => {
                if (call.current === id) void native.cue(id, lang).catch(() => {})
            }, 1300)
            try {
                const signal = transport.current?.signal
                const result = await (async () => {
                    if (!text || !signal || signal.aborted) return null
                    if (remote) {
                        const response = await transcribeCall(session.current, text, signal)
                        if (response.repeat || !response.text || !response.language) return null
                        return { language: response.language, result: response.text, isAborted: false, corroborated: true }
                    }
                    const context = await model.current
                    if (call.current !== id || !context) return null
                    if (draft && draft.audio !== text) await draft.result.catch(() => {})
                    if (call.current !== id) return null
                    return draft?.audio === text ? draft.result : transcribe(context, text, whispered)
                })()
                draft = undefined
                if (call.current !== id) return
                lang = callLanguage(result?.language || '', language)
                const transcript = callTranscript(result?.result || '')
                const confidence = result ? speechScore(result) : 0
                if (!transcript || result?.isAborted || (!remote && (whispered ? confidence < 0.80 && !result?.corroborated : confidence < (text.length < 100000 ? 0.42 : 0.01)))) {
                    const again = { en: 'Please repeat that in a shorter sentence.', nb: 'Kan du gjenta det litt kortere?', es: '¿Puedes repetirlo en una frase más corta?' }
                    const retryLanguage = previousLanguage === 'nb' || previousLanguage === 'es' || previousLanguage === 'en' ? previousLanguage : language
                    await native.reply(id, again[retryLanguage], retryLanguage)
                    return
                }
                previousLanguage = lang
                const style = callStyle(transcript)
                if (style) await native.style(id, style)
                if (call.current !== id) return
                report.current = label => {
                    if (call.current !== id) return
                    report.current = undefined
                    clearTimeout(cue)
                    void native.progress(id, label, lang).catch(() => {})
                }
                const words = transcript.toLowerCase().replace(/[.!?]+$/, '').split(/[^a-z0-9._-]+/)
                const matches = hints.current.split(', ').filter(name => name && words.includes(name.toLowerCase()))
                const reply = await latest.current(transcript, lang, matches.length === 1 ? matches[0] : undefined)
                if (call.current !== id) return
                const failed = { en: 'I couldn’t confirm that request. Please check the chat.', nb: 'Jeg kunne ikke bekrefte forespørselen. Sjekk chatten.', es: 'No pude confirmar la solicitud. Revisa el chat.' }
                const answer = reply || failed[lang === 'nb' || lang === 'es' ? lang : 'en']
                if (remote && signal && ['en', 'nb', 'es'].includes(lang)) {
                    const audio = await synthesizeCall(session.current, answer, lang, signal).catch(() => undefined)
                    if (call.current !== id || signal.aborted) return
                    if (audio?.pcm) {
                        await native.audioReply(id, answer, lang, audio.pcm)
                        return
                    }
                }
                await native.reply(id, answer, lang)
            } catch {
                if (call.current === id) {
                    await native.end(id)
                    Alert.alert('Hanasand AI', 'The voice connection stopped. Check the chat before repeating a request.')
                }
            } finally { clearTimeout(cue); if (call.current === id) report.current = undefined }
        })
        return () => {
            subscription.remove()
            releaseModel()
            if (call.current) void native.end(call.current)
            call.current = ''
            setPhase(undefined)
        }
    }, [scope, language, remote])

    async function toggle() {
        if (!native) return
        if (call.current) return native.end(call.current)
        Keyboard.dismiss()
        const id = randomUUID()
        call.current = id
        hints.current = ''
        void vocabulary().then(value => { if (call.current === id) hints.current = value }).catch(() => {})
        setPhase('connecting')
        transport.current = new AbortController()
        if (!remote) {
            model.current = import('whisper.rn/index').then(({ initWhisper }) => initWhisper({
                filePath: 'call-base.bin', isBundleAsset: true, useCoreMLIos: false, useGpu: false,
            }))
            // Prime the short encoder window before language detection on the first turn.
            model.current = model.current.then(async context => {
                if (call.current === id) {
                    const options = { language: 'en', audioCtx: 256, temperatureInc: 0, maxThreads: 5 }
                    await context.transcribeData(new ArrayBuffer(8000), options).promise.catch(() => {})
                }
                return context
            })
            void model.current.catch(() => {
                if (call.current !== id) return
                void native.end(id)
                Alert.alert('Hanasand AI', 'Could not load on-device speech recognition.')
            })
        }
        try { await native.start(id, { en: 'en-US', nb: 'nb-NO', es: 'es-ES' }[language]) }
        catch {
            if (call.current !== id) return
            call.current = ''
            releaseModel()
            setPhase(undefined)
            Alert.alert('Hanasand AI', 'Could not start a call on this device.')
        }
    }
    return { progress: (label: string) => report.current?.(label), available: !!native, active: !!phase, label: phase && labels[language][phase], toggle }
}
