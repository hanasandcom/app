import { setStringAsync } from 'expo-clipboard'
import { Check, Copy, Ellipsis, TextSelect } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Alert, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useAppLanguage } from '../lib/localization'
import { useAppTheme } from '../theme/context'

export function CopyMessage({ content, large = false }: { content: string, large?: boolean }) {
    const theme = useAppTheme()
    const language = useAppLanguage()
    const [copied, setCopied] = useState(false)
    useEffect(() => {
        if (!copied) return
        const timer = setTimeout(() => setCopied(false), 1500)
        return () => clearTimeout(timer)
    }, [copied])
    const Icon = copied ? Check : Copy
    const label = language === 'nb' ? 'Kopier melding' : language === 'es' ? 'Copiar mensaje' : 'Copy message'
    return <Pressable accessibilityRole='button' accessibilityLabel={label} onPress={async () => {
        try {
            if (await setStringAsync(content)) { setCopied(true); return }
        } catch { /* Do not log private message text. */ }
        Alert.alert(language === 'nb' ? 'Kunne ikke kopiere' : language === 'es' ? 'No se pudo copiar' : 'Could not copy message')
    }} style={{ padding: large ? 11 : 8 }} hitSlop={4}>
        <Icon size={large ? 22 : 16} color={copied ? theme.success : large ? theme.text : theme.textMuted} />
    </Pressable>
}

export function MessageTextControls({ content, right, actions }: { content: string, right?: boolean, actions?: () => void }) {
    const theme = useAppTheme()
    const language = useAppLanguage()
    const [selecting, select] = useState(false)
    const title = language === 'nb' ? 'Marker tekst' : language === 'es' ? 'Seleccionar texto' : 'Select text'
    const done = language === 'nb' ? 'Ferdig' : language === 'es' ? 'Listo' : 'Done'
    if (!content.trim() && !actions) return null
    return <View style={{ flexDirection: 'row', alignSelf: right ? 'flex-end' : 'flex-start', gap: 6 }}>
        {!!content.trim() && <>
            <CopyMessage content={content} />
            <Pressable accessibilityRole='button' accessibilityLabel={title} onPress={() => select(true)} hitSlop={4} style={{ padding: 8 }}>
                <TextSelect size={16} color={theme.textMuted} />
            </Pressable>
        </>}
        {actions && <Pressable accessibilityRole='button' accessibilityLabel={language === 'nb' ? 'Flere handlinger' : language === 'es' ? 'Más acciones' : 'More actions'}
            onPress={actions} hitSlop={4} style={{ padding: 8 }}>
            <Ellipsis size={16} color={theme.textMuted} />
        </Pressable>}
        {selecting && <Modal animationType='slide' presentationStyle='pageSheet' onRequestClose={() => select(false)}>
            <View style={{ flex: 1, padding: 20, backgroundColor: theme.background }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <Text style={{ flex: 1, color: theme.text, fontWeight: '600', fontSize: 18 }}>{title}</Text>
                    <CopyMessage content={content} large />
                    <Pressable accessibilityRole='button' hitSlop={10} onPress={() => select(false)}>
                        <Text style={{ color: theme.text, fontWeight: '600', fontSize: 16 }}>{done}</Text>
                    </Pressable>
                </View>
                {Platform.OS === 'ios' ? <TextInput multiline editable={false} showSoftInputOnFocus={false}
                    accessibilityLabel={title} value={content}
                    style={{ flex: 1, marginTop: 20, color: theme.text, fontSize: 16, lineHeight: 24 }} />
                    : <ScrollView contentContainerStyle={{ paddingVertical: 20 }}>
                        <Text selectable style={{ color: theme.text, fontSize: 16, lineHeight: 24 }}>{content}</Text>
                    </ScrollView>}
            </View>
        </Modal>}
    </View>
}
