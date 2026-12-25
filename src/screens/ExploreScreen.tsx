import { ProfileButton } from '../components/ProfileButton'
import { useCallback, useMemo, useState, type ReactNode } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { useFocusEffect } from '@react-navigation/native'
import { Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import {
    BookOpen, Building2, ChevronDown, ChevronRight, ExternalLink, Folder, LayoutGrid,
    MessagesSquare, NotebookPen, ScrollText, Search, Server, Shield, Users, X, Zap,
} from 'lucide-react-native'
import type { AppSettings } from '../types'
import { DropdownMenu, Screen } from '../components/ui'
import { menuLayout, menuSections, siteNavigation, siteNavigationFromSections, toggleNavigationGroup, type NavigationAccess, type NavigationItem, type SiteNavigationItem } from '../data/site-navigation'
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

export function ExploreScreen({ settings, access, onOpen, onOpenSettings, guest }: { guest?: { pages: SiteNavigationItem[]; profile: ReactNode }; settings: AppSettings; access?: Omit<NavigationAccess, 'id'>; onOpen: (item: SiteNavigationItem) => void; onOpenSettings: () => void }) {
    const theme = useAppTheme()
    const [searchOpen, setSearchOpen] = useState(false)
    const [search, setSearch] = useState('')
    const [expanded, setExpanded] = useState<Record<string, boolean>>({ Workspace: true, Communication: true, Content: true, Organization: true, Automation: true })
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
    const hasMatch = !query || groups.some(function contains(item: SiteNavigationItem): boolean {
        return item.label.toLowerCase().includes(query) || !!item.items?.some(contains)
    })

    const card = { borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundAlt, overflow: 'hidden' as const }

    function rows(items: SiteNavigationItem[], parents: string[] = [], depth = 0): ReactNode {
        return items.map(item => {
            const key = [...parents, item.label].join('/')
            if (item.items) {
                const contains = (entry: SiteNavigationItem): boolean => entry.label.toLowerCase().includes(query) || !!entry.items?.some(contains)
                if (query && !contains(item)) return null
                const open = !!query || !!expanded[key]
                const Icon = sectionIcons.get(item.label) ?? Folder
                const Chevron = open ? ChevronDown : ChevronRight
                return <View key={key} style={depth === 0 ? card : undefined}>
                    <Pressable accessibilityRole='button' accessibilityLabel={`${item.label} section`} accessibilityState={{ expanded: open }}
                        onPress={() => setExpanded(current => toggleNavigationGroup(current, key, open))}
                        style={({ pressed }) => ({
                            flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: depth ? 44 : 56,
                            paddingVertical: 10, paddingLeft: depth ? 36 + depth * 12 : 16, paddingRight: 16,
                            backgroundColor: pressed ? theme.accentSoft : 'transparent',
                        })}>
                        {!depth && <Icon size={20} color={theme.text} />}
                        <Text style={{ flex: 1, color: depth ? theme.textMuted : theme.text, fontSize: depth ? 14 : 16, fontWeight: '700' }}>{item.label}</Text>
                        <Chevron size={depth ? 15 : 18} color={theme.textSoft} />
                    </Pressable>
                    {open && <View style={depth ? undefined : { paddingBottom: 6 }}>
                        {rows(item.items, [...parents, item.label], depth + 1)}
                    </View>}
                </View>
            }
            if (query && !item.label.toLowerCase().includes(query) && !parents.some(parent => parent.toLowerCase().includes(query))) return null
            return <Pressable key={key} accessibilityRole='button' accessibilityLabel={`${item.label}${item.opensWebsite ? ', opens website' : ''}`} onPress={() => onOpen(item)} style={({ pressed }) => ({
                ...(depth ? {} : card), flexDirection: 'row', alignItems: 'center', gap: 8,
                paddingVertical: 12, minHeight: depth ? 44 : 52, paddingLeft: depth ? 36 + Math.min(depth, 2) * 12 : 16, paddingRight: 16,
                ...(pressed && { backgroundColor: theme.accentSoft }),
            })}>
                <Text style={{ flex: 1, color: theme.text, fontSize: 14 }}>{item.label}</Text>
                {item.opensWebsite ? <ExternalLink size={13} color={theme.textSoft} /> : <ChevronRight size={14} color={theme.textSoft} />}
            </Pressable>
        })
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
    return <Screen title='Menu' right={actions} belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
        <VoiceTextInput autoFocus value={search} onChangeText={setSearch} autoCorrect={false} autoCapitalize='none' placeholder='Find a page' placeholderTextColor={theme.textSoft} accessibilityLabel='Search navigation' style={{ color: theme.text, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 16, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.backgroundRaised }} />
    </View>}>
        {refreshing && !serverSections && <Text style={{ color: theme.textMuted, fontSize: 12 }}>Loading your pages…</Text>}
        <View style={{ gap: 10 }}>
            {hasMatch ? rows(groups) : <Text style={{ color: theme.textMuted, padding: 18, textAlign: 'center' }}>No pages match “{search.trim()}”. Try another name.</Text>}
        </View>
    </Screen>
}
