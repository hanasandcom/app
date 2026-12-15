import { createContext, forwardRef, type ReactNode, useContext, useId, useMemo, useRef, useState } from 'react'
import { Alert, Platform, Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native'
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition'
import { Mic, MicOff } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'

type VoiceTarget = { id: string; baseValue: string; onChangeText?: (value: string) => void }
type VoiceContextValue = { activeId: string; toggle: (target: VoiceTarget) => void }
type VoiceTextInputProps = TextInputProps & { voiceInput?: boolean }
const VoiceInputContext = createContext<VoiceContextValue | null>(null)

function combineSpeech(base: string, transcript: string) {
    if (!base) return transcript
    if (!transcript) return base
    return `${base}${/\s$/.test(base) || /^[,.;:!?]/.test(transcript) ? '' : ' '}${transcript}`
}

function onDeviceLocale() {
    try { return Intl.DateTimeFormat().resolvedOptions().locale || 'en-US' }
    catch { return 'en-US' }
}

export function VoiceInputProvider({ children }: { children: ReactNode }) {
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
        Alert.alert('Voice input unavailable', 'On-device speech recognition could not start. Check microphone access and the language options on this device.')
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
            if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) {
                Alert.alert('Voice input unavailable', 'This device does not support on-device speech recognition.')
                return
            }
            try {
                const permission = await ExpoSpeechRecognitionModule.requestMicrophonePermissionsAsync()
                if (!permission.granted) {
                    Alert.alert('Microphone access needed', 'Allow microphone access in Settings to dictate into fields.')
                    return
                }
                target.current = { id: input.id, baseValue: input.value, onChangeText: input.onChangeText }
                setActiveId(input.id)
                ExpoSpeechRecognitionModule.start({
                    lang: onDeviceLocale(),
                    interimResults: true,
                    continuous: false,
                    requiresOnDeviceRecognition: true,
                    ...(Platform.OS === 'android' ? { androidRecognitionServicePackage: 'com.google.android.as' } : {}),
                })
            } catch {
                target.current = null
                setActiveId('')
                Alert.alert('Voice input unavailable', 'On-device speech recognition could not start. Try again or check your device settings.')
            }
        },
    }), [activeId])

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

    return (
        <View style={[{ position: 'relative' }, wrapperLayout]}>
            <TextInput
                {...props}
                ref={ref}
                style={[props.style, voiceInput ? { paddingRight: (flatStyle.paddingRight || flatStyle.paddingHorizontal || 0) + 36 } : null]}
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
