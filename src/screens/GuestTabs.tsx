import { type ComponentProps, useMemo, useState } from 'react'
import { Alert, Modal, Platform, Pressable, StyleSheet } from 'react-native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native'
import { BlurView } from 'expo-blur'
import { Bot, Newspaper, Images, Menu, UserRound } from 'lucide-react-native'
import { appText } from '../lib/localization'
import { useAppTheme } from '../theme/context'
import { openBrowserAsync } from 'expo-web-browser'
import { websitePageUrl } from '../lib/workspace-links'
import { ExploreScreen } from './ExploreScreen'
import { LoginScreen } from './LoginScreen'
import { ThreatSearchScreen } from './ThreatSearchScreen'
import { GuestImages, GuestChat } from './GuestTools'

const publicPages = [
    { label: 'Product', items: [
        { label: 'Dark Web Monitoring', path: '/findings', opensWebsite: true },
        { label: 'Security Monitoring', path: '/solutions/security-monitoring', opensWebsite: true },
        { label: 'Security Scanner', path: '/solutions/scanner', opensWebsite: true },
        { label: 'Browser Sandbox', path: '/sandbox', opensWebsite: true },
    ] },
    { label: 'Developers', items: [
        { label: 'API', path: '/developers', opensWebsite: true },
        { label: 'API keys and onboarding', path: '/developers#api-access', opensWebsite: true },
        { label: 'Documentation', path: '/developers#endpoints', opensWebsite: true },
    ] },
    { label: 'Resources', items: [
        { label: 'Status', path: '/status', opensWebsite: true },
        { label: 'Service Checks', path: '/test', opensWebsite: true },
        { label: 'Check Password', path: '/pwned', opensWebsite: true },
        { label: 'About', path: '/about', opensWebsite: true },
    ] },
]
const icons = { Intel: Newspaper, Images, AI: Bot, Menu }
const Tabs = createBottomTabNavigator<{ Intel: undefined; Images: undefined; AI: undefined; Menu: undefined }>()

export function GuestTabs(props: ComponentProps<typeof LoginScreen>) {
    const theme = useAppTheme()
    const [login, setLogin] = useState(false)
    const settings = useMemo(() => ({
        ...props.settings, userId: '', authToken: '', impersonationToken: '', impersonatingUserId: '', selectedOrganizationId: '',
    }), [props.settings])
    const button = {
        width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder,
        alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent',
    } as const
    const profile = useMemo(() => <Pressable accessibilityRole='button' accessibilityLabel='Log in' hitSlop={6} style={button} onPress={() => setLogin(true)}>
        <UserRound size={20} color={theme.text} />
    </Pressable>, [theme])
    const guest = useMemo(() => ({ profile, pages: [
        { label: appText('Feed', settings.language), path: '/ti' },
        { label: appText('Images', settings.language), path: '/images' },
        { label: appText('AI', settings.language), path: '/ai' },
        ...publicPages,
    ] }), [profile, settings.language])
    return <>
        <NavigationContainer theme={theme.isLight ? DefaultTheme : DarkTheme}>
            <Tabs.Navigator initialRouteName='Intel' screenOptions={({ route }) => ({
                headerShown: false, tabBarHideOnKeyboard: true,
                sceneStyle: { backgroundColor: theme.background },
                tabBarLabel: appText(route.name === 'Intel' ? 'Feed' : route.name, settings.language),
                tabBarActiveTintColor: theme.text, tabBarInactiveTintColor: theme.textSoft,
                tabBarLabelStyle: { fontSize: 10, fontWeight: '600' },
                tabBarStyle: {
                    position: 'absolute', width: '90%', left: '5%', start: '5%', alignSelf: 'center',
                    bottom: Platform.OS === 'ios' ? 24 : 20, height: 66, paddingBottom: 7, paddingTop: 5,
                    borderRadius: 30, borderWidth: 1, borderColor: theme.surfaceBorder,
                    backgroundColor: theme.isLight ? 'rgba(246,246,242,0.82)' : 'rgba(18,18,17,0.86)',
                },
                tabBarBackground: () => <BlurView intensity={72} tint={theme.isLight ? 'light' : 'dark'} style={[StyleSheet.absoluteFill, { borderRadius: 30, overflow: 'hidden' }]} />,
                tabBarIcon: ({ color }) => {
                    const Icon = icons[route.name]
                    return <Icon color={color} size={19} strokeWidth={2.1} />
                },
            })}>
                <Tabs.Screen name='Intel'>{() => <ThreatSearchScreen settings={settings} guestProfile={profile} covered={login} onLogin={() => setLogin(true)} />}</Tabs.Screen>
                <Tabs.Screen name='Images'>{() => <GuestImages settings={settings} profile={profile} />}</Tabs.Screen>
                <Tabs.Screen name='AI'>{() => <GuestChat settings={settings} profile={profile} />}</Tabs.Screen>
                <Tabs.Screen name='Menu'>{({ navigation }) => (
                    <ExploreScreen settings={settings} guest={guest} onOpenSettings={() => setLogin(true)} onOpen={({ path }) => {
                        if (path === '/ti') navigation.navigate('Intel')
                        else if (path === '/images') navigation.navigate('Images')
                        else if (path === '/ai') navigation.navigate('AI')
                        else if (path) void openBrowserAsync(websitePageUrl(settings.siteBaseUrl, path)).catch(() => Alert.alert('Unable to open this page.'))
                    }} />
                )}</Tabs.Screen>
            </Tabs.Navigator>
        </NavigationContainer>
        <Modal visible={login} animationType='slide' onRequestClose={() => setLogin(false)}>
            <LoginScreen {...props} settings={settings} onClose={() => setLogin(false)} />
        </Modal>
    </>
}
