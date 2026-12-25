import { setStringAsync } from 'expo-clipboard'
import { Check, Copy, Ellipsis } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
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
    if (!content.trim() && !actions) return null
    return <View style={{ flexDirection: 'row', alignSelf: right ? 'flex-end' : 'flex-start', gap: 6 }}>
        {!!content.trim() && <CopyMessage content={content} />}
        {actions && <Pressable accessibilityRole='button' accessibilityLabel={language === 'nb' ? 'Flere handlinger' : language === 'es' ? 'Más acciones' : 'More actions'}
            onPress={actions} hitSlop={4} style={{ padding: 8 }}>
            <Ellipsis size={16} color={theme.textMuted} />
        </Pressable>}
    </View>
}
