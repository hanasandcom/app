import { KeyRound, Plus, X } from 'lucide-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AppState, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useFocusEffect } from '@react-navigation/native'
import type { AppSettings } from '../types'
import {
    canManageApiKeys,
    createOrganizationApiKey,
    isActiveOrganization,
    loadOrganizationApiKeys,
    loadToolOrganizations,
    mayRevealCreatedApiKey,
    OrganizationToolError,
    organizationToolScope,
    revokeOrganizationApiKey,
    type OrganizationApiKey,
    type ToolOrganization
} from '../lib/organization-tools'
import { GlassCard, InlineNotice, LabeledInput, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'

export function OrganizationApiKeysScreen({ settings }: { settings: AppSettings }) {
    return <AccountApiKeys key={organizationToolScope(settings)} settings={settings} />
}
function AccountApiKeys({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme()
    const [organizations, setOrganizations] = useState<ToolOrganization[]>([])
    const organizationId = settings.selectedOrganizationId
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(true)
    const [revision, setRevision] = useState(0)
    useEffect(() => {
        const controller = new AbortController()
        let current = true
        setLoading(true)
        setError('')
        void loadToolOrganizations(settings, controller.signal)
            .then((value) => {
                if (current) {
                    setOrganizations(value)
                }
            })
            .catch((cause) => {
                if (current && !controller.signal.aborted) setError(message(cause))
            })
            .finally(() => {
                if (current) setLoading(false)
            })
        return () => {
            current = false
            controller.abort()
        }
    }, [revision])
    const organization = organizations.find((item) => item.id === organizationId)
    const reload = () => setRevision(value => value + 1)
    if (!organization) return <Screen title='API Keys' refreshing={loading} onRefresh={reload}>
        <InlineNotice message={error} />
        {!loading && !error && <Text style={{ color: theme.textMuted }}>Choose an organization above.</Text>}
    </Screen>
    return <OrganizationKeys key={JSON.stringify([organization.id, organization.role, organization.status])}
        settings={settings} organization={organization} reload={reload} revision={revision} loading={loading} accessError={error} />
}
function OrganizationKeys({
    settings,
    organization, reload, revision, loading, accessError
}: {
    reload: () => void; revision: number; loading: boolean; accessError: string
    settings: AppSettings
    organization: ToolOrganization
}) {
    const theme = useAppTheme()
    const [creating, setCreating] = useState(false)
    const [keys, setKeys] = useState<OrganizationApiKey[]>([])
    const [selectedId, setSelectedId] = useState('')
    const [name, setName] = useState('')
    const [secret, setSecret] = useState<string | null>(null)
    const [busy, setBusy] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [uncertainCreation, setUncertainCreation] = useState(false)
    const active = useRef(true)
    const foreground = useRef(AppState.currentState === 'active')
    const focused = useRef(true)
    const request = useRef<AbortController | null>(null)
    const selected = keys.find((item) => item.id === selectedId)
    const allowed = canManageApiKeys(organization) && !settings.impersonationToken
    useFocusEffect(
        useCallback(() => {
            focused.current = true
            return () => {
                focused.current = false
                setSecret(null)
            }
        }, [])
    )
    useEffect(() => {
        const listener = AppState.addEventListener('change', (state) => {
            foreground.current = state === 'active'
            if (!foreground.current) setSecret(null)
        })
        active.current = true

        return () => {
            active.current = false
            request.current?.abort()
            listener.remove()
        }
    }, [])
    useEffect(() => {
        if (!allowed || loading || accessError || busy || secret || !focused.current || !foreground.current) return
        void load()
    }, [loading, accessError, allowed])
    useEffect(() => {
        if (busy || secret || loading || creating || uncertainCreation) return
        const timer = setInterval(() => { if (focused.current && foreground.current) reload() }, 60000)
        return () => clearInterval(timer)
    }, [busy, secret, loading, creating, uncertainCreation, revision])
    async function load() {
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        setBusy('load')
        setError('')
        setSecret(null)
        try {
            const value = await loadOrganizationApiKeys(settings, organization, controller.signal)
            if (!active.current) return
            setKeys(value)
            setUncertainCreation(false)
            setSelectedId((id) => (value.some((item) => item.id === id) ? id : ''))
        } catch (cause) {
            if (active.current && !controller.signal.aborted) setError(message(cause))
        } finally {
            if (active.current) setBusy('')
        }
    }
    async function create() {
        if (
            busy ||
            uncertainCreation ||
            !mayRevealCreatedApiKey(active.current, foreground.current, focused.current)
        )
            return
        const controller = new AbortController()
        request.current = controller
        setBusy('create')
        setError('')
        setNotice('')
        setSecret(null)
        try {
            const result = await createOrganizationApiKey(settings, organization, name, controller.signal)
            if (!active.current) return
            setKeys((items) => [result.apiKey, ...items])
            setSelectedId(result.apiKey.id)
            setName(''); setCreating(false)
            // Keep the one-time secret only in this mounted, foreground screen.
            if (mayRevealCreatedApiKey(active.current, foreground.current, focused.current))
                setSecret(result.secret)
            else
                setNotice(
                    'Key created while this screen was hidden. Revoke it and create a replacement if you could not save the full key.'
                )
        } catch (cause) {
            if (!active.current) return
            setError(message(cause))
            if (!(cause instanceof OrganizationToolError) || cause.status >= 500) setUncertainCreation(true)
        } finally {
            if (active.current) setBusy('')
        }
    }
    async function revoke(item: OrganizationApiKey) {
        if (busy || !mayRevealCreatedApiKey(active.current, foreground.current, focused.current)) return
        const controller = new AbortController()
        request.current = controller
        setBusy(item.id)
        setError('')
        setSecret(null)
        try {
            const value = await revokeOrganizationApiKey(settings, organization, item.id, controller.signal)
            if (active.current) {
                setKeys((items) => items.map((key) => (key.id === value.id ? value : key)))
                setNotice(`${value.name} revoked.`)
            }
        } catch (cause) {
            if (active.current) setError(message(cause))
        } finally {
            if (active.current) setBusy('')
        }
    }
    if (!allowed)
        return (
            <Screen title='API Keys' refreshing={loading} onRefresh={reload}>
                <Text style={{ color: theme.textMuted }}>
                    {settings.impersonationToken
                        ? 'Return to your own account to manage API keys.'
                        : 'Organization owners and administrators manage API keys.'}
                </Text>
            </Screen>
        )
    return (
        <Screen title='API Keys' refreshing={loading || (busy === 'load' && !keys.length)}
            onRefresh={!busy && !secret ? reload : undefined}
            right={isActiveOrganization(organization) && !secret && <Pressable accessibilityLabel={creating ? 'Cancel key creation' : 'Create API key'}
                accessibilityRole='button' disabled={!!busy || loading} onPress={() => setCreating(value => !value)}
                style={{ width: 38, height: 38, borderRadius: 19, borderColor: theme.surfaceBorder, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }}>
                {creating ? <X size={19} color={theme.text} /> : <Plus size={20} color={theme.text} />}
            </Pressable>}>
            <InlineNotice message={accessError || error} />
            <InlineNotice message={notice} tone='info' />
            {uncertainCreation && <Text style={{ color: theme.textMuted }}>Creation unconfirmed. Pull down to check your keys.</Text>}
            {!isActiveOrganization(organization) && <Text style={{ color: theme.textMuted }}>Reactivate this organization to create keys.</Text>}
            {creating && isActiveOrganization(organization) && <GlassCard style={{ gap: 12 }}>
                <LabeledInput label='New key name' value={name} onChangeText={setName} />
                <PillButton
                    label='Create API key'
                    tone='accent'
                    disabled={
                        !!busy ||
                                loading || !!accessError || uncertainCreation ||
                                name.trim().length < 2 ||
                                name.trim().length > 80 ||
                                !!secret
                    }
                    onPress={() =>
                        Alert.alert(
                            'Create organization API key?',
                            `Create “${name.trim()}” for ${organization.name}? It expires in 90 days and the full key is shown once.`,
                            [
                                { text: 'Cancel', style: 'cancel' },
                                { text: 'Create', onPress: () => void create() }
                            ]
                        )
                    }
                />
            </GlassCard>}
            {secret && (
                <GlassCard style={{ gap: 12 }}>
                    <Text style={{ color: theme.text, fontWeight: '700' }}>Save your new key now</Text>
                    <Text style={{ color: theme.textMuted }}>
                        Select the key to copy it. It is not stored by this app and is hidden when you leave
                        or background this screen.
                    </Text>
                    <Text selectable style={{ color: theme.text, fontFamily: 'monospace' }}>
                        {secret}
                    </Text>
                    <PillButton label='Done · I saved the key' onPress={() => setSecret(null)} />
                </GlassCard>
            )}
            {keys.map((item) => (
                <GlassCard key={item.id} style={{ gap: 8 }}>
                    <Pressable accessibilityRole='button' accessibilityState={{ expanded: selectedId === item.id }} onPress={() => setSelectedId(id => id === item.id ? '' : item.id)} style={{ gap: 5 }}>
                        <Text style={{ color: theme.text, fontWeight: '700' }}>{item.name}</Text>
                        <Text style={{ color: theme.textMuted }}>
                            {item.keyPrefix ? `hsk_${item.keyPrefix}_••••••••` : 'Prefix unavailable'} ·{' '}
                            {!item.enabled
                                ? 'Revoked'
                                : item.expiresAt && Date.parse(item.expiresAt) <= Date.now()
                                    ? 'Expired'
                                    : 'Active'}
                        </Text>
                        <Text style={{ color: theme.textMuted }}>
                            Expires {date(item.expiresAt)} · Last used {date(item.lastUsedAt)}
                        </Text>
                    </Pressable>
                    {selected?.id === item.id && <>
                        {item.enabled && (
                            <PillButton
                                label='Revoke'
                                small
                                tone='danger'
                                disabled={!!busy || loading || !!accessError || !!secret}
                                onPress={() =>
                                    Alert.alert(
                                        'Revoke API key?',
                                        `Revoke “${item.name}” for ${organization.name}? Clients using it will stop working.`,
                                        [
                                            { text: 'Cancel', style: 'cancel' },
                                            {
                                                text: 'Revoke',
                                                style: 'destructive',
                                                onPress: () => void revoke(item)
                                            }
                                        ]
                                    )
                                }
                            />
                        )}

                        <Text selectable style={{ color: theme.textMuted }}>
                            ID {item.id} · Created {date(item.createdAt)}
                        </Text>
                        {item.scopes.map((scope, index) => (
                            <Text
                                key={`${scope.method}:${scope.route}:${index}`}
                                style={{ color: theme.textMuted }}
                            >
                                {scope.method} {scope.route} · {scope.enabled ? 'Enabled' : 'Disabled'}
                            </Text>
                        ))}
                    </>}
                </GlassCard>
            ))}
            {!keys.length && !creating && !busy && !loading && !error && !accessError && <View style={{ paddingTop: 90, gap: 10, alignItems: 'center' }}>
                <KeyRound size={30} color={theme.textMuted} />
                <Text style={{ color: theme.textMuted }}>No API keys yet</Text>
            </View>}
        </Screen>
    )
}
function date(value: string) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? new Date(parsed).toLocaleString() : 'Never'
}
function message(error: unknown) {
    return error instanceof Error ? error.message : 'The organization request failed.'
}
