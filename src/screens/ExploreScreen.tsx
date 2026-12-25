import { ProfileButton } from '../components/ProfileButton'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { useFocusEffect } from '@react-navigation/native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { favoritePages, menuPages, parseFavorites, toggleFavorite, type MenuPage } from '../lib/menu-pages'
import { appText } from '../lib/localization'
import { Alert, Pressable, type ScrollView, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import {
    BookOpen, Building2, ChevronLeft, ChevronRight, Star, ExternalLink, Folder, LayoutGrid,
    MessagesSquare, NotebookPen, ScrollText, Search, Server, Shield, Users, X, Zap,
} from 'lucide-react-native'
import type { AppSettings } from '../types'
import { DropdownMenu, Screen } from '../components/ui'
import { menuLayout, menuSections, siteNavigation, siteNavigationFromSections, type NavigationAccess, type NavigationItem, type SiteNavigationItem } from '../data/site-navigation'
import { loadDashboardNavigation } from '../lib/dashboard-navigation'
import { useAppTheme } from '../theme/context'

const sectionIcons = new Map([
    ['Workspace', LayoutGrid],
    ['Security & intelligence', Shield],
    ['Logs & rules', ScrollText],
    ['Infrastructure', Server],
    ['Automation', Zap],
    ['Content', NotebookPen],
    ['Communication', MessagesSquare],
    ['Organization', Building2],
    ['Administration', Users],
])

const Stack = createNativeStackNavigator<{ MenuRoot: undefined; MenuCategory: { section: string } }>()
type Props = { chatGesture?: ReturnType<typeof Gesture.LongPress>; guest?: { pages: SiteNavigationItem[]; profile: ReactNode }; settings: AppSettings; access?: Omit<NavigationAccess, 'id'>; onOpen: (item: SiteNavigationItem) => void; onOpenSettings: () => void }

export function ExploreScreen(props: Props) {
    const { siteBaseUrl, userId, impersonatingUserId, selectedOrganizationId } = props.settings
    const scope = 'menu-favorites/' + JSON.stringify([siteBaseUrl, userId, impersonatingUserId, selectedOrganizationId])
    return <MenuWorkspace key={scope} scope={scope} {...props} />
}

function MenuWorkspace({ scope, settings, access, onOpen, onOpenSettings, guest, chatGesture }: Props & { scope: string }) {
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
    const [serverSections, setServerSections] = useState<NavigationItem[] | null>(null)
    const [refreshing, setRefreshing] = useState(false)
    const pages = useMemo(() => guest?.pages ?? menuSections(serverSections
        ? siteNavigationFromSections(settings.userId, serverSections)
        : siteNavigation(settings.userId, access)), [settings.userId, access, serverSections, guest?.pages])
    const { groups, support, apiDocs, resources } = useMemo(() => menuLayout(pages), [pages])
    const refreshNavigation = useCallback(async (active: () => boolean) => {
        setRefreshing(true)
        for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
                const sections = await loadDashboardNavigation(settings)
                if (active()) setServerSections(sections)
                if (active()) setRefreshing(false)
                return
            } catch { /* Silently retry on this visit, then wait for the next navigation. */ }
        }
        if (active()) setRefreshing(false)
    }, [settings.siteBaseUrl, settings.authToken, settings.userId, settings.selectedOrganizationId])
    useFocusEffect(useCallback(() => {
        if (guest) return
        let focused = true
        void refreshNavigation(() => focused)
        return () => { focused = false }
    }, [refreshNavigation, guest]))
    const query = search.trim().toLowerCase()
    const destinations = useMemo(() => menuPages(groups), [groups])
    const pinned = favoritePages(destinations, favorites)
    const sections = [...new Set(destinations.map(page => page.section).filter(Boolean))]
    const matches = destinations.filter(({ section, heading, item }) =>
        [section, heading, item.label].some(label => appText(label, settings.language).toLowerCase().includes(query)))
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
    function grouped(list: MenuPage[], searching = false) {
        const buckets = new Map<string, MenuPage[]>()
        for (const page of list) {
            const heading = searching ? page.section : page.heading
            if (!buckets.has(heading)) buckets.set(heading, [])
            buckets.get(heading)!.push(page)
        }
        return [...buckets].map(([heading, items]) => <View key={heading} style={{ gap: 8 }}>
            {!!heading && <Text accessibilityRole='header' style={{ color: theme.textMuted, fontSize: 14, fontWeight: '600', marginLeft: 4 }}>{heading}</Text>}
            <View style={card}>
                {items.map((page, index) => <Fragment key={page.item.path}>
                    {index > 0 && <View style={{ height: 1, marginLeft: 16, backgroundColor: theme.surfaceBorderSoft }} />}
                    {pageButton(page)}
                </Fragment>)}
            </View>
        </View>)
    }

    const iconStyle = { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' } as const
    const actions = <View style={{ flexDirection: 'row', gap: 8 }}>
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
    return <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.background } }}>
        <Stack.Screen name='MenuRoot'>{({ navigation }) => (
            <Screen title='Menu' scrollViewRef={menuScroll} right={actions} belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
                <VoiceTextInput autoFocus value={search} onChangeText={text => { setSearch(text); menuScroll.current?.scrollTo({ y: 0, animated: false }) }} autoCorrect={false} autoCapitalize='none' placeholder='Find a page' placeholderTextColor={theme.textSoft} accessibilityLabel='Search navigation' style={{ color: theme.text, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }} />
            </View>}>
                {refreshing && !serverSections && <Text style={{ color: theme.textMuted, fontSize: 12 }}>Loading your pages…</Text>}
                {query ? matches.length ? grouped(matches, true) : <Text style={{ color: theme.textMuted, textAlign: 'center' }}>No pages match “{search.trim()}”.</Text> : <>
                    {!!pinned.length && <View style={{ gap: 10 }}>
                        <Text accessibilityRole='header' style={{ fontWeight: '600', fontSize: 15, color: theme.textMuted }}>Favorites</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{pinned.map(page => pageButton(page, true))}</View>
                    </View>}
                    <View style={{ gap: 10 }}>
                        {sections.map(section => {
                            const Icon = sectionIcons.get(section) ?? Folder
                            return <Pressable key={section} accessibilityRole='button' onPress={() => navigation.navigate('MenuCategory', { section })}
                                style={({ pressed }) => ({ ...card, flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12, minHeight: 56,
                                    ...(pressed && { backgroundColor: theme.accentSoft }) })}>
                                <Icon size={20} color={theme.text} />
                                <Text style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' }}>{section}</Text>
                                <ChevronRight size={18} color={theme.textSoft} />
                            </Pressable>
                        })}
                    </View>
                    {grouped(destinations.filter(page => !page.section))}
                </>}
            </Screen>
        )}</Stack.Screen>
        <Stack.Screen name='MenuCategory'>{({ navigation, route }) => (
            <Screen title={route.params.section} compactHeader={route.params.section.length > 18}
                left={<Pressable accessibilityRole='button' accessibilityLabel='Back' hitSlop={5} style={iconStyle} onPress={() => navigation.goBack()}>
                    <ChevronLeft color={theme.text} size={20} />
                </Pressable>}>
                {grouped(destinations.filter(page => page.section === route.params.section))}
            </Screen>
        )}</Stack.Screen>
    </Stack.Navigator>
}
