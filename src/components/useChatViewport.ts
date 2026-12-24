import { useEffect, useRef, useState } from 'react'
import { Keyboard, Platform, View, type KeyboardEvent, type LayoutChangeEvent } from 'react-native'
import { keyboardOverlap } from '../lib/composer-layout'

export function useChatViewport() {
    const aiRoot = useRef<View>(null)
    const [rootBottom, setRootBottom] = useState(0)
    const [keyboardTop, setKeyboardTop] = useState<number | null>(null)
    const keyboardVisible = keyboardTop !== null
    const keyboardHeight = keyboardOverlap(rootBottom, keyboardTop)
    const [aiRootHeight, setAiRootHeight] = useState(0)
    const maxDraftHeight = Math.max(80, aiRootHeight - keyboardHeight - 124)

    useEffect(() => {
        const updateKeyboard = (event: KeyboardEvent) => {
            const { height, screenY } = event.endCoordinates
            Keyboard.scheduleLayoutAnimation(event)
            setKeyboardTop(height > 0 ? screenY : null)
        }
        const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow', updateKeyboard)
        const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', event => {
            Keyboard.scheduleLayoutAnimation(event)
            setKeyboardTop(null)
        })
        return () => { show.remove(); hide.remove() }
    }, [])

    function onLayout(event: LayoutChangeEvent) {
        setAiRootHeight(event.nativeEvent.layout.height)
        aiRoot.current?.measureInWindow((_, y, __, height) => setRootBottom(y + height))
    }

    return { viewport: { ref: aiRoot, collapsable: false, onLayout }, keyboardVisible, keyboardHeight, aiRootHeight, maxDraftHeight }
}
