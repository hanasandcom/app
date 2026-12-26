import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { forwardRef, Children, createContext, useContext, type ReactNode } from 'react'
import { Text as NativeText, TextInput as NativeTextInput, type TextInputProps, type TextProps } from 'react-native'
import { appText, useAppLanguage } from '../lib/localization'

function localize(value: ReactNode, language: ReturnType<typeof useAppLanguage>): ReactNode {
    return Children.map(value, child => typeof child === 'string' ? appText(child, language) : child)
}

export const TextSelectionGestureContext = createContext<ReturnType<typeof Gesture.LongPress> | null>(null)

export const Text = forwardRef<NativeText, TextProps>(function LocalizedText({ children, accessibilityLabel, ...props }, ref) {
    const language = useAppLanguage()
    const hold = useContext(TextSelectionGestureContext)
    const text = <NativeText ref={ref} accessibilityLabel={accessibilityLabel ? appText(accessibilityLabel, language) : undefined} {...props}>{localize(children, language)}</NativeText>
    if (!props.selectable || !hold) return text
    return <GestureDetector gesture={Gesture.Native().blocksExternalGesture(hold).disallowInterruption(true)}>{text}</GestureDetector>
})

export const TextInput = forwardRef<NativeTextInput, TextInputProps>(function LocalizedTextInput({ placeholder, accessibilityLabel, ...props }, ref) {
    const language = useAppLanguage()
    return <NativeTextInput ref={ref} placeholder={placeholder ? appText(placeholder, language) : undefined} accessibilityLabel={accessibilityLabel ? appText(accessibilityLabel, language) : undefined} {...props} />
})

export type TextInput = NativeTextInput
