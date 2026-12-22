import { type ComponentProps, useMemo, useState } from 'react'
import { Modal, Platform, Pressable, StyleSheet } from 'react-native'
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native'
import { BlurView } from 'expo-blur'
import { Bot, Brain, Images, UserRound } from 'lucide-react-native'
import { appText } from '../lib/localization'
import { useAppTheme } from '../theme/context'
import { LoginScreen } from './LoginScreen'
import { ThreatSearchScreen } from './ThreatSearchScreen'
import { GuestImages, GuestChat } from './GuestTools'

const icons = { Intel: Brain, Images, AI: Bot }
const Tabs = createBottomTabNavigator<{ Intel: undefined; Images: undefined; AI: undefined }>()

export function GuestTabs(props: ComponentProps<typeof LoginScreen>) {
    const theme = useAppTheme()
    const [login, setLogin] = useState(false)
    const settings = useMemo(() => ({
        ...props.settings, userId: '', authToken: '', impersonationToken: '', impersonatingUserId: '', selectedOrganizationId: '',
    }), [props.settings])
    const button = { width: 38, height: 38, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.surface } as const
    const profile = useMemo(() => <Pressable accessibilityRole='button' accessibilityLabel='Log in' hitSlop={6} style={button} onPress={() => setLogin(true)}>
        <UserRound size={20} color={theme.text} />
    </Pressable>, [theme])
    return <>
        <NavigationContainer theme={theme.isLight ? DefaultTheme : DarkTheme}>
            <Tabs.Navigator initialRouteName='Intel' screenOptions={({ route }) => ({
                headerShown: false, tabBarHideOnKeyboard: true,
                sceneStyle: { backgroundColor: theme.background },
                tabBarLabel: appText(route.name, settings.language),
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
                <Tabs.Screen name='Intel'>{() => <ThreatSearchScreen settings={settings} guestProfile={profile} />}</Tabs.Screen>
                <Tabs.Screen name='Images'>{() => <GuestImages settings={settings} profile={profile} />}</Tabs.Screen>
                <Tabs.Screen name='AI'>{() => <GuestChat settings={settings} profile={profile} />}</Tabs.Screen>
            </Tabs.Navigator>
        </NavigationContainer>
        <Modal visible={login} animationType='slide' onRequestClose={() => setLogin(false)}>
            <LoginScreen {...props} settings={settings} onClose={() => setLogin(false)} />
        </Modal>
    </>
}
