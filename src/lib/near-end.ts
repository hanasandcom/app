import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native'

export function nearEnd({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent
    return contentOffset.y > 0 && contentOffset.y + layoutMeasurement.height >= contentSize.height - 320
}
