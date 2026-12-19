import { createContext, forwardRef, type ReactNode, useContext, useId, useMemo, useRef, useState } from 'react'
import { Alert, Platform, Pressable, StyleSheet, View, type TextInputProps } from 'react-native'
import { TextInput } from './LocalizedText'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { Mic, MicOff } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'
import type { AppLanguage } from '../lib/localization'

type VoiceTarget = { id: string; baseValue: string; onChangeText?: (value: string) => void }
type VoiceInputRequest = { id: string; value: string; onChangeText?: (value: string) => void }
type VoiceContextValue = { activeId: string; toggle: (target: VoiceInputRequest) => void }
type VoiceTextInputProps = TextInputProps & { voiceInput?: boolean }
const VoiceInputContext = createContext<VoiceContextValue | null>(null)

export function useDictating() {
    return !!useContext(VoiceInputContext)?.activeId
}

function combineSpeech(base: string, transcript: string) {
    if (!base) return transcript
    if (!transcript) return base
    return `${base}${/\s$/.test(base) || /^[,.;:!?]/.test(transcript) ? '' : ' '}${transcript}`
}

function localeKey(locale: string) {
    return locale.replaceAll('_', '-').toLowerCase()
}

async function recognitionLocale(language: AppLanguage) {
    const preferred = ({ en: 'en-US', nb: 'nb-NO', es: 'es-ES' } satisfies Record<AppLanguage, string>)[language]
    try {
        const { locales } = await ExpoSpeechRecognitionModule.getSupportedLocales({})
        if (!locales.length) return preferred
        const preferredKey = localeKey(preferred)
        const exactMatch = locales.find(locale => localeKey(locale) === preferredKey)
        if (exactMatch) return exactMatch

        const language = preferredKey.split('-')[0]
        const languageMatch = locales.find(locale => localeKey(locale).split('-')[0] === language)
        return languageMatch || preferred
    } catch {
        return preferred
    }
}

function recognitionErrorMessage(error: string) {
    if (error === 'not-allowed') return 'Allow microphone and speech recognition access in Settings, then try again.'
    if (error === 'language-not-supported') return 'Speech recognition does not support the language selected on this device.'
    if (error === 'network' || error === 'service-not-allowed' || error === 'busy') return 'Speech recognition is temporarily unavailable. Check your connection and try again.'
    return 'Speech recognition could not start. Check microphone access and try again.'
}

export function VoiceInputProvider({ children, language = 'en' }: { children: ReactNode; language?: AppLanguage }) {
    const [activeId, setActiveId] = useState('')
    const target = useRef<VoiceTarget | null>(null)

    useSpeechRecognitionEvent('result', event => {
        const current = target.current
        const transcript = event.results.at(-1)?.transcript
        if (!current || !transcript || !current.onChangeText) return
        current.onChangeText(combineSpeech(current.baseValue, transcript))
    })
    useSpeechRecognitionEvent('end', () => {
        target.current = null
        setActiveId('')
    })
    useSpeechRecognitionEvent('error', event => {
        if (event.error === 'aborted') return
        target.current = null
        setActiveId('')
        if (event.error === 'no-speech' || event.error === 'speech-timeout') return
        Alert.alert('Voice input unavailable', recognitionErrorMessage(event.error))
    })

    const value = useMemo<VoiceContextValue>(() => ({
        activeId,
        toggle: async (input) => {
            if (target.current) {
                ExpoSpeechRecognitionModule.stop()
                return
            }
            if (Platform.OS === 'web' || !ExpoSpeechRecognitionModule.isRecognitionAvailable()) {
                Alert.alert('Voice input unavailable', 'Speech recognition is not available on this device.')
                return
            }
            try {
                const microphonePermission = await ExpoSpeechRecognitionModule.requestMicrophonePermissionsAsync()
                if (!microphonePermission.granted) {
                    Alert.alert('Microphone access needed', 'Allow microphone access in Settings to dictate into fields.')
                    return
                }
                if (Platform.OS === 'ios') {
                    const speechPermission = await ExpoSpeechRecognitionModule.requestSpeechRecognizerPermissionsAsync()
                    if (!speechPermission.granted) {
                        Alert.alert('Speech recognition access needed', 'Allow speech recognition access in Settings to dictate into fields.')
                        return
                    }
                }
                const lang = await recognitionLocale(language)
                target.current = { id: input.id, baseValue: input.value, onChangeText: input.onChangeText }
                setActiveId(input.id)
                ExpoSpeechRecognitionModule.start({
                    lang,
                    interimResults: true,
                    continuous: false,
                    requiresOnDeviceRecognition: false,
                })
            } catch {
                target.current = null
                setActiveId('')
                Alert.alert('Voice input unavailable', 'Speech recognition could not start. Try again or check your device settings.')
            }
        },
    }), [activeId, language])

    return <VoiceInputContext.Provider value={value}>{children}</VoiceInputContext.Provider>
}

export const VoiceTextInput = forwardRef<TextInput, VoiceTextInputProps>(function VoiceTextInput({ voiceInput = true, ...props }, ref) {
    const context = useContext(VoiceInputContext)
    const theme = useAppTheme()
    const id = useId()
    const flatStyle = StyleSheet.flatten(props.style) || {}
    const wrapperLayout = {
        flex: flatStyle.flex,
        flexGrow: flatStyle.flexGrow,
        flexShrink: flatStyle.flexShrink,
        alignSelf: flatStyle.alignSelf,
        width: flatStyle.width,
        minWidth: flatStyle.minWidth,
        maxWidth: flatStyle.maxWidth,
        margin: flatStyle.margin,
        marginHorizontal: flatStyle.marginHorizontal,
        marginVertical: flatStyle.marginVertical,
        marginLeft: flatStyle.marginLeft,
        marginRight: flatStyle.marginRight,
        marginTop: flatStyle.marginTop,
        marginBottom: flatStyle.marginBottom,
    }
    const active = context?.activeId === id
    const editable = props.editable !== false
    const originalRightPadding = typeof flatStyle.paddingRight === 'number'
        ? flatStyle.paddingRight
        : typeof flatStyle.paddingHorizontal === 'number' ? flatStyle.paddingHorizontal : 0

    return (
        <View style={[{ position: 'relative' }, wrapperLayout]}>
            <TextInput
                {...props}
                ref={ref}
                style={[props.style, voiceInput ? { paddingRight: originalRightPadding + 36 } : null]}
            />
            {voiceInput && editable && context && (
                <Pressable
                    accessibilityRole='button'
                    accessibilityLabel={active ? 'Stop voice input' : `Dictate${props.accessibilityLabel ? ` into ${props.accessibilityLabel}` : ''}`}
                    accessibilityState={{ checked: active }}
                    onPress={() => context.toggle({ id, value: props.value || '', onChangeText: props.onChangeText })}
                    hitSlop={6}
                    style={({ pressed }) => [{
                        position: 'absolute',
                        right: 4,
                        top: props.multiline ? 4 : 0,
                        bottom: props.multiline ? undefined : 0,
                        width: 32,
                        height: props.multiline ? 32 : undefined,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: 16,
                        backgroundColor: active ? theme.accentSoft : 'transparent',
                        opacity: pressed ? 0.72 : 1,
                    }]}
                >
                    {active ? <MicOff size={16} color={theme.accent} strokeWidth={2} /> : <Mic size={16} color={theme.textMuted} strokeWidth={2} />}
                </Pressable>
            )}
        </View>
    )
})
