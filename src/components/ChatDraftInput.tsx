import { useState } from 'react'
import { Keyboard, StyleSheet, Text, View, type TextInputProps } from 'react-native'
import { hasChatInput } from '../lib/composer-layout'
import { VoiceTextInput } from './VoiceTextInput'

// The invisible text participates in layout, independent of the height of the
// native editor. This also handles paste, dictation and keyboard resizing.
export function ChatDraftInput({ maxHeight, voiceInput, color, attachmentCount, ...props }: TextInputProps & {
    attachmentCount: number
    maxHeight: number
    voiceInput: boolean
    color: string
}) {
    const [height, setHeight] = useState(0)
    return <View style={{ flex: 1, minWidth: 0, minHeight: 40, maxHeight, overflow: 'hidden' }}>
        <Text accessible={false} accessibilityElementsHidden importantForAccessibility='no-hide-descendants'
            pointerEvents='none' style={[styles.font, { opacity: 0, flexShrink: 0, paddingRight: voiceInput ? 36 : 0 }]}
            onLayout={event => setHeight(event.nativeEvent.layout.height)}>
            {(props.value || '') + '\u200b'}
        </Text>
        <View style={StyleSheet.absoluteFill}>
            <VoiceTextInput {...props} multiline voiceInput={voiceInput} scrollEnabled={height > maxHeight}
                submitBehavior='submit' returnKeyType='send'
                onSubmitEditing={event => {
                    if (!hasChatInput(event.nativeEvent.text, attachmentCount)) return Keyboard.dismiss()
                    props.onSubmitEditing?.(event)
                }}
                style={[styles.font, { flex: 1, color, textAlignVertical: 'top' }]} />
        </View>
    </View>
}

const styles = StyleSheet.create({
    font: { fontSize: 14, lineHeight: 20, paddingVertical: 10, paddingHorizontal: 0, fontWeight: '400' },
})
