import { X, Square, ArrowUp } from 'lucide-react-native'
import { IconAction } from './CompactControls'
import { useEffect, useRef, useState } from 'react'
import { VoiceTextInput } from './VoiceTextInput'
import { View } from 'react-native'
import { Text } from './LocalizedText'
import { GlassCard, InlineNotice } from './ui'
import { AiMetricsText } from './AiMetricsClients'
import { useAppTheme } from '../theme/context'
import { aiPromptDraftAfterAcceptance, canEditAiPrompt, type AiTestMessage } from '../lib/ai-metrics-live'

export function AiMetricsPrompt({ clientName, epoch, disabled, busy, status, messages, partial, onSend, onClose, onStop }: {
    clientName: string; epoch: number; disabled: boolean; busy: boolean; status: string
    messages: AiTestMessage[]; partial: string
    onSend: (prompt: string, epoch: number, onAccepted: () => void) => Promise<void>; onClose: () => void; onStop: () => void
}) {
    const theme = useAppTheme(), [prompt, setPrompt] = useState('')
    const [sending, setSending] = useState(false), [error, setError] = useState('')
    const mounted = useRef(true), revision = useRef(0), pending = useRef(false), generation = useRef(0)
    const context = useRef({ epoch, disabled, busy, clientName })
    if (context.current.epoch !== epoch || context.current.disabled !== disabled || context.current.busy !== busy || context.current.clientName !== clientName) {
        generation.current++
        context.current = { epoch, disabled, busy, clientName }
    }
    const inputGeneration = generation.current
    const latest = useRef({ prompt, epoch, disabled, busy, clientName, revision: revision.current })
    latest.current = { prompt, epoch, disabled, busy, clientName, revision: revision.current }
    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false; generation.current++ }
    }, [])
    function edit(value: string, capturedGeneration: number) {
        if (!canEditAiPrompt({ mounted: mounted.current, disabled: latest.current.disabled, busy: latest.current.busy,
            pending: pending.current, generation: capturedGeneration, currentGeneration: generation.current })) return
        revision.current++
        setError('')
        latest.current = { ...latest.current, prompt: value, revision: revision.current }
        setPrompt(value)
    }
    async function sendPrompt() {
        const snapshot = { ...latest.current }
        if (snapshot.disabled || snapshot.busy || pending.current || !mounted.current || !snapshot.prompt.trim()) return
        pending.current = true; generation.current++; setSending(true); setError('')
        let accepted = false
        try {
            await onSend(snapshot.prompt, snapshot.epoch, () => {
                if (!mounted.current || accepted || latest.current.epoch !== snapshot.epoch || latest.current.clientName !== snapshot.clientName) return
                accepted = true; generation.current++
                const next = aiPromptDraftAfterAcceptance(latest.current, snapshot)
                latest.current = { ...latest.current, prompt: next }; setPrompt(next)
            })
        } catch (cause) { if (mounted.current) setError(cause instanceof Error ? cause.message : 'The test could not be sent.') }
        finally { pending.current = false; generation.current++; if (mounted.current) setSending(false) }
    }
    return <GlassCard style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ flex: 1, color: theme.text, fontSize: 17, fontWeight: '600' }}>{clientName}</Text>
            <IconAction icon={X} label='Close test' onPress={onClose} />
        </View>
        {busy ? <AiMetricsText>{partial ? 'Generating…' : 'Waiting for model…'}</AiMetricsText>
            : !!status && !['Ready for a reviewed test.', 'Completed.'].includes(status) && <AiMetricsText>{status}</AiMetricsText>}
        <InlineNotice message={error} />
        {messages.map((message, index) => <View key={index} style={{ gap: 4 }}>
            <Text style={{ color: theme.textMuted, fontWeight: '600' }}>{message.role === 'user' ? 'You' : clientName}</Text>
            <Text selectable style={{ color: theme.text, lineHeight: 21 }}>{message.content}</Text>
        </View>)}
        {!!partial && <View style={{ gap: 4 }}>

            <Text selectable style={{ color: theme.text, lineHeight: 21 }}>{partial}</Text>
        </View>}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
            <View style={{ flex: 1 }}><VoiceTextInput key={inputGeneration} accessibilityLabel={`Prompt for ${clientName}`} value={prompt} onChangeText={value => edit(value, inputGeneration)} multiline submitBehavior='submit' onSubmitEditing={() => void sendPrompt()} maxLength={8000} editable={!disabled && !busy && !sending}
                autoCapitalize='sentences' autoCorrect={false} autoComplete='off' spellCheck={false} placeholder='Test prompt'
                placeholderTextColor={theme.textSoft} style={{ color: theme.text, borderColor: theme.surfaceBorderSoft, borderWidth: 1, borderRadius: 12, padding: 12, minHeight: 48, maxHeight: 180 }} /></View>
            {busy ? <IconAction icon={Square} label='Stop listening' danger onPress={onStop} />
                : <IconAction icon={ArrowUp} label='Send model test' disabled={disabled || sending || !prompt.trim()} onPress={() => void sendPrompt()} />}
        </View>
    </GlassCard>
}
