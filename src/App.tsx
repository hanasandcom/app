import { useWidgets } from './lib/widget-store'
import { widgetPage } from './lib/widgets'
import { caseWebsitePath, monitoringCaseInWorkspace, monitoredActorsWebsitePath, websitePageUrl, type WebsiteCaseRef } from './lib/workspace-links'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { NavigationContainer, DarkTheme, DefaultTheme, useNavigationContainerRef } from '@react-navigation/native'
import { BottomTabBar, createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { ActivityIndicator, Alert, Animated, AppState, Platform, Pressable, StyleSheet, Keyboard, View } from 'react-native'
import { Text } from './components/LocalizedText'
import { BlurView } from 'expo-blur'
import * as WebBrowser from 'expo-web-browser'
import { StatusBar } from 'expo-status-bar'
import * as SystemUI from 'expo-system-ui'
import { AlarmClockCheck, Bot, Newspaper, Compass, Images, Mail, Menu, ScanLine, Server, StickyNote, UserRound } from 'lucide-react-native'
import type { AiChatMessage, AppSettings, RootTabParamList } from './types'
import { SettingsDrawer } from './components/SettingsDrawer'
import { VoiceInputProvider } from './components/VoiceTextInput'
import { WorkspacePicker } from './components/WorkspacePicker'
import { SettingsDrawerProvider } from './components/ui'
import { HomeScreen } from './screens/HomeScreen'
import { GuestTabs } from './screens/GuestTabs'
import { MailScreen } from './screens/MailScreen'
import { ScannerScreen } from './screens/ScannerScreen'
import { ImagesScreen } from './screens/ImagesScreen'
import { ExploreScreen } from './screens/ExploreScreen'
import { NotesScreen } from './screens/NotesScreen'
import { ProfileScreen } from './screens/ProfileScreen'
import { PendingDeletionScreen } from './screens/PendingDeletionScreen'
import { AutomationsScreen } from './screens/AutomationsScreen'
import { OrganizationsScreen } from './screens/OrganizationsScreen'
import { WatchlistsScreen } from './screens/WatchlistsScreen'
import { ThreatSearchScreen } from './screens/ThreatSearchScreen'
import { WorkspacePageScreen } from './screens/WorkspacePageScreen'
import { NativeToolsScreen } from './screens/NativeToolsScreen'
import { VirtualMachinesScreen } from './screens/VirtualMachinesScreen'
import { nativeToolForPath } from './lib/native-tool-navigation'
import { organizationSectionForPath } from './lib/organization-navigation'
import { fetchOrganizationsWithRetry, logOutCurrentAccountSession, type Organization } from './lib/profile-api'
import { siteNavigation, type SiteNavigationItem } from './data/site-navigation'
import { clearPersistedMailList, defaultSettings, loadAiChat, loadSettings, loadStoredThemeMode, saveAiChat, saveSettings, saveThemePreference, settingsWriteRevision } from './lib/storage'
import { clearRecentGalleryCache } from './lib/gallery-albums'
import { getThemePalette, type ThemeMode } from './theme/tokens'
import { AppThemeProvider } from './theme/context'
import { appText, AppLanguageProvider, type AppLanguage } from './lib/localization'
import { PendingDeletionError, refreshHanasandSession, startDesktopAgentCoverTraffic, stopDesktopAgentCoverTraffic, stopMobileImpersonation } from './lib/api'
import { classifyRefreshFailure, sameSettingsSession, SessionTransition } from './lib/session'
import { caseId as monitoringCaseId } from './features/cases/model'
import { AssistantBubble } from './components/AssistantBubble'
import { assistantNavigation } from './lib/assistant-navigation'

const AnimatedBlurView = Animated.createAnimatedComponent(BlurView)

const Tab = createBottomTabNavigator<RootTabParamList>()
const primaryTabRoutes: Array<keyof RootTabParamList> = ['Intelligence', 'Images', 'Mail', 'VirtualMachines', 'Home', 'Explore']
function AppRoot({ children, backgroundColor, language }: { children: ReactNode; backgroundColor: string; language: AppLanguage }) {
    return <GestureHandlerRootView style={{ flex: 1, backgroundColor }}><SafeAreaProvider><AppLanguageProvider language={language}><VoiceInputProvider language={language}>{children}</VoiceInputProvider></AppLanguageProvider></SafeAreaProvider></GestureHandlerRootView>
}
type PendingDeletionDetails = { id: string; restoreToken: string; deletionScheduledAt: string }

const tabIcons = {
    Home: Bot,
    Profile: UserRound,
    Mail: Mail,
    Intelligence: Newspaper,
    Scan: ScanLine,
    Notes: StickyNote,
    Images: Images,
    VirtualMachines: Server,
    Automations: AlarmClockCheck,
    Explore: Menu,
} as const

async function safeLoad<T>(loader: () => Promise<T>, fallback: T) {
    try {
        return await loader()
    } catch {
        return fallback
    }
}

export default function App() {
    const navigation = useNavigationContainerRef<RootTabParamList>()
    const navigationHandoff = useRef(0)
    // Keep auth UI hidden until SecureStore hydration and cached-session
    // verification finish, so a returning user never sees a false login prompt.
    const [settings, setSettings] = useState<AppSettings>(defaultSettings)
    const [authBootstrapReady, setAuthBootstrapReady] = useState(false)
    const [bootstrapThemeMode, setBootstrapThemeMode] = useState<ThemeMode>('obsidian')
    const currentSettings = useRef(settings)
    currentSettings.current = settings
    const sessionTransition = useRef(new SessionTransition()).current
    const [sessionIntentVersion, setSessionIntentVersion] = useState(0)
    const returningToOwnView = useRef<AbortController | null>(null)
    const [returnPending, setReturnPending] = useState(false)
    const [aiMessages, setAiMessages] = useState<AiChatMessage[]>([])
    const [settingsOpen, setSettingsOpen] = useState(false)
    const [workspaceOpen, setWorkspaceOpen] = useState(false)
    const [tabBarCollapsed, setTabBarCollapsed] = useState(false)
    const tabBarCollapsedRef = useRef(tabBarCollapsed)
    tabBarCollapsedRef.current = tabBarCollapsed
    const previousScrollOffset = useRef<number | null>(null)
    const refreshSources = useRef(new Set<string>())
    const resumeCollapsedAfterRefresh = useRef(false)
    const [listRefreshing, setListRefreshing] = useState(false)
    const tabBarMotion = useRef(new Animated.Value(0)).current
    const [organizations, setOrganizations] = useState<Organization[]>([])
    const [organizationError, setOrganizationError] = useState('')
    const [organizationRevision, setOrganizationRevision] = useState(0)
    const [organizationRefreshing, setOrganizationRefreshing] = useState(false)
    const [pendingDeletion, setPendingDeletion] = useState<PendingDeletionDetails | null>(null)
    const [activeRouteName, setActiveRouteName] = useState('')
    const [genericPressMounted, setGenericPressMounted] = useState(false)
    const [genericPressOpen, setGenericPressOpen] = useState(false)
    const [chatMounted, setChatMounted] = useState(false)
    const [bubbleVisible, setBubbleVisible] = useState(false)
    const [intelSearch, setIntelSearch] = useState({ query: '', id: 0 })
    const chatScope = JSON.stringify([settings.userId, settings.impersonatingUserId, settings.selectedOrganizationId, settings.apiBaseUrl])
    useEffect(() => {
        setChatMounted(false)
        setGenericPressOpen(false)
        setGenericPressMounted(false)
        setBubbleVisible(false)
        setIntelSearch({ query: '', id: 0 })
        setQuickPrompt('')
    }, [chatScope, !!settings.authToken])
    useEffect(() => { if (activeRouteName === 'Home') setChatMounted(true) }, [activeRouteName])
    const [quickPrompt, setQuickPrompt] = useState('')
    const genericPressDim = useRef(new Animated.Value(0)).current
    const genericPressBlur = useRef(new Animated.Value(0)).current
    const genericPressScale = useRef(new Animated.Value(0.97)).current
    const dismissGenericPress = useCallback(() => {
        Keyboard.dismiss()
        setGenericPressOpen(false)
        setBubbleVisible(false)
    }, [])
    const openGenericPress = useCallback(() => {
        Keyboard.dismiss()
        setChatMounted(true)
        setBubbleVisible(false)
        setGenericPressMounted(true)
        setGenericPressOpen(true)
    }, [])
    function minimizeChat() {
        Keyboard.dismiss()
        setGenericPressOpen(false)
        setBubbleVisible(true)
    }
    function navigateFromChat(input: string) {
        const destination = assistantNavigation(input)
        if (!destination || !navigation.isReady()) return false
        if (destination.query) setIntelSearch({ query: destination.query, id: ++navigationHandoff.current })
        minimizeChat()
        navigation.navigate(destination.page)
        return true
    }
    function openAssistantDestination(destination: string) {
        minimizeChat()
        switch (destination) {
            case 'chat': navigation.navigate('Home'); break
            case 'images': navigation.navigate('Images'); break
            case 'mail': navigation.navigate('Mail'); break
            case 'infrastructure': navigation.navigate('VirtualMachines'); break
            case 'settings': setSettingsOpen(true); break
            case 'control': navigation.navigate('Tools', { tool: 'system-overview' }); break
            case 'updates': navigation.navigate('Tools', { tool: 'host-updates' }); break
            case 'documents': navigation.navigate('Tools', { tool: 'articles' }); break
            case 'workspace': navigation.navigate('WorkspacePage', { path: '/projects', title: 'Projects' }); break
            case 'ide': navigation.navigate('WorkspacePage', { path: '/studio', title: 'Studio' }); break
            case 'dashboard': navigation.navigate('WorkspacePage', { path: '/dashboard', title: 'Dashboard' }); break
        }
    }
    const genericPressGesture = Gesture.LongPress()
        .enabled(authBootstrapReady && !!settings.authToken && !settingsOpen && !workspaceOpen && !genericPressOpen)
        .minDuration(200)
        .maxDistance(12)
        .runOnJS(true)
        .onStart(openGenericPress)

    useEffect(() => {
        if (!genericPressMounted) return
        const show = genericPressOpen
        const timing = show ? 220 : 180
        Animated.parallel([
            Animated.timing(genericPressDim, { toValue: show ? 1 : 0, duration: timing, useNativeDriver: true }),
            Animated.timing(genericPressBlur, { toValue: show ? 1 : 0, duration: timing, useNativeDriver: false }),
            Animated.timing(genericPressScale, { toValue: show ? 1 : 0.97, duration: timing, useNativeDriver: true }),
        ]).start(({ finished }) => { if (finished && !show) setGenericPressMounted(false) })
    }, [genericPressBlur, genericPressDim, genericPressMounted, genericPressOpen, genericPressScale])

    useEffect(() => {
        let active = true
        const bootstrapSessionVersion = sessionTransition.version
        void loadStoredThemeMode().then(mode => {
            if (active) setBootstrapThemeMode(mode)
        }).catch(() => {})
        void (async () => {
            try {
                const [nextSettings, nextAiMessages] = await Promise.all([
                    loadSettings(),
                    safeLoad(loadAiChat, [] as AiChatMessage[]),
                ])
                if (!active || sessionTransition.version !== bootstrapSessionVersion) return
                let hydratedSettings = nextSettings
                if (nextSettings.authToken && nextSettings.userId) {
                    try {
                        const session = await refreshHanasandSession(nextSettings)
                        if (!active || sessionTransition.version !== bootstrapSessionVersion) return
                        hydratedSettings = {
                            ...nextSettings,
                            authToken: session.token,
                            authTokenExpiresAt: session.expiresAt,
                            userId: session.id,
                        }
                        await saveSettings(hydratedSettings)
                    } catch (error) {
                        if (!active || sessionTransition.version !== bootstrapSessionVersion) return
                        const disposition = classifyRefreshFailure(error)
                        if (disposition === 'pending-deletion' && error instanceof PendingDeletionError) {
                            setPendingDeletion({
                                id: error.id,
                                restoreToken: error.restoreToken,
                                deletionScheduledAt: error.deletionScheduledAt,
                            })
                            hydratedSettings = { ...nextSettings, authToken: '', userId: '' }
                            await saveSettings(hydratedSettings)
                        } else if (disposition === 'clear-session') {
                            hydratedSettings = { ...nextSettings, authToken: '', userId: '' }
                            await saveSettings(hydratedSettings)
                        }
                        // Network, server, and invalid-response failures keep the cached session.
                    }
                }
                if (!active || sessionTransition.version !== bootstrapSessionVersion) return
                if (AppState.currentState === 'active') startDesktopAgentCoverTraffic(hydratedSettings)
                setSettings(hydratedSettings)
                setAiMessages(nextAiMessages)
            } catch { /* Fall back to sign-in if local settings cannot be hydrated. */ }
            finally {
                if (active && sessionTransition.version === bootstrapSessionVersion) setAuthBootstrapReady(true)
            }
        })()
        return () => { active = false }
    }, [])

    const shellPalette = getThemePalette(settings?.themeMode ?? bootstrapThemeMode)
    useEffect(() => {
        void SystemUI.setBackgroundColorAsync(shellPalette.background)
    }, [shellPalette.background])

    useEffect(() => {
        if (!settings?.authToken || !settings.userId) { setOrganizations([]); return }
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) return
        let active = true
        const controller = new AbortController()
        const saveRevision = settingsWriteRevision()
        setOrganizationRefreshing(true)
        setOrganizationError('')
        void fetchOrganizationsWithRetry(settings, controller.signal).then(async items => {
            if (!active || !sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) return
            const available = items.filter(item => !item.lifecycleStatus || item.lifecycleStatus === 'active')
            setOrganizations(available)
            if (settingsWriteRevision() !== saveRevision) return
            if (!settings.selectedOrganizationId || (settings.selectedOrganizationId !== 'personal' && !available.some(item => item.id === settings.selectedOrganizationId))) {
                const preferred = available.find(item => item.slug?.toLowerCase() === 'hanasand') || (available.length === 1 ? available[0] : null)
                const next = { ...settings, selectedOrganizationId: preferred?.id || 'personal' }
                await saveSettings(next, saveRevision)
                if (active && sessionTransition.current(sessionIntentVersion, settings, currentSettings.current) && settingsWriteRevision() === saveRevision + 1) {
                    currentSettings.current = next; setSettings(next)
                }
            }
        }).catch(error => { if (active && sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) setOrganizationError(error instanceof Error ? error.message : 'Unable to load organizations.') })
            .finally(() => { if (active) setOrganizationRefreshing(false) })
        return () => { active = false; controller.abort() }
    }, [settings?.apiBaseUrl, settings?.userId, settings?.authToken, organizationRevision, sessionIntentVersion])

    useEffect(() => {
        if (!workspaceOpen || !settings?.authToken || !settings.userId) return
        const controller = new AbortController()
        const refresh = () => void fetchOrganizationsWithRetry(settings, controller.signal)
            .then(items => { if (!controller.signal.aborted) setOrganizations(items.filter(item => !item.lifecycleStatus || item.lifecycleStatus === 'active')) })
            .catch(() => {})
        const timer = setInterval(refresh, 30_000)
        return () => { controller.abort(); clearInterval(timer) }
    }, [workspaceOpen, settings?.apiBaseUrl, settings?.userId, settings?.authToken])

    async function selectWorkspace(id: string) {
        if (!settings) return false
        try {
            await handleSaveSettings(settings, id || 'personal')
            setWorkspaceOpen(false)
            return true
        } catch (error) {
            setOrganizationError(error instanceof Error ? error.message : 'Unable to save the workspace selection.')
            return false
        }
    }

    async function openOrganizationWorkspace(id: string) {
        if (!await selectWorkspace(id)) {
            Alert.alert('Unable to open organization', 'Your workspace selection could not be saved. Try again.')
            return
        }
        setOrganizationRevision(value => value + 1)
        navigation.navigate('Organizations', { section: 'Overview' })
    }

    async function openOrganizationPrivacy(id: string) {
        if (!await selectWorkspace(id)) {
            Alert.alert('Unable to open organization privacy', 'Your workspace selection could not be saved. Try again.')
            return
        }
        navigation.navigate('Tools', { tool: 'organization-privacy', caseId: undefined, query: undefined, handoffId: undefined })
    }

    function openWebsite(path: string) {
        if (!settings) return
        try {
            void WebBrowser.openBrowserAsync(websitePageUrl(settings.siteBaseUrl, path))
                .catch(error => Alert.alert('Unable to open page', String(error)))
        } catch (error) { Alert.alert('Unable to open page', String(error)) }
    }
    function openCase(ref: WebsiteCaseRef) {
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) return
        try {
            // Preserve explicit foreign-workspace context in the website handoff.
            if (monitoringCaseInWorkspace(ref, currentSettings.current?.selectedOrganizationId)) {
                navigation.navigate('Tools', { tool: 'monitoring-cases', caseId: monitoringCaseId(ref.caseId), handoffId: ++navigationHandoff.current })
            } else openWebsite(caseWebsitePath(ref))
        }
        catch (error) { Alert.alert('Unable to open case', String(error)) }
    }
    function openHealthCheck(id: string) {
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) return
        navigation.navigate('Automations', { section: 'health', automationId: id, handoffId: ++navigationHandoff.current })
    }
    function openVms() {
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) return
        navigation.navigate('VirtualMachines')
    }
    async function openVmCheckout(url: string) {
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)
            || settings?.selectedOrganizationId !== currentSettings.current?.selectedOrganizationId) throw new Error('The account or workspace changed before checkout opened.')
        const target = new URL(url)
        if (target.origin !== 'https://checkout.stripe.com' || target.username || target.password || target.port) throw new Error('The checkout link is invalid.')
        await WebBrowser.openBrowserAsync(target.href)
    }
    function openMonitoredActors(id: string) {
        try { openWebsite(monitoredActorsWebsitePath(id)) }
        catch (error) { Alert.alert('Unable to open actors', String(error)) }
    }
    function openPage(item: SiteNavigationItem) {
        if (!navigation.isReady() || !sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) return
        if (item.opensWebsite && item.path) {
            openWebsite(item.path)
            return
        }
        switch (item.tab) {
            case 'Home': navigation.navigate('Home'); break
            case 'Profile': {
                const section = item.label === 'SSH Keys' ? 'SSH keys' : item.path === '/support' || item.label === 'Tickets' ? 'Support' : ['Security', 'Sessions'].includes(item.label) ? item.label as 'Security' | 'Sessions' : 'Profile'
                navigation.navigate('Profile', { section })
                break
            }
            case 'Mail': navigation.navigate('Mail'); break
            case 'Notes': navigation.navigate('Notes'); break
            case 'Images': navigation.navigate('Images'); break
            case 'VirtualMachines': navigation.navigate('VirtualMachines'); break
            case 'Organizations': navigation.navigate('Organizations', { section: organizationSectionForPath(item.path) }); break
            case 'Watchlists': navigation.navigate('Watchlists'); break
            case 'Automations': navigation.navigate('Automations', { section: item.path === '/automation/health' ? 'health' : 'cron', automationId: undefined, handoffId: undefined }); break
            case 'Tools': {
                const tool = nativeToolForPath(item.path)
                if (tool) navigation.navigate('Tools', { tool, caseId: undefined, query: undefined, handoffId: undefined })
                break
            }
            case 'Scan': navigation.navigate('Scan'); break
            default: if (item.path) navigation.navigate('WorkspacePage', { path: item.path, title: item.label })
        }
    }

    useEffect(() => {
        if (!settings || AppState.currentState !== 'active') {
            stopDesktopAgentCoverTraffic()
        } else {
            startDesktopAgentCoverTraffic(settings)
        }
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active' && settings) startDesktopAgentCoverTraffic(settings)
            else stopDesktopAgentCoverTraffic()
        })
        return () => {
            subscription.remove()
            stopDesktopAgentCoverTraffic()
        }
    }, [settings])

    async function handleSaveSettings(next: AppSettings, workspaceId?: string) {
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) throw new Error('Your session changed. Open Settings again before saving.')
        const saveRevision = settingsWriteRevision()
        // Preferences cannot replace credentials captured by an older drawer.
        const current = currentSettings.current!
        const safe = { ...next, selectedOrganizationId: workspaceId ?? current.selectedOrganizationId, authToken: current.authToken, userId: current.userId, impersonationToken: current.impersonationToken, impersonatingUserId: current.impersonatingUserId, impersonatingUserName: current.impersonatingUserName }
        await saveSettings(safe, saveRevision)
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current) || settingsWriteRevision() !== saveRevision + 1) throw new Error('Settings changed before this save could be applied.')
        currentSettings.current = safe; setSettings(safe)
    }

    async function handleThemeChange(themeMode: AppSettings['themeMode']) {
        let saveRevision = settingsWriteRevision()
        for (let attempt = 0; attempt < 8; attempt++) {
            const current = currentSettings.current
            if (!current) throw new Error('Settings are not ready yet.')
            if (!sessionTransition.current(sessionIntentVersion, settings, current)) throw new Error('Your session changed. Open Settings again before saving.')
            const next = { ...current, themeMode }
            try {
                await saveThemePreference(next, saveRevision)
            } catch (error) {
                if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) throw new Error('Your session changed. Open Settings again before saving.', { cause: error })
                const latestRevision = settingsWriteRevision()
                if (latestRevision === saveRevision + 1) throw error
                saveRevision = latestRevision
                continue
            }
            if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) throw new Error('Your session changed. Open Settings again before saving.')
            const latestRevision = settingsWriteRevision()
            if (latestRevision !== saveRevision + 1) {
                saveRevision = latestRevision
                continue
            }
            const applied = { ...currentSettings.current!, themeMode }
            currentSettings.current = applied
            setSettings(applied)
            return
        }
        throw new Error('Settings kept changing. Reopen Appearance and try again.')
    }

    async function handleSaveAiMessages(next: AiChatMessage[]) {
        await saveAiChat(next)
        setAiMessages(next)
    }

    async function handleAuthenticated(session: { id: string; token: string; expiresAt?: string }) {
        const intent = sessionTransition.begin(sessionIntentVersion, settings, currentSettings.current)
        if (intent === null) throw new Error('Your session changed. Sign in again.')
        setSessionIntentVersion(sessionTransition.version)
        const next = {
            ...currentSettings.current!,
            authToken: session.token,
            authTokenExpiresAt: session.expiresAt,
            userId: session.id,
            impersonationToken: '',
            impersonatingUserId: '',
            impersonatingUserName: '',
        }
        try {
            await saveSettings(next)
            setPendingDeletion(null)
            currentSettings.current = next; setSettings(next)
        } finally {
            if (sessionTransition.finish(intent)) setSessionIntentVersion(sessionTransition.version)
        }
    }

    async function refreshImagesSession() {
        const current = currentSettings.current
        if (!current?.authToken || !current.userId) throw new Error('Sign in again to load your image library.')
        const session = await refreshHanasandSession(current)
        await handleAuthenticated(session)
        return { ...current, authToken: session.token, authTokenExpiresAt: session.expiresAt, userId: session.id }
    }

    async function clearSession(deletion: PendingDeletionDetails | null = null) {
        const intent = sessionTransition.begin(sessionIntentVersion, settings, currentSettings.current)
        if (intent === null) throw new Error('Your session changed. Review the current account before logging out.')
        setSessionIntentVersion(sessionTransition.version)
        const previous = currentSettings.current!
        const next = {
            ...previous,
            authToken: '',
            userId: '',
            impersonationToken: '',
            impersonatingUserId: '',
            impersonatingUserName: '',
        }
        try {
            await saveSettings(next)
            await Promise.allSettled([
                clearPersistedMailList(previous.userId, previous.impersonatingUserId || '', `${previous.apiBaseUrl}/${previous.selectedOrganizationId || ''}`),
                clearRecentGalleryCache(previous),
            ])
            setPendingDeletion(deletion)
            currentSettings.current = next; setSettings(next)
        } finally {
            if (sessionTransition.finish(intent)) setSessionIntentVersion(sessionTransition.version)
        }
    }

    async function handlePendingDeletion(deletion: PendingDeletionDetails | null = null) {
        if (!sessionTransition.current(sessionIntentVersion, settings, currentSettings.current)) return
        try { await clearSession(deletion) }
        catch (error) {
            if (sameSettingsSession(settings, currentSettings.current)) Alert.alert('Unable to update sign-in', error instanceof Error ? error.message : 'Your account settings could not be saved securely.')
        }
    }

    async function returnToOwnView() {
        const before = currentSettings.current
        if (!sessionTransition.current(sessionIntentVersion, settings, before) || !before || (!before.impersonationToken && !before.impersonatingUserId) || returningToOwnView.current) return
        const saveRevision = settingsWriteRevision()
        const controller = new AbortController()
        returningToOwnView.current = controller; setReturnPending(true)
        const sameSession = () => {
            const current = currentSettings.current
            return current?.apiBaseUrl === before.apiBaseUrl && current.userId === before.userId
                && current.authToken === before.authToken && current.impersonationToken === before.impersonationToken
                && current.impersonatingUserId === before.impersonatingUserId
        }
        try {
            let revoked = true
            try { await stopMobileImpersonation(before, controller.signal) } catch { revoked = false }
            if (!sameSession() || settingsWriteRevision() !== saveRevision) return
            const next = { ...currentSettings.current!, impersonationToken: '', impersonatingUserId: '', impersonatingUserName: '' }
            await saveSettings(next, saveRevision)
            if (!sameSession() || settingsWriteRevision() !== saveRevision + 1) return
            currentSettings.current = next; setSettings(next)
            if (!revoked) Alert.alert('Returned to your account', 'The delegated token was removed from this device. The server could not confirm its revocation.')
        } catch {
            if (sameSession() && settingsWriteRevision() <= saveRevision + 1) Alert.alert('Unable to return to your account', 'Your account settings could not be saved securely. Try again.')
        } finally {
            if (returningToOwnView.current === controller) { returningToOwnView.current = null; setReturnPending(false) }
        }
    }

    const activePalette = getThemePalette(settings.themeMode)

    useEffect(() => {
        Animated.spring(tabBarMotion, {
            toValue: tabBarCollapsed ? 1 : 0,
            stiffness: 230,
            damping: 24,
            mass: 0.85,
            useNativeDriver: true,
        }).start()
    }, [tabBarCollapsed, tabBarMotion])

    const reportRefreshState = useCallback((source: string, active: boolean) => {
        const sources = refreshSources.current
        const previousSize = sources.size
        if (active) {
            if (previousSize === 0) {
                resumeCollapsedAfterRefresh.current = tabBarCollapsedRef.current
                setTabBarCollapsed(false)
            }
            sources.add(source)
        } else sources.delete(source)
        if (previousSize > 0 && sources.size === 0) setTabBarCollapsed(resumeCollapsedAfterRefresh.current)
        if (sources.size !== previousSize) setListRefreshing(sources.size > 0)
    }, [])

    useEffect(() => { previousScrollOffset.current = null }, [listRefreshing])

    function reportContentScroll(offsetY: number, inverted = false) {
        const previous = previousScrollOffset.current
        previousScrollOffset.current = offsetY
        if (listRefreshing) return
        if (previous === null) return
        const delta = (offsetY - previous) * (inverted ? -1 : 1)
        if (delta > 7) setTabBarCollapsed(true)
        else if (delta < -7 || (!inverted && offsetY <= 12)) setTabBarCollapsed(false)
    }

    const activeOrganization = organizations.find(item => item.id === settings.selectedOrganizationId)
    const hanasandMembership = organizations.find(item => item.slug?.toLowerCase() === 'hanasand')
    const internalAccess = !!hanasandMembership
    const navigationAccess = {
        canViewInternalPages: internalAccess,
        canManageOrganizations: !!hanasandMembership && ['owner', 'admin', 'editor'].includes(hanasandMembership.role || ''),
        hasContentOrganization: !!activeOrganization,
        hasHanasandOrganization: internalAccess,
        hasVMs: true,
        canReviewIntel: internalAccess,
    }

    const [widgetCall, setWidgetCall] = useState(0)
    useEffect(() => { setWidgetCall(0) }, [settings.userId, settings.selectedOrganizationId, settings.impersonationToken])
    useWidgets(settings, authBootstrapReady, {
        ready: () => navigation.isReady() && sessionTransition.current(sessionIntentVersion, settings, currentSettings.current),
        call: () => { minimizeChat(); navigation.navigate('Home'); setWidgetCall(Date.now()) },
        intel: query => { minimizeChat(); setIntelSearch({ query, id: ++navigationHandoff.current }); navigation.navigate('Intelligence') },
        page: label => {
            const page = widgetPage(siteNavigation(settings.userId, navigationAccess), label)
            if (page) { minimizeChat(); openPage(page) }
        },
        vms: () => { minimizeChat(); openVms() },
    })

    if (!authBootstrapReady) {
        return (
            <AppRoot backgroundColor={shellPalette.background} language={settings.language}>
                <StatusBar style={settings.themeMode === 'light' ? 'dark' : 'light'} />
                <AppThemeProvider mode={settings.themeMode}>
                    <View accessibilityRole='progressbar' accessibilityLabel='Loading your session' accessibilityLiveRegion='polite' style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: shellPalette.background }}>
                        <ActivityIndicator size='large' color={shellPalette.accent} />
                    </View>
                </AppThemeProvider>
            </AppRoot>
        )
    }

    if (!settings.authToken || !settings.userId) {
        if (pendingDeletion) {
            return (
                <AppRoot backgroundColor={activePalette.background} language={settings.language}>
                    <StatusBar style={settings.themeMode === 'light' ? 'dark' : 'light'} />
                    <AppThemeProvider mode={settings.themeMode}>
                        <PendingDeletionScreen
                            settings={settings}
                            id={pendingDeletion.id}
                            restoreToken={pendingDeletion.restoreToken}
                            deletionScheduledAt={pendingDeletion.deletionScheduledAt}
                            onRestored={handleAuthenticated}
                            onBack={handlePendingDeletion}
                        />
                    </AppThemeProvider>
                </AppRoot>
            )
        }
        return (
            <AppRoot backgroundColor={activePalette.background} language={settings.language}>
                <StatusBar style={settings.themeMode === 'light' ? 'dark' : 'light'} />
                <AppThemeProvider mode={settings.themeMode}>
                    <GuestTabs
                        settings={settings}
                        onAuthenticated={handleAuthenticated}
                        onPendingDeletion={handlePendingDeletion}
                    />
                </AppThemeProvider>
            </AppRoot>
        )
    }

    return (
        <AppRoot backgroundColor={activePalette.background} language={settings.language}>
            <StatusBar style={settings.themeMode === 'light' ? 'dark' : 'light'} />
            <AppThemeProvider mode={settings.themeMode}>
                <SettingsDrawerProvider openSettings={() => setSettingsOpen(true)} openWorkspace={() => setWorkspaceOpen(true)} workspaceName={activeOrganization?.name || 'Personal'} onContentScroll={reportContentScroll} onRefreshStateChange={reportRefreshState}>
                    <GestureDetector gesture={genericPressGesture}>
                        <View style={{ flex: 1 }}>
                            <NavigationContainer
                                ref={navigation}
                                onReady={() => setActiveRouteName(navigation.getCurrentRoute()?.name || '')}
                                onStateChange={() => { previousScrollOffset.current = null; setTabBarCollapsed(false); setActiveRouteName(navigation.getCurrentRoute()?.name || '') }}
                                linking={{
                                    prefixes: ['hanasand://'],
                                    config: {
                                        screens: {
                                            Home: 'home',
                                            Profile: 'profile',
                                            Mail: 'mail',
                                            Intelligence: 'intelligence',
                                            Scan: 'scan',
                                            Notes: 'notes',
                                            Images: 'images',
                                            VirtualMachines: 'vms',
                                            Explore: 'explore',
                                            Organizations: 'organizations',
                                            Watchlists: 'watchlists',
                                            Automations: 'automations',
                                        },
                                    },
                                }}
                                theme={{
                                    ...(settings.themeMode === 'light' ? DefaultTheme : DarkTheme),
                                    colors: {
                                        ...(settings.themeMode === 'light' ? DefaultTheme.colors : DarkTheme.colors),
                                        background: activePalette.background,
                                        card: activePalette.backgroundAlt,
                                        text: activePalette.text,
                                        border: activePalette.surfaceBorder,
                                        primary: activePalette.accent,
                                    },
                                }}
                            >
                                <Tab.Navigator
                                    initialRouteName='Intelligence'
                                    tabBar={props => {
                                        const barOpacity = tabBarMotion.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })
                                        const bubbleOpacity = tabBarMotion.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0, 0, 1] })
                                        const barTranslateY = tabBarMotion.interpolate({ inputRange: [0, 1], outputRange: [0, 54] })
                                        const bubbleScale = tabBarMotion.interpolate({ inputRange: [0, 1], outputRange: [0.65, 1] })
                                        const bubbleTranslateY = tabBarMotion.interpolate({ inputRange: [0, 1], outputRange: [18, 0] })
                                        return (
                                            <View pointerEvents='box-none' style={StyleSheet.absoluteFill}>
                                                <Animated.View pointerEvents={tabBarCollapsed ? 'none' : 'auto'} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, opacity: barOpacity, transform: [{ translateY: barTranslateY }, { scale: tabBarMotion.interpolate({ inputRange: [0, 1], outputRange: [1, 0.94] }) }] }}>
                                                    <BottomTabBar {...props} />
                                                </Animated.View>
                                                <Animated.View pointerEvents={tabBarCollapsed ? 'auto' : 'none'} style={{ position: 'absolute', left: 14, bottom: Platform.OS === 'ios' ? 20 : 18, opacity: bubbleOpacity, transform: [{ translateY: bubbleTranslateY }, { scale: bubbleScale }] }}>
                                                    <Pressable accessibilityRole='button' accessibilityLabel='Show navigation' onPress={() => setTabBarCollapsed(false)} style={{ width: 54, height: 54, borderRadius: 27, overflow: 'hidden', borderWidth: 1, borderColor: activePalette.surfaceBorder }}>
                                                        <BlurView intensity={82} tint={settings.themeMode === 'light' ? 'light' : 'dark'} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: settings.themeMode === 'light' ? 'rgba(246,246,242,0.72)' : 'rgba(18,18,17,0.68)' }}>
                                                            <Menu color={activePalette.text} size={21} strokeWidth={2.1} />
                                                        </BlurView>
                                                    </Pressable>
                                                </Animated.View>
                                            </View>
                                        )
                                    }}
                                    screenOptions={({ route }) => ({
                                        headerShown: false,
                                        tabBarShowLabel: true,
                                        tabBarLabel: appText(route.name === 'VirtualMachines' ? 'Infra' : route.name === 'Explore' ? 'Menu' : route.name === 'Home' ? 'AI' : route.name === 'Intelligence' ? 'Feed' : route.name, settings.language),
                                        tabBarAccessibilityLabel: route.name === 'VirtualMachines' ? 'Infra' : undefined,
                                        tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
                                        tabBarStyle: {
                                            position: 'absolute',
                                            bottom: Platform.OS === 'ios' ? 24 : 20,
                                            width: '90%',
                                            alignSelf: 'center',
                                            start: '5%',
                                            end: '5%',
                                            left: '5%',
                                            right: '5%',
                                            height: Platform.OS === 'ios' ? 66 : 62,
                                            paddingBottom: Platform.OS === 'ios' ? 7 : 5,
                                            paddingTop: 5,
                                            borderRadius: 30,
                                            backgroundColor: settings.themeMode === 'light' ? 'rgba(246,246,242,0.82)' : 'rgba(18,18,17,0.86)',
                                            borderWidth: 1,
                                            borderColor: activePalette.surfaceBorder,
                                            borderTopWidth: 1.2,
                                        },
                                        tabBarBackground: () => <BlurView intensity={72} tint={settings.themeMode === 'light' ? 'light' : 'dark'} style={[StyleSheet.absoluteFill, { borderRadius: 30, overflow: 'hidden' }]} />,
                                        tabBarActiveTintColor: activePalette.text,
                                        tabBarInactiveTintColor: activePalette.textSoft,
                                        tabBarItemStyle: {
                                            borderRadius: 18,
                                            marginHorizontal: 0,
                                            ...(!primaryTabRoutes.includes(route.name) ? { display: 'none' as const } : {}),
                                        },
                                        tabBarIcon: ({ color }) => {
                                            const Icon = tabIcons[route.name as keyof typeof tabIcons] || Compass
                                            return <Icon color={color} size={19} strokeWidth={2.1} />
                                        },
                                        sceneStyle: { backgroundColor: activePalette.background },
                                    })}
                                >
                                    <Tab.Screen name='Intelligence'>
                                        {() => <ThreatSearchScreen key={intelSearch.id} settings={settings} initialQuery={intelSearch.query} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Images'>{() => <ImagesScreen settings={settings} onRefreshSession={refreshImagesSession} />}</Tab.Screen>
                                    <Tab.Screen name='Mail'>
                                        {() => <MailScreen settings={settings} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='VirtualMachines'>
                                        {() => <VirtualMachinesScreen settings={settings} onOpenCheckout={openVmCheckout} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Home'>
                                        {() => <View style={{ flex: 1 }} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Profile'>
                                        {({ route }) => <ProfileScreen settings={settings} initialSection={route.params?.section} onLogout={clearSession} onDeleted={clearSession} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Scan' component={ScannerScreen} />
                                    <Tab.Screen name='Notes'>
                                        {() => <NotesScreen settings={settings} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Automations'>
                                        {({ route }) => <AutomationsScreen key={JSON.stringify([route.params?.automationId, route.params?.handoffId])} settings={settings} section={route.params?.section} initialAutomationId={route.params?.automationId} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Explore'>
                                        {() => <ExploreScreen settings={settings} access={navigationAccess} onOpen={openPage} onOpenSettings={() => setSettingsOpen(true)} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Organizations'>
                                        {({ route }) => <OrganizationsScreen initialSection={route.params?.section} settings={settings} selectedOrganizationId={activeOrganization?.id} onSelectOrganization={id => void selectWorkspace(id)} onOpenPrivacy={id => void openOrganizationPrivacy(id)} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Watchlists'>
                                        {() => <WatchlistsScreen settings={settings} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='WorkspacePage'>
                                        {({ route }) => <WorkspacePageScreen key={`${route.params.path}:${settings.selectedOrganizationId}`} settings={settings} path={route.params.path} title={route.params.title} />}
                                    </Tab.Screen>
                                    <Tab.Screen name='Tools'>
                                        {({ route }) => <NativeToolsScreen key={JSON.stringify([route.params.tool, route.params.caseId, route.params.handoffId])} settings={settings} tool={route.params.tool} initialQuery={route.params.query} initialCaseId={route.params.caseId} onManageSshKeys={() => navigation.navigate('Profile', { section: 'SSH keys' })}
                                            onSelectOrganization={id => void openOrganizationWorkspace(id)}
                                            onConfigureDelivery={() => navigation.navigate('Tools', { tool: 'integrations' })}
                                            onOpenCase={openCase}
                                            onViewAiLogs={name => openWebsite(name ? `/logs?service=${encodeURIComponent(name)}` : '/logs')}
                                            onOpenVms={openVms}
                                            onOpenHealthCheck={openHealthCheck}
                                            onOpenVmCheckout={openVmCheckout}
                                            onOpenIntelligenceCases={() => openWebsite('/cases')}
                                            onOpenActor={name => navigation.navigate('Tools', { tool: 'threat-search', query: name })}
                                            onOpenMonitoredActors={openMonitoredActors}
                                            onOpenApiJson={() => navigation.navigate('Tools', { tool: 'openapi-json' })}
                                            onOpenGuide={() => openWebsite('/developers')} />}
                                    </Tab.Screen>
                                </Tab.Navigator>
                                {!!(settings.impersonatingUserId || settings.impersonationToken) && (
                                    <View style={{ position: 'absolute', left: 14, right: 14, bottom: Platform.OS === 'ios' ? 100 : 86, borderRadius: 18, borderWidth: 1, borderColor: activePalette.surfaceBorder, backgroundColor: activePalette.backgroundAlt, paddingHorizontal: 14, paddingVertical: 10 }}>
                                        <Pressable disabled={returnPending} accessibilityState={{ busy: returnPending }} onPress={() => void returnToOwnView()} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                                            <Text style={{ color: activePalette.text, fontWeight: '700', flex: 1 }} numberOfLines={2}>Impersonating {settings.impersonatingUserName || settings.impersonatingUserId || 'another account'}</Text>
                                            <Text style={{ color: activePalette.accent, fontWeight: '800' }}>{returnPending ? 'Returning…' : 'Return to own view'}</Text>
                                        </Pressable>
                                    </View>
                                )}
                            </NavigationContainer>
                            <WorkspacePicker open={workspaceOpen} organizations={organizations} selectedId={settings.selectedOrganizationId || 'personal'} error={organizationError} refreshing={organizationRefreshing} onClose={() => setWorkspaceOpen(false)} onSelect={id => void selectWorkspace(id)} onRefresh={() => setOrganizationRevision(value => value + 1)} onManage={() => { setWorkspaceOpen(false); navigation.navigate('Organizations', { section: 'Overview' }) }} />
                            <SettingsDrawer
                                key={JSON.stringify([sessionIntentVersion, settings.apiBaseUrl, settings.siteBaseUrl, settings.userId, settings.authToken, settings.impersonationToken, settings.impersonatingUserId])}
                                open={settingsOpen}
                                settings={settings}
                                onClose={() => setSettingsOpen(false)}
                                onSave={handleSaveSettings}
                                onThemeChange={handleThemeChange}
                                onOpenAccount={section => {
                                    setSettingsOpen(false)
                                    navigation.navigate('Profile', { section })
                                }}
                                onLogout={async () => {
                                    const result = await logOutCurrentAccountSession(settings, clearSession)
                                    if (!result.serverRevoked) Alert.alert('Signed out on this device', 'Server sign-out could not be confirmed. Your server session may still be active. Sign in again to review Sessions.')
                                }}
                            />
                            {genericPressMounted && <View pointerEvents={genericPressOpen ? 'auto' : 'none'} style={StyleSheet.absoluteFill}>
                                <AnimatedBlurView intensity={genericPressBlur.interpolate({ inputRange: [0, 1], outputRange: [0, 42] })} tint={settings.themeMode === 'light' ? 'light' : 'dark'} style={StyleSheet.absoluteFill} />
                                <Animated.View pointerEvents='none' style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: genericPressDim.interpolate({ inputRange: [0, 1], outputRange: [0, settings.themeMode === 'light' ? 0.3 : 0.48] }) }]} />
                            </View>}
                            {(chatMounted || activeRouteName === 'Home') && <Animated.View
                                key={chatScope}
                                accessibilityViewIsModal={genericPressOpen}
                                pointerEvents={genericPressOpen || activeRouteName === 'Home' ? 'auto' : 'none'}
                                style={[StyleSheet.absoluteFill, {
                                    display: genericPressMounted || activeRouteName === 'Home' ? 'flex' : 'none',
                                    bottom: genericPressMounted ? 0 : 96,
                                    opacity: genericPressMounted ? genericPressDim : 1,
                                    transform: [{ scale: genericPressMounted ? genericPressScale : 1 }],
                                }]}>
                                <HomeScreen widgetCall={widgetCall} consumeWidgetCall={() => setWidgetCall(0)} genericPressGesture={genericPressGesture} settings={settings} aiMessages={aiMessages} onSaveAiMessages={handleSaveAiMessages}
                                    visible={genericPressOpen || activeRouteName === 'Home'} shortcut={genericPressMounted}
                                    routeItems={siteNavigation(settings.userId, navigationAccess)} onOpenRoute={item => { minimizeChat(); openPage(item) }}
                                    onClose={dismissGenericPress} onNavigate={navigateFromChat} onDestination={openAssistantDestination}
                                    onRefreshSession={refreshImagesSession} quickPrompt={quickPrompt} onQuickPromptConsumed={() => setQuickPrompt('')}
                                    onOpenVirtualMachines={() => { minimizeChat(); openVms() }}
                                    onOpenMailMessage={(mailboxUser, mailboxId, messageId) => {
                                        minimizeChat()
                                        navigation.navigate('Mail', { mailboxUser, mailboxId, messageId })
                                    }} />
                            </Animated.View>}
                            <AssistantBubble visible={bubbleVisible && activeRouteName !== 'Home' && !genericPressMounted}
                                onOpen={openGenericPress} color={activePalette.background} background={activePalette.text}
                                label={settings.language === 'nb' ? 'Åpne samtalen igjen' : 'Reopen chat'} />
                        </View>
                    </GestureDetector>
                </SettingsDrawerProvider>
            </AppThemeProvider>
        </AppRoot>
    )
}
