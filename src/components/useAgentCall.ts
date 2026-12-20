import { useEffect, useRef, useState } from 'react'
import { Alert, Keyboard, Platform } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { requireOptionalNativeModule } from 'expo-modules-core'
import type { WhisperContext } from 'whisper.rn/index'
import { callLanguage, callTranscript } from '../lib/call-reply'
import type { AppLanguage } from '../lib/localization'

type Phase = 'connecting' | 'listening' | 'muted' | 'thinking' | 'speaking'
type Event = { id: string; state: Phase | 'ended' | 'preview'; text: string }
const native = Platform.OS === 'ios' ? requireOptionalNativeModule<{
    start(id: string, locale: string): Promise<void>
    end(id: string): Promise<void>
    cue(id: string, language: string): Promise<void>
    progress(id: string, text: string, language: string): Promise<void>
    reply(id: string, text: string, language: string): Promise<void>
    addListener(name: 'callState', handler: (event: Event) => void): { remove(): void }
}>('HanasandCall') : null

const labels = {
    en: { connecting: 'Calling…', listening: 'Listening…', muted: 'Muted', thinking: 'Thinking…', speaking: 'Speaking…' },
    nb: { connecting: 'Ringer…', listening: 'Lytter…', muted: 'Dempet', thinking: 'Tenker…', speaking: 'Snakker…' },
    es: { connecting: 'Llamando…', listening: 'Escuchando…', muted: 'Silenciado', thinking: 'Pensando…', speaking: 'Hablando…' },
}

export function useAgentCall(scope: string, language: AppLanguage, send: (text: string, lang: string, vmName?: string) => Promise<string | undefined>, vocabulary: () => Promise<string>) {
    const [phase, setPhase] = useState<Phase>()
    const call = useRef('')
    const model = useRef<Promise<WhisperContext> | undefined>(undefined)
    function releaseModel() {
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
        function transcribe(context: WhisperContext, audio: string) {
            // 16 kHz mono PCM16, 320 samples per encoder frame and one second of padding.
            const audioCtx = Math.min(1500, Math.max(256, Math.ceil(audio.length * 3 / 2560) + 50))
            const options = { language: 'auto', audioCtx, prompt: hints.current || undefined, temperature: 0, temperatureInc: 0, bestOf: 1, maxThreads: 5 }
            return context.transcribeData(audio, options).promise
        }
        let draft: { audio: string; result: ReturnType<typeof transcribe> } | undefined
        let decoding = false
        const subscription = native.addListener('callState', async ({ id, state, text }) => {
            if (!id || id !== call.current) return
            if (state === 'preview') {
                if (decoding) return
                const context = await model.current?.catch(() => undefined)
                if (!context || call.current !== id || decoding) return
                decoding = true
                const result = transcribe(context, text)
                draft = { audio: text, result }
                void result.catch(() => { if (draft?.result === result) draft = undefined }).finally(() => { decoding = false })
                return
            }
            if (state === 'ended') {
                draft = undefined
                call.current = ''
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
                const context = await model.current
                if (call.current !== id || !context) return
                if (draft && draft.audio !== text) await draft.result.catch(() => {})
                if (call.current !== id) return
                const result = text ? await (draft?.audio === text ? draft.result : transcribe(context, text)) : null
                draft = undefined
                if (call.current !== id) return
                lang = callLanguage(result?.language || '', language)
                const transcript = callTranscript(result?.result || '')
                if (!transcript || result?.isAborted) {
                    const again = { en: 'Please repeat that in a shorter sentence.', nb: 'Kan du gjenta det litt kortere?', es: '¿Puedes repetirlo en una frase más corta?' }
                    await native.reply(id, text ? '' : again[language], language)
                    return
                }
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
                await native.reply(id, reply || failed[lang === 'nb' || lang === 'es' ? lang : 'en'], lang)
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
    }, [scope, language])

    async function toggle() {
        if (!native) return
        if (call.current) return native.end(call.current)
        Keyboard.dismiss()
        const id = randomUUID()
        call.current = id
        hints.current = ''
        void vocabulary().then(value => { if (call.current === id) hints.current = value }).catch(() => {})
        setPhase('connecting')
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
