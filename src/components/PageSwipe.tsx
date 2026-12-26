import { TextSelectionGestureContext } from './LocalizedText'
import { createContext, useContext, useEffect, isValidElement, useRef, type ReactNode } from 'react'
import { NavigationContext } from '@react-navigation/native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { pageSwipe } from '../lib/page-swipe'

export type Swipes = { back?: () => boolean; move?: (delta: number) => void }
export const SwipeContext = createContext<Swipes | null>(null)

export function usePageBack(left: ReactNode) {
    const navigation = useContext(NavigationContext)
    const swipes = useContext(SwipeContext)
    const action = useRef(left)
    action.current = left
    useEffect(() => {
        if (!swipes || !navigation) return
        const back = () => {
            const element = action.current
            if (!navigation.isFocused() || !isValidElement<{ onPress?: () => void; disabled?: boolean; label?: string; accessibilityLabel?: string }>(element)) return false
            const { onPress, disabled, label, accessibilityLabel } = element.props
            if (!onPress || !/back|close|cancel|return|pages|overview|dismiss|previous/i.test(label || accessibilityLabel || '')) return false
            if (!disabled) onPress()
            return true
        }
        const focus = () => { swipes.back = back }
        if (navigation.isFocused()) focus()
        const unsubscribe = navigation.addListener('focus', focus)
        return () => { unsubscribe(); if (swipes.back === back) delete swipes.back }
    }, [swipes, navigation])
}

export function PageSwipe({ children, goBack, enabled, hold }: { hold: ReturnType<typeof Gesture.LongPress>; children: ReactNode; goBack: () => void; enabled: boolean }) {
    const swipes = useRef<Swipes>({}).current
    const pan = Gesture.Pan().enabled(enabled).maxPointers(1).activeOffsetX([-36, 36]).failOffsetY([-18, 18]).runOnJS(true)
        .onEnd(e => {
            const result = pageSwipe(e.absoluteX - e.translationX, e.translationX, e.translationY)
            if (result === 'back') { if (!swipes.back?.()) goBack() }
            else if (result) swipes.move?.(result)
        })
    return <TextSelectionGestureContext.Provider value={hold}><SwipeContext.Provider value={swipes}><GestureDetector gesture={Gesture.Race(hold, pan)}>{children}</GestureDetector></SwipeContext.Provider></TextSelectionGestureContext.Provider>
}
