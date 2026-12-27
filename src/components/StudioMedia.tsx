import * as Crypto from 'expo-crypto'
import { File, Paths } from 'expo-file-system'
import { useEffect, useState, useMemo, useRef } from 'react'
import { View, Pressable, Image, TextInput, ActivityIndicator } from 'react-native'
import { WebView } from 'react-native-webview'
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { Box, ChevronLeft, Play, Pause, Music, X, Plus, Search, Info } from 'lucide-react-native'
import { apiFetch } from '../lib/api'
import { studioMedia, collections, buckets, type Collection, type Media, type Bucket } from '../lib/studio-media'
import type { AppSettings } from '../types'
import { useVisibleSignal } from '../hooks/useVisibleRequests'
import { useAppTheme } from '../theme/context'
import { Screen, InlineNotice, GlassCard, DropdownMenu, PillButton } from './ui'
import { Text } from './LocalizedText'
import { IconAction, CompactTabs } from './CompactControls'
import Svg, { ClipPath, Path, Rect } from 'react-native-svg'
import viewer from '../../assets/studio/viewer.json'

type Tool = Collection | 'Music'
type Props = { settings: AppSettings; initial: Tool; back: () => void; canEdit: boolean }
function Model({ url }: { url: string }) {
    const [state, setState] = useState('loading')
    const source = useMemo(() => ({ baseUrl: new URL(url).origin, html: `<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'self' blob: data:;img-src 'self' blob: data:"><body style="margin:0;overflow:hidden" data-model="${url}"><script>${viewer.script.replace(/<\/script/gi, '<\\/script')}</script>` }), [url])
    return <View style={{ height: 300 }}>
        <WebView source={source} style={{ backgroundColor: 'transparent' }} scrollEnabled={false} allowFileAccess={false}
            onShouldStartLoadWithRequest={req => req.url === 'about:blank' || req.url === source.baseUrl + '/' || req.url === source.baseUrl}
            onMessage={e => setState(e.nativeEvent.data)} onError={() => setState('failed')} />
        {state === 'loading' && <ActivityIndicator />}
        {state === 'failed' && <InlineNotice message='Couldn’t load this model.' />}
    </View>
}

function Player({ settings, url }: { settings: AppSettings; url: string }) {
    const player = useAudioPlayer(null)
    const status = useAudioPlayerStatus(player)
    const [error, setError] = useState('')
    const theme = useAppTheme()
    useEffect(() => {
        const controller = new AbortController()
        let file: File | undefined
        const timer = setTimeout(() => controller.abort(), 60000)
        void apiFetch(settings, url, { signal: controller.signal }).then(async response => {
            if (!response.ok || Number(response.headers.get('content-length')) > 52428800) throw new Error()
            const bytes = new Uint8Array(await response.arrayBuffer())
            if (controller.signal.aborted) return
            if (!bytes.length || bytes.length > 52428800) throw new Error()
            const ext = response.headers.get('content-type')?.includes('wav') ? 'wav' : 'mp3'
            file = new File(Paths.cache, 'studio-' + Crypto.randomUUID() + '.' + ext)
            file.write(bytes)
            player.replace(file.uri)
            player.play()
        }).catch(() => setError('Couldn’t open this track.')).finally(() => clearTimeout(timer))
        return () => { controller.abort(); clearTimeout(timer); if (file?.exists) file.delete() }
    }, [url, player])
    if (error) return <InlineNotice message={error} />
    if (!status.isLoaded) return <ActivityIndicator />
    const progress = Math.max(0, Math.min(1, status.currentTime / (status.duration || 1)))
    const progressPath = 'M 6 9 C 76 9 126 4 200 7 C 272 10 324 7 394 8'
    return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <IconAction icon={status.playing ? Pause : Play} label={status.playing ? 'Pause' : 'Play'} onPress={() => {
            if (status.playing) player.pause()
            else { if (status.currentTime >= status.duration) void player.seekTo(0); player.play() }
        }} />
        <Svg width='100%' height={18} viewBox='0 0 400 18' preserveAspectRatio='none' style={{ flex: 1 }} accessibilityLabel={`Playback ${Math.floor(status.currentTime)} of ${Math.round(status.duration)} seconds`}>
            <Path d={progressPath} fill='none' stroke={theme.surfaceBorder} strokeWidth={4} strokeLinecap='round' />
            <ClipPath id='studio-audio-progress'><Rect x={0} y={0} width={400 * progress} height={18} /></ClipPath>
            <Path d={progressPath} fill='none' stroke={theme.success} strokeWidth={4} strokeLinecap='round' clipPath='url(#studio-audio-progress)' />
        </Svg>
        <Text style={{ color: theme.textMuted }}>{Math.floor(status.currentTime)} / {Math.round(status.duration)}s</Text>
    </View>
}

export function StudioMedia({ settings, initial, back, canEdit }: Props) {
    const theme = useAppTheme()
    const [name, setName] = useState<Tool>(initial)
    const music = name === 'Music'
    const [bucket, setBucket] = useState<Bucket>('drafts')
    const [items, setItems] = useState<Media[]>([])
    const [query, setQuery] = useState(''), [search, setSearch] = useState(false)
    const [selected, select] = useState<Media>(), [model, setModel] = useState('')
    const [infoId, setInfoId] = useState<string>()
    const [prompt, setPrompt] = useState(''), [lyrics, setLyrics] = useState('')
    const [compose, setCompose] = useState(false), [duration, setDuration] = useState(30)
    const [revision, refresh] = useState(0), [loading, setLoading] = useState(true)
    const [error, setError] = useState(''), [jobError, setJobError] = useState('')
    const [task, setTask] = useState(''), [sending, setSending] = useState(false)
    const writing = useRef(false)
    const [limit, setLimit] = useState(24)
    const visible = useVisibleSignal()
    const api = useMemo(() => studioMedia(settings, (url, init) => apiFetch(settings, url, init)), [settings])
    useEffect(() => {
        if (!visible || visible.aborted) return
        const c = new AbortController()
        const stop = () => c.abort()
        visible.addEventListener('abort', stop)
        setLoading(true); setError('')
        void (name === 'Music' ? api.tracks(bucket, c.signal) : api.catalog(name, c.signal))
            .then(rows => { if (!c.signal.aborted) setItems(rows) })
            .catch(e => { if (!c.signal.aborted) setError(e.message) })
            .finally(() => { if (!c.signal.aborted) setLoading(false) })
        return () => { stop(); visible.removeEventListener('abort', stop) }
    }, [api, name, bucket, visible, revision])
    useEffect(() => {
        if (!task || !visible || visible.aborted) return
        let timer: ReturnType<typeof setTimeout>
        let active = true
        const check = async () => {
            try {
                const done = await api.poll(task, visible)
                if (!active || visible.aborted) return
                if (!done) { timer = setTimeout(check, 4000); return }
                setBucket('drafts'); setTask(''); setPrompt(''); setLyrics(''); setCompose(false); setQuery(''); select(undefined); refresh(n => n + 1)
            } catch (e) { if (active && !visible.aborted) { setTask(''); setJobError(e instanceof Error ? e.message : 'Check Drafts for the result.') } }
        }
        timer = setTimeout(check, 3000)
        return () => { active = false; clearTimeout(timer) }
    }, [api, task, visible])
    async function generate() {
        if (!visible || visible.aborted || !canEdit || task || writing.current) return
        writing.current = true; setSending(true); setJobError('')
        try { setTask(await api.generate(prompt, lyrics, duration, visible)) }
        catch (e) { setJobError(e instanceof Error ? e.message : 'Check Drafts before retrying.') }
        finally { writing.current = false; setSending(false) }
    }
    const input = { padding: 12, backgroundColor: theme.backgroundRaised, borderRadius: 14, color: theme.text }
    const filtered = items.filter(item => (item.title + ' ' + item.subtitle).toLowerCase().includes(query.trim().toLowerCase()))
    const reset = () => { setItems([]); setLimit(24); setQuery(''); setInfoId(undefined); select(undefined) }
    const close = () => { if (selected) select(undefined); else back() }
    return <Screen title={name} refreshing={loading && !!items.length} onRefresh={() => refresh(n => n + 1)}
        onScroll={({ nativeEvent: e }) => { if (e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - 240 && limit < filtered.length) setLimit(limit + 24) }}
        left={<IconAction icon={ChevronLeft} label='Back' onPress={close} />}
        right={<View style={{ flexDirection: 'row', gap: 8 }}>
            <IconAction icon={search ? X : Search} label='Search' onPress={() => { setSearch(!search); setQuery('') }} />
            {music && canEdit && <IconAction icon={compose ? X : Plus} label='New track' onPress={() => setCompose(!compose)} />}
        </View>}>
        {music ? <CompactTabs labels={['Drafts', 'Music', 'Effects']} selected={buckets.indexOf(bucket)} onSelect={i => { if (bucket !== buckets[i]) { reset(); setBucket(buckets[i]) } }} />
            : <DropdownMenu label={name} title='Asset library' items={collections.map(value => ({ label: value, selected: name === value, onPress: () => { if (value !== name) { reset(); setName(value) } } }))} />}
        {search && <TextInput autoFocus style={input} value={query} onChangeText={value => { setQuery(value); select(undefined) }} placeholder='Search' placeholderTextColor={theme.textMuted} />}
        {compose && <GlassCard style={{ gap: 10 }}>
            <TextInput style={input} multiline maxLength={4000} value={prompt} onChangeText={setPrompt} placeholder='Describe the sound' placeholderTextColor={theme.textMuted} />
            <TextInput style={input} multiline maxLength={12000} value={lyrics} onChangeText={setLyrics} placeholder='Lyrics (optional)' placeholderTextColor={theme.textMuted} />
            <CompactTabs labels={['30s', '60s', '120s']} selected={[30, 60, 120].indexOf(duration)} onSelect={i => setDuration([30, 60, 120][i])} />
            <PillButton label='Generate' disabled={!prompt.trim() || sending || !!task} onPress={() => void generate()} />
        </GlassCard>}
        {(sending || !!task) && <Text style={{ color: theme.textMuted }}>Generating…</Text>}
        <InlineNotice message={jobError || error} />
        {loading && !items.length && <ActivityIndicator />}
        {!loading && !error && !filtered.length && <Text style={{ color: theme.textMuted }}>{query ? 'No matches' : music ? 'No tracks yet' : 'No assets yet'}</Text>}
        {(selected ? [selected] : filtered.slice(0, limit)).map(item => <GlassCard key={item.id} style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                <Pressable accessibilityRole='button' style={{ flexDirection: 'row', gap: 12, alignItems: 'center', flex: 1, minWidth: 0 }} onPress={() => { select(selected ? undefined : item); setModel(item.model || item.levels?.[0]?.url || '') }}>
                    {item.image ? <Image source={{ uri: item.image }} style={{ width: 52, height: 52, borderRadius: 12 }} /> : music ? <Music size={19} color={theme.textMuted} /> : <Box size={19} color={theme.textMuted} />}
                    <View style={{ flex: 1, gap: 4 }}>
                        <Text numberOfLines={2} style={{ color: theme.text, fontWeight: '600' }}>{item.title}</Text>
                        {!!item.subtitle && !music && <Text numberOfLines={selected ? undefined : 2} style={{ color: theme.textMuted }}>{item.subtitle}</Text>}
                    </View>
                    {music && !item.subtitle && !selected && <Play size={17} color={theme.text} />}
                </Pressable>
                {music && !!item.subtitle && <Pressable accessibilityRole='button' accessibilityLabel={`${infoId === item.id ? 'Hide' : 'Show'} details for ${item.title}`} accessibilityState={{ expanded: infoId === item.id }} hitSlop={8}
                    onPress={() => setInfoId(infoId === item.id ? undefined : item.id)}
                    style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                    <Info size={15} color={theme.textMuted} />
                </Pressable>}
            </View>
            {music && infoId === item.id && !!item.subtitle && <Text style={{ color: theme.textMuted, lineHeight: 20, paddingLeft: 31 }}>{item.subtitle}</Text>}
            {selected && !!visible && music && <Player settings={settings} url={api.audio(bucket, item.id)} />}
            {selected && !music && !!model && <>
                {!!item.levels?.length && <DropdownMenu title='Level' label={'Level ' + (item.levels.find(v => v.url === model)?.level || 1)} items={item.levels.map(v => ({ label: String(v.level), selected: model === v.url, onPress: () => setModel(v.url) }))} />}
                <Model key={model} url={model} />
            </>}
        </GlassCard>)}
    </Screen>
}
