import { useFocusEffect } from '@react-navigation/native'
import { normalizeFeed } from '../lib/public-status'
import { ProfileButton } from '../components/ProfileButton'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { favoritePages, menuPages, parseFavorites, toggleFavorite, type MenuPage } from '../lib/menu-pages'
import { appText } from '../lib/localization'
import { Alert, AppState, Pressable, type ScrollView, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import {
    Activity, BookOpen, Building2, ChevronRight, Star, ExternalLink, Folder, LayoutGrid,
    MessagesSquare, NotebookPen, ScrollText, Search, Server, Shield, Users, X, Zap,
} from 'lucide-react-native'
import type { AppSettings } from '../types'
import { DropdownMenu, Screen } from '../components/ui'
import { menuLayout, type SiteNavigationItem } from '../data/site-navigation'
import type { MenuGroup } from '../lib/menu-groups'
import { useAppTheme } from '../theme/context'

const sectionIcons = new Map([
    ['Workspace', LayoutGrid],
    ['Investigations', Shield],
    ['Intelligence', Shield],
    ['Security tools', Shield],
    ['Logs', ScrollText],
    ['Rules', ScrollText],
    ['Infrastructure', Server],
    ['Automation', Zap],
    ['Content', NotebookPen],
    ['Everyday', LayoutGrid],
    ['Organization', Building2],
    ['Administration', Users],
])

type Props = { chatGesture?: ReturnType<typeof Gesture.LongPress>; guest?: { pages: SiteNavigationItem[]; profile: ReactNode }; settings: AppSettings; source?: SiteNavigationItem[]; sections?: MenuGroup[]; onOpen: (item: SiteNavigationItem) => void; onOpenSettings: () => void }

export function ExploreScreen(props: Props) {
    const { siteBaseUrl, userId, impersonatingUserId, selectedOrganizationId } = props.settings
    const scope = 'menu-favorites/' + JSON.stringify([siteBaseUrl, userId, impersonatingUserId, selectedOrganizationId])
    return <MenuWorkspace key={scope} scope={scope} {...props} />
}

function MenuWorkspace({ scope, settings, source, sections, onOpen, onOpenSettings, guest, chatGesture }: Props & { scope: string }) {
    const theme = useAppTheme()
    const [searchOpen, setSearchOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [favorites, setFavorites] = useState<string[]>([])
    const stored = useRef<string[]>([])
    const menuScroll = useRef<ScrollView>(null)
    const ready = useRef<Promise<void>>(Promise.resolve())
    useEffect(() => {
        let active = true
        ready.current = AsyncStorage.getItem(scope).then(parseFavorites).then(paths => {
            if (active) { stored.current = paths; setFavorites(paths) }
        }).catch(() => {})
        return () => { active = false }
    }, [scope])
    async function toggle(path: string) {
        await ready.current
        const next = toggleFavorite(stored.current, path)
        stored.current = next
        setFavorites(next)
        try { await AsyncStorage.setItem(scope, JSON.stringify(next)) }
        catch { Alert.alert('Could not save favorites') }
    }
    const { groups, support, apiDocs, resources, status } = useMemo(() => menuLayout(guest?.pages ?? source ?? []), [guest?.pages, source])
    const query = search.trim().toLowerCase()
    const rows = sections ?? [{ title: '', pages: menuPages(groups) }]
    const destinations = rows.flatMap(row => row.pages)
    const pinned = favoritePages(destinations, favorites)
    const matches = rows.map(row => ({ ...row, pages: row.pages.filter(({ section, heading, item }) =>
        [row.title, section, heading, item.label].some(label => appText(label, settings.language).toLowerCase().includes(query))) }))
        .filter(row => row.pages.length)
    const card = { borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundAlt, overflow: 'hidden' as const }
    function pageButton({ item, section, heading }: MenuPage, compact = false) {
        const saved = favorites.includes(item.path)
        const hint = appText(saved ? 'Hold to remove from favorites' : 'Hold to add to favorites', settings.language)
        const duplicate = destinations.some(page => page.item.label === item.label && page.item.path !== item.path)
        const label = duplicate && section ? [heading || section, item.label].map(value => appText(value, settings.language)).join(' · ') : item.label
        const change = () => { void toggle(item.path) }
        const button = <Pressable key={item.path} accessibilityRole='button' accessibilityHint={hint}
            accessibilityActions={[{ name: 'favorite', label: hint }]} onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'favorite') change() }}
            onLongPress={chatGesture ? undefined : change} onPress={() => onOpen(item)}
            style={({ pressed }) => ({
                flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, minHeight: compact ? 44 : 52, paddingVertical: 12,
                ...(compact ? { ...card, borderRadius: 24, maxWidth: '100%' } as const : {}),
                ...(pressed && { backgroundColor: theme.accentSoft }),
            })}>
            {saved && <Star size={15} color={theme.warning} fill={theme.warning} />}
            <Text style={{ color: theme.text, fontSize: compact ? 14 : 15, fontWeight: '500', ...(compact ? { flexShrink: 1 } : { flex: 1 }) }}>{label}</Text>
            {item.opensWebsite ? <ExternalLink size={15} color={theme.textSoft} /> : !compact && <ChevronRight size={16} color={theme.textSoft} />}
        </Pressable>
        if (!chatGesture) return button
        return <GestureDetector key={item.path} gesture={Gesture.LongPress().minDuration(450).maxDistance(12)
            .blocksExternalGesture(chatGesture).runOnJS(true).onStart(change)}>{button}</GestureDetector>
    }
    function grouped(list: MenuGroup[]) {
        return list.map(({ title: section, pages: items }) => {
            const Icon = sectionIcons.get(section) ?? Folder
            return <View key={items[0]?.item.path} style={{ gap: 8 }}>
                {!!section && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 4 }}>
                    <Icon size={17} color={theme.textMuted} />
                    <Text accessibilityRole='header' style={{ color: theme.textMuted, fontSize: 15, fontWeight: '600' }}>{section}</Text>
                </View>}
                <View style={card}>
                    {items.map((page, index) => <Fragment key={page.item.path}>
                        {index > 0 && <View style={{ height: 1, marginLeft: 16, backgroundColor: theme.surfaceBorderSoft }} />}
                        {pageButton(page)}
                    </Fragment>)}
                </View>
            </View>
        })
    }

    const iconStyle = { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' } as const
    const actions = <View style={{ flexDirection: 'row', gap: 8 }}>
        {status && <StatusShortcut onPress={() => onOpen(status)} />}
        {support && <Pressable accessibilityRole='button' accessibilityLabel={support.label} hitSlop={4}
            onPress={() => onOpen(support)} style={iconStyle}>
            <MessagesSquare size={20} color={theme.text} />
        </Pressable>}
        {apiDocs && <Pressable accessibilityRole='button' accessibilityLabel={apiDocs.label} hitSlop={4}
            onPress={() => onOpen(apiDocs)} style={iconStyle}>
            <BookOpen size={20} color={theme.text} />
        </Pressable>}
        {resources.length > 0 && <DropdownMenu iconOnly outlined label='Resources' title='Resources'
            icon={apiDocs ? <Folder size={20} color={theme.text} /> : <BookOpen size={20} color={theme.text} />}
            items={resources.map(item => ({ label: item.label, onPress: () => onOpen(item) }))} />}
        <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Find a page'}
            accessibilityState={{ expanded: searchOpen }} hitSlop={5}
            onPress={() => {
                if (searchOpen) setSearch('')
                setSearchOpen(!searchOpen)
            }}
            style={iconStyle}>
            {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
        </Pressable>
        {guest?.profile ?? <ProfileButton label='Account' onPress={onOpenSettings} />}
    </View>
    return <Screen title='Menu' scrollViewRef={menuScroll} right={actions} belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
        <VoiceTextInput autoFocus value={search} onChangeText={text => { setSearch(text); menuScroll.current?.scrollTo({ y: 0, animated: false }) }} autoCorrect={false} autoCapitalize='none' placeholder='Find a page' placeholderTextColor={theme.textSoft} accessibilityLabel='Search navigation' style={{ color: theme.text, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }} />
    </View>}>
        {query ? matches.length ? grouped(matches) : <Text style={{ color: theme.textMuted, textAlign: 'center' }}>No pages match “{search.trim()}”.</Text> : <>
            {!!pinned.length && <View style={{ gap: 10 }}>
                <Text accessibilityRole='header' style={{ fontWeight: '600', fontSize: 15, color: theme.textMuted }}>Favorites</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{pinned.map(page => pageButton(page, true))}</View>
            </View>}
            {grouped(rows.map(row => ({ ...row, pages: row.pages.filter(page => !favorites.includes(page.item.path)) })).filter(row => row.pages.length))}
        </>}
    </Screen>
}

function StatusShortcut({ onPress }: { onPress: () => void }) {
    const theme = useAppTheme()
    const [state, setState] = useState('unknown')
    useFocusEffect(useCallback(() => {
        let request: AbortController | undefined
        async function update() {
            request?.abort()
            if (AppState.currentState !== 'active') return
            const controller = new AbortController()
            request = controller
            const timeout = setTimeout(() => controller.abort(), 10000)
            try {
                const response = await fetch('https://status.hanasand.com/api/status?summary=true', {
                    signal: controller.signal, credentials: 'omit', cache: 'no-store',
                })
                if (!response.ok) throw new Error()
                const data = await response.json()
                if (request === controller && !controller.signal.aborted) setState(normalizeFeed(data).overall)
            } catch {
                if (request === controller) setState('unknown')
            } finally { clearTimeout(timeout) }
        }
        void update()
        const timer = setInterval(update, 30000)
        const listener = AppState.addEventListener('change', update)
        return () => { clearInterval(timer); listener.remove(); request?.abort(); request = undefined }
    }, []))
    const color = state === 'up' ? theme.success : state === 'degraded' ? theme.warning : state === 'down' ? theme.danger : theme.surfaceBorder
    return <Pressable accessibilityRole='button' accessibilityLabel='Service status' accessibilityValue={{ text: state === 'up' ? 'Operational' : state }}
        hitSlop={4} onPress={onPress} style={{ width: 38, height: 38, borderRadius: 19, borderColor: color, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' }}>
        <Activity size={20} color={theme.text} />
    </Pressable>
}
