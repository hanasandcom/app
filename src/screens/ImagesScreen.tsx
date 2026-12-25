import { ImportBar, usePhotoImport } from '../components/usePhotoImport'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Alert, Animated, Dimensions, FlatList, Image, Linking, Modal, PanResponder, Platform, Pressable, RefreshControl, ScrollView, Share as NativeShare, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Text } from '../components/LocalizedText'
import { ArrowDown, ArrowLeft, ArrowUp, CalendarClock, Check, CircleCheck, Clapperboard, Copy, EyeOff, Heart, Info, Laptop, MapPin, MoreHorizontal, Pencil, Search, Share, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react-native'
import * as ExifReader from 'exifreader'
import { File as LocalFile } from 'expo-file-system'
import * as MediaLibrary from 'expo-media-library'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ImageReviewAsset, SwipeDecision } from '../types'
import type { AppSettings } from '../types'
import { deleteGalleryFile, favoriteGalleryFile, loadGalleryAlbums, loadGalleryMetadata, loadGalleryPage, updateGalleryFile, uploadGalleryPhoto, workspaceAccountKey, WorkspaceRequestError, type GalleryAlbum, type GalleryFile, type GalleryFilter } from '../lib/workspace-data'
import { GalleryAlbumImage, GalleryAlbumsScreen, GalleryPhotoSkeleton } from './GalleryAlbumsScreen'
import { addAlbumPhotos, loadAlbumDetail, loadGalleryAlbumImage, loadRecentGallerySnapshot, saveRecentGallerySnapshot } from '../lib/gallery-albums'
import { GlassCard, HeaderShade, InlineNotice, PillButton, Screen, SectionTitle, useBottomBarScrollReporter } from '../components/ui'
import { spacing } from '../theme/tokens'
import { useAppTheme } from '../theme/context'
import { safeAreaTopInset } from '../lib/safe-area'
import { useRefreshOnReentry } from '../hooks/useRefreshOnReentry'

const SWIPE_THRESHOLD = 110
const CARD_WIDTH = Dimensions.get('window').width - 48
type GalleryGridEntry = { key: string, month?: string, files?: GalleryFile[], loading?: boolean }
type GalleryPhotoInfo = { width: number, height: number, camera: string, lens: string }
function exifText(value: unknown) {
    if (!value || typeof value !== 'object') return ''
    const tag = value as { description?: unknown, value?: unknown }
    if (typeof tag.description === 'string') return tag.description.trim()
    return typeof tag.value === 'string' || typeof tag.value === 'number' ? String(tag.value).trim() : ''
}
function photoExif(uri: string): Pick<GalleryPhotoInfo, 'camera' | 'lens'> {
    try {
        const base64 = uri.slice(uri.indexOf(',') + 1)
        if (base64.length > 20_000_000 || typeof atob !== 'function') return { camera: '', lens: '' }
        const binary = atob(base64)
        const bytes = new Uint8Array(binary.length)
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
        const tags = ExifReader.load(bytes, { expanded: true }) as unknown as { exif?: Record<string, unknown> }
        const exif = tags.exif || {}
        return {
            camera: [exifText(exif.Make), exifText(exif.Model)].filter((value, index, values) => value && values.indexOf(value) === index).join(' '),
            lens: exifText(exif.LensModel) || exifText(exif.Lens),
        }
    } catch { return { camera: '', lens: '' } }
}
function photoDate(file: GalleryFile) {
    const value = file.photo_taken_at || file.source_modified_at || file.uploaded_at
    if (!value) return null
    const parsed = Date.parse(value)
    if (!Number.isFinite(parsed)) return null
    return new Date(parsed + (file.photo_taken_at ? (file.photo_taken_offset_minutes || 0) * 60_000 : 0))
}
function photoSize(bytes?: number | string) {
    const size = Number(bytes)
    if (!Number.isFinite(size) || !size || size < 0) return '—'
    if (size < 1000) return `${size} B`
    if (size < 1_000_000) return `${(size / 1000).toFixed(0)} kB`
    return `${(size / 1_000_000).toFixed(1).replace(/\.0$/, '')} MB`
}
function galleryErrorMessage(cause: unknown, fallback: string) {
    if (cause instanceof WorkspaceRequestError && cause.status === 401) return 'Your CDN library access could not be verified. Sign in again, then retry.'
    return cause instanceof Error ? cause.message : fallback
}

function SelectionAction({ icon, label, onPress, disabled = false, destructive = false }: { icon: ReactNode, label: string, onPress?: () => void, disabled?: boolean, destructive?: boolean }) {
    return <Pressable accessibilityRole='button' accessibilityLabel={label} disabled={disabled || !onPress} onPress={onPress} style={{ minWidth: 72, alignItems: 'center', justifyContent: 'center', gap: 6, opacity: disabled || !onPress ? 0.42 : 1 }}>
        {icon}<Text style={{ maxWidth: 82, color: destructive ? '#ff5965' : '#fff', fontSize: 12, textAlign: 'center' }}>{label}</Text>
    </Pressable>
}

function SelectionActionRow({ icon, label, onPress, disabled = false }: { icon: ReactNode, label: string, onPress?: () => void, disabled?: boolean }) {
    return <Pressable accessibilityRole='button' accessibilityLabel={label} disabled={disabled || !onPress} onPress={onPress} style={{ minHeight: 43, flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 8, opacity: disabled || !onPress ? 0.46 : 1 }}>
        {icon}<Text style={{ color: '#fff', fontSize: 15 }}>{label}</Text>
    </Pressable>
}

function SelectionOption({ label, selected = false, disabled = false, onPress }: { label: string, selected?: boolean, disabled?: boolean, onPress?: () => void }) {
    return <Pressable accessibilityRole='button' accessibilityLabel={label} accessibilityState={{ selected, disabled }} disabled={disabled || !onPress} onPress={onPress} style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4, opacity: disabled || !onPress ? 0.42 : 1 }}>
        <View style={{ width: 22, alignItems: 'center' }}>{selected && <Check size={18} color='#fff' />}</View>
        <Text style={{ flex: 1, color: '#fff', fontSize: 14 }}>{label}</Text>
    </Pressable>
}

function galleryGridEntries(files: GalleryFile[], columns: number, sort: 'taken' | 'added' = 'taken'): GalleryGridEntry[] {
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
            const value = sort === 'added' ? file.uploaded_at || '' : file.photo_taken_at || file.source_modified_at || file.uploaded_at || ''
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
    const [uploadAccess, setUploadAccess] = useState<MediaLibrary.PermissionResponse | null>(null)
    const checkingAccess = useRef(false)
    useEffect(() => () => { checkingAccess.current = false }, [])
    const importer = usePhotoImport(settings, () => {
        void load(false)
        void loadGalleryMetadata(settings, { search: '', favorites: false, albumId: '' }, 0, 1).then(page => setTotalImages(page.total)).catch(() => {})
    })
    function photoImportOptions() {
        Alert.alert('Automatic import', importer.enabled ? 'New photos import whenever you open Images.' : 'Automatic import is off.', [
            { text: 'Cancel', style: 'cancel' },
            importer.enabled ? { text: 'Turn off', onPress: () => void importer.disable().catch(() => Alert.alert('Unable to save preference')) }
                : { text: 'Set up', onPress: () => void openPhotoUpload(true) },
        ])
    }
    async function openPhotoUpload(force = false) {
        if (importer.progress) { photoImportOptions(); return }
        if (checkingAccess.current || uploadAccess) return
        checkingAccess.current = true
        try {
            const access = await MediaLibrary.getPermissionsAsync(false, ['photo'])
            if (!checkingAccess.current) return
            if (!access.granted && !access.canAskAgain) {
                Alert.alert('Photo access', 'Allow photo access in Settings to choose photos for upload.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Open Settings', onPress: () => { void Linking.openSettings().catch(() => Alert.alert('Unable to open Settings')) } },
                ])
                return
            }
            const result = access.granted ? access : await MediaLibrary.requestPermissionsAsync(false, ['photo'])
            if (checkingAccess.current && result.granted) {
                if (settings.impersonatingUserId || settings.impersonationToken) setUploadAccess(result)
                else await importer.start(result, force ? undefined : () => setUploadAccess(result), force)
            }
        } catch {
            if (checkingAccess.current) Alert.alert('Unable to request photo access', 'Check photo permissions in Settings.')
        } finally {
            checkingAccess.current = false
        }
    }
    const [albumsOpen, setAlbumsOpen] = useState(false)
    const [files, setFiles] = useState<GalleryFile[]>([])
    const [totalImages, setTotalImages] = useState<number | null>(null)
    const [albums, setAlbums] = useState<GalleryAlbum[]>([])
    const [filter, setFilter] = useState<GalleryFilter>({ search: '', favorites: false, albumId: '' })
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const [albumError, setAlbumError] = useState('')
    const [hasMore, setHasMore] = useState(false)
    const [favoriteBusy, setFavoriteBusy] = useState('')
    const [preview, setPreview] = useState<GalleryFile | null>(null)
    const [previewUri, setPreviewUri] = useState('')
    const [previewInfo, setPreviewInfo] = useState<GalleryPhotoInfo | null>(null)
    const [infoOpen, setInfoOpen] = useState(false)
    const [moreOpen, setMoreOpen] = useState(false)
    const [editOpen, setEditOpen] = useState(false)
    const [editName, setEditName] = useState('')
    const [editBusy, setEditBusy] = useState(false)
    const [selectMode, setSelectMode] = useState(false)
    const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set())
    const [selectionMenuOpen, setSelectionMenuOpen] = useState(false)
    const [selectionToolsOpen, setSelectionToolsOpen] = useState(false)
    const [selectionToolsTab, setSelectionToolsTab] = useState<'filter' | 'display'>('filter')
    const [selectionCategory, setSelectionCategory] = useState<'all' | 'favorites' | 'edited' | 'images' | 'videos' | 'screenshots' | 'shared' | 'mac' | 'not-album'>('all')
    const [selectionSort, setSelectionSort] = useState<'taken' | 'added'>('taken')
    const [showScreenshots, setShowScreenshots] = useState(true)
    const [hiddenFileIds, setHiddenFileIds] = useState<Set<string>>(new Set())
    const [slideshowIds, setSlideshowIds] = useState<string[]>([])
    const [albumPickerOpen, setAlbumPickerOpen] = useState(false)
    const [selectionBusy, setSelectionBusy] = useState(false)
    const [columns, setColumns] = useState(3)
    const [searchOpen, setSearchOpen] = useState(false)
    const [scrollButtons, setScrollButtons] = useState({ top: false, bottom: false })
    const [jumpingToOldest, setJumpingToOldest] = useState(false)
    const pinchStart = useRef<{ distance: number, columns: number } | null>(null)
    const listRef = useRef<FlatList<GalleryGridEntry> | null>(null)
    const visibleGalleryFiles = useMemo(() => {
        const visible = files.filter(file => !hiddenFileIds.has(file.id)).filter(file => {
            const screenshot = /screenshot|screen.?shot|capture/i.test(file.name) || file.type === 'image/png'
            if (!showScreenshots && screenshot) return false
            if (selectionCategory === 'favorites') return Boolean(file.is_favorite)
            if (selectionCategory === 'edited') return Boolean(file.description)
            if (selectionCategory === 'screenshots') return screenshot
            if (selectionCategory === 'videos') return file.type.startsWith('video/')
            if (selectionCategory === 'shared' || selectionCategory === 'mac' || selectionCategory === 'not-album') return false
            return true
        })
        return [...visible].sort((left, right) => {
            const leftDate = Date.parse(selectionSort === 'added' ? left.uploaded_at || '' : left.photo_taken_at || left.source_modified_at || left.uploaded_at || '') || 0
            const rightDate = Date.parse(selectionSort === 'added' ? right.uploaded_at || '' : right.photo_taken_at || right.source_modified_at || right.uploaded_at || '') || 0
            return leftDate - rightDate || left.id.localeCompare(right.id)
        })
    }, [files, hiddenFileIds, selectionCategory, selectionSort, showScreenshots])
    const gridEntries = useMemo(() => visibleGalleryFiles.length ? galleryGridEntries(visibleGalleryFiles, columns, selectionSort) : loading ? Array.from({ length: 6 }, (_, index) => ({ key: `loading:${index}`, loading: true })) : [], [visibleGalleryFiles, columns, loading, selectionSort])
    const sequence = useRef(0)
    const offset = useRef(0)
    const hasRenderedFiles = useRef(false)
    const autoLoadOffset = useRef<number | null>(null)
    const loadingOlder = useRef(false)
    const longPressedImage = useRef('')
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
        let active = true
        const isDefaultGallery = !filter.search.trim() && !filter.favorites && !filter.albumId && (filter.media || 'images') === 'images' && (filter.sort || 'taken') === 'taken'
        if (isDefaultGallery) {
            void loadRecentGallerySnapshot(settings).then(snapshot => {
                if (!active || !snapshot || hasRenderedFiles.current) return
                hasRenderedFiles.current = true
                setFiles(snapshot.files)
                offset.current = snapshot.nextOffset
                setHasMore(snapshot.hasMore)
                if (snapshot.total > 0) setTotalImages(snapshot.total)
                setLoading(false)
            }).catch(() => {})
        }
        const timer = setTimeout(() => { void load(false) }, 250)
        return () => { active = false; clearTimeout(timer); sequence.current += 1 }
    }, [filter, settings.authToken])
    useEffect(() => { void loadAlbums() }, [settings.authToken])
    useEffect(() => {
        if (!preview) { setPreviewUri(''); setPreviewInfo(null); return }
        const controller = new AbortController()
        setPreviewUri(''); setPreviewInfo(null)
        void loadGalleryAlbumImage(settings, preview.id, preview.type.startsWith('video/'), controller.signal).then(uri => {
            if (controller.signal.aborted) return
            setPreviewUri(uri)
            const parsed = photoExif(uri)
            Image.getSize(uri, (width, height) => {
                if (!controller.signal.aborted) setPreviewInfo({ width, height, ...parsed })
            }, () => { if (!controller.signal.aborted) setPreviewInfo({ width: 0, height: 0, ...parsed }) })
        }).catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'This image could not be displayed.') })
        return () => controller.abort()
    }, [preview?.id, settings.authToken, settings.cdnBaseUrl])
    useEffect(() => {
        if (!preview || !slideshowIds.length) return
        const timer = setInterval(() => {
            const index = slideshowIds.indexOf(preview.id)
            const next = slideshowIds[index + 1]
            if (next) setPreview(files.find(file => file.id === next) || null)
            else { setSlideshowIds([]); setPreview(null) }
        }, 4000)
        return () => clearInterval(timer)
    }, [preview?.id, slideshowIds, files])
    useEffect(() => {
        let current = true
        const allImages: GalleryFilter = { search: '', favorites: false, albumId: '' }
        void loadGalleryMetadata(settings, allImages, 0, 1)
            .catch(async cause => {
                if (!(cause instanceof WorkspaceRequestError) || cause.status !== 401 || !onRefreshSession) throw cause
                const nextSettings = await refreshSessionAfterUnauthorized(cause)
                return loadGalleryMetadata(nextSettings, allImages, 0, 1)
            })
            .then(page => { if (current) setTotalImages(page.total) })
            .catch(() => { if (current) setTotalImages(null) })
        return () => { current = false }
    }, [settings.authToken, settings.cdnBaseUrl, settings.userId, settings.impersonatingUserId, onRefreshSession])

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
    async function load(more: boolean, refreshedSettings = settings): Promise<{ success: boolean, hasMore: boolean, files: GalleryFile[] }> {
        const request = ++sequence.current
        setLoading(!more && !hasRenderedFiles.current)
        setError('')
        try {
            let page: Awaited<ReturnType<typeof loadGalleryPage>>
            try {
                page = await loadGalleryPage(refreshedSettings, filter, more ? offset.current : 0)
            } catch (cause) {
                const nextSettings = await refreshSessionAfterUnauthorized(cause)
                page = await loadGalleryPage(nextSettings, filter, more ? offset.current : 0)
            }
            if (request !== sequence.current) return { success: false, hasMore: false, files: [] }
            hasRenderedFiles.current = true
            setFiles(current => more ? [...current, ...page.files.filter(file => !current.some(item => item.id === file.id))] : page.files)
            offset.current = page.nextOffset
            setHasMore(page.hasMore)
            const isDefaultGallery = !filter.search.trim() && !filter.favorites && !filter.albumId && (filter.media || 'images') === 'images' && (filter.sort || 'taken') === 'taken'
            if (!more && isDefaultGallery) {
                void saveRecentGallerySnapshot(settings, { files: page.files, nextOffset: Math.min(page.nextOffset, 50), hasMore: page.hasMore, total: totalImages || 0 }).catch(() => {})
            }
            return { success: true, hasMore: page.hasMore, files: page.files }
        } catch (cause) {
            if (request === sequence.current) setError(galleryErrorMessage(cause, 'Unable to load images.'))
            return { success: false, hasMore: false, files: [] }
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
            let currentSettings = settings
            let first: Awaited<ReturnType<typeof loadGalleryMetadata>>
            try { first = await loadGalleryMetadata(currentSettings, filter, 0, 1) }
            catch (cause) {
                currentSettings = await refreshSessionAfterUnauthorized(cause)
                first = await loadGalleryMetadata(currentSettings, filter, 0, 1)
            }
            const newestOffset = Math.max(0, first.total - 200)
            const page = await loadGalleryMetadata(currentSettings, filter, newestOffset)
            setFiles(current => [...page.files.reverse(), ...current.filter(file => !page.files.some(item => item.id === file.id))])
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
    async function movePreview(direction: -1 | 1) {
        if (!preview) return
        if (slideshowIds.length) {
            const index = slideshowIds.indexOf(preview.id)
            const nextId = slideshowIds[index + direction]
            if (nextId) setPreview(files.find(file => file.id === nextId) || null)
            return
        }
        const index = files.findIndex(file => file.id === preview.id)
        if (index < 0) return
        if (direction < 0 && index > 0) { setPreview(files[index - 1]!); return }
        if (direction > 0 && index < files.length - 1) { setPreview(files[index + 1]!); return }
        if (direction > 0 && hasMore) {
            const page = await load(true)
            if (page.success && page.files.length) setPreview(page.files[0]!)
        }
    }
    function beginEdit(file: GalleryFile) {
        setEditName(file.name)
        setMoreOpen(false)
        setEditOpen(true)
    }
    async function saveEdit() {
        if (!preview || editBusy) return
        setEditBusy(true)
        try {
            const updated = await updateGalleryFile(settings, preview, { name: editName })
            setFiles(current => current.map(file => file.id === updated.id ? updated : file))
            setPreview(updated)
            setEditOpen(false)
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save image details.') }
        finally { setEditBusy(false) }
    }
    function confirmDelete(file: GalleryFile) {
        Alert.alert('Move to Recently Deleted?', '', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => { void (async () => {
                try {
                    await deleteGalleryFile(settings, file)
                    setFiles(current => current.filter(item => item.id !== file.id))
                    setTotalImages(current => current === null ? null : Math.max(0, current - 1))
                    setPreview(null); setInfoOpen(false); setMoreOpen(false)
                } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to delete image.') }
            })() } },
        ])
    }
    function changeFilter(next: GalleryFilter) {
        sequence.current += 1
        setFiles([])
        hasRenderedFiles.current = false
        setLoading(true)
        offset.current = 0
        autoLoadOffset.current = null
        setHasMore(false)
        setSelectedFiles(new Set())
        setSelectMode(false)
        setFilter(next)
    }
    const changeCollection = (collection: 'all' | 'favorites') => changeFilter({ ...filter, favorites: collection === 'favorites', albumId: '' })
    const headerIcon = {
        width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder,
        alignItems: 'center', justifyContent: 'center',
    } as const
    const headerTop = Math.max(0, safeAreaTopInset(insets.top, Platform.OS) - spacing.xl) + spacing.sm
    const openPreview = (file: GalleryFile) => { setPreview(file) }
    const toggleSelectedFile = (file: GalleryFile) => setSelectedFiles(current => {
        const next = new Set(current)
        if (next.has(file.id)) next.delete(file.id)
        else next.add(file.id)
        return next
    })
    async function sharePreview() {
        if (!preview) return
        try { await NativeShare.share({ message: preview.name, url: `${settings.cdnBaseUrl.replace(/\/+$/, '')}/files/${encodeURIComponent(preview.id)}` }) }
        catch { setError('Unable to share this image.') }
    }
    function closeSelection() {
        setSelectMode(false)
        setSelectedFiles(new Set())
        setSelectionMenuOpen(false)
        setSelectionToolsOpen(false)
    }
    function setSelectionFilter(category: typeof selectionCategory) {
        setSelectionCategory(category)
        const media = category === 'videos' ? 'videos' : category === 'all' ? 'all' : 'images'
        setFilter(current => current.media === media ? current : { ...current, media })
    }
    function setGallerySort(sort: 'taken' | 'added') {
        setSelectionSort(sort)
        setFilter(current => current.sort === sort ? current : { ...current, sort })
    }
    async function shareSelected() {
        const selected = files.filter(file => selectedFiles.has(file.id))
        if (!selected.length) return
        const urls = selected.map(file => `${settings.cdnBaseUrl.replace(/\/+$/, '')}/files/${encodeURIComponent(file.id)}`)
        try { await NativeShare.share({ title: `${selected.length} selected`, message: urls.join('\n'), ...(urls.length === 1 ? { url: urls[0] } : {}) }) }
        catch { setError('Unable to share the selected images.') }
    }
    async function favoriteSelected() {
        if (selectionBusy || !selectedFiles.size) return
        setSelectionBusy(true)
        try {
            const selected = files.filter(file => selectedFiles.has(file.id))
            const favorite = !selected.every(file => file.is_favorite)
            await Promise.all(selected.map(file => favoriteGalleryFile(settings, file.id, favorite)))
            setFiles(current => current.map(file => selectedFiles.has(file.id) ? { ...file, is_favorite: favorite } : file))
            setSelectionMenuOpen(false)
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to update selected favorites.') }
        finally { setSelectionBusy(false) }
    }
    function deleteSelected() {
        if (!selectedFiles.size || selectionBusy) return
        const selected = files.filter(file => selectedFiles.has(file.id))
        Alert.alert('Move selected images to Recently Deleted?', '', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => { void (async () => {
                setSelectionBusy(true)
                try {
                    await Promise.all(selected.map(file => deleteGalleryFile(settings, file)))
                    const deleted = new Set(selected.map(file => file.id))
                    setFiles(current => current.filter(file => !deleted.has(file.id)))
                    const removedImages = selected.filter(file => file.type.startsWith('image/')).length
                    setTotalImages(current => current === null ? null : Math.max(0, current - removedImages))
                    closeSelection()
                } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to delete the selected images.') }
                finally { setSelectionBusy(false) }
            })() } },
        ])
    }
    async function addSelectedToAlbum(albumId: string) {
        if (!selectedFiles.size || selectionBusy) return
        setSelectionBusy(true)
        try {
            const album = await loadAlbumDetail(settings, albumId)
            await addAlbumPhotos(settings, album, [...selectedFiles])
            setAlbumPickerOpen(false)
            setSelectionMenuOpen(false)
        } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to add the selected images to the album.') }
        finally { setSelectionBusy(false) }
    }
    function startSlideshow() {
        const ids = files.filter(file => selectedFiles.has(file.id)).map(file => file.id)
        if (!ids.length) return
        setSlideshowIds(ids)
        setSelectMode(false)
        setSelectedFiles(new Set())
        setSelectionMenuOpen(false)
        setPreview(files.find(file => file.id === ids[0]) || null)
    }
    const previewSwipeResponder = useMemo(() => PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) => Math.abs(gesture.dx) > 24 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.3,
        onPanResponderRelease: (_event, gesture) => { if (Math.abs(gesture.dx) > 55) void movePreview(gesture.dx < 0 ? 1 : -1) },
    }), [files, hasMore, preview?.id, movePreview])
    const previewDate = preview ? photoDate(preview) : null
    const previewDateOptions: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', ...(preview?.photo_taken_at ? { timeZone: 'UTC' } : {}) }
    const previewTimeOptions: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', ...(preview?.photo_taken_at ? { timeZone: 'UTC' } : {}) }
    const previewDateLabel = previewDate ? new Intl.DateTimeFormat(undefined, previewDateOptions).format(previewDate) : '—'
    const previewTimeLabel = previewDate ? new Intl.DateTimeFormat(undefined, previewTimeOptions).format(previewDate) : ''
    const isScreenshot = !!preview && (/screenshot|screen.?shot|capture/i.test(preview.name) || preview.type === 'image/png')
    const resolution = previewInfo && previewInfo.width > 0 && previewInfo.height > 0 ? `${previewInfo.width} × ${previewInfo.height}` : '—'
    const megapixels = previewInfo && previewInfo.width > 0 && previewInfo.height > 0 ? `${(previewInfo.width * previewInfo.height / 1_000_000).toFixed(1).replace(/\.0$/, '')} MP` : '—'
    const previewLocation = preview?.location_label || (preview?.latitude != null && preview.longitude != null && Number.isFinite(Number(preview.latitude)) && Number.isFinite(Number(preview.longitude)) ? `${Number(preview.latitude).toFixed(4)}, ${Number(preview.longitude).toFixed(4)}` : '')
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
        }} scrollEventThrottle={100} refreshControl={<RefreshControl refreshing={false} onRefresh={() => { void load(false); void loadAlbums() }} tintColor={theme.text} colors={[theme.accent]} />}
        {...pinchResponder.panHandlers}
        initialNumToRender={12} maxToRenderPerBatch={12} windowSize={7}
        contentContainerStyle={{ paddingTop: insets.bottom + 92 + spacing.lg, paddingBottom: spacing.sm, rowGap: 2 }}
        renderItem={({ item }) => item.loading
            ? <View style={{ flexDirection: 'row', gap: 2 }}>{Array.from({ length: columns }, (_, index) => <View key={`${item.key}:${index}`} style={{ width: (screenWidth - 2 * (columns - 1)) / columns, aspectRatio: 1, overflow: 'hidden', backgroundColor: '#191919' }}><GalleryPhotoSkeleton /></View>)}</View>
            : item.month
                ? <Text style={{ color: theme.text, fontSize: 15, fontWeight: '600', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.sm }}>{item.month}</Text>
                : <View style={{ flexDirection: 'row', gap: 2 }}>{Array.from({ length: columns }, (_, index) => {
                    const file = item.files?.[index]
                    const tileWidth = (screenWidth - 2 * (columns - 1)) / columns
                    return file
                        ? <Pressable key={file.id} accessibilityRole={selectMode ? 'checkbox' : 'button'} accessibilityLabel={selectMode ? `Select ${file.name}` : `Preview ${file.name}`} accessibilityState={selectMode ? { checked: selectedFiles.has(file.id) } : undefined} delayLongPress={350} onLongPress={() => { longPressedImage.current = file.id; openPreview(file) }} onPress={() => {
                            if (longPressedImage.current === file.id) { longPressedImage.current = ''; return }
                            if (selectMode) toggleSelectedFile(file)
                            else openPreview(file)
                        }} style={{ width: tileWidth, aspectRatio: 1, backgroundColor: theme.ambientNeutral }}>
                            <GalleryAlbumImage settings={settings} fileId={file.id} style={{ width: '100%', height: '100%' }} />
                            {selectMode && <View style={{ position: 'absolute', top: 5, left: 5, width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#fff', alignItems: 'center', justifyContent: 'center', backgroundColor: selectedFiles.has(file.id) ? theme.accent : 'rgba(0,0,0,0.3)' }}>{selectedFiles.has(file.id) && <Check size={14} color='#fff' />}</View>}
                        </Pressable>
                        : null
                })}</View>}
        />
        <View pointerEvents='box-none' style={StyleSheet.absoluteFill}>
            <HeaderShade headerTop={headerTop} />
            <View style={{ position: 'absolute', top: headerTop, left: spacing.lg, right: spacing.lg, zIndex: 2, gap: 6 }}>
                <View style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View style={{ justifyContent: 'center' }}>
                        <Text style={{ color: theme.text, fontSize: 24, lineHeight: 29, fontWeight: '700' }}>Images</Text>
                        {totalImages !== null && <Text style={{ color: theme.textMuted, fontSize: 12, lineHeight: 16, fontWeight: '500' }}>{`${new Intl.NumberFormat().format(totalImages).replace(/,/g, ' ')} objects`}</Text>}
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
                        {selectMode ? <>
                            <Pressable accessibilityRole='button' accessibilityLabel='Cancel selection' onPress={closeSelection} hitSlop={4} style={headerIcon}><X color={theme.text} size={20} /></Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel='Selected image actions' onPress={() => { setSelectionMenuOpen(true); setSelectionToolsOpen(false) }} hitSlop={4} style={headerIcon}><MoreHorizontal color={theme.text} size={20} /></Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel='Sort and filter images' onPress={() => { setSelectionToolsTab('filter'); setSelectionToolsOpen(true); setSelectionMenuOpen(false) }} hitSlop={4} style={headerIcon}><SlidersHorizontal color={theme.text} size={20} /></Pressable>
                        </> : <>
                            <Pressable accessibilityRole='button' accessibilityLabel='Select images' onPress={() => { setSelectMode(true); setSelectedFiles(new Set()); setSelectionCategory('all') }} hitSlop={4} style={headerIcon}><CircleCheck color={theme.text} size={20} /></Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close image search' : 'Search images'} onPress={() => { setSearchOpen(value => !value); if (searchOpen) changeFilter({ ...filter, search: '' }) }} hitSlop={4} style={headerIcon}>{searchOpen ? <X color={theme.text} size={20} /> : <Search color={theme.text} size={20} />}</Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel='Upload photos' accessibilityHint='Hold for automatic import settings' onLongPress={photoImportOptions} onPress={() => void openPhotoUpload()} hitSlop={4} style={headerIcon}><Upload color={theme.text} size={20} /></Pressable>
                        </>}
                    </View>
                </View>
                {searchOpen && <VoiceTextInput accessibilityLabel='Search images' autoFocus autoCorrect={false} autoCapitalize='none' placeholder='Search photos or places' placeholderTextColor={theme.textSoft} value={filter.search} onChangeText={search => changeFilter({ ...filter, search })} style={{ minHeight: 42, color: theme.text, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: theme.ambientNeutral }} />}
                {!selectMode && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', gap: 8 }} style={{ marginTop: 0 }}>
                    {[
                        { label: 'All', selected: !filter.favorites && !filter.albumId, onPress: () => changeCollection('all') },
                        { label: 'Favorites', selected: filter.favorites, onPress: () => changeCollection('favorites') },
                        ...albums.map(album => ({ label: album.name, selected: filter.albumId === album.id, onPress: () => changeFilter({ ...filter, albumId: album.id, favorites: false }) })),
                    ].map(item => <Pressable key={item.label} onPress={item.onPress} style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, backgroundColor: item.selected ? theme.surfaceStrong : 'transparent', borderWidth: 1, borderColor: item.selected ? theme.surfaceBorder : 'transparent' }}><Text numberOfLines={1} style={{ color: item.selected ? theme.text : theme.textMuted, fontSize: 13, fontWeight: item.selected ? '700' : '500' }}>{item.label}</Text></Pressable>)}
                </ScrollView>}
                {importer.progress && <ImportBar progress={importer.progress} stop={importer.stop} />}
                {!!albumError && <View style={{ gap: spacing.xs }}><InlineNotice message={`Albums: ${albumError}`} /><PillButton label='Retry albums' small onPress={() => void loadAlbums()} /></View>}
                {!!error && <View style={{ gap: spacing.xs }}><InlineNotice message={error} /><PillButton label='Retry images' small onPress={() => void load(false)} /></View>}
                {!files.length && !loading && !error && (filter.favorites
                    ? <Text style={{ paddingTop: spacing.xs, color: theme.textMuted, fontSize: 13 }}>No favorites yet.</Text>
                    : <View style={{ paddingTop: spacing.sm }}><GlassCard><SectionTitle eyebrow='Library' title='No images found' body={filter.search || filter.albumId ? 'Try another search or library.' : 'Images in your CDN account appear here.'} /></GlassCard></View>)}
            </View>
        </View>
        {!selectMode && (scrollButtons.top || scrollButtons.bottom) && <View pointerEvents='box-none' style={{ position: 'absolute', right: spacing.lg, bottom: insets.bottom + 92, gap: 8 }}>
            {scrollButtons.top && <Pressable accessibilityRole='button' accessibilityLabel='Go to oldest images' disabled={jumpingToOldest} onPress={() => void jumpToOldest()} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong, opacity: jumpingToOldest ? 0.6 : 1 }}><ArrowUp size={21} color={theme.text} /></Pressable>}
            {scrollButtons.bottom && <Pressable accessibilityRole='button' accessibilityLabel='Go to newest images' disabled={jumpingToOldest} onPress={() => void jumpToNewest()} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong, opacity: jumpingToOldest ? 0.6 : 1 }}><ArrowDown size={21} color={theme.text} /></Pressable>}
        </View>}
        {selectMode && <View pointerEvents='box-none' style={{ position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: insets.bottom + 88, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderRadius: 30, borderWidth: 1, borderColor: '#38383b', backgroundColor: 'rgba(28,28,30,0.96)' }}>
            <Pressable accessibilityRole='button' accessibilityLabel='Share selected images' disabled={!selectedFiles.size} onPress={() => void shareSelected()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: selectedFiles.size ? 1 : 0.45 }}><Share color='#fff' size={21} /></Pressable>
            <Text accessibilityLiveRegion='polite' style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>{selectedFiles.size} selected</Text>
            <Pressable accessibilityRole='button' accessibilityLabel='Delete selected images' disabled={!selectedFiles.size || selectionBusy} onPress={deleteSelected} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: selectedFiles.size ? 1 : 0.45 }}><Trash2 color='#ff5965' size={21} /></Pressable>
        </View>}
        {uploadAccess && <PhotoUploadPicker limited={uploadAccess.accessPrivileges === 'limited'} settings={settings} onClose={() => setUploadAccess(null)} onUploaded={() => {
            changeFilter({ search: '', favorites: false, albumId: '' })
            void loadAlbums()
            void loadGalleryMetadata(settings, { search: '', favorites: false, albumId: '' }, 0, 1).then(page => setTotalImages(page.total)).catch(() => {})
        }} />}
        <Modal visible={selectionMenuOpen} transparent animationType='fade' presentationStyle='overFullScreen' onRequestClose={() => setSelectionMenuOpen(false)}>
            <View style={{ flex: 1, justifyContent: 'flex-start', alignItems: 'center', paddingTop: headerTop + 46, paddingHorizontal: 22, backgroundColor: 'rgba(0,0,0,0.46)' }}>
                <Pressable accessibilityRole='button' accessibilityLabel='Close selected image actions' onPress={() => setSelectionMenuOpen(false)} style={StyleSheet.absoluteFill} />
                <View style={{ width: '100%', maxWidth: 410, maxHeight: '78%', overflow: 'hidden', borderRadius: 26, borderWidth: 1, borderColor: '#444448', backgroundColor: 'rgba(28,28,30,0.97)', paddingHorizontal: 16, paddingVertical: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10 }}>
                        <Text style={{ color: '#fff', fontSize: 17, fontWeight: '700' }}>Image actions</Text>
                        <Pressable accessibilityRole='button' accessibilityLabel='Close image actions' onPress={() => setSelectionMenuOpen(false)} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#242426' }}><X size={19} color='#fff' /></Pressable>
                    </View>
                    <ScrollView keyboardShouldPersistTaps='handled' contentContainerStyle={{ paddingBottom: 8 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#3b3b3f' }}>
                            <SelectionAction icon={<Clapperboard size={21} color='#fff' />} label='Slideshow' disabled={!selectedFiles.size} onPress={startSlideshow} />
                            <SelectionAction icon={<Heart size={21} color='#fff' />} label='Favorite' disabled={!selectedFiles.size || selectionBusy} onPress={() => void favoriteSelected()} />
                            <SelectionAction icon={<Trash2 size={21} color='#ff5965' />} label='Delete' destructive disabled={!selectedFiles.size || selectionBusy} onPress={deleteSelected} />
                        </View>
                        <SelectionActionRow icon={<Copy size={20} color='#fff' />} label='Copy links' disabled={!selectedFiles.size} onPress={() => { setSelectionMenuOpen(false); void shareSelected() }} />
                        <SelectionActionRow icon={<Copy size={20} color='#77777c' />} label='Duplicate' disabled />
                        <SelectionActionRow icon={<EyeOff size={20} color='#fff' />} label='Hide from this gallery' disabled={!selectedFiles.size} onPress={() => {
                            setHiddenFileIds(current => new Set([...current, ...selectedFiles]))
                            closeSelection()
                        }} />
                        <View style={{ height: 1, backgroundColor: '#3b3b3f', marginVertical: 7 }} />
                        <SelectionActionRow icon={<Laptop size={20} color='#fff' />} label='Add to album' disabled={!selectedFiles.size || selectionBusy} onPress={() => { setSelectionMenuOpen(false); setAlbumPickerOpen(true) }} />
                        <View style={{ height: 1, backgroundColor: '#3b3b3f', marginVertical: 7 }} />
                        <SelectionActionRow icon={<CalendarClock size={20} color='#77777c' />} label='Adjust date and time' disabled />
                        <SelectionActionRow icon={<MapPin size={20} color='#77777c' />} label='Adjust position' disabled />
                    </ScrollView>
                </View>
            </View>
        </Modal>
        <Modal visible={selectionToolsOpen} transparent animationType='fade' presentationStyle='overFullScreen' onRequestClose={() => setSelectionToolsOpen(false)}>
            <View style={{ flex: 1, justifyContent: 'flex-start', alignItems: 'center', paddingTop: headerTop + 46, paddingHorizontal: 22, backgroundColor: 'rgba(0,0,0,0.46)' }}>
                <Pressable accessibilityRole='button' accessibilityLabel='Close sort and display options' onPress={() => setSelectionToolsOpen(false)} style={StyleSheet.absoluteFill} />
                <View style={{ width: '100%', maxWidth: 410, maxHeight: '82%', overflow: 'hidden', borderRadius: 26, borderWidth: 1, borderColor: '#444448', backgroundColor: 'rgba(28,28,30,0.97)', padding: 16 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={{ color: '#fff', fontSize: 17, fontWeight: '700' }}>Sort and display</Text>
                        <Pressable accessibilityRole='button' accessibilityLabel='Close sort and display options' onPress={() => setSelectionToolsOpen(false)} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#242426' }}><X size={19} color='#fff' /></Pressable>
                    </View>
                    <ScrollView contentContainerStyle={{ gap: 4, paddingVertical: 10 }}>
                        <Text style={{ color: '#a1a1a6', fontSize: 13, fontWeight: '600', paddingVertical: 8 }}>Sort</Text>
                        <SelectionOption label='Date taken' selected={selectionSort === 'taken'} onPress={() => setGallerySort('taken')} />
                        <SelectionOption label='Recently added' selected={selectionSort === 'added'} onPress={() => setGallerySort('added')} />
                        <View style={{ height: 1, backgroundColor: '#3b3b3f', marginVertical: 8 }} />
                        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
                            {(['filter', 'display'] as const).map(tab => <Pressable key={tab} accessibilityRole='tab' accessibilityState={{ selected: selectionToolsTab === tab }} onPress={() => setSelectionToolsTab(tab)} style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 20, backgroundColor: selectionToolsTab === tab ? '#3a3a3d' : 'transparent', borderWidth: 1, borderColor: '#444448' }}><Text style={{ color: '#fff', fontWeight: '600', textTransform: 'capitalize' }}>{tab}</Text></Pressable>)}
                        </View>
                        {selectionToolsTab === 'filter' ? <>
                            {[
                                { key: 'all', label: 'All items', supported: true },
                                { key: 'favorites', label: 'Favorites', supported: true },
                                { key: 'edited', label: 'Edited', supported: false },
                                { key: 'images', label: 'Images', supported: true },
                                { key: 'videos', label: 'Videos', supported: true },
                                { key: 'screenshots', label: 'Screenshots', supported: true },
                                { key: 'shared', label: 'Shared with you', supported: false },
                                { key: 'mac', label: 'From my Mac', supported: false },
                                { key: 'not-album', label: 'Not in an album', supported: false },
                            ].map(option => <SelectionOption key={option.key} label={option.label} selected={selectionCategory === option.key} disabled={!option.supported} onPress={() => setSelectionFilter(option.key as typeof selectionCategory)} />)}
                        </> : <>
                            <Text style={{ color: '#a1a1a6', fontSize: 13, paddingVertical: 6 }}>Zoom</Text>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <SelectionOption label='Zoom in' onPress={() => setColumns(value => Math.max(3, value - 1))} />
                                <SelectionOption label='Zoom out' onPress={() => setColumns(value => Math.min(30, value + 1))} />
                            </View>
                            <Text style={{ color: '#a1a1a6', fontSize: 13, paddingVertical: 6 }}>Show</Text>
                            <SelectionOption label='Screenshots' selected={showScreenshots} onPress={() => setShowScreenshots(value => !value)} />
                            <SelectionOption label='Shared with you' disabled />
                            <SelectionOption label='From my Mac' disabled />
                        </>}
                    </ScrollView>
                </View>
            </View>
        </Modal>
        <Modal visible={albumPickerOpen} transparent animationType='fade' presentationStyle='overFullScreen' onRequestClose={() => setAlbumPickerOpen(false)}>
            <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.62)' }}>
                <Pressable accessibilityRole='button' accessibilityLabel='Close album picker' onPress={() => setAlbumPickerOpen(false)} style={StyleSheet.absoluteFill} />
                <View style={{ maxHeight: '70%', borderRadius: 22, borderWidth: 1, borderColor: '#444448', backgroundColor: 'rgba(28,28,30,0.98)', padding: 16 }}>
                    <Text style={{ color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 8 }}>Add to album</Text>
                    <ScrollView>{albums.length ? albums.map(album => <Pressable key={album.id} accessibilityRole='button' disabled={selectionBusy} onPress={() => void addSelectedToAlbum(album.id)} style={{ minHeight: 48, justifyContent: 'center', borderBottomWidth: 1, borderColor: '#3b3b3f', opacity: selectionBusy ? 0.5 : 1 }}><Text style={{ color: '#fff', fontSize: 15 }}>{album.name}</Text></Pressable>) : <Text style={{ color: '#a1a1a6', paddingVertical: 12 }}>No albums available.</Text>}</ScrollView>
                </View>
            </View>
        </Modal>
        <Modal visible={!!preview} transparent animationType='fade' presentationStyle='overFullScreen' onRequestClose={() => { setPreview(null); setSlideshowIds([]); setInfoOpen(false); setMoreOpen(false) }}>
            <View style={{ flex: 1, backgroundColor: '#000', paddingHorizontal: 18, paddingTop: safeAreaTopInset(insets.top, Platform.OS) + 8, paddingBottom: insets.bottom + 12 }}>
                <View style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, zIndex: 2 }}>
                    <Pressable accessibilityRole='button' accessibilityLabel='Back to gallery' onPress={() => { setPreview(null); setSlideshowIds([]); setInfoOpen(false); setMoreOpen(false) }} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#1c1c1e', borderWidth: 1, borderColor: '#363638' }}><ArrowLeft size={23} color='#fff' /></Pressable>
                    <View style={{ minWidth: 140, flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 42, borderRadius: 24, backgroundColor: '#1c1c1e', borderWidth: 1, borderColor: '#303033', paddingHorizontal: 10 }}>
                        <Text numberOfLines={1} style={{ color: '#fff', fontSize: 14, fontWeight: '700', textTransform: 'capitalize' }}>{previewDateLabel}</Text>
                        {!!previewTimeLabel && <Text style={{ color: '#d0d0d2', fontSize: 12 }}>{previewTimeLabel}</Text>}
                    </View>
                    <Pressable accessibilityRole='button' accessibilityLabel='More image controls' onPress={() => setMoreOpen(value => !value)} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#1c1c1e', borderWidth: 1, borderColor: '#363638' }}><MoreHorizontal size={22} color='#fff' /></Pressable>
                </View>
                {moreOpen && <View style={{ position: 'absolute', zIndex: 4, top: safeAreaTopInset(insets.top, Platform.OS) + 58, right: 18, width: 210, borderRadius: 20, borderWidth: 1, borderColor: '#38383b', backgroundColor: 'rgba(28,28,30,0.98)', padding: 8 }}>
                    <Pressable accessibilityRole='button' onPress={() => { setMoreOpen(false); setAlbumsOpen(true); setPreview(null); setInfoOpen(false) }} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}><Text style={{ color: '#fff', fontSize: 14 }}>Manage albums</Text></Pressable>
                    {preview && <Pressable accessibilityRole='button' onPress={() => beginEdit(preview)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}><Text style={{ color: '#fff', fontSize: 14 }}>Edit details</Text></Pressable>}
                    {preview && <Pressable accessibilityRole='button' onPress={() => confirmDelete(preview)} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}><Text style={{ color: '#ff6672', fontSize: 14 }}>Delete</Text></Pressable>}
                </View>}
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', marginVertical: 12 }} {...previewSwipeResponder.panHandlers}>
                    {previewUri ? <Image source={{ uri: previewUri }} resizeMode='contain' style={{ width: '100%', height: '100%' }} /> : <Text style={{ color: '#8e8e93', fontSize: 14 }}> </Text>}
                </View>
                {infoOpen && preview && <View style={{ borderRadius: 18, overflow: 'hidden', backgroundColor: '#242428', marginBottom: 10 }}>
                    <View style={{ paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#424247' }}>
                        <Text style={{ color: '#fff', fontSize: 16, fontWeight: '600' }}>{previewDate ? `${previewDateLabel} · ${previewTimeLabel}` : '—'}</Text>
                        <Text numberOfLines={1} style={{ color: '#a1a1a6', fontSize: 14, marginTop: 4 }}>{preview.name}</Text>
                    </View>
                    <View style={{ paddingHorizontal: 14, paddingVertical: 10, gap: 7 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ color: '#fff', fontSize: 16 }}>{isScreenshot ? 'Screenshot' : 'Image'}</Text><Text style={{ color: '#fff', backgroundColor: '#3a3a40', borderRadius: 6, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 3, fontSize: 12, fontWeight: '600' }}>{preview.type.split('/')[1]?.toUpperCase() || 'IMAGE'}</Text></View>
                        <Text style={{ color: '#a1a1a6', fontSize: 14 }}>{previewInfo?.lens || previewInfo?.camera || 'No lens information'}</Text>
                        <Text style={{ color: '#a1a1a6', fontSize: 14 }}>{`${megapixels} · ${resolution} · ${photoSize(preview.size_bytes)}`}</Text>
                    </View>
                    <View style={{ paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#424247' }}>
                        <Text style={{ color: previewLocation ? '#459dff' : '#a1a1a6', fontSize: 14 }}>{previewLocation || '—'}</Text>
                    </View>
                </View>}
                {preview && <View style={{ minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <Pressable accessibilityRole='button' accessibilityLabel='Share image' onPress={() => void sharePreview()} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 25, backgroundColor: '#1c1c1e', borderWidth: 1, borderColor: '#363638' }}><Share size={22} color='#fff' /></Pressable>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', flex: 1, maxWidth: 220, minHeight: 48, borderRadius: 26, borderWidth: 1, borderColor: '#363638', backgroundColor: '#1c1c1e' }}>
                        <Pressable accessibilityRole='button' accessibilityLabel={preview.is_favorite ? 'Remove from favorites' : 'Mark as favorite'} disabled={!!favoriteBusy} onPress={() => void toggleFavorite(preview)} style={{ width: 48, height: 46, alignItems: 'center', justifyContent: 'center' }}><Heart size={22} color={preview.is_favorite ? '#ff5965' : '#fff'} fill={preview.is_favorite ? '#ff5965' : 'transparent'} /></Pressable>
                        <Pressable accessibilityRole='button' accessibilityLabel={infoOpen ? 'Hide image info' : 'Show image info'} onPress={() => setInfoOpen(value => !value)} style={{ width: 48, height: 46, alignItems: 'center', justifyContent: 'center' }}><Info size={22} color={infoOpen ? '#459dff' : '#fff'} /></Pressable>
                        <Pressable accessibilityRole='button' accessibilityLabel='Edit image details' onPress={() => beginEdit(preview)} style={{ width: 48, height: 46, alignItems: 'center', justifyContent: 'center' }}><Pencil size={21} color='#fff' /></Pressable>
                    </View>
                    <Pressable accessibilityRole='button' accessibilityLabel='Delete image' onPress={() => confirmDelete(preview)} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 25, backgroundColor: '#1c1c1e', borderWidth: 1, borderColor: '#363638' }}><Trash2 size={22} color='#fff' /></Pressable>
                </View>}
            </View>
        </Modal>
        <Modal visible={editOpen} transparent animationType='fade' onRequestClose={() => setEditOpen(false)}>
            <View style={{ flex: 1, justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0,0,0,0.62)' }}>
                <View style={{ borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.backgroundRaised, padding: 18, gap: 12 }}>
                    <Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Edit name</Text>
                    <VoiceTextInput accessibilityLabel='Image filename' value={editName} onChangeText={setEditName} maxLength={255} autoCapitalize='none' placeholder='Filename' placeholderTextColor={theme.textSoft} style={{ minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: theme.surfaceBorder, color: theme.text, paddingHorizontal: 12 }} />
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}><PillButton small label='Cancel' disabled={editBusy} onPress={() => setEditOpen(false)} /><PillButton small label={editBusy ? 'Saving…' : 'Save'} disabled={editBusy || !editName.trim()} tone='accent' onPress={() => void saveEdit()} /></View>
                </View>
            </View>
        </Modal>
    </View>
}

function PhotoUploadPicker({ settings, limited, onClose, onUploaded }: { limited: boolean, settings: AppSettings, onClose: () => void, onUploaded: () => void }) {
    const theme = useAppTheme()
    const insets = useSafeAreaInsets()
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
    useEffect(() => {
        active.current = true
        stopRequested.current = false
        void loadPhotos(false)
        return () => { active.current = false; stopRequested.current = true }
    }, [])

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
                <PillButton label={busy ? 'Uploading…' : `Upload ${selected.size} photo${selected.size === 1 ? '' : 's'}`} tone='accent' disabled={busy || !selected.size || loading} small onPress={() => void uploadSelected()} />
                {busy && <PillButton label={stopping ? 'Stopping…' : 'Stop after current'} disabled={stopping} small onPress={() => { stopRequested.current = true; setStopping(true) }} />}
            </View>
            {!!uploadedCount && <Text style={buttonStyle}>{uploadedCount} photo{uploadedCount === 1 ? '' : 's'} added to your library.</Text>}
            {!!progress && <Text accessibilityLiveRegion='polite' style={{ color: theme.textMuted }}>{progress}</Text>}
            {!!error && <InlineNotice message={error} />}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                <PillButton label={loading ? 'Loading…' : 'Refresh device photos'} disabled={loading || busy} small onPress={() => void loadPhotos(false)} />
                {limited && <PillButton label='Choose more photos' disabled={loading || busy} small onPress={() => { void MediaLibrary.presentPermissionsPickerAsync().then(() => loadPhotos(false)).catch(() => setError('Unable to change photo access.')) }} />}
            </View>
            <ScrollView contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {photos.map(photo => <Pressable key={photo.id} accessibilityRole='checkbox' accessibilityLabel={`Select ${photo.filename}`} accessibilityState={{ checked: selected.has(photo.id), disabled: busy }} disabled={busy} onPress={() => togglePhoto(photo.id)} style={{ width: '30%', gap: 4 }}>
                    <Image source={{ uri: photo.uri }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12, borderWidth: selected.has(photo.id) ? 3 : 0, borderColor: theme.surfaceBorder, backgroundColor: theme.ambientNeutral }} />
                    <Text numberOfLines={1} style={buttonStyle}>{selected.has(photo.id) ? '✓ ' : ''}{photo.filename}</Text>
                </Pressable>)}
                {!photos.length && !loading && <Text style={{ color: theme.textMuted }}>No photos available. Check the selected photo access or refresh.</Text>}
                {hasMore && <PillButton label={loading ? 'Loading…' : 'Load more photos'} disabled={loading || busy} small onPress={() => void loadPhotos(true)} />}
            </ScrollView>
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
