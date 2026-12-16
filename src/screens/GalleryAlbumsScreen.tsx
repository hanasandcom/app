import { useEffect, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { AccessibilityInfo, Alert, Animated, Image, Pressable, Share, StyleSheet, View, type ImageResizeMode, type ImageStyle, type StyleProp } from 'react-native'
import { Text } from '../components/LocalizedText'
import { LinearGradient } from 'expo-linear-gradient'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { loadGalleryPage, workspaceAccountKey, type GalleryFile } from '../lib/workspace-data'
import { addAlbumPhotos, canRemoveAlbumPhoto, changeAlbumMember, createGalleryAlbum, deleteGalleryAlbum, listManagedAlbums, loadAlbumDetail, removeAlbumMember, removeAlbumPhoto, updateGalleryAlbum, loadGalleryAlbumImage, galleryAlbumPageOffset, toggleAlbumPhotoSelection, type AlbumDetail, type AlbumMember, type ManagedAlbum } from '../lib/gallery-albums'

type Props = { settings: AppSettings, onClose: () => void, onOpenAlbum: (id: string) => void }
export function GalleryAlbumsScreen(props: Props) {
    return <Albums key={useGalleryAccountKey(props.settings)} {...props} />
}
function Albums({ settings, onClose, onOpenAlbum }: Props) {
    const theme = useAppTheme()
    const [albums, setAlbums] = useState<ManagedAlbum[]>([])
    const [album, setAlbum] = useState<AlbumDetail | null>(null)
    const [title, setTitle] = useState('')
    const [memberId, setMemberId] = useState('')
    const [role, setRole] = useState<AlbumMember['role']>('viewer')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [loading, setLoading] = useState(false)
    const [listing, setListing] = useState(true)
    const [picker, setPicker] = useState(false)
    const [library, setLibrary] = useState<GalleryFile[]>([])
    const [selected, setSelected] = useState<string[]>([])
    const [moreLibrary, setMoreLibrary] = useState(false)
    const alive = useRef(true)
    const operation = useRef(false)
    const sequence = useRef(0)
    const listSequence = useRef(0)
    const [libraryOffset, setLibraryOffset] = useState(0)
    const abort = useRef<AbortController | null>(null)
    useEffect(() => {
        alive.current = true
        void reloadList()
        return () => { alive.current = false; sequence.current++; abort.current?.abort() }
    }, [])
    const input = { color: theme.text, backgroundColor: theme.surfaceStrong, borderRadius: 12, padding: 14, fontSize: 16 }
    const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, alignItems: 'center' as const }
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 21 }
    const canEdit = album?.role === 'owner'
    const canAdd = album?.role === 'owner' || album?.role === 'contributor'

    async function reloadList() {
        const version = ++listSequence.current
        setListing(true)
        const list = await listManagedAlbums(settings).catch(cause => {
            if (alive.current && version === listSequence.current) setError(message(cause))
            return null
        })
        if (alive.current && version === listSequence.current) {
            if (list) setAlbums(list)
            setListing(false)
        }
    }
    function reset() {
        sequence.current++; abort.current?.abort()
        setAlbum(null); setPicker(false); setSelected([]); setTitle(''); setMemberId(''); setError(''); setLoading(false)
    }
    async function open(id: string, offset = 0) {
        const version = ++sequence.current
        abort.current?.abort(); abort.current = new AbortController()
        setLoading(true); setError('')
        if (album?.id !== id) { setAlbum(null); setPicker(false); setSelected([]); setMemberId('') }
        try {
            const result = await loadAlbumDetail(settings, id, offset, abort.current.signal)
            if (!alive.current || version !== sequence.current) return
            setAlbum(result)
            setTitle(result.name)
        } catch (cause) { if (alive.current && version === sequence.current) setError(message(cause)) }
        finally { if (alive.current && version === sequence.current) setLoading(false) }
    }
    async function run(action: () => Promise<void>) {
        if (operation.current || !alive.current) return
        operation.current = true; setBusy(true); setError(''); setNotice('')
        try { await action() }
        catch (cause) { if (alive.current) setError(message(cause)) }
        finally { operation.current = false; if (alive.current) setBusy(false) }
    }
    function confirm(heading: string, body: string, action: () => Promise<void>, destructive = false) {
        Alert.alert(heading, body, [{ text: 'Cancel', style: 'cancel' }, { text: 'Confirm', style: destructive ? 'destructive' : 'default', onPress: () => { void run(action) } }])
    }
    async function refresh(detail: AlbumDetail) {
        if (!alive.current) return
        await open(detail.id)
        if (alive.current) await reloadList()
    }
    async function loadLibrary(offset = 0) {
        if (operation.current || loading) return
        const version = ++sequence.current
        setPicker(true); setLoading(true); setError('')
        try {
            const result = await loadGalleryPage(settings, { search: '', favorites: false, albumId: '' }, offset)
            if (!alive.current || version !== sequence.current) return
            setLibrary(result.files)
            setLibraryOffset(offset); setMoreLibrary(result.hasMore)
        } catch (cause) { if (alive.current && version === sequence.current) setError(message(cause)) }
        finally { if (alive.current && version === sequence.current) setLoading(false) }
    }
    async function saveSharing(enable: boolean) {
        if (!album) return
        const result = await updateGalleryAlbum(settings, album, { isPublic: enable })
        if (!alive.current) return
        await refresh(album)
        if (!alive.current) return
        setNotice(enable ? 'Public link enabled. Anyone with this link can view the album.' : 'Public link disabled. The previous link no longer opens this album.')
        if (result.shareUrl) await Share.share({ message: result.shareUrl })
    }
    return <Screen title={album ? 'Album' : 'Albums'} subtitle='Organize your CDN library' right={<PillButton label='Done' small disabled={busy} onPress={onClose} />}>
        {!!error && <InlineNotice title='Album request failed' message={error} />}
        {!!notice && <InlineNotice title='Album updated' message={notice} />}
        {(loading || listing) && <Text style={text}>Loading…</Text>}
        {!album && <>
            <GlassCard><Text style={{ color: theme.text, fontSize: 20 }}>Create a private album</Text>
                <VoiceTextInput accessibilityLabel='New album name' placeholder='Album name' placeholderTextColor={theme.textSoft} maxLength={120} value={title} onChangeText={setTitle} style={input} editable={!busy} />
                <PillButton label='Create album' tone='accent' disabled={busy || loading || !title.trim()} onPress={() => { void run(async () => {
                    const created = await createGalleryAlbum(settings, title)
                    if (!alive.current) return
                    await reloadList(); if (alive.current) await open(created.id)
                }) }} />
            </GlassCard>
            <View style={row}><PillButton label='Refresh albums' disabled={busy || loading || listing} onPress={() => { void reloadList() }} /></View>
            {!albums.length && !loading && !listing && !error && <Text style={text}>No albums yet. Create one, then add photos already in your library.</Text>}
            {albums.map(item => <GlassCard key={item.id}>
                <Text style={{ color: theme.text, fontSize: 19 }}>{item.name}</Text>
                <Text style={text}>{item.photo_count || 0} photos · {item.member_role || (item.owner === settings.userId ? 'owner' : 'shared')} · {item.is_public ? 'Public link enabled' : 'Private'}</Text>
                <PillButton label={`Open ${item.name}`} disabled={busy || loading} onPress={() => { void open(item.id) }} />
            </GlassCard>)}
        </>}
        {album && <>
            <View style={row}><PillButton label='All albums' disabled={busy || loading} onPress={reset} /><PillButton label='View photos' disabled={busy || loading} onPress={() => onOpenAlbum(album.id)} /><PillButton label='Refresh album' disabled={busy || loading} onPress={() => { void open(album.id) }} /></View>
            <GlassCard>
                <Text style={{ color: theme.text, fontSize: 24 }}>{album.name}</Text>
                <Text style={text}>{album.total} items · {album.role} · {album.is_public ? 'Public link enabled' : 'Private'}</Text>
                {canEdit && <><VoiceTextInput accessibilityLabel='Album name' value={title} maxLength={120} onChangeText={setTitle} style={input} editable={!busy} />
                    <PillButton label='Save name' disabled={busy || loading || !title.trim() || title.trim() === album.name} onPress={() => { void run(async () => { await updateGalleryAlbum(settings, album, { name: title }); await refresh(album) }) }} />
                </>}
                {canAdd && <PillButton label='Add library photos' tone='accent' disabled={busy || loading} onPress={() => { setSelected([]); setLibrary([]); setLibraryOffset(0); void loadLibrary() }} />}
                {!canAdd && <Text style={text}>You can view this album. Only its owner and contributors can add photos.</Text>}
            </GlassCard>
            {picker ? <GlassCard>
                <Text style={{ color: theme.text, fontSize: 20 }}>Choose library photos</Text><Text style={text}>Select up to 500 photos already uploaded to your account. Your selection stays when you change pages. Adding them does not upload device photos.</Text>
                <View style={row}><PillButton label='Cancel selection' disabled={busy || loading} onPress={() => { sequence.current++; setPicker(false); setSelected([]) }} /><PillButton label={`Add selected (${selected.length})`} tone='accent' disabled={busy || loading || !selected.length} onPress={() => { void run(async () => {
                    const result = await addAlbumPhotos(settings, album, selected)
                    if (!alive.current) return
                    setPicker(false); setSelected([]); await refresh(album)
                    if (alive.current) setNotice(`${result.added} of ${result.requested} selected photos added. Photos already in the album or unavailable to your account are skipped.`)
                }) }} /></View>
                {!library.length && !loading && <Text style={text}>{libraryOffset === 0 ? 'No photos in your library.' : 'No photos on this page. Return to the previous page.'}</Text>}
                <View style={row}>{library.map(file => <Pressable key={file.id} disabled={busy || loading} accessibilityRole='checkbox' accessibilityLabel={file.name || 'Library photo'} accessibilityState={{ checked: selected.includes(file.id), disabled: busy || loading }} onPress={() => setSelected(previous => toggleAlbumPhotoSelection(previous, file.id))} style={{ width: '47%', padding: 6, borderRadius: 12, borderWidth: 2, borderColor: selected.includes(file.id) ? theme.surfaceBorder : theme.surfaceBorderSoft, backgroundColor: selected.includes(file.id) ? theme.surfaceStrong : 'transparent' }}>
                    <GalleryAlbumImage settings={settings} fileId={file.id} style={{ width: '100%', height: 110, borderRadius: 8 }} /><Text numberOfLines={2} style={text}>{selected.includes(file.id) ? '✓ ' : ''}{file.name || 'Photo'}</Text>
                </Pressable>)}</View>
                <Text style={text}>{library.length ? `Photos ${libraryOffset + 1}–${libraryOffset + library.length}` : 'No photos on this page'} · {selected.length} selected across pages</Text>
                <View style={row}><PillButton label='Previous library page' disabled={busy || loading || libraryOffset === 0} onPress={() => { void loadLibrary(galleryAlbumPageOffset(libraryOffset, 'previous')) }} /><PillButton label='Next library page' disabled={busy || loading || !moreLibrary || libraryOffset >= 1000000} onPress={() => { void loadLibrary(galleryAlbumPageOffset(libraryOffset, 'next')) }} /></View>
            </GlassCard> : <GlassCard>
                <Text style={{ color: theme.text, fontSize: 20 }}>Album contents</Text>
                {!album.items.length && <Text style={text}>{album.total === 0 ? 'This album is empty.' : 'No items on this page. Return to the previous page or refresh.'}</Text>}
                {album.items.map(photo => <View key={photo.id} style={{ gap: 8, paddingVertical: 8 }}><View style={row}>
                    {photo.type.startsWith('image/') && <GalleryAlbumImage settings={settings} fileId={photo.id} style={{ width: 60, height: 60, borderRadius: 8 }} />}
                    <Text style={[text, { flex: 1 }]}>{photo.name || 'Untitled item'}</Text>
                </View>{canRemoveAlbumPhoto(settings, album, photo) && <PillButton label={`Remove ${photo.name || 'item'} from album`} small disabled={busy || loading} onPress={() => confirm('Remove from album?', 'The original file stays in its owner’s library.', async () => { await removeAlbumPhoto(settings, album, photo); await refresh(album) }, true)} />}</View>)}
                <Text style={text}>{album.items.length ? `Items ${album.offset + 1}–${album.offset + album.items.length} of ${album.total}` : 'No items on this page'}</Text>
                <View style={row}><PillButton label='Previous album page' disabled={busy || loading || album.offset === 0} onPress={() => { void open(album.id, galleryAlbumPageOffset(album.offset, 'previous')) }} /><PillButton label='Next album page' disabled={busy || loading || album.offset + album.items.length >= album.total || album.offset >= 1000000} onPress={() => { void open(album.id, galleryAlbumPageOffset(album.offset, 'next')) }} /></View>
            </GlassCard>}
            {canEdit && <GlassCard>
                <Text style={{ color: theme.text, fontSize: 20 }}>Sharing & access</Text>
                <Text style={text}>{album.is_public ? 'Anyone with the public link can view this album.' : 'Only you and invited accounts can view this album.'}</Text>
                <View style={row}><PillButton label={album.is_public ? 'Share public link' : 'Enable public link'} disabled={busy || loading} onPress={() => confirm('Share album publicly?', 'Anyone with the link can view all items in this album. You can disable the link later.', () => saveSharing(true))} />
                    {album.is_public && <PillButton label='Disable public link' disabled={busy || loading} onPress={() => confirm('Disable public link?', 'The existing public link will stop working. Invited accounts keep their access.', () => saveSharing(false))} />}</View>
                <VoiceTextInput accessibilityLabel='Invite Hanasand account ID' placeholder='Hanasand account ID' placeholderTextColor={theme.textSoft} autoCapitalize='none' autoCorrect={false} value={memberId} onChangeText={setMemberId} maxLength={80} editable={!busy} style={input} />
                <View style={row}>{(['viewer', 'contributor'] as const).map(value => <PillButton key={value} label={`${role === value ? '✓ ' : ''}${value === 'viewer' ? 'View only' : 'Can add photos'}`} disabled={busy || loading} onPress={() => setRole(value)} />)}</View>
                <PillButton label='Grant account access' disabled={busy || loading || !memberId.trim()} onPress={() => confirm('Grant album access?', `Account ${memberId.trim()} will ${role === 'viewer' ? 'view this album' : 'view and add photos to this album'}. This also updates access for an existing member.`, async () => { await changeAlbumMember(settings, album, memberId, role); await refresh(album) })} />
                {(album.members || []).map(member => <View key={member.user_id} style={{ gap: 6 }}><Text style={text}>{member.user_id} · {member.role}</Text><PillButton label={`Remove access for ${member.user_id}`} small disabled={busy || loading} onPress={() => confirm('Remove account access?', `${member.user_id} will lose invited access. A public link, if enabled, still permits viewing.`, async () => { await removeAlbumMember(settings, album, member.user_id); await refresh(album) }, true)} /></View>)}
                <PillButton label='Delete album' tone='danger' disabled={busy || loading} onPress={() => confirm('Delete album?', `Delete “${album.name}” and its sharing access? Uploaded files stay in their owners’ libraries.`, async () => { await deleteGalleryAlbum(settings, album); if (alive.current) { reset(); await reloadList(); if (alive.current) setNotice('Album deleted. Original files remain in the library.') } }, true)} />
            </GlassCard>}
            {!canEdit && <PillButton label='Leave shared album' tone='danger' disabled={busy || loading} onPress={() => confirm('Leave album?', 'You will lose invited access. The owner can invite you again.', async () => { await removeAlbumMember(settings, album, settings.userId); if (alive.current) { reset(); await reloadList() } }, true)} />}
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Unable to load albums. Please retry.' }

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
            {failed && <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: theme.textMuted, fontSize: 11 }}>Photo unavailable · Retry</Text></View>}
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
