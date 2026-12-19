import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Image, Pressable, Text, View, type ViewStyle } from 'react-native'
import type { DriveImage } from '../lib/mail-drive'
import { useAppTheme } from '../theme/context'

export function DrivePreview({ item, style, expanded = false, onStatus }: { onStatus?: (value: string) => void; item: DriveImage; style: ViewStyle; expanded?: boolean }) {
    const theme = useAppTheme()
    const [attempt, setAttempt] = useState(0)
    const [loaded, setLoaded] = useState(false)
    const sources = expanded ? [...item.thumbnails].reverse() : item.thumbnails
    const uri = sources[attempt]
    const source = useMemo(() => ({ uri, cache: attempt ? 'reload' as const : 'default' as const }), [uri, attempt])
    useEffect(() => {
        onStatus?.(loaded ? 'Loaded' : uri ? 'Loading' : 'Unavailable')
    }, [loaded, onStatus, uri])
    useEffect(() => {
        if (!uri || loaded) return
        const timer = setTimeout(() => setAttempt(index => index === attempt ? index + 1 : index), 12000)
        return () => clearTimeout(timer)
    }, [attempt, loaded, uri])
    return <View style={[style, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }]}>
        {uri ? <>
            {!loaded && <ActivityIndicator color={theme.textMuted} />}
            <Image key={uri} accessibilityLabel={loaded ? 'Loaded image ' + item.name : 'Loading image ' + item.name}
                source={source} resizeMode={expanded ? 'contain' : 'cover'}
                style={{ position: 'absolute', width: '100%', height: '100%' }}
                onLoad={() => setLoaded(true)} onError={() => setAttempt(index => index === attempt ? index + 1 : index)} />
        </> : <Pressable accessibilityRole='button' onPress={() => { setLoaded(false); setAttempt(0) }}>
            <Text style={{ color: theme.textMuted }}>Retry preview</Text>
        </Pressable>}
    </View>
}
