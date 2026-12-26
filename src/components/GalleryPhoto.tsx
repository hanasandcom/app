import { ReadRetry } from './ReadRetry'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, Image, Pressable, StyleSheet, View, type ImageResizeMode, type ImageStyle, type StyleProp } from 'react-native'
import { Text } from '../components/LocalizedText'
import { LinearGradient } from 'expo-linear-gradient'
import type { AppSettings } from '../types'
import { useAppTheme } from '../theme/context'
import { workspaceAccountKey } from '../lib/workspace-data'
import { loadGalleryAlbumImage } from '../lib/gallery-albums'

function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Unable to load photo.' }

type GalleryImageProps = { settings: AppSettings, fileId: string, thumbnail?: boolean, style?: StyleProp<ImageStyle>, resizeMode?: ImageResizeMode, onError?: (message: string) => void }
export function GalleryAlbumImage(props: GalleryImageProps) {
    return <PrivateImage key={`${useGalleryAccountKey(props.settings)}/${props.fileId}/${props.thumbnail !== false}`} {...props} />
}
function PrivateImage({ settings, fileId, thumbnail = true, style, resizeMode = 'cover', onError }: GalleryImageProps) {
    const theme = useAppTheme()
    const [uri, setUri] = useState('')
    const [failed, setFailed] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const reportError = useRef(onError)
    reportError.current = onError
    useEffect(() => {
        const controller = new AbortController()
        setFailed(false); setUri('')
        void loadGalleryAlbumImage(settings, fileId, thumbnail, controller.signal).then(value => {
            if (!controller.signal.aborted) setUri(value)
        }).catch(cause => {
            if (!controller.signal.aborted) { setFailed(true); reportError.current?.(message(cause)) }
        })
        return () => controller.abort()
    }, [settings, fileId, thumbnail, attempt])
    return uri ? <Image source={{ uri }} style={style} resizeMode={resizeMode} accessibilityLabel='Album photo' onError={() => { setUri(''); setFailed(true); reportError.current?.('This photo could not be displayed on this device.') }} />
        : <Pressable disabled={!failed} accessibilityRole={failed ? 'button' : undefined} accessibilityLabel={failed ? 'Photo unavailable. Retry loading photo' : 'Loading photo'} onPress={() => setAttempt(value => value + 1)} style={[style, { overflow: 'hidden', backgroundColor: theme.isLight ? '#e8e8e8' : '#191919' }]}>
            {!failed && <GalleryPhotoSkeleton />}
            {failed && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: theme.textMuted, fontSize: 11 }}>Photo unavailable</Text><ReadRetry read={() => setAttempt(value => value + 1)} /></View>}
        </Pressable>
}

/** Matches the CDN gallery's 2-second, 110-degree shimmer skeleton. */
const galleryShimmerProgress = new Animated.Value(0)
let galleryShimmerUsers = 0
let galleryShimmerLoop: Animated.CompositeAnimation | null = null
export function GalleryPhotoSkeleton() {
    const [width, setWidth] = useState(0)
    const [reduceMotion, setReduceMotion] = useState(false)
    useEffect(() => {
        let active = true
        void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) setReduceMotion(value) }).catch(() => {})
        const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion)
        return () => { active = false; subscription.remove() }
    }, [])
    useEffect(() => {
        if (reduceMotion || width <= 0) return
        galleryShimmerUsers += 1
        if (!galleryShimmerLoop) {
            galleryShimmerProgress.setValue(0)
            galleryShimmerLoop = Animated.loop(Animated.timing(galleryShimmerProgress, { toValue: 1, duration: 2000, useNativeDriver: true }))
            galleryShimmerLoop.start()
        }
        return () => {
            galleryShimmerUsers = Math.max(0, galleryShimmerUsers - 1)
            if (!galleryShimmerUsers) {
                galleryShimmerLoop?.stop()
                galleryShimmerLoop = null
                galleryShimmerProgress.setValue(0)
            }
        }
    }, [reduceMotion, width])
    const translateX = galleryShimmerProgress.interpolate({ inputRange: [0, 1], outputRange: [-2 * width, 0] })
    return <View pointerEvents='none' onLayout={event => setWidth(event.nativeEvent.layout.width)} style={{ ...StyleSheet.absoluteFillObject, overflow: 'hidden', backgroundColor: '#191919' }}>
        {width > 0 && <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, width: width * 3, transform: [{ translateX: reduceMotion ? -width : translateX }] }}>
            <LinearGradient colors={['#191919', '#191919', '#1d1d1d', '#262626', '#1d1d1d', '#191919', '#191919']} locations={[0, 0.32, 0.44, 0.5, 0.56, 0.68, 1]} start={{ x: 0.15, y: 0 }} end={{ x: 0.85, y: 1 }} style={{ flex: 1 }} />
        </Animated.View>}
    </View>
}

function useGalleryAccountKey(settings: AppSettings) {
    const account = `${workspaceAccountKey(settings)}/${settings.cdnBaseUrl}`
    const current = useRef({ account, token: settings.authToken, impersonation: settings.impersonationToken, revision: 0 })
    if (current.current.account !== account || current.current.token !== settings.authToken || current.current.impersonation !== settings.impersonationToken) {
        current.current = { account, token: settings.authToken, impersonation: settings.impersonationToken, revision: current.current.revision + 1 }
    }
    // Session changes remount and discard old pixels without exposing a token in
    // React element keys, URLs, logs, or a persistent cache.
    return `${account}/${current.current.revision}`
}
