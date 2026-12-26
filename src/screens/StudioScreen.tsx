import { useVisibleRequests } from '../hooks/useVisibleRequests'
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, Pressable, TextInput, View } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { Check, ChevronLeft, ChevronRight, ExternalLink, Pencil, X } from 'lucide-react-native'
import * as WebBrowser from 'expo-web-browser'
import { IconAction, ListActions } from '../components/CompactControls'
import { Text } from '../components/LocalizedText'
import { MarkdownView } from '../components/MarkdownView'
import { DropdownMenu, InlineNotice, Screen } from '../components/ui'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { apiFetch } from '../lib/api'
import { studioApi, validDocument, type StudioDocument, type StudioPage } from '../lib/studio'
import { websitePageUrl } from '../lib/workspace-links'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'

type Props = { settings: AppSettings; canEdit: boolean }
export function StudioScreen({ settings, canEdit }: Props) {
    return <Studio key={JSON.stringify([settings.apiBaseUrl, settings.userId, settings.impersonatingUserId, settings.selectedOrganizationId])}
        settings={settings} canEdit={canEdit && !settings.impersonationToken && !settings.impersonatingUserId} />
}

function Studio({ settings, canEdit }: Props) {
    const theme = useAppTheme(), focused = useIsFocused()
    const [pages, setPages] = useState<StudioPage[]>([])
    const [page, setPage] = useState<StudioDocument | null>(null)
    const [draft, setDraft] = useState<StudioDocument | null>(null)
    const [search, setSearch] = useState(false), [query, setQuery] = useState('')
    const [error, setError] = useState(''), [busy, setBusy] = useState(false)
    const active = useRef<AbortController | null>(null)
    const api = studioApi(settings, (url, init) => apiFetch(settings, url, init))
    type Task = (signal: AbortSignal) => Promise<StudioDocument | StudioPage[]>
    const interrupted = useRef<Task | null>(null)
    const writing = useRef(false)
    const { visible: onScreen, finishWhenVisible } = useVisibleRequests(() => {
        if (writing.current) return
        if (interrupted.current) void run(interrupted.current)
        else if (!draft) refresh()
    }, () => {
        if (!writing.current) { active.current?.abort(); active.current = null }
    })
    async function run(task: Task, mode: 'read' | 'create' | 'save' = 'read') {
        if (!onScreen.current || active.current) return
        const controller = new AbortController()
        active.current = controller
        writing.current = mode !== 'read'
        interrupted.current = writing.current ? null : task
        const timeout = setTimeout(() => controller.abort(), 20000)
        setBusy(true); setError('')
        function finish(apply: () => void) {
            if (active.current !== controller) return
            finishWhenVisible(() => {
                active.current = null; interrupted.current = null; writing.current = false
                setBusy(false)
                apply()
            })
        }
        try {
            const result = await task(controller.signal)
            if (controller.signal.aborted) throw new Error('Studio timed out.')
            finish(() => {
                if (Array.isArray(result)) setPages(result)
                else {
                    setPage(result); setDraft(mode === 'create' ? result : null)
                    setPages(previous => [...previous.filter(item => item.id !== result.id), { id: result.id, title: result.title }].sort((a, b) => a.id - b.id))
                }
            })
        } catch (cause) {
            finish(() => setError(controller.signal.aborted ? 'Studio timed out. Check the page before retrying.' : cause instanceof Error ? cause.message : 'Studio is unavailable.'))
        } finally { clearTimeout(timeout) }
    }
    function refresh() { void run(page ? signal => api.open(page.id, signal) : api.list) }
    const pull = useScreenRefresh(busy, !!draft, refresh, draft ? undefined : refresh)
    function back() {
        if (busy) return
        const close = () => { setError(''); if (draft) setDraft(null); else setPage(null) }
        if (draft && draft !== page) Alert.alert('Discard changes?', undefined, [{ text: 'Keep editing' }, { text: 'Discard', style: 'destructive', onPress: close }])
        else close()
    }
    useEffect(() => {
        if (!focused || !page) return
        const listener = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true })
        return () => listener.remove()
    })
    function create() {
        Alert.alert('Create a public Studio page?', 'The blank page will be visible immediately.', [
            { text: 'Cancel', style: 'cancel' }, { text: 'Create', onPress: () => void run(api.create, 'create') },
        ])
    }
    const visible = pages.filter(item => item.title.toLowerCase().includes(query.trim().toLowerCase()))
    const input = { color: theme.text, fontSize: 16, padding: 12, borderRadius: 14, backgroundColor: theme.backgroundRaised }
    async function openTool(path: string) {
        try { await WebBrowser.openBrowserAsync(websitePageUrl(settings.siteBaseUrl, '/studio/' + path)) }
        catch { setError('Couldn’t open Studio.') }
    }
    const catalogs = {
        Base: ['decorations', 'pets'],
        Towns: ['villages', 'buildings', 'pets', 'animals', 'decorations', 'plants'],
        Enemies: ['structures', 'characters', 'minions'],
        Terrain: ['biomes', 'minerals', 'plants'],
    }
    return <Screen key={page?.id || 'list'} title='Studio' {...pull}
        left={page && <IconAction icon={draft ? X : ChevronLeft} label={draft ? 'Cancel' : 'Studio pages'} disabled={busy} onPress={back} />}
        right={!page ? <ListActions open={search} search='Search Studio' toggle={() => { setSearch(!search); setQuery('') }}
            add={canEdit && !busy ? create : undefined} create='Create page' />
            : draft ? <IconAction icon={Check} label='Publish changes' disabled={busy || !canEdit || !validDocument(draft) || draft === page}
                onPress={() => Alert.alert('Publish changes?', 'Anyone can read this page.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Publish', onPress: () => void run(signal => api.save(draft, signal), 'save') }])} />
                : canEdit && page.id !== 4 && <IconAction icon={Pencil} label='Edit page' disabled={busy} onPress={() => setDraft(page)} />}>
        {!!error && <InlineNotice message={error} />}
        {busy && <ActivityIndicator accessibilityLabel='Loading Studio' />}
        {!page ? <>
            {search && <TextInput autoFocus accessibilityLabel='Search Studio' placeholder='Search pages' placeholderTextColor={theme.textMuted} style={input} value={query} onChangeText={setQuery} />}
            <View>{visible.map(item => <Pressable key={item.id} accessibilityRole='button' disabled={busy} onPress={() => void run(signal => api.open(item.id, signal))}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                <Text style={{ flex: 1, color: theme.text, fontSize: 16 }}>{item.title}</Text>
                <ChevronRight color={theme.textMuted} size={17} />
            </Pressable>)}</View>
            {!busy && !error && !visible.length && <Text style={{ color: theme.textMuted }}>{query ? 'No matches' : 'No pages yet'}</Text>}
            {!search && <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 20 }}>
                    {['Music', 'Buildings'].map(label => <Pressable accessibilityRole='link' key={label}
                        style={{ minHeight: 44, flexDirection: 'row', gap: 6, alignItems: 'center' }}
                        onPress={() => void openTool(label === 'Music' ? 'music' : 'buildings/keep')}>
                        <Text style={{ color: theme.text }}>{label}</Text><ExternalLink size={14} color={theme.textMuted} />
                    </Pressable>)}
                </View>
                <DropdownMenu label='Asset library' title='Studio on the web' icon={<ExternalLink size={16} color={theme.textMuted} />}
                    items={Object.entries(catalogs).flatMap(([group, names]) => names.map(name => ({
                        label: group + ' · ' + name[0].toUpperCase() + name.slice(1),
                        onPress: () => void openTool(group.toLowerCase() + '/' + name),
                    })))} />
            </View>}
        </> : draft ? <>
            <TextInput accessibilityLabel='Page title' style={[input, { fontWeight: '600' }]} editable={!busy && page.id !== 1} maxLength={500} value={draft.title} onChangeText={title => setDraft({ ...draft, title })} />
            <TextInput multiline accessibilityLabel='Markdown' editable={!busy} maxLength={1000000} autoCorrect={false} style={[input, { minHeight: 300, textAlignVertical: 'top' }]} value={draft.body} onChangeText={body => setDraft({ ...draft, body })} />
        </> : <>
            <Text style={{ fontSize: 20, color: theme.text, fontWeight: '600' }}>{page.title}</Text>
            {page.id === 4 && <Pressable accessibilityRole='link' onPress={() => void openTool('buildings/keep')}>
                <Text style={{ color: theme.text }}>Open 3D buildings ↗</Text>
            </Pressable>}
            {page.id === 5 && <Pressable accessibilityRole='link' onPress={() => void openTool('characters')}>
                <Text style={{ color: theme.text }}>Open 3D characters ↗</Text>
            </Pressable>}
            <MarkdownView source={page.body} />
        </>}
    </Screen>
}
