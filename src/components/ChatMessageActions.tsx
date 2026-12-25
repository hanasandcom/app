import { CopyMessage } from './MessageTextControls'
import { useRef, useState } from 'react'
import { Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from 'react-native'
import { randomUUID } from 'expo-crypto'
import { Flag, RotateCw, ThumbsDown, ThumbsUp } from 'lucide-react-native'
import type { AppSettings } from '../types'
import type { WorkspaceMessage } from '../lib/ai-workspace'
import { sendChatFeedback } from '../lib/profile-api'
import { useAppTheme } from '../theme/context'
import { Text, TextInput } from './LocalizedText'

type Props = {
    settings: AppSettings
    message: WorkspaceMessage
    conversation: string
    close: () => void
    retry?: () => void
    capture: () => Promise<string>
}
export function ChatMessageActions({ settings, message, conversation, close, retry, capture }: Props) {
    const theme = useAppTheme()
    const [kind, choose] = useState('')
    const [note, write] = useState('')
    const [picture, attach] = useState<string>()
    const [busy, setBusy] = useState(false)
    const [id] = useState(() => randomUUID())
    const lock = useRef(false)
    const nb = settings.language === 'nb'
    const report = kind === 'Report'
    async function perform(send: boolean) {
        if (lock.current) return
        lock.current = true
        setBusy(true)
        try {
            if (!send) {
                const image = await capture()
                if (!image || image.length > 400000) throw new Error()
                attach(image)
                return
            }
            await sendChatFeedback(settings, 'AI message · ' + kind, [
                kind, note.trim(), 'Conversation ' + conversation, 'Message ' + message.id,
                message.role + '\n' + message.content.slice(0, 6000),
            ].filter(Boolean).join('\n\n'), id, picture)
            close()
            Alert.alert(nb ? 'Sendt til brukerstøtte' : 'Sent to Support')
        } catch {
            Alert.alert(send ? 'Could not send feedback. Try again.' : 'Could not capture this message. Try again.')
        } finally { lock.current = false; setBusy(false) }
    }
    const controls = [
        { label: 'Retry', Icon: RotateCw }, { label: 'Thumbs up', Icon: ThumbsUp },
        { label: 'Thumbs down', Icon: ThumbsDown }, { label: 'Report', Icon: Flag },
    ]
    return <Modal transparent animationType='fade' onRequestClose={() => !busy && close()}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'flex-end' }}>
            <Pressable disabled={busy} accessibilityLabel='Cancel' onPress={close} style={{ position: 'absolute', inset: 0, backgroundColor: '#0006' }} />
            <View style={{ maxHeight: '90%', margin: 16, marginBottom: 30, padding: 18, borderRadius: 22, backgroundColor: theme.backgroundRaised }}>
                {!kind ? <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
                    {!!message.content.trim() && <CopyMessage content={message.content} large />}
                    {controls.map(({ label, Icon }) => label === 'Retry' && !retry ? null : <Pressable key={label} accessibilityRole='button' accessibilityLabel={label} onPress={() => {
                        if (label === 'Retry') { close(); retry?.() }
                        else choose(label)
                    }} style={{ padding: 11 }}><Icon size={22} color={label === 'Report' ? theme.danger : theme.text} /></Pressable>)}
                </View> : <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={{ gap: 14 }}>
                    <Text style={{ color: theme.text, fontWeight: '700', fontSize: 18 }}>{report ? nb ? 'Rapporter melding' : 'Report message' : kind}</Text>
                    <Text style={{ color: theme.textMuted }}>{nb ? 'Brukerstøtte får den valgte meldingen og det du legger ved.' : 'Support receives the selected message and anything you attach.'}</Text>
                    <TextInput multiline editable={!busy} value={note} maxLength={2000} onChangeText={write}
                        placeholder={report ? 'What was harmful or unsafe?' : 'Add feedback (optional)'} placeholderTextColor={theme.textSoft}
                        style={{ color: theme.text, padding: 12, backgroundColor: theme.surface, minHeight: 86, maxHeight: 160, borderRadius: 14 }} />
                    {picture && <Image resizeMode='contain' source={{ uri: 'data:image/jpeg;base64,' + picture }} style={{ height: 210, width: '100%' }} />}
                    <Pressable disabled={busy} onPress={() => picture ? attach(undefined) : void perform(false)} style={{ paddingVertical: 8 }}>
                        <Text style={{ color: theme.text }}>{picture ? 'Remove screenshot' : 'Attach screenshot'}</Text>
                    </Pressable>
                    <Pressable disabled={busy} onPress={() => void perform(true)} style={{ backgroundColor: theme.surfaceStrong, borderRadius: 16, alignItems: 'center', padding: 14 }}>
                        <Text style={{ color: report ? theme.danger : theme.text }}>{busy ? '…' : report ? 'Send report' : 'Send feedback'}</Text>
                    </Pressable>
                </ScrollView>}
                <Pressable disabled={busy} onPress={close} style={{ alignItems: 'center', paddingTop: 16, paddingBottom: 6 }}><Text style={{ color: theme.textMuted }}>Cancel</Text></Pressable>
            </View>
        </KeyboardAvoidingView>
    </Modal>
}
