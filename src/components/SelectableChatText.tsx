import { Platform, Text, TextInput, type TextProps } from 'react-native'

// iOS Text only offers whole-paragraph Copy. A read-only multiline UITextView
// provides word selection and draggable handles without presenting a keyboard.
export function SelectableChatText({ children, style }: Pick<TextProps, 'children' | 'style' | 'selectable'>) {
    if (Platform.OS !== 'ios') return <Text selectable style={style}>{children}</Text>
    return <TextInput multiline editable={false} scrollEnabled={false} showSoftInputOnFocus={false}
        style={[{ padding: 0 }, style]}>{children}</TextInput>
}
