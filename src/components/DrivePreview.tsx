import { openBrowserAsync } from 'expo-web-browser'
import { LockKeyhole } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, Image, Pressable, Text, View, type ViewStyle } from 'react-native'
import type { DriveImage } from '../lib/mail-drive'
import { useAppTheme } from '../theme/context'

export function DrivePreview({ item, style, expanded = false, onStatus }: { onStatus?: (value: string) => void; item: DriveImage; style: ViewStyle; expanded?: boolean }) {
    const theme = useAppTheme()
    const [attempt, setAttempt] = useState(0)
    const [loaded, setLoaded] = useState(false)
    const [restricted, setRestricted] = useState(false)
    const sources = expanded ? [...item.thumbnails].reverse() : item.thumbnails
    const uri = sources[attempt]
    const source = useMemo(() => ({ uri, cache: attempt ? 'reload' as const : 'default' as const }), [uri, attempt])
    useEffect(() => {
        onStatus?.(restricted ? 'Open in Drive' : loaded ? 'Loaded' : uri ? 'Loading' : 'Unavailable')
    }, [loaded, onStatus, restricted, uri])
    useEffect(() => {
        if (!uri || loaded) return
        const timer = setTimeout(() => setAttempt(index => index === attempt ? index + 1 : index), 12000)
        return () => clearTimeout(timer)
    }, [attempt, loaded, uri])
    useEffect(() => {
        if (uri) return
        const controller = new AbortController()
        void fetch(item.viewUrl, { method: 'HEAD', signal: controller.signal }).then(response => {
            if (!controller.signal.aborted && (response.status === 401 || response.status === 403 || response.url?.startsWith('https://accounts.google.com/'))) setRestricted(true)
        }).catch(() => {})
        return () => controller.abort()
    }, [item.viewUrl, uri])
    return <View style={[style, { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }]}>
        {uri ? <>
            {!loaded && <ActivityIndicator color={theme.textMuted} />}
            <Image key={uri} accessibilityLabel={loaded ? 'Loaded image ' + item.name : 'Loading image ' + item.name}
                source={source} resizeMode={expanded ? 'contain' : 'cover'}
                style={{ position: 'absolute', width: '100%', height: '100%' }}
                onLoad={() => setLoaded(true)} onError={() => setAttempt(index => index === attempt ? index + 1 : index)} />
        </> : <View style={{ alignItems: 'center', gap: 5 }}>
            {restricted && <LockKeyhole size={16} color={theme.textMuted} />}
            <Pressable accessibilityRole='button' onPress={() => void openBrowserAsync(item.viewUrl)}>
                <Text style={{ color: theme.text }}>Open in Drive</Text>
            </Pressable>
            {expanded && <Pressable accessibilityRole='button' onPress={() => { setRestricted(false); setLoaded(false); setAttempt(0) }}>
                <Text style={{ color: theme.textMuted }}>Retry preview</Text>
            </Pressable>}
        </View>}
    </View>
}
