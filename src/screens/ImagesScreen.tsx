import { ReadRetry } from '../components/ReadRetry'
import { refreshPages } from '../lib/refresh-pages'
import { ImportBar, usePhotoImport } from '../components/usePhotoImport'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { IconAction } from '../components/CompactControls'
import { ActivityIndicator, Alert, FlatList, Image, Linking, Modal, PanResponder, Platform, Pressable, RefreshControl, ScrollView, Share as NativeShare, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Text } from '../components/LocalizedText'
import { Images, ImagePlus, Square, ArrowDown, ArrowLeft, ArrowUp, Check, CircleCheck, Clapperboard, Copy, Eye, EyeOff, Heart, Info, Laptop, MoreHorizontal, Pencil, Search, Share, SlidersHorizontal, Trash2, Upload, X } from 'lucide-react-native'
import * as ExifReader from 'exifreader'
import { File as LocalFile } from 'expo-file-system'
import * as MediaLibrary from 'expo-media-library'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { AppSettings } from '../types'
import { deleteGalleryFile, favoriteGalleryFile, loadGalleryAlbums, loadGalleryEdge, galleryPageSize, loadGalleryMetadata, loadGalleryPage, updateGalleryFile, uploadGalleryPhoto, workspaceAccountKey, WorkspaceRequestError, type GalleryAlbum, type GalleryFile, type GalleryFilter } from '../lib/workspace-data'
import { GalleryAlbumImage, GalleryPhotoSkeleton } from '../components/GalleryPhoto'
import { addAlbumPhotos, loadAlbumDetail, loadGalleryAlbumImage, loadRecentGallerySnapshot, saveRecentGallerySnapshot } from '../lib/gallery-albums'
import { HeaderShade, InlineNotice, PillButton, useBottomBarScrollReporter } from '../components/ui'
import { spacing } from '../theme/tokens'
import { useAppTheme } from '../theme/context'
import { safeAreaTopInset } from '../lib/safe-area'
import { setStringAsync } from 'expo-clipboard'
import { galleryJumpButtons, nextPreviewFile, galleryVisibility, galleryLinks, galleryMedia, visibleSelection, type GalleryCategory } from '../lib/gallery-navigation'
import { useVisibleSignal } from '../hooks/useVisibleRequests'
import { useRefreshOnReentry } from '../hooks/useRefreshOnReentry'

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

function SelectionOption({ label, selected = false, onPress }: { label: string, selected?: boolean, onPress: () => void }) {
    return <Pressable accessibilityRole='button' accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress} style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 }}>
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
            return Number.isFinite(timestamp) ? timestamp + (sort !== 'added' && file.photo_taken_at ? (file.photo_taken_offset_minutes || 0) * 60_000 : 0) : 0
        }
        return time(right) - time(left)
    })
    for (const file of dated) {
        const date = sort === 'added' ? calendarMonth(file.uploaded_at) : calendarMonth(file.photo_taken_at || file.source_modified_at || file.uploaded_at, file.photo_taken_at ? file.photo_taken_offset_minutes : 0)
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
    const [uploadAccess, setUploadAccess] = useState<MediaLibrary.PermissionResponse | null>(null)
    const checkingAccess = useRef(false)
    useEffect(() => () => { checkingAccess.current = false }, [])
    const importer = usePhotoImport(settings, () => {
        void load(false, settings, true)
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
    const [files, setFiles] = useState<GalleryFile[]>([])
    const [totalImages, setTotalImages] = useState<number | null>(null)
    const [albums, setAlbums] = useState<GalleryAlbum[]>([])
    const [collection, setCollection] = useState<Omit<GalleryFilter, 'media'>>({ search: '', favorites: false, albumId: '' })
    const [loading, setLoading] = useState(true)
    const [failedPage, setFailedPage] = useState<boolean | null>(null)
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
    const [selection, setSelection] = useState<Set<string>>(new Set())
    const [selectionMenuOpen, setSelectionMenuOpen] = useState(false)
    const [selectionToolsOpen, setSelectionToolsOpen] = useState(false)
    const [selectionToolsTab, setSelectionToolsTab] = useState<'filter' | 'display'>('filter')
    const [selectionCategory, setSelectionCategory] = useState<GalleryCategory>('images')
    const media = galleryMedia(selectionCategory)
    const filter = useMemo<GalleryFilter>(() => ({ ...collection, media }), [collection, media])
    const [selectionSort, setSelectionSort] = useState<'taken' | 'added'>('taken')
    const [showScreenshots, setShowScreenshots] = useState(true)
    const [hiddenFileIds, setHiddenFileIds] = useState<Set<string>>(new Set())
    const [slideshowIds, setSlideshowIds] = useState<string[]>([])
    const [albumPickerOpen, setAlbumPickerOpen] = useState(false)
    const [selectionBusy, setSelectionBusy] = useState(false)
    const [columns, setColumns] = useState(3)
    const [searchOpen, setSearchOpen] = useState(false)
    const [scrollButtons, setScrollButtons] = useState({ top: false, bottom: false })
    const [jumping, setJumping] = useState(false)
    const pinchStart = useRef<{ distance: number, columns: number } | null>(null)
    const listRef = useRef<FlatList<GalleryGridEntry> | null>(null)
    const isVisible = useMemo(() => galleryVisibility(hiddenFileIds, selectionCategory, showScreenshots),
        [hiddenFileIds, selectionCategory, showScreenshots])
    const previewFiles = useMemo(() => files.filter(isVisible), [files, isVisible])
    const selectedFiles = useMemo(() => visibleSelection(selection, previewFiles), [selection, previewFiles])
    useEffect(() => {
        if (selection !== selectedFiles) setSelection(current => visibleSelection(current, previewFiles))
    }, [selection, selectedFiles, previewFiles])
    const visibleGalleryFiles = useMemo(() => {
        return [...previewFiles].sort((left, right) => {
            const leftDate = Date.parse(selectionSort === 'added' ? left.uploaded_at || '' : left.photo_taken_at || left.source_modified_at || left.uploaded_at || '') || 0
            const rightDate = Date.parse(selectionSort === 'added' ? right.uploaded_at || '' : right.photo_taken_at || right.source_modified_at || right.uploaded_at || '') || 0
            return leftDate - rightDate || left.id.localeCompare(right.id)
        })
    }, [previewFiles, selectionSort])
    const gridEntries = useMemo(() => visibleGalleryFiles.length ? galleryGridEntries(visibleGalleryFiles, columns, selectionSort) : loading ? Array.from({ length: 6 }, (_, index) => ({ key: `loading:${index}`, loading: true })) : [], [visibleGalleryFiles, columns, loading, selectionSort])
    const sequence = useRef(0)
    const signal = useVisibleSignal()
    const windowStart = useRef(0)
    const offset = useRef(0)
    const paged = useRef(false)
    const hasRenderedFiles = useRef(false)
    const autoLoadOffset = useRef<number | null>(null)
    const loadingOlder = useRef(false)
    const newerPage = useRef<Promise<GalleryFile[] | undefined> | null>(null)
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
        windowStart.current = 0
        paged.current = false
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
        if (!signal || signal.aborted || !preview || !slideshowIds.length) return
        const timer = setTimeout(() => {
            if (signal.aborted) return
            const next = slideshowIds[slideshowIds.indexOf(preview.id) + 1]
            const file = previewFiles.find(item => item.id === next)
            if (file) setPreview(file)
            else { setSlideshowIds([]); setPreview(null) }
        }, 4000)
        return () => clearTimeout(timer)
    }, [signal, preview?.id, slideshowIds, previewFiles])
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
    async function load(more: boolean, refreshedSettings = settings, automatic = false): Promise<{ success: boolean, hasMore: boolean, files: GalleryFile[] }> {
        if (automatic && windowStart.current) return { success: false, hasMore: false, files: [] }
        const request = ++sequence.current
        setFailedPage(null)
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
            if (automatic && paged.current && page.hasMore) {
                const merged = refreshPages(files, page.files, page.hasMore)
                if (merged !== files) {
                    setFiles(merged)
                    offset.current = merged.length
                }
            } else {
                if (!more) windowStart.current = 0
                paged.current = more
                setFiles(current => more ? [...current, ...page.files.filter(file => !current.some(item => item.id === file.id))] : page.files)
                offset.current = page.nextOffset
                setHasMore(page.hasMore)
            }
            const isDefaultGallery = !filter.search.trim() && !filter.favorites && !filter.albumId && (filter.media || 'images') === 'images' && (filter.sort || 'taken') === 'taken'
            if (!more && isDefaultGallery) {
                void saveRecentGallerySnapshot(settings, { files: page.files, nextOffset: Math.min(page.nextOffset, 50), hasMore: page.hasMore, total: totalImages || 0 }).catch(() => {})
            }
            return { success: true, hasMore: page.hasMore, files: page.files }
        } catch (cause) {
            if (request === sequence.current) { setFailedPage(more); setError(galleryErrorMessage(cause, 'Unable to load images.')) }
            return { success: false, hasMore: false, files: [] }
        } finally { if (request === sequence.current) setLoading(false) }
    }
    useRefreshOnReentry(() => {
        if (!loadingOlder.current && !jumping && !loading && !preview && !selectMode) void load(false, settings, true)
        void loadAlbums()
    })
    async function jump(oldest: boolean) {
        if (!signal || signal.aborted || jumping) return
        const request = ++sequence.current
        setJumping(true)
        try {
            const page = await loadGalleryEdge(settings, filter, oldest, signal).catch(async cause => {
                if (signal.aborted || request !== sequence.current) throw cause
                const next = await refreshSessionAfterUnauthorized(cause)
                if (signal.aborted || request !== sequence.current) throw cause
                return loadGalleryEdge(next, filter, oldest, signal)
            })
            if (signal.aborted || request !== sequence.current) return
            windowStart.current = page.start
            offset.current = page.nextOffset
            autoLoadOffset.current = null
            paged.current = page.start > 0
            setScrollButtons({ top: false, bottom: oldest && page.start > 0 })
            setFiles(page.files)
            setHasMore(page.hasMore)
            setError('')
            requestAnimationFrame(() => {
                if (signal.aborted || request !== sequence.current) return
                if (oldest) listRef.current?.scrollToEnd({ animated: false })
                else listRef.current?.scrollToOffset({ offset: 0, animated: false })
            })
        } catch (cause) {
            if (!signal.aborted && request === sequence.current) setError(galleryErrorMessage(cause, 'Unable to load images.'))
        } finally { setJumping(false) }
    }
    // The inverted list can now start at the far end of a large library.
    // A swipe can reach the boundary while the grid is already fetching that page.
    function loadNewer() {
        if (!newerPage.current) {
            newerPage.current = fetchNewer().finally(() => { newerPage.current = null })
        }
        return newerPage.current
    }
    async function fetchNewer() {
        if (!signal || signal.aborted || !windowStart.current || loadingOlder.current || jumping) return
        const request = ++sequence.current
        const start = Math.max(0, windowStart.current - galleryPageSize)
        loadingOlder.current = true
        try {
            const page = await loadGalleryPage(settings, filter, start, signal, windowStart.current - start)
            if (signal.aborted || request !== sequence.current) return
            windowStart.current = start
            const ids = new Set(page.files.map(file => file.id))
            setFiles(current => [...page.files, ...current.filter(file => !ids.has(file.id))])
            return page.files
        } catch (cause) {
            if (!signal.aborted && request === sequence.current) setError(galleryErrorMessage(cause, 'Unable to load images.'))
        } finally { loadingOlder.current = false }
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
            if (nextId) setPreview(previewFiles.find(file => file.id === nextId) || null)
            return
        }
        const index = previewFiles.findIndex(file => file.id === preview.id)
        if (index < 0) return
        if (direction < 0 && index > 0) { setPreview(previewFiles[index - 1]!); return }
        if (direction > 0 && index < previewFiles.length - 1) { setPreview(previewFiles[index + 1]!); return }
        if (direction < 0 && windowStart.current) {
            const page = await loadNewer()
            if (page && !signal?.aborted) {
                const next = nextPreviewFile(page.filter(isVisible), files)
                if (next) setPreview(current => current?.id === preview.id ? next : current)
            }
            return
        }
        if (direction > 0 && hasMore) {
            const page = await load(true)
            const next = page.files.find(isVisible)
            if (page.success && next && !signal?.aborted) setPreview(current => current?.id === preview.id ? next : current)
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
    function changeFilter(next: typeof collection) {
        sequence.current += 1
        setFiles([])
        hasRenderedFiles.current = false
        setLoading(true)
        offset.current = 0
        autoLoadOffset.current = null
        setHasMore(false)
        setSelection(new Set())
        setSelectMode(false)
        setCollection(next)
    }
    function changeCollection(favorites: boolean) {
        setSelectionCategory('all')
        changeFilter({ ...collection, favorites, albumId: '' })
    }
    const headerIcon = {
        width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder,
        alignItems: 'center', justifyContent: 'center',
    } as const
    const headerTop = Math.max(0, safeAreaTopInset(insets.top, Platform.OS) - spacing.xl) + spacing.sm
    const openPreview = (file: GalleryFile) => { setPreview(file) }
    const toggleSelectedFile = (file: GalleryFile) => setSelection(current => {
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
        setSelection(new Set())
        setSelectionMenuOpen(false)
        setSelectionToolsOpen(false)
    }
    function setGallerySort(sort: 'taken' | 'added') {
        setSelectionSort(sort)
        setCollection(current => current.sort === sort ? current : { ...current, sort })
    }
    async function copySelectedLinks() {
        const links = galleryLinks(settings.cdnBaseUrl, files, selectedFiles)
        if (!links) return
        try {
            if (await setStringAsync(links)) return
        } catch { /* Use the same feedback for native errors and declined writes. */ }
        setError('Could not copy links.')
    }
    async function shareSelected() {
        const links = galleryLinks(settings.cdnBaseUrl, files, selectedFiles)
        if (!links) return
        try { await NativeShare.share({ title: `${selectedFiles.size} selected`, message: links, ...(!links.includes('\n') ? { url: links } : {}) }) }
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
        const ids = previewFiles.filter(file => selectedFiles.has(file.id)).map(file => file.id)
        if (!ids.length) return
        setSlideshowIds(ids)
        setSelectMode(false)
        setSelection(new Set())
        setSelectionMenuOpen(false)
        setPreview(previewFiles.find(file => file.id === ids[0]) || null)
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
    return <View style={{ flex: 1, backgroundColor: theme.background }}>
        <FlatList ref={listRef} inverted maintainVisibleContentPosition={{ minIndexForVisible: 0 }} data={gridEntries} keyExtractor={entry => entry.key} style={StyleSheet.absoluteFill} onScroll={event => {
            const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent
            reportBottomBarScroll?.(contentOffset.y, true)
            const rowHeight = screenWidth / Math.max(1, columns) + 2
            const nearOldestEnd = contentOffset.y + layoutMeasurement.height >= contentSize.height - rowHeight * 2
            const next = galleryJumpButtons(contentOffset.y, layoutMeasurement.height, rowHeight, windowStart.current, nearOldestEnd)
            setScrollButtons(current => current.top === next.top && current.bottom === next.bottom ? current : next)
            if (jumping || !signal || signal.aborted) return
            if (windowStart.current && contentOffset.y < rowHeight * 2) void loadNewer()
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
                            <Pressable accessibilityRole='button' accessibilityLabel='Select images' onPress={() => { setSelectMode(true); setSelection(new Set()); setSelectionCategory('all') }} hitSlop={4} style={headerIcon}><CircleCheck color={theme.text} size={20} /></Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close image search' : 'Search images'} onPress={() => { setSearchOpen(value => !value); if (searchOpen) changeFilter({ ...collection, search: '' }) }} hitSlop={4} style={headerIcon}>{searchOpen ? <X color={theme.text} size={20} /> : <Search color={theme.text} size={20} />}</Pressable>
                            <Pressable accessibilityRole='button' accessibilityLabel='Upload photos' accessibilityHint='Hold for automatic import settings' onLongPress={photoImportOptions} onPress={() => void openPhotoUpload()} hitSlop={4} style={headerIcon}><Upload color={theme.text} size={20} /></Pressable>
                        </>}
                    </View>
                </View>
                {searchOpen && <VoiceTextInput accessibilityLabel='Search images' autoFocus autoCorrect={false} autoCapitalize='none' placeholder='Search photos or places' placeholderTextColor={theme.textSoft} value={filter.search} onChangeText={search => changeFilter({ ...collection, search })} style={{ minHeight: 42, color: theme.text, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 12, backgroundColor: theme.ambientNeutral }} />}
                {!selectMode && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center', gap: 8 }} style={{ marginTop: 0 }}>
                    {hiddenFileIds.size > 0 && <Pressable accessibilityRole='button' accessibilityLabel={`Unhide all (${hiddenFileIds.size})`} onPress={() => setHiddenFileIds(new Set())}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, minHeight: 40 }}>
                        <Eye size={16} color={theme.text} />
                        <Text style={{ color: theme.text, fontSize: 13 }}>Unhide all ({hiddenFileIds.size})</Text>
                    </Pressable>}
                    {[
                        { label: 'All', selected: !filter.favorites && !filter.albumId, onPress: () => changeCollection(false) },
                        { label: 'Favorites', selected: filter.favorites, onPress: () => changeCollection(true) },
                        ...albums.map(album => ({ label: album.name, selected: filter.albumId === album.id, onPress: () => changeFilter({ ...collection, albumId: album.id, favorites: false }) })),
                    ].map(item => <Pressable key={item.label} onPress={item.onPress} style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, backgroundColor: item.selected ? theme.surfaceStrong : 'transparent', borderWidth: 1, borderColor: item.selected ? theme.surfaceBorder : 'transparent' }}><Text numberOfLines={1} style={{ color: item.selected ? theme.text : theme.textMuted, fontSize: 13, fontWeight: item.selected ? '700' : '500' }}>{item.label}</Text></Pressable>)}
                </ScrollView>}
                {importer.progress && <ImportBar progress={importer.progress} stop={importer.stop} />}
                {!!albumError && <View style={{ gap: spacing.xs }}><InlineNotice message={`Albums: ${albumError}`} /><ReadRetry read={() => void loadAlbums()} /></View>}
                {!!error && <View style={{ gap: spacing.xs }}><InlineNotice message={error} />{failedPage !== null && <ReadRetry disabled={loading || !!preview || jumping || selectMode} read={() => void load(failedPage, settings, !failedPage)} />}</View>}
                {!files.length && !loading && !error && <View pointerEvents='none' style={{ paddingTop: spacing.lg, alignItems: 'center', gap: spacing.sm }}>
                    {filter.search ? <Search size={32} color={theme.textMuted} /> : filter.favorites ? <Heart size={32} color={theme.textMuted} /> : <Images size={32} color={theme.textMuted} />}
                    <Text style={{ color: theme.textMuted, fontSize: 15 }}>{filter.search ? 'No matching images' : filter.favorites ? 'No favorites yet' : filter.albumId ? 'Empty album' : 'No images yet'}</Text>
                </View>}
            </View>
        </View>
        {!selectMode && (scrollButtons.top || scrollButtons.bottom) && <View pointerEvents='box-none' style={{ position: 'absolute', right: spacing.lg, bottom: insets.bottom + 92, gap: 8 }}>
            {scrollButtons.top && <Pressable accessibilityRole='button' accessibilityLabel='Go to oldest images' disabled={jumping} onPress={() => void jump(true)} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong, opacity: jumping ? 0.6 : 1 }}><ArrowUp size={21} color={theme.text} /></Pressable>}
            {scrollButtons.bottom && <Pressable accessibilityRole='button' accessibilityLabel='Go to newest images' disabled={jumping} onPress={() => void jump(false)} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: theme.surfaceBorder, backgroundColor: theme.surfaceStrong, opacity: jumping ? 0.6 : 1 }}><ArrowDown size={21} color={theme.text} /></Pressable>}
        </View>}
        {selectMode && <View pointerEvents='box-none' style={{ position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: insets.bottom + 88, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderRadius: 30, borderWidth: 1, borderColor: '#38383b', backgroundColor: 'rgba(28,28,30,0.96)' }}>
            <Pressable accessibilityRole='button' accessibilityLabel='Share selected images' disabled={!selectedFiles.size} onPress={() => void shareSelected()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: selectedFiles.size ? 1 : 0.45 }}><Share color='#fff' size={21} /></Pressable>
            <Text accessibilityLiveRegion='polite' style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>{selectedFiles.size} selected</Text>
            <Pressable accessibilityRole='button' accessibilityLabel='Delete selected images' disabled={!selectedFiles.size || selectionBusy} onPress={deleteSelected} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', opacity: selectedFiles.size ? 1 : 0.45 }}><Trash2 color='#ff5965' size={21} /></Pressable>
        </View>}
        {uploadAccess && <PhotoUploadPicker limited={uploadAccess.accessPrivileges === 'limited'} settings={settings} onClose={() => setUploadAccess(null)} onUploaded={() => {
            setSelectionCategory('images')
            changeFilter({ search: '', favorites: false, albumId: '', sort: selectionSort })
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
                        <SelectionActionRow icon={<Copy size={20} color='#fff' />} label='Copy links' disabled={!selectedFiles.size} onPress={() => { setSelectionMenuOpen(false); void copySelectedLinks() }} />
                        <SelectionActionRow icon={<EyeOff size={20} color='#fff' />} label='Hide from this gallery' disabled={!selectedFiles.size} onPress={() => {
                            setHiddenFileIds(current => new Set([...current, ...selectedFiles]))
                            closeSelection()
                        }} />
                        <View style={{ height: 1, backgroundColor: '#3b3b3f', marginVertical: 7 }} />
                        <SelectionActionRow icon={<Laptop size={20} color='#fff' />} label='Add to album' disabled={!selectedFiles.size || selectionBusy} onPress={() => { setSelectionMenuOpen(false); setAlbumPickerOpen(true) }} />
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
                            {([
                                { key: 'all', label: 'All items' },
                                { key: 'favorites', label: 'Favorites' },
                                { key: 'images', label: 'Images' },
                                { key: 'videos', label: 'Videos' },
                                { key: 'screenshots', label: 'Screenshots' },
                            ] as const).map(option => <SelectionOption key={option.key} label={option.label} selected={selectionCategory === option.key} onPress={() => setSelectionCategory(option.key)} />)}
                        </> : <>
                            <Text style={{ color: '#a1a1a6', fontSize: 13, paddingVertical: 6 }}>Zoom</Text>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <SelectionOption label='Zoom in' onPress={() => setColumns(value => Math.max(3, value - 1))} />
                                <SelectionOption label='Zoom out' onPress={() => setColumns(value => Math.min(30, value + 1))} />
                            </View>
                            <Text style={{ color: '#a1a1a6', fontSize: 13, paddingVertical: 6 }}>Show</Text>
                            <SelectionOption label='Screenshots' selected={showScreenshots} onPress={() => setShowScreenshots(value => !value)} />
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
    const [photoError, setPhotoError] = useState<{ more: boolean } | null>(null)
    const [refreshingPhotos, setRefreshingPhotos] = useState(false)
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
        setPhotoError(null)
        setRefreshingPhotos(!more)
        if (!more) setSelected(new Set())
        try {
            const result = await MediaLibrary.getAssetsAsync({ mediaType: 'photo', first: 60, sortBy: ['creationTime'], ...(more && cursor.current ? { after: cursor.current } : {}) })
            if (!active.current) return
            setPhotos(current => more ? [...current, ...result.assets.filter(photo => !current.some(item => item.id === photo.id))] : result.assets)
            cursor.current = result.endCursor
            setHasMore(result.hasNextPage)
        } catch { if (active.current) setPhotoError({ more }) }
        finally { loadingRef.current = false; if (active.current) { setLoading(false); setRefreshingPhotos(false) } }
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
    return <Modal visible animationType='slide' onRequestClose={() => { if (!uploading.current) onClose() }}>
        <View style={{ flex: 1, backgroundColor: theme.backgroundRaised, paddingHorizontal: 20, paddingTop: safeAreaTopInset(insets.top, Platform.OS) + spacing.md, paddingBottom: insets.bottom + spacing.md, gap: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <IconAction icon={X} label={uploadedCount ? 'View library' : 'Cancel'} disabled={busy} onPress={onClose} />
                <Text numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, color: theme.text, fontSize: 20, fontWeight: '600' }}>
                    {selected.size ? `${selected.size} selected` : 'Upload photos'}
                </Text>
                {limited && <IconAction icon={ImagePlus} label='Choose more photos' disabled={loading || busy}
                    onPress={() => { void MediaLibrary.presentPermissionsPickerAsync().then(() => loadPhotos(false)).catch(() => setError('Unable to change photo access.')) }} />}
                {busy ? <IconAction icon={Square} label='Stop after current' disabled={stopping} danger
                    onPress={() => { stopRequested.current = true; setStopping(true) }} />
                    : <IconAction icon={Upload} label={`Upload ${selected.size} photo${selected.size === 1 ? '' : 's'}`} disabled={!selected.size || loading} onPress={() => void uploadSelected()} />}
            </View>
            {(progress || uploadedCount > 0) && <Text accessibilityLiveRegion='polite' numberOfLines={1} style={{ color: theme.textMuted }}>
                {stopping && busy ? 'Stopping after this photo…' : progress || `${uploadedCount} uploaded`}
            </Text>}
            {!!error && <InlineNotice message={error} />}
            <FlatList data={photos} numColumns={3} keyExtractor={photo => photo.id} extraData={selected}
                refreshing={refreshingPhotos} onRefresh={busy || selected.size ? undefined : () => void loadPhotos(false)}
                onEndReachedThreshold={0.6} onEndReached={() => { if (hasMore && !photoError) void loadPhotos(true) }}
                ListEmptyComponent={!loading && !error && !photoError ? <Text style={{ color: theme.textMuted }}>No photos available</Text> : null}
                ListFooterComponent={photoError ? <View style={{ alignItems: 'center', gap: 8 }}>
                    <Text style={{ color: theme.textMuted }}>{photoError.more ? 'Couldn’t load more photos.' : 'Couldn’t load photos.'}</Text>
                    <ReadRetry disabled={busy || loading} read={() => void loadPhotos(photoError.more)} />
                </View> : loading && !refreshingPhotos ? <ActivityIndicator /> : null}
                renderItem={({ item: photo }) => {
                    const checked = selected.has(photo.id)
                    return <Pressable accessibilityRole='checkbox' accessibilityLabel={`Select ${photo.filename}`} accessibilityState={{ checked, disabled: busy }}
                        disabled={busy} onPress={() => togglePhoto(photo.id)} style={{ width: '33.333%', padding: 2 }}>
                        <Image source={{ uri: photo.uri }} style={{ width: '100%', aspectRatio: 1, borderRadius: 8, opacity: checked ? 0.65 : 1, backgroundColor: theme.ambientNeutral }} />
                        {checked && <View style={{ position: 'absolute', right: 8, top: 8, backgroundColor: theme.text, padding: 3, borderRadius: 12 }}>
                            <Check size={16} color={theme.backgroundRaised} />
                        </View>}
                    </Pressable>
                }} />
        </View>
    </Modal>
}
