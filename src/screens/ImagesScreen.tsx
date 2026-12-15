import { useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Alert, Animated, Dimensions, FlatList, Image, Linking, Modal, PanResponder, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native'
import { ArrowDown, ArrowUp, Search, Upload } from 'lucide-react-native'
import { File as LocalFile } from 'expo-file-system'
import * as MediaLibrary from 'expo-media-library'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ImageReviewAsset, SwipeDecision } from '../types'
import type { AppSettings } from '../types'
import { favoriteGalleryFile, loadGalleryAlbums, loadGalleryMetadata, loadGalleryPage, uploadGalleryPhoto, workspaceAccountKey, WorkspaceRequestError, type GalleryAlbum, type GalleryFile, type GalleryFilter } from '../lib/workspace-data'
import { GalleryAlbumImage, GalleryAlbumsScreen } from './GalleryAlbumsScreen'
import { GlassCard, InlineNotice, PillButton, Screen, SectionTitle, useBottomBarScrollReporter } from '../components/ui'
import { spacing } from '../theme/tokens'
import { useAppTheme } from '../theme/context'
import { safeAreaTopInset } from '../lib/safe-area'
import { useRefreshOnReentry } from '../hooks/useRefreshOnReentry'

const SWIPE_THRESHOLD = 110
const CARD_WIDTH = Dimensions.get('window').width - 48
type GalleryGridEntry = { key: string, month?: string, files?: GalleryFile[] }
function galleryErrorMessage(cause: unknown, fallback: string) {
    if (cause instanceof WorkspaceRequestError && cause.status === 401) return 'Your CDN library access could not be verified. Sign in again, then retry.'
    return cause instanceof Error ? cause.message : fallback
}

function galleryGridEntries(files: GalleryFile[], columns: number): GalleryGridEntry[] {
    const groups = new Map<string, { label: string, files: GalleryFile[] }>()
    const calendarMonth = (value?: string, offsetMinutes = 0) => {
        if (!value) return null
        const timestamp = Date.parse(value)
        if (!Number.isFinite(timestamp)) return null
        // The CDN returns the original capture offset. Apply it before grouping
        // so a UTC timestamp near midnight stays in the month the user took it.
        const date = new Date(timestamp + offsetMinutes * 60_000)
        return { year: date.getUTCFullYear(), month: date.getUTCMonth() }
    }
    const dated = [...files].sort((left, right) => {
        const time = (file: GalleryFile) => {
            const value = file.photo_taken_at || file.source_modified_at || file.uploaded_at || ''
            const timestamp = Date.parse(value)
            return Number.isFinite(timestamp) ? timestamp + (file.photo_taken_at ? (file.photo_taken_offset_minutes || 0) * 60_000 : 0) : 0
        }
        return time(right) - time(left)
    })
    for (const file of dated) {
        const date = calendarMonth(file.photo_taken_at || file.source_modified_at || file.uploaded_at, file.photo_taken_at ? file.photo_taken_offset_minutes : 0)
        const key = date ? `${date.year}-${date.month}` : 'undated'
        const label = date
            ? new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(date.year, date.month, 1))).toLocaleLowerCase()
            : 'undated'
        const group = groups.get(key) || { label, files: [] }
        group.files.push(file)
        groups.set(key, group)
    }
    return [...groups.entries()].flatMap(([key, group]) => [
        ...Array.from({ length: Math.ceil(group.files.length / columns) }, (_, row) => ({
            key: `photos:${key}:${row}`,
            files: group.files.slice(row * columns, row * columns + columns),
        })),
        // This list is inverted; put the heading after its rows in data so it
        // appears above those photos in the gallery's visual order.
        { key: `month:${key}`, month: group.label },
    ])
}

export function ImagesScreen({ settings, onRefreshSession }: { settings: AppSettings, onRefreshSession?: () => Promise<AppSettings> }) {
    return <CloudLibrary key={`${workspaceAccountKey(settings)}/${settings.cdnBaseUrl}`} settings={settings} onRefreshSession={onRefreshSession} />
}

function CloudLibrary({ settings, onRefreshSession }: { settings: AppSettings, onRefreshSession?: () => Promise<AppSettings> }) {
    const theme = useAppTheme()
    const reportBottomBarScroll = useBottomBarScrollReporter()
    const insets = useSafeAreaInsets()
    const { width: screenWidth } = useWindowDimensions()
    const [device, setDevice] = useState(false)
    const [uploadOpen, setUploadOpen] = useState(false)
    const [albumsOpen, setAlbumsOpen] = useState(false)
    const [files, setFiles] = useState<GalleryFile[]>([])
    const [albums, setAlbums] = useState<GalleryAlbum[]>([])
    const [filter, setFilter] = useState<GalleryFilter>({ search: '', favorites: false, albumId: '' })
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const [albumError, setAlbumError] = useState('')
    const [hasMore, setHasMore] = useState(false)
    const [favoriteBusy, setFavoriteBusy] = useState('')
    const [preview, setPreview] = useState<GalleryFile | null>(null)
    const [columns, setColumns] = useState(3)
    const [searchOpen, setSearchOpen] = useState(false)
    const [scrollButtons, setScrollButtons] = useState({ top: false, bottom: false })
    const [jumpingToOldest, setJumpingToOldest] = useState(false)
    const pinchStart = useRef<{ distance: number, columns: number } | null>(null)
    const listRef = useRef<FlatList<GalleryGridEntry> | null>(null)
    const gridEntries = useMemo(() => galleryGridEntries(files, columns), [files, columns])
    const sequence = useRef(0)
    const offset = useRef(0)
    const autoLoadOffset = useRef<number | null>(null)
    const loadingOlder = useRef(false)
    const sessionRefresh = useRef<Promise<AppSettings> | null>(null)
    const pinchResponder = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponderCapture: event => Array.isArray(event.nativeEvent?.touches) && event.nativeEvent.touches.length >= 2,
        onMoveShouldSetPanResponderCapture: event => Array.isArray(event.nativeEvent?.touches) && event.nativeEvent.touches.length >= 2,
        onPanResponderGrant: event => {
            const touches = event.nativeEvent?.touches
            if (!Array.isArray(touches) || touches.length < 2) {
                pinchStart.current = null
                return
            }
            const [first, second] = touches
            if (first && second) pinchStart.current = { distance: Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY), columns }
        },
        onPanResponderMove: event => {
            const touches = event.nativeEvent?.touches
            if (!Array.isArray(touches) || touches.length < 2) return
            const [first, second] = touches
            const start = pinchStart.current
            if (!first || !second || !start) return
            const distance = Math.hypot(first.pageX - second.pageX, first.pageY - second.pageY)
            const delta = Math.round((start.distance - distance) / 24)
            setColumns(Math.max(3, Math.min(30, start.columns + delta)))
        },
        onPanResponderRelease: () => { pinchStart.current = null },
        onPanResponderTerminate: () => { pinchStart.current = null },
        onPanResponderTerminationRequest: () => false,
    }), [columns])
    useEffect(() => () => { sequence.current += 1 }, [])
    useEffect(() => {
        const timer = setTimeout(() => { void load(false) }, 250)
        return () => { clearTimeout(timer); sequence.current += 1 }
    }, [filter, settings.authToken])
    useEffect(() => { void loadAlbums() }, [settings.authToken])

    async function refreshSessionAfterUnauthorized(cause: unknown) {
        if (!(cause instanceof WorkspaceRequestError) || cause.status !== 401 || !onRefreshSession) throw cause
        const pending = sessionRefresh.current || onRefreshSession().finally(() => { sessionRefresh.current = null })
        sessionRefresh.current = pending
        return pending
    }
    async function loadAlbums() {
        setAlbumError('')
        try {
            try { setAlbums(await loadGalleryAlbums(settings)) }
            catch (cause) { setAlbums(await loadGalleryAlbums(await refreshSessionAfterUnauthorized(cause))) }
        }
        catch (cause) { setAlbumError(galleryErrorMessage(cause, 'Unable to load albums.')) }
    }
    async function load(more: boolean, refreshedSettings = settings): Promise<{ success: boolean, hasMore: boolean }> {
        const request = ++sequence.current
        setLoading(true)
        setError('')
        try {
            let page: Awaited<ReturnType<typeof loadGalleryPage>>
            try {
                page = await loadGalleryPage(refreshedSettings, filter, more ? offset.current : 0)
            } catch (cause) {
                const nextSettings = await refreshSessionAfterUnauthorized(cause)
                page = await loadGalleryPage(nextSettings, filter, more ? offset.current : 0)
            }
            if (request !== sequence.current) return { success: false, hasMore: false }
            setFiles(current => more ? [...current, ...page.files.filter(file => !current.some(item => item.id === file.id))] : page.files)
            offset.current = page.nextOffset
            setHasMore(page.hasMore)
            return { success: true, hasMore: page.hasMore }
        } catch (cause) {
            if (request === sequence.current) setError(galleryErrorMessage(cause, 'Unable to load images.'))
            return { success: false, hasMore: false }
        } finally { if (request === sequence.current) setLoading(false) }
    }
    useRefreshOnReentry(() => { void load(false); void loadAlbums() })
    async function jumpToOldest() {
        if (jumpingToOldest) return
        setJumpingToOldest(true)
        try {
            let more = hasMore
            while (more) {
                const result = await load(true, settings)
                if (!result.success) break
                more = result.hasMore
            }
            listRef.current?.scrollToEnd({ animated: true })
        } finally { setJumpingToOldest(false) }
    }
    async function jumpToNewest() {
        if (jumpingToOldest) return
        setJumpingToOldest(true)
        try {
            let page: Awaited<ReturnType<typeof loadGalleryMetadata>>
            try { page = await loadGalleryMetadata(settings, filter, 0) }
            catch (cause) { page = await loadGalleryMetadata(await refreshSessionAfterUnauthorized(cause), filter, 0) }
            setFiles(current => [...current.filter(file => !page.files.some(item => item.id === file.id)), ...page.files])
            listRef.current?.scrollToOffset({ offset: 0, animated: true })
        } catch (cause) { setError(galleryErrorMessage(cause, 'Unable to locate the newest images.')) }
        finally { setJumpingToOldest(false) }
    }
    async function toggleFavorite(file: GalleryFile) {
        if (favoriteBusy) return
        setFavoriteBusy(file.id)
        try {
            const isFavorite = !file.is_favorite
            await favoriteGalleryFile(settings, file.id, isFavorite)
            setFiles(current => current.map(item => item.id === file.id ? { ...item, is_favorite: isFavorite } : item).filter(item => !filter.favorites || item.is_favorite))
            setPreview(current => current?.id === file.id ? { ...current, is_favorite: isFavorite } : current)
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update favorite.') }
        finally { setFavoriteBusy('') }
    }
    function changeFilter(next: GalleryFilter) {
        sequence.current += 1
        setFiles([])
        offset.current = 0
        autoLoadOffset.current = null
        setHasMore(false)
        setFilter(next)
    }
    if (device) return <DevicePhotoReview onBack={() => setDevice(false)} />
    if (albumsOpen) return <GalleryAlbumsScreen settings={settings} onClose={() => {
        setAlbumsOpen(false)
        changeFilter({ search: '', favorites: false, albumId: '' })
        void loadAlbums()
    }} onOpenAlbum={albumId => {
        setAlbumsOpen(false)
        changeFilter({ search: '', favorites: false, albumId })
        void loadAlbums()
    }} />
    const changeCollection = (collection: 'all' | 'favorites') => changeFilter({ ...filter, favorites: collection === 'favorites', albumId: '' })
    const headerTop = Math.max(0, safeAreaTopInset(insets.top, Platform.OS) - spacing.xl) + spacing.sm
    return <View style={{ flex: 1, backgroundColor: theme.background }}>
        <FlatList ref={listRef} inverted data={gridEntries} keyExtractor={entry => entry.key} style={StyleSheet.absoluteFill} onScroll={event => {
            const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
            reportBottomBarScroll?.(contentOffset.y, true)
            const rowHeight = screenWidth / Math.max(1, columns) + 2
            // Inverted lists report distance from the newest edge. Keep the
            // jump controls hidden until a full run of rows has passed the
            // viewport, rather than revealing them as soon as a row reaches its top.
            const rowsPastViewport = Math.max(0, contentOffset.y - layoutMeasurement.height) / rowHeight
            const next = {
                bottom: rowsPastViewport >= 5,
                top: rowsPastViewport >= 10,
            }
            setScrollButtons(current => current.top === next.top && current.bottom === next.bottom ? current : next)
            const nearOldestEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - rowHeight * 2
            if (!nearOldestEnd) autoLoadOffset.current = null
            else if (hasMore && !loadingOlder.current && autoLoadOffset.current !== offset.current) {
                autoLoadOffset.current = offset.current
                loadingOlder.current = true
                void load(true, settings).finally(() => { loadingOlder.current = false })
            }
        }} scrollEventThrottle={100} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => { void load(false); void loadAlbums() }} tintColor={theme.text} colors={[theme.accent]} />}
        {...pinchResponder.panHandlers}
        initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7}
        contentContainerStyle={{ paddingTop: insets.bottom + 92 + spacing.lg, paddingBottom: spacing.sm, rowGap: 0 }}
        renderItem={({ item }) => item.month
            ? <Text style={{ color: theme.text, fontSize: 15, fontWeight: '600', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm }}>{item.month}</Text>
            : <View style={{ flexDirection: 'row', gap: 2 }}>{Array.from({ length: columns }, (_, index) => {
                const file = item.files?.[index]
                const tileWidth = (screenWidth - 2 * (columns - 1)) / columns
                return file
                    ? <Pressable key={file.id} accessibilityRole='button' accessibilityLabel={`View ${file.name}`} onPress={() => setPreview(file)} style={{ width: tileWidth, aspectRatio: 1, backgroundColor: theme.ambientNeutral }}><GalleryAlbumImage settings={settings} fileId={file.id} style={{ width: '100%', height: '100%' }} /></Pressable>
                    : null
            })}</View>}
        />
        <View pointerEvents='box-none' style={StyleSheet.absoluteFill}>
            <View style={{ position: 'absolute', top: headerTop, left: spacing.lg, right: spacing.lg, zIndex: 2, gap: 6 }}>
                <View style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={{ color: theme.text, fontSize: 24, lineHeight: 29, fontWeight: '700' }}>Images</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                        <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close image search' : 'Search images'} onPress={() => { setSearchOpen(value => !value); if (searchOpen) changeFilter({ ...filter, search: '' }) }} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><Search color={theme.text} size={19} /></Pressable>
                        <Pressable accessibilityRole='button' accessibilityLabel='Upload photos' onPress={() => setUploadOpen(true)} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: theme.surface }}><Upload color={theme.text} size={19} /></Pressable>
                    </View>
                </View>
                {searchOpen && <VoiceTextInput accessibilityLabel='Search images' autoFocus autoCorrect={false} autoCapitalize='none' placeholder='Search photos or places' placeholderTextColor={theme.textSoft} value={filter.search} onChangeText={search => changeFilter({ ...filter, search })} style={{ minHeight: 42, color: theme.text, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: theme.ambientNeutral }} />}
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', gap: 8 }} style={{ marginTop: 0 }}>
                    {[
                        { label: 'All', selected: !filter.favorites && !filter.albumId, onPress: () => changeCollection('all') },
                        { label: 'Favorites', selected: filter.favorites, onPress: () => changeCollection('favorites') },
                        ...albums.map(album => ({ label: album.name, selected: filter.albumId === album.id, onPress: () => changeFilter({ ...filter, albumId: album.id, favorites: false }) })),
                    ].map(item => <Pressable key={item.label} onPress={item.onPress} style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, backgroundColor: item.selected ? theme.surfaceStrong : 'transparent', borderWidth: 1, borderColor: item.selected ? theme.surfaceBorder : 'transparent' }}><Text numberOfLines={1} style={{ color: item.selected ? theme.text : theme.textMuted, fontSize: 13, fontWeight: item.selected ? '700' : '500' }}>{item.label}</Text></Pressable>)}
                </ScrollView>
                {!!albumError && <View style={{ gap: spacing.xs }}><InlineNotice message={`Albums: ${albumError}`} /><PillButton label='Retry albums' small onPress={() => void loadAlbums()} /></View>}
                {!!error && <View style={{ gap: spacing.xs }}><InlineNotice message={error} /><PillButton label='Retry images' small onPress={() => void load(false)} /></View>}
                {!files.length && !loading && !error && (filter.favorites
                    ? <Text style={{ paddingTop: spacing.xs, color: theme.textMuted, fontSize: 13 }}>No favorites yet.</Text>
                    : <View style={{ paddingTop: spacing.sm }}><GlassCard><SectionTitle eyebrow='Library' title='No images found' body={filter.search || filter.albumId ? 'Try another search or library.' : 'Images in your CDN account appear here.'} /></GlassCard></View>)}
            </View>
        </View>
        {(scrollButtons.top || scrollButtons.bottom) && <View pointerEvents='box-none' style={{ position: 'absolute', right: spacing.lg, bottom: insets.bottom + 92, gap: 8 }}>
            {scrollButtons.top && <Pressable accessibilityRole='button' accessibilityLabel='Go to oldest images' disabled={jumpingToOldest} onPress={() => void jumpToOldest()} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong, opacity: jumpingToOldest ? 0.6 : 1 }}><ArrowUp size={21} color={theme.text} /></Pressable>}
            {scrollButtons.bottom && <Pressable accessibilityRole='button' accessibilityLabel='Go to newest images' disabled={jumpingToOldest} onPress={() => void jumpToNewest()} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong, opacity: jumpingToOldest ? 0.6 : 1 }}><ArrowDown size={21} color={theme.text} /></Pressable>}
        </View>}
        {uploadOpen && <PhotoUploadPicker settings={settings} onClose={() => setUploadOpen(false)} onUploaded={() => {
            changeFilter({ search: '', favorites: false, albumId: '' })
            void loadAlbums()
        }} />}
        <Modal visible={!!preview} animationType='fade' onRequestClose={() => setPreview(null)}>
            <View style={{ flex: 1, backgroundColor: theme.backgroundRaised, paddingHorizontal: 24, paddingTop: safeAreaTopInset(insets.top, Platform.OS) + 16, paddingBottom: insets.bottom + 16, gap: 16 }}>
                <PillButton label='Close image' onPress={() => setPreview(null)} />
                {preview && <><View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}><Text numberOfLines={1} style={{ flex: 1, color: theme.text }}>{preview.name}</Text><PillButton label={preview.is_favorite ? '♥' : '♡'} small disabled={!!favoriteBusy} onPress={() => void toggleFavorite(preview)} /></View><GalleryAlbumImage settings={settings} fileId={preview.id} thumbnail={false} resizeMode='contain' style={{ flex: 1 }} /></>}
            </View>
        </Modal>
    </View>
}

function PhotoUploadPicker({ settings, onClose, onUploaded }: { settings: AppSettings, onClose: () => void, onUploaded: () => void }) {
    const theme = useAppTheme()
    const insets = useSafeAreaInsets()
    const [permission, requestPermission] = MediaLibrary.usePermissions()
    const [photos, setPhotos] = useState<MediaLibrary.Asset[]>([])
    const [selected, setSelected] = useState(new Set<string>())
    const [loading, setLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    const [stopping, setStopping] = useState(false)
    const [error, setError] = useState('')
    const [progress, setProgress] = useState('')
    const [uploadedCount, setUploadedCount] = useState(0)
    const [hasMore, setHasMore] = useState(false)
    const cursor = useRef<string | undefined>(undefined)
    const active = useRef(true)
    const loadingRef = useRef(false)
    const uploading = useRef(false)
    const stopRequested = useRef(false)
    useEffect(() => () => { active.current = false; stopRequested.current = true }, [])
    useEffect(() => { if (permission?.granted) void loadPhotos(false) }, [permission?.granted])

    async function loadPhotos(more: boolean) {
        if (loadingRef.current || uploading.current) return
        loadingRef.current = true
        setLoading(true)
        setError('')
        if (!more) setSelected(new Set())
        try {
            const result = await MediaLibrary.getAssetsAsync({ mediaType: 'photo', first: 60, sortBy: ['creationTime'], ...(more && cursor.current ? { after: cursor.current } : {}) })
            if (!active.current) return
            setPhotos(current => more ? [...current, ...result.assets.filter(photo => !current.some(item => item.id === photo.id))] : result.assets)
            cursor.current = result.endCursor
            setHasMore(result.hasNextPage)
        } catch (cause) { if (active.current) setError(cause instanceof Error ? cause.message : 'Unable to load device photos.') }
        finally { loadingRef.current = false; if (active.current) setLoading(false) }
    }
    function togglePhoto(id: string) {
        if (uploading.current) return
        setSelected(current => {
            const next = new Set(current)
            if (next.has(id)) next.delete(id)
            else next.add(id)
            return next
        })
    }
    async function uploadSelected() {
        if (uploading.current || !selected.size) return
        uploading.current = true
        stopRequested.current = false
        setBusy(true)
        setStopping(false)
        setError('')
        const chosen = photos.filter(photo => selected.has(photo.id))
        let completed = 0
        try {
            for (const [index, photo] of chosen.entries()) {
                if (!active.current || stopRequested.current) break
                setProgress(`Uploading ${index + 1} of ${chosen.length} · ${photo.filename}`)
                // Resolve only explicitly selected assets after the Upload action.
                const info = await MediaLibrary.getAssetInfoAsync(photo.id, { shouldDownloadFromNetwork: true })
                if (!active.current || stopRequested.current) break
                const uri = info.localUri || info.uri
                const file = new LocalFile(uri)
                if (!file.exists) throw new Error('This photo is not available on the device.')
                await uploadGalleryPhoto(settings, { uri, name: info.filename, type: file.type, size: file.size })
                completed++
                if (!active.current) break
                setUploadedCount(current => current + 1)
                setSelected(current => { const next = new Set(current); next.delete(photo.id); return next })
                // The standard CDN endpoint admits one upload per second per account.
                if (index < chosen.length - 1 && !stopRequested.current) await new Promise(resolve => setTimeout(resolve, 1100))
            }
        } catch (cause) { if (active.current) setError(cause instanceof Error ? cause.message : 'Unable to upload this photo. Retry the remaining selection.') }
        finally {
            uploading.current = false
            if (active.current) {
                setBusy(false)
                setProgress('')
                if (completed) onUploaded()
            }
        }
    }
    const buttonStyle = { color: theme.text, fontSize: 12 } as const
    return <Modal visible animationType='slide' onRequestClose={() => { if (!uploading.current) onClose() }}>
        <View style={{ flex: 1, backgroundColor: theme.backgroundRaised, paddingHorizontal: 20, paddingTop: safeAreaTopInset(insets.top, Platform.OS) + spacing.md, paddingBottom: insets.bottom + spacing.md, gap: spacing.md }}>
            <Text style={{ color: theme.text, fontSize: 24, fontWeight: '700' }}>Upload photos</Text>
            <Text style={{ color: theme.textMuted }}>Select the photos to add to your Hanasand library.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                <PillButton label={uploadedCount ? 'View library' : 'Cancel'} disabled={busy} small onPress={onClose} />
                {permission?.granted && <PillButton label={busy ? 'Uploading…' : `Upload ${selected.size} photo${selected.size === 1 ? '' : 's'}`} tone='accent' disabled={busy || !selected.size || loading} small onPress={() => void uploadSelected()} />}
                {busy && <PillButton label={stopping ? 'Stopping…' : 'Stop after current'} disabled={stopping} small onPress={() => { stopRequested.current = true; setStopping(true) }} />}
            </View>
            {!!uploadedCount && <Text style={buttonStyle}>{uploadedCount} photo{uploadedCount === 1 ? '' : 's'} added to your library.</Text>}
            {!!progress && <Text accessibilityLiveRegion='polite' style={{ color: theme.textMuted }}>{progress}</Text>}
            {!!error && <InlineNotice message={error} />}
            {!permission?.granted ? <View style={{ gap: spacing.sm }}>
                <PillButton label={permission?.canAskAgain === false ? 'Open photo settings' : 'Choose photo access'} tone='accent' onPress={() => {
                    const action = permission?.canAskAgain === false ? Linking.openSettings() : requestPermission()
                    void action.catch(() => setError('Unable to request photo access. Check this app’s photo permissions in Settings.'))
                }} />
                <Text style={{ color: theme.textMuted }}>Photo access is needed to select photos from this device.</Text>
            </View> : <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                    <PillButton label={loading ? 'Loading…' : 'Refresh device photos'} disabled={loading || busy} small onPress={() => void loadPhotos(false)} />
                    {permission.accessPrivileges === 'limited' && <PillButton label='Choose more photos' disabled={loading || busy} small onPress={() => { void MediaLibrary.presentPermissionsPickerAsync().then(() => loadPhotos(false)).catch(() => setError('Unable to change photo access.')) }} />}
                </View>
                <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                    {photos.map(photo => <Pressable key={photo.id} accessibilityRole='checkbox' accessibilityLabel={`Select ${photo.filename}`} accessibilityState={{ checked: selected.has(photo.id), disabled: busy }} disabled={busy} onPress={() => togglePhoto(photo.id)} style={{ width: '30%', gap: 4 }}>
                        <Image source={{ uri: photo.uri }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12, borderWidth: selected.has(photo.id) ? 3 : 0, borderColor: theme.surfaceBorder, backgroundColor: theme.ambientNeutral }} />
                        <Text numberOfLines={1} style={buttonStyle}>{selected.has(photo.id) ? '✓ ' : ''}{photo.filename}</Text>
                    </Pressable>)}
                    {!photos.length && !loading && <Text style={{ color: theme.textMuted }}>No photos available. Check the selected photo access or refresh.</Text>}
                    {hasMore && <PillButton label={loading ? 'Loading…' : 'Load more photos'} disabled={loading || busy} small onPress={() => void loadPhotos(true)} />}
                </ScrollView>
            </>}
        </View>
    </Modal>
}

function DevicePhotoReview({ onBack }: { onBack: () => void }) {
    const theme = useAppTheme()
    const [permissionResponse, requestPermission] = MediaLibrary.usePermissions()
    const [assets, setAssets] = useState<ImageReviewAsset[]>([])
    const [index, setIndex] = useState(0)
    const [decisions, setDecisions] = useState<Record<string, SwipeDecision>>({})
    const [history, setHistory] = useState<string[]>([])
    const [busy, setBusy] = useState(false)
    const [loadError, setLoadError] = useState('')
    const translate = useRef(new Animated.ValueXY()).current
    const loadSequenceRef = useRef(0)

    useEffect(() => {
        void loadAssets()
    }, [permissionResponse?.granted])

    async function loadAssets() {
        const requestId = loadSequenceRef.current + 1
        loadSequenceRef.current = requestId
        if (!permissionResponse?.granted) return
        setBusy(true)
        setLoadError('')
        try {
            const media = await MediaLibrary.getAssetsAsync({ mediaType: 'photo', first: 40, sortBy: ['creationTime'] })
            if (loadSequenceRef.current !== requestId) return
            setAssets(media.assets.map(asset => ({
                id: asset.id,
                uri: asset.uri,
                filename: asset.filename,
                width: asset.width,
                height: asset.height,
                creationTime: asset.creationTime,
            })))
            setIndex(0)
            setHistory([])
            setDecisions({})
        } catch (cause) {
            if (loadSequenceRef.current !== requestId) return
            setLoadError(cause instanceof Error ? cause.message : 'Unable to load photo library.')
        } finally {
            if (loadSequenceRef.current === requestId) {
                setBusy(false)
            }
        }
    }

    function registerDecision(decision: SwipeDecision) {
        const current = assets[index]
        if (!current) return
        setDecisions(previous => ({ ...previous, [current.id]: decision }))
        setHistory(previous => [...previous, current.id])
        Animated.timing(translate, { toValue: { x: decision === 'keep' ? 420 : -420, y: 0 }, duration: 180, useNativeDriver: false }).start(() => {
            translate.setValue({ x: 0, y: 0 })
            setIndex(currentIndex => currentIndex + 1)
        })
    }

    function undoLast() {
        const previousId = history[history.length - 1]
        if (!previousId) {
            Alert.alert('Nothing to undo', 'No image decisions have been made yet.')
            return
        }
        setHistory(current => current.slice(0, -1))
        setDecisions(current => {
            const next = { ...current }
            delete next[previousId]
            return next
        })
        setIndex(current => Math.max(current - 1, 0))
        translate.setValue({ x: 0, y: 0 })
    }

    async function deleteDeferred() {
        if (busy) return
        const ids = Object.entries(decisions).filter(([, decision]) => decision === 'discard').map(([id]) => id)
        if (!ids.length) {
            Alert.alert('Nothing to delete', 'You have not marked any images for deletion yet.')
            return
        }
        Alert.alert('Delete marked images?', `${ids.length} images will be removed from the photo library.`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete',
                style: 'destructive',
                onPress: () => {
                    void (async () => {
                        setBusy(true)
                        try {
                            await MediaLibrary.deleteAssetsAsync(ids)
                            Alert.alert('Deleted', `${ids.length} images were deleted.`)
                            setIndex(0)
                            setHistory([])
                            setDecisions({})
                            setAssets(current => current.filter(asset => !ids.includes(asset.id)))
                        } catch (cause) {
                            Alert.alert('Delete failed', cause instanceof Error ? cause.message : 'Unable to delete marked images.')
                        } finally {
                            setBusy(false)
                        }
                    })()
                },
            },
        ])
    }

    const current = assets[index]
    const remaining = Math.max(assets.length - index, 0)
    const discardCount = useMemo(() => Object.values(decisions).filter(value => value === 'discard').length, [decisions])

    const panResponder = useMemo(
        () => PanResponder.create({
            onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 12,
            onPanResponderMove: (_, gesture) => translate.setValue({ x: gesture.dx, y: gesture.dy * 0.2 }),
            onPanResponderRelease: (_, gesture) => {
                if (gesture.dx > SWIPE_THRESHOLD) {
                    registerDecision('keep')
                    return
                }
                if (gesture.dx < -SWIPE_THRESHOLD) {
                    registerDecision('discard')
                    return
                }
                Animated.spring(translate, { toValue: { x: 0, y: 0 }, useNativeDriver: false }).start()
            },
        }),
        [assets, index, translate],
    )

    if (!permissionResponse?.granted) {
        return (
            <Screen title='Images' subtitle=''>
                <GlassCard>
                    <SectionTitle eyebrow='Permission required' title='Photo access needed' />
                    <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
                        <PillButton label='Hanasand library' onPress={onBack} small />
                        <PillButton label='Allow photo library access' onPress={() => void requestPermission()} tone='accent' />
                    </View>
                </GlassCard>
            </Screen>
        )
    }

    return (
        <Screen title='Images' subtitle=''>
            <GlassCard>
                <SectionTitle eyebrow='Review' title={current ? `${remaining} left` : 'Complete'} />
                <InlineNotice message={loadError} />
                <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.md }}>
                    <PillButton label='Hanasand library' onPress={onBack} small />
                    <PillButton label='Undo last' onPress={undoLast} small disabled={busy || !history.length} />
                    <PillButton label={busy ? 'Working...' : `Delete marked (${discardCount})`} onPress={() => void deleteDeferred()} tone='danger' small disabled={busy || !discardCount} />
                </View>
            </GlassCard>

            {current ? (
                <Animated.View
                    {...panResponder.panHandlers}
                    style={{
                        width: CARD_WIDTH,
                        alignSelf: 'center',
                        transform: [
                            { translateX: translate.x },
                            { translateY: translate.y },
                            { rotate: translate.x.interpolate({ inputRange: [-220, 0, 220], outputRange: ['-10deg', '0deg', '10deg'] }) },
                        ],
                    }}
                >
                    <GlassCard>
                        <Image source={{ uri: current.uri }} style={{ width: '100%', height: 420, borderRadius: 24, backgroundColor: theme.ambientNeutral }} resizeMode='cover' />
                        <View style={{ gap: 6, marginTop: spacing.md }}>
                            <Text style={{ color: theme.text, fontSize: 17, fontWeight: '700' }}>{current.filename || 'Unnamed image'}</Text>
                            <Text style={{ color: theme.textMuted }}>{current.width}×{current.height}</Text>
                        </View>
                        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
                            <PillButton label='Keep' onPress={() => registerDecision('keep')} tone='accent' disabled={busy} />
                            <PillButton label='Discard later' onPress={() => registerDecision('discard')} tone='danger' disabled={busy} />
                        </View>
                    </GlassCard>
                </Animated.View>
            ) : (
                <GlassCard>
                    <SectionTitle eyebrow='Done' title='Batch sorted' />
                    <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', marginTop: spacing.md }}>
                        <PillButton label={busy ? 'Loading...' : 'Reload library'} onPress={() => void loadAssets()} tone='accent' disabled={busy} />
                        <PillButton label={busy ? 'Working...' : `Delete marked (${discardCount})`} onPress={() => void deleteDeferred()} tone='danger' disabled={busy || !discardCount} />
                    </View>
                </GlassCard>
            )}
        </Screen>
    )
}
