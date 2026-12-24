import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Text } from './LocalizedText'
import { ArrowLeft, CircleDot, Cog, KeyRound, LifeBuoy, LogOut, Palette, Shield, Smartphone, UserRound } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { AppSettings } from '../types'
import { getThemePalette, type ThemeMode, radius, spacing } from '../theme/tokens'
import { safeAreaDrawerTopInset } from '../lib/safe-area'

type AccountSection = 'Profile' | 'Security' | 'Sessions' | 'SSH keys' | 'Support'
type SettingsSection = 'general' | 'appearance' | 'account'

const sectionItems: Array<{ id: SettingsSection; label: string; icon: typeof Cog }> = [
    { id: 'appearance', label: 'Theme', icon: Palette },
    { id: 'general', label: 'General', icon: Cog },
    { id: 'account', label: 'Account', icon: UserRound },
]

const themeOptions: Array<{ id: ThemeMode; label: string; description: string }> = [
    { id: 'obsidian', label: 'Obsidian', description: 'Warm charcoal surfaces with restrained red details.' },
    { id: 'graphite', label: 'Graphite', description: 'Cool charcoal surfaces with restrained red details.' },
    { id: 'light', label: 'Soft light', description: 'A shaded off-white with a gray cast and dark text.' },
]

export function SettingsDrawer({
    open,
    initialSection = 'appearance',
    settings,
    onClose,
    onSave,
    onThemeChange,
    onOpenAccount,
    onLogout,
}: {
    open: boolean
    initialSection?: SettingsSection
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
    const contentScrollRef = useRef<ScrollView | null>(null)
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
        onMoveShouldSetPanResponderCapture: (_, gesture) => contentScrollOffset.current <= 1 && gesture.dy > 0
            && gesture.dy > Math.abs(gesture.dx) * 1.15
            && (gesture.dy >= 64 || (gesture.dy >= 40 && gesture.vy >= 0.65)),
        onPanResponderTerminationRequest: () => false,
        onPanResponderRelease: (_, gesture) => {
            if (gesture.dy >= 64 || (gesture.dy >= 40 && gesture.vy >= 0.65)) onClose()
        },
    }), [onClose])

    useEffect(() => {
        if (open) {
            contentScrollOffset.current = 0
            const current = saveTimer.current ? pendingDraft.current : settingsRef.current
            if (saveTimer.current) persistDraft(current)
            else pendingDraft.current = current
            setDraft(current)
            setSection(initialSection)
        }
    }, [open, initialSection])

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
                                        onPress={() => {
                                            contentScrollOffset.current = 0
                                            contentScrollRef.current?.scrollTo({ y: 0, animated: false })
                                            setSection(item.id)
                                        }}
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
                        ref={contentScrollRef}
                        scrollEnabled={section !== 'appearance' || !themeOptionsFit}
                        onScroll={event => { contentScrollOffset.current = event.nativeEvent.contentOffset.y }}
                        scrollEventThrottle={16}
                        contentContainerStyle={[styles.content, compactDrawer && styles.contentCompact]}
                    >
                        {section === 'general' && (
                            <View style={styles.sectionColumn}>
                                <View style={styles.languageGroup}>
                                    <View style={{ gap: 4 }}>
                                        <Text style={[styles.groupLabel, { color: theme.text }]}>Language</Text>
                                        <Text style={[styles.preferenceBody, { color: theme.textMuted }]}>Choose the language used throughout the app.</Text>
                                    </View>
                                    <View style={styles.languageOptions}>
                                        {([
                                            { id: 'nb', label: 'Norsk' },
                                            { id: 'en', label: 'English' },
                                            { id: 'es', label: 'Español' },
                                        ] as const).map(option => {
                                            const active = draft.language === option.id
                                            return (
                                                <Pressable
                                                    key={option.id}
                                                    accessibilityRole='button'
                                                    accessibilityState={{ selected: active }}
                                                    onPress={() => update('language', option.id)}
                                                    style={({ pressed }) => [
                                                        styles.languageOption,
                                                        { backgroundColor: active ? theme.accentSoft : theme.surface, borderColor: active ? theme.surfaceBorder : theme.surfaceBorderSoft },
                                                        pressed && styles.pressed,
                                                    ]}
                                                >
                                                    <Text style={[styles.languageOptionLabel, { color: theme.text }]}>{option.label}</Text>
                                                </Pressable>
                                            )
                                        })}
                                    </View>
                                </View>
                                <Text style={[styles.groupLabel, { color: theme.text }]}>Workspace mode</Text>
                                <View style={styles.modeGrid}>
                                    <ModeCard
                                        active={draft.workspaceMode === 'coding'}
                                        title='For coding'
                                        body='More technical responses and tighter control.'
                                        exampleLabel='Technical answer'
                                        example='const name = item?.name ?? "—"'
                                        onPress={() => update('workspaceMode', 'coding')}
                                        theme={theme}
                                    />
                                    <ModeCard
                                        active={draft.workspaceMode === 'daily'}
                                        title='For daily work'
                                        body='Same power, fewer technical details by default.'
                                        exampleLabel='Quick summary'
                                        example='Revenue rose 12% this quarter.'
                                        onPress={() => update('workspaceMode', 'daily')}
                                        theme={theme}
                                    />
                                </View>
                            </View>
                        )}

                        {section === 'appearance' && (
                            <View style={styles.sectionColumn}>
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

                        {section === 'account' && (
                            <View style={styles.sectionColumn}>
                                <View style={[styles.accountActions, { borderColor: theme.surfaceBorderSoft, backgroundColor: theme.surface }]}>
                                    {([
                                        ['Profile', UserRound],
                                        ['Security', Shield],
                                        ['Sessions', Smartphone],
                                        ['SSH keys', KeyRound],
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
    exampleLabel,
    example,
    onPress,
    theme,
}: {
    active: boolean
    title: string
    body: string
    exampleLabel: string
    example: string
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
            <View style={[styles.modePreview, { backgroundColor: theme.backgroundAlt, borderColor: theme.surfaceBorderSoft }]}>
                <Text style={[styles.modePreviewLabel, { color: theme.textMuted }]}>{exampleLabel}</Text>
                <Text numberOfLines={2} style={[styles.modePreviewText, { color: theme.text }]}>{example}</Text>
            </View>
            <Text style={[styles.modeTitle, { color: theme.text }]}>{title}</Text>
            <Text style={[styles.modeBody, { color: theme.textMuted }]}>{body}</Text>
            <CircleDot color={active ? theme.accent : theme.textSoft} size={22} strokeWidth={2} />
        </Pressable>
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
    languageGroup: {
        gap: spacing.sm,
    },
    languageOptions: {
        flexDirection: 'row',
        gap: spacing.sm,
    },
    languageOption: {
        flex: 1,
        minHeight: 42,
        borderWidth: 1,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: spacing.sm,
    },
    languageOptionLabel: {
        fontSize: 14,
        fontWeight: '600',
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
        width: '100%',
        flexBasis: '100%',
        borderRadius: radius.lg,
        borderWidth: 1,
        padding: spacing.lg,
        gap: spacing.md,
    },
    modePreview: {
        height: 120,
        borderRadius: 18,
        borderWidth: 1,
        padding: spacing.md,
        justifyContent: 'center',
        gap: spacing.sm,
    },
    modePreviewLabel: {
        fontSize: 12,
        fontWeight: '600',
        letterSpacing: 0.3,
    },
    modePreviewText: {
        fontSize: 15,
        lineHeight: 21,
        fontWeight: '500',
    },
    modeTitle: {
        fontSize: 18,
        fontWeight: '700',
    },
    modeBody: {
        fontSize: 14,
        lineHeight: 21,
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
