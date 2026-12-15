import { useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from './VoiceTextInput'
import { Alert, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View, useWindowDimensions, type KeyboardTypeOptions } from 'react-native'
import { ArrowLeft, CircleDot, Cog, LifeBuoy, LogOut, Palette, Shield, SlidersHorizontal, Smartphone, UserRound } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { AppSettings } from '../types'
import { getThemePalette, type ThemeMode, radius, spacing } from '../theme/tokens'
import { safeAreaDrawerTopInset } from '../lib/safe-area'

type AccountSection = 'Profile' | 'Security' | 'Sessions' | 'Support'
type SettingsSection = 'general' | 'appearance' | 'configuration' | 'account'

const sectionItems: Array<{ id: SettingsSection; label: string; icon: typeof Cog }> = [
    { id: 'appearance', label: 'Theme', icon: Palette },
    { id: 'general', label: 'General', icon: Cog },
    { id: 'configuration', label: 'Configuration', icon: SlidersHorizontal },
    { id: 'account', label: 'Account', icon: UserRound },
]

const themeOptions: Array<{ id: ThemeMode; label: string; description: string }> = [
    { id: 'obsidian', label: 'Obsidian', description: 'Warm charcoal surfaces with restrained red details.' },
    { id: 'graphite', label: 'Graphite', description: 'Cool charcoal surfaces with restrained red details.' },
    { id: 'light', label: 'Soft light', description: 'A shaded off-white with a gray cast and dark text.' },
]

export function SettingsDrawer({
    open,
    settings,
    onClose,
    onSave,
    onThemeChange,
    onOpenAccount,
    onLogout,
}: {
    open: boolean
    settings: AppSettings
    onClose: () => void
    onSave: (next: AppSettings) => Promise<void> | void
    onThemeChange: (mode: ThemeMode) => Promise<void> | void
    onOpenAccount: (section: AccountSection) => void
    onLogout: () => Promise<void> | void
}) {
    const { width, height } = useWindowDimensions()
    const insets = useSafeAreaInsets()
    const [section, setSection] = useState<SettingsSection>('appearance')
    const [draft, setDraft] = useState(settings)
    const settingsRef = useRef(settings)
    const pendingDraft = useRef(settings)
    const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    const saveQueue = useRef<Promise<void>>(Promise.resolve())
    const contentScrollOffset = useRef(0)
    settingsRef.current = settings
    const compactDrawer = width < 760
    const drawerWidth = compactDrawer ? Math.max(width - 24, 280) : Math.min(width * 0.88, 1040)
    const drawerTopInset = safeAreaDrawerTopInset(insets.top, Platform.OS)
    const drawerVerticalPadding = compactDrawer ? drawerTopInset + insets.bottom + spacing.sm * 2 : spacing.lg * 2
    const drawerMaxHeight = Math.max(0, height - drawerVerticalPadding)
    const themeOptionsFit = drawerMaxHeight >= 660
    const theme = useMemo(() => getThemePalette(draft.themeMode), [draft.themeMode])
    const dismissPan = useMemo(() => PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponderCapture: (_, gesture) => contentScrollOffset.current <= 0 && gesture.dy > 0
            && (gesture.dy >= 120 || (gesture.dy >= 48 && gesture.vy >= 1.15)),
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gesture) => {
            if (gesture.dy >= 120 || (gesture.dy >= 48 && gesture.vy >= 1.15)) onClose()
        },
    }), [onClose])

    useEffect(() => {
        if (open) {
            const current = saveTimer.current ? pendingDraft.current : settingsRef.current
            if (saveTimer.current) persistDraft(current)
            else pendingDraft.current = current
            setDraft(current)
            setSection('appearance')
        }
    }, [open])

    useEffect(() => {
        if (open) setDraft(current => {
            const next = { ...current, themeMode: settings.themeMode }
            pendingDraft.current = next
            return next
        })
    }, [open, settings.themeMode])

    function persistDraft(next: AppSettings) {
        pendingDraft.current = next
        if (saveTimer.current) clearTimeout(saveTimer.current)
        saveTimer.current = setTimeout(() => {
            saveTimer.current = null
            const latest = pendingDraft.current
            saveQueue.current = saveQueue.current
                .catch(() => {})
                .then(() => onSave(latest))
                .catch(cause => Alert.alert('Settings could not be saved', cause instanceof Error ? cause.message : 'Try again.'))
        }, 260)
    }

    function update<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
        setDraft(current => {
            const next = { ...current, [key]: value }
            persistDraft(next)
            return next
        })
    }

    return (
        <Modal visible={open} animationType='fade' transparent onRequestClose={onClose}>
            <View style={[styles.overlay, compactDrawer && {
                paddingTop: drawerTopInset,
                paddingBottom: insets.bottom + spacing.sm,
                alignItems: 'center',
                justifyContent: 'center',
            }]}>
                <Pressable style={styles.backdrop} onPress={onClose} />
                <View {...dismissPan.panHandlers} style={[styles.drawer, compactDrawer && styles.drawerCompact, { width: drawerWidth, maxHeight: compactDrawer ? drawerMaxHeight : undefined, backgroundColor: theme.backgroundAlt, borderColor: theme.surfaceBorder }, compactDrawer && { marginVertical: 0, alignSelf: 'center' }]}>
                    <View style={[
                        styles.sidebar,
                        compactDrawer && styles.sidebarCompact,
                        { backgroundColor: draft.themeMode === 'light' ? 'rgba(36,38,42,0.035)' : 'rgba(255,255,255,0.035)', borderRightColor: theme.surfaceBorderSoft, borderBottomColor: theme.surfaceBorderSoft },
                    ]}>
                        <Pressable onPress={onClose} style={({ pressed }) => [styles.backRow, pressed && styles.pressed]}>
                            <ArrowLeft color={theme.textSoft} size={18} strokeWidth={2} />
                            <Text style={[styles.backLabel, { color: theme.textSoft }]}>Back to app</Text>
                        </Pressable>
                        <View style={[{ gap: 8 }, compactDrawer && styles.navCompact]}>
                            {sectionItems.map(item => {
                                const Icon = item.icon
                                const active = section === item.id
                                return (
                                    <Pressable
                                        key={item.id}
                                        onPress={() => setSection(item.id)}
                                        style={({ pressed }) => [
                                            styles.navItem,
                                            compactDrawer && styles.navItemCompact,
                                            {
                                                backgroundColor: active ? theme.accentSoft : 'transparent',
                                                borderColor: active ? theme.surfaceBorder : 'transparent',
                                            },
                                            pressed && styles.pressed,
                                        ]}
                                    >
                                        <Icon color={active ? theme.text : theme.textSoft} size={compactDrawer ? 15 : 18} strokeWidth={2} />
                                        <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.navLabel, compactDrawer && styles.navLabelCompact, { color: active ? theme.text : theme.textMuted }]}>{item.label}</Text>
                                    </Pressable>
                                )
                            })}
                        </View>
                    </View>
                    <ScrollView
                        scrollEnabled={section !== 'appearance' || !themeOptionsFit}
                        onScroll={event => { contentScrollOffset.current = event.nativeEvent.contentOffset.y }}
                        scrollEventThrottle={16}
                        contentContainerStyle={[styles.content, compactDrawer && styles.contentCompact]}
                    >
                        {section === 'general' && (
                            <View style={styles.sectionColumn}>
                                <Text style={[styles.sectionTitle, { color: theme.text }]}>General</Text>
                                <Text style={[styles.sectionBody, { color: theme.textMuted }]}>Choose how Hanasand behaves by default.</Text>
                                <Text style={[styles.groupLabel, { color: theme.text }]}>Workspace mode</Text>
                                <View style={styles.modeGrid}>
                                    <ModeCard
                                        active={draft.workspaceMode === 'coding'}
                                        title='For coding'
                                        body='More technical responses and tighter control.'
                                        onPress={() => update('workspaceMode', 'coding')}
                                        theme={theme}
                                    />
                                    <ModeCard
                                        active={draft.workspaceMode === 'daily'}
                                        title='For daily work'
                                        body='Same power, fewer technical details by default.'
                                        onPress={() => update('workspaceMode', 'daily')}
                                        theme={theme}
                                    />
                                </View>
                                <View style={[styles.preferenceCard, { backgroundColor: theme.surface, borderColor: theme.surfaceBorderSoft }]}>
                                    <PreferenceRow
                                        theme={theme}
                                        title='Use desktop agent first'
                                        body='Prefer the local desktop agent when it is reachable.'
                                        value={draft.desktopAgentBaseUrl.startsWith('http')}
                                        onChange={(value) => {
                                            update('desktopAgentBaseUrl', value ? settings.desktopAgentBaseUrl || 'https://localhost:45731' : '')
                                        }}
                                    />
                                </View>
                            </View>
                        )}

                        {section === 'appearance' && (
                            <View style={styles.sectionColumn}>
                                <Text style={[styles.sectionTitle, { color: theme.text }]}>Theme</Text>
                                <Text style={[styles.sectionBody, { color: theme.textMuted }]}>Choose one of two dark themes or a soft off-white light theme.</Text>
                                <View style={styles.themeStack}>
                                    {themeOptions.map(option => (
                                        <Pressable
                                            key={option.id}
                                            onPress={() => {
                                                setDraft(current => {
                                                    const next = { ...current, themeMode: option.id }
                                                    pendingDraft.current = next
                                                    return next
                                                })
                                                void Promise.resolve(onThemeChange(option.id)).catch(cause => Alert.alert('Theme could not be saved', cause instanceof Error ? cause.message : 'Try again.'))
                                            }}
                                            style={({ pressed }) => [
                                                styles.themeCard,
                                                {
                                                    backgroundColor: option.id === draft.themeMode ? theme.surface : theme.accentSoft,
                                                    borderColor: option.id === draft.themeMode ? theme.surfaceBorder : theme.surfaceBorderSoft,
                                                },
                                                pressed && styles.pressed,
                                            ]}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.themeTitle, { color: theme.text }]}>{option.label}</Text>
                                                <Text style={[styles.themeBody, { color: theme.textMuted }]}>{option.description}</Text>
                                            </View>
                                            <CircleDot color={option.id === draft.themeMode ? theme.accent : theme.textSoft} size={20} strokeWidth={2} />
                                        </Pressable>
                                    ))}
                                </View>
                            </View>
                        )}

                        {section === 'configuration' && (
                            <View style={styles.sectionColumn}>
                                <Text style={[styles.sectionTitle, { color: theme.text }]}>Configuration</Text>
                                <Text style={[styles.sectionBody, { color: theme.textMuted }]}>Core endpoints for the Hanasand stack. Authentication is handled by your login session.</Text>
                                <SettingsInput theme={theme} label='Site base URL' value={draft.siteBaseUrl} onChangeText={(value) => update('siteBaseUrl', value)} urlInput />
                                <SettingsInput theme={theme} label='API base URL' value={draft.apiBaseUrl} onChangeText={(value) => update('apiBaseUrl', value)} urlInput />
                                <SettingsInput theme={theme} label='CDN API URL' value={draft.cdnBaseUrl} onChangeText={(value) => update('cdnBaseUrl', value)} urlInput />
                                <SettingsInput theme={theme} label='Desktop agent URL' value={draft.desktopAgentBaseUrl} onChangeText={(value) => update('desktopAgentBaseUrl', value)} urlInput />
                                <Text style={[styles.groupLabel, { color: theme.text }]}>Remote shortcuts</Text>
                                <Text style={[styles.sectionBody, { color: theme.textMuted }]}>Optional links and server paths used by remote tools.</Text>
                                <SettingsInput theme={theme} label='VPN URL scheme' value={draft.vpnUrlScheme} onChangeText={(value) => update('vpnUrlScheme', value)} autoCapitalize='none' />
                                <SettingsInput theme={theme} label='Remote desktop host' value={draft.remoteDesktopHost} onChangeText={(value) => update('remoteDesktopHost', value)} autoCapitalize='none' />
                                <SettingsInput theme={theme} label='Remote desktop user' value={draft.remoteDesktopUser} onChangeText={(value) => update('remoteDesktopUser', value)} autoCapitalize='none' />
                                <SettingsInput theme={theme} label='VNC host' value={draft.vncHost} onChangeText={(value) => update('vncHost', value)} autoCapitalize='none' />
                                <SettingsInput theme={theme} label='Server base URL' value={draft.serverBaseUrl} onChangeText={(value) => update('serverBaseUrl', value)} urlInput />
                                <SettingsInput theme={theme} label='Start path' value={draft.serverStartPath} onChangeText={(value) => update('serverStartPath', value)} autoCapitalize='none' />
                                <SettingsInput theme={theme} label='Stop path' value={draft.serverStopPath} onChangeText={(value) => update('serverStopPath', value)} autoCapitalize='none' />
                                <SettingsInput theme={theme} label='Logs path' value={draft.serverLogsPath} onChangeText={(value) => update('serverLogsPath', value)} autoCapitalize='none' />
                            </View>
                        )}

                        {section === 'account' && (
                            <View style={styles.sectionColumn}>
                                <Text style={[styles.sectionTitle, { color: theme.text }]}>Account</Text>
                                <Text style={[styles.sectionBody, { color: theme.textMuted }]}>Manage your profile, sign-in security, active sessions, and support.</Text>
                                <View style={[styles.accountActions, { borderColor: theme.surfaceBorderSoft, backgroundColor: theme.surface }]}>
                                    {([
                                        ['Profile', UserRound],
                                        ['Security', Shield],
                                        ['Sessions', Smartphone],
                                        ['Support', LifeBuoy],
                                    ] as const).map(([label, Icon]) => (
                                        <Pressable key={label} accessibilityRole='button' onPress={() => { onOpenAccount(label) }} style={({ pressed }) => [styles.accountAction, { borderBottomColor: theme.surfaceBorderSoft }, pressed && styles.pressed]}>
                                            <Icon color={theme.textSoft} size={19} strokeWidth={2} />
                                            <Text style={[styles.accountActionLabel, { color: theme.text }]}>{label}</Text>
                                            <ArrowLeft color={theme.textMuted} size={16} style={{ transform: [{ rotate: '180deg' }] }} />
                                        </Pressable>
                                    ))}
                                    <Pressable accessibilityRole='button' onPress={() => Alert.alert('Log out?', 'End your session on this device.', [
                                        { text: 'Cancel', style: 'cancel' },
                                        { text: 'Log out', style: 'destructive', onPress: () => { onClose(); void Promise.resolve(onLogout()) } },
                                    ])} style={({ pressed }) => [styles.accountAction, { borderBottomWidth: 0 }, pressed && styles.pressed]}>
                                        <LogOut color={theme.accent} size={19} strokeWidth={2} />
                                        <Text style={[styles.accountActionLabel, { color: theme.accent }]}>Log out</Text>
                                    </Pressable>
                                </View>
                            </View>
                        )}

                    </ScrollView>
                </View>
            </View>
        </Modal>
    )
}

function ModeCard({
    active,
    title,
    body,
    onPress,
    theme,
}: {
    active: boolean
    title: string
    body: string
    onPress: () => void
    theme: ReturnType<typeof getThemePalette>
}) {
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                styles.modeCard,
                {
                    backgroundColor: active ? theme.surface : theme.accentSoft,
                    borderColor: active ? theme.surfaceBorder : theme.surfaceBorderSoft,
                },
                pressed && styles.pressed,
            ]}
        >
            <View style={[styles.modePreview, { backgroundColor: 'rgba(0,0,0,0.24)' }]} />
            <Text style={[styles.modeTitle, { color: theme.text }]}>{title}</Text>
            <Text style={[styles.modeBody, { color: theme.textMuted }]}>{body}</Text>
            <CircleDot color={active ? theme.accent : theme.textSoft} size={22} strokeWidth={2} />
        </Pressable>
    )
}

function PreferenceRow({
    title,
    body,
    value,
    onChange,
    theme,
    disabled = false,
}: {
    title: string
    body: string
    value: boolean
    onChange: (value: boolean) => void
    theme: ReturnType<typeof getThemePalette>
    disabled?: boolean
}) {
    return (
        <View style={[styles.preferenceRow, { borderTopColor: theme.surfaceBorderSoft }]}>
            <View style={{ flex: 1, paddingRight: spacing.md }}>
                <Text style={[styles.preferenceTitle, { color: theme.text }]}>{title}</Text>
                <Text style={[styles.preferenceBody, { color: theme.textMuted }]}>{body}</Text>
            </View>
            <Switch value={value} onValueChange={onChange} disabled={disabled} thumbColor={value ? theme.accent : theme.textSoft} trackColor={{ false: theme.accentSoft, true: theme.surfaceBorder }} />
        </View>
    )
}

function SettingsInput({
    label,
    value,
    onChangeText,
    theme,
    secureTextEntry = false,
    autoCapitalize = 'sentences',
    urlInput = false,
}: {
    label: string
    value: string
    onChangeText: (value: string) => void
    theme: ReturnType<typeof getThemePalette>
    secureTextEntry?: boolean
    autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters'
    urlInput?: boolean
}) {
    const keyboardType: KeyboardTypeOptions = urlInput ? 'url' : 'default'
    return (
        <View style={{ gap: 8 }}>
            <Text style={[styles.inputLabel, { color: theme.textMuted }]}>{label}</Text>
            <VoiceTextInput
                value={value}
                onChangeText={onChangeText}
                placeholderTextColor={theme.textSoft}
                autoCapitalize={urlInput ? 'none' : autoCapitalize}
                autoCorrect={false}
                keyboardType={keyboardType}
                secureTextEntry={secureTextEntry}
                textContentType={secureTextEntry ? 'password' : 'none'}
                style={[
                    styles.input,
                    {
                        color: theme.text,
                        borderColor: theme.surfaceBorderSoft,
                        backgroundColor: theme.surface,
                    },
                ]}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.42)',
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'stretch',
    },
    backdrop: {
        ...StyleSheet.absoluteFillObject,
    },
    drawer: {
        marginVertical: 24,
        borderRadius: 28,
        borderWidth: 1,
        overflow: 'hidden',
        flexDirection: 'row',
    },
    drawerCompact: {
        flexDirection: 'column',
        width: '100%',
        flexShrink: 1,
    },
    sidebar: {
        width: 250,
        paddingHorizontal: spacing.md,
        paddingTop: 26,
        paddingBottom: 24,
        borderRightWidth: 1,
        gap: spacing.lg,
    },
    sidebarCompact: {
        width: '100%',
        paddingTop: spacing.md,
        paddingBottom: spacing.md,
        borderRightWidth: 0,
        borderBottomWidth: 1,
        gap: spacing.md,
    },
    backRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 8,
        paddingHorizontal: 10,
    },
    backLabel: {
        fontSize: 15,
        fontWeight: '500',
    },
    navItem: {
        minHeight: 44,
        borderRadius: 14,
        borderWidth: 1,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    navCompact: {
        flexDirection: 'row',
        flexWrap: 'nowrap',
        gap: 3,
    },
    navItemCompact: {
        flex: 1,
        minWidth: 0,
        minHeight: 44,
        paddingHorizontal: 2,
        paddingVertical: 4,
        flexDirection: 'column',
        justifyContent: 'center',
        gap: 2,
        borderRadius: 11,
    },
    navLabel: {
        fontSize: 16,
        fontWeight: '600',
    },
    navLabelCompact: {
        flexShrink: 1,
        fontSize: 9,
        fontWeight: '600',
        textAlign: 'center',
    },
    content: {
        width: 0,
        flexGrow: 1,
        paddingHorizontal: 28,
        paddingVertical: 28,
        gap: spacing.lg,
    },
    contentCompact: {
        width: '100%',
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.md,
    },
    sectionColumn: {
        gap: spacing.lg,
    },
    accountActions: {
        borderWidth: 1,
        borderRadius: radius.md,
        overflow: 'hidden',
    },
    accountAction: {
        minHeight: 54,
        paddingHorizontal: spacing.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        borderBottomWidth: 1,
    },
    accountActionLabel: {
        flex: 1,
        fontSize: 15,
        fontWeight: '600',
    },
    sectionTitle: {
        fontSize: 22,
        fontWeight: '700',
    },
    sectionBody: {
        fontSize: 14,
        lineHeight: 22,
    },
    groupLabel: {
        fontSize: 15,
        fontWeight: '700',
    },
    modeGrid: {
        flexDirection: 'row',
        gap: spacing.md,
        flexWrap: 'wrap',
    },
    modeCard: {
        width: 270,
        borderRadius: radius.lg,
        borderWidth: 1,
        padding: spacing.lg,
        gap: spacing.md,
    },
    modePreview: {
        height: 120,
        borderRadius: 18,
    },
    modeTitle: {
        fontSize: 18,
        fontWeight: '700',
    },
    modeBody: {
        fontSize: 14,
        lineHeight: 21,
    },
    preferenceCard: {
        borderRadius: radius.lg,
        borderWidth: 1,
        overflow: 'hidden',
    },
    preferenceRow: {
        minHeight: 96,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        borderTopWidth: 1,
    },
    preferenceTitle: {
        fontSize: 17,
        fontWeight: '700',
        marginBottom: 6,
    },
    preferenceBody: {
        fontSize: 14,
        lineHeight: 22,
    },
    themeStack: {
        gap: spacing.md,
    },
    themeCard: {
        minHeight: 86,
        borderRadius: radius.md,
        borderWidth: 1,
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.md,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
    },
    themeTitle: {
        fontSize: 17,
        fontWeight: '700',
        marginBottom: 4,
    },
    themeBody: {
        fontSize: 14,
        lineHeight: 20,
    },
    inputLabel: {
        fontSize: 13,
        fontWeight: '600',
    },
    input: {
        minHeight: 48,
        borderRadius: radius.md,
        borderWidth: 1,
        paddingHorizontal: 14,
        fontSize: 15,
    },
    pressed: {
        opacity: 0.86,
        transform: [{ scale: 0.99 }],
    },
})
