import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable'
import { Circle, CircleCheck, ListChecks, Trash2, X } from 'lucide-react-native'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { IconAction, ListActions, CompactTabs } from '../components/CompactControls'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AppState, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useFocusEffect } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { loadToolOrganizations, type ToolOrganization } from '../lib/organization-tools'
import {
    canWriteRates, deleteRateKeys, loadRateConfiguration, loadRateKeys, loadRateOwners, rateAccountScope,
    saveRateKey, saveRatePolicy, validRateConfirmation, mayRevealRateSecret, RateOperations, type RateOperation, type RateConfiguration, type RateKey,
    type RateKeyDraft, type RateOwner, type RatePolicy
} from '../lib/rate-limits'
import { ApiKeyEditor } from './rate-limits/ApiKeyEditor'
import { PolicyEditor } from './rate-limits/PolicyEditor'
import { RateText } from './rate-limits/RateLimitFields'

export function RateLimitsScreen({ settings }: { settings: AppSettings }) {
    return <AccountRates key={rateAccountScope(settings)} settings={settings} />
}
function AccountRates({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme()
    const [configuration, setConfiguration] = useState<RateConfiguration | null>(null)
    const [keys, setKeys] = useState<RateKey[]>([])
    const [owners, setOwners] = useState<RateOwner[]>([])
    const [organizations, setOrganizations] = useState<ToolOrganization[]>([])
    const [tab, setTab] = useState<'keys' | 'policy'>('keys')
    const [selection, setSelection] = useState<string[] | null>(null)
    const [selected, setSelected] = useState<string | null>(null)
    const [search, setSearch] = useState('')
    const [secret, setSecret] = useState<string | null>(null)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [locked, setLocked] = useState(true)
    const [policyVersion, setPolicyVersion] = useState(0)
    const [keyVersion, setKeyVersion] = useState(0)
    const epoch = useRef(0), active = useRef(true), focused = useRef(true)
    const foreground = useRef(AppState.currentState === 'active'), running = useRef(false)
    const operations = useRef(new RateOperations())
    const workspace = useRef(settings.selectedOrganizationId)
    const writable = canWriteRates(settings, organizations) && !locked
    const allowed = useRef(writable)
    allowed.current = writable
    const visible = () => active.current && focused.current && foreground.current
    const message = (cause: unknown) => cause instanceof Error ? cause.message : 'The operation failed. Refresh before trying again.'
    function hide() {
        setSelection(null)
        epoch.current++
        operations.current.invalidate()
        running.current = false
        allowed.current = false
        setBusy(false); setLocked(true); setSecret(null)
        if (operations.current.requiresRefresh)
            setError('A write was interrupted. Its outcome is unknown. Refresh explicitly before another write; your draft is retained.')
    }
    useFocusEffect(useCallback(() => {
        active.current = true
        focused.current = true
        if (foreground.current) void load(false)
        return () => { focused.current = false; hide() }
    }, []))
    useEffect(() => {
        if (workspace.current === settings.selectedOrganizationId) return
        workspace.current = settings.selectedOrganizationId
        hide()
        if (visible()) void load(false)
    }, [settings.selectedOrganizationId])
    useEffect(() => {
        active.current = true
        const listener = AppState.addEventListener('change', (state) => {
            const returning = !foreground.current && state === 'active'
            foreground.current = state === 'active'
            if (!foreground.current) hide()
            else if (returning && focused.current) void load(false)
        })
        return () => { active.current = false; epoch.current++; operations.current.invalidate(); listener.remove() }
    }, [])
    async function load(explicit: boolean) {
        if (running.current || !visible()) return
        setSelection(null)
        running.current = true; allowed.current = false
        setBusy(true); setSecret(null); setOwners([]); setNotice(''); setLocked(true); epoch.current++
        if (!operations.current.requiresRefresh) setError('')
        const operation = operations.current.start('read')
        const signal = operation.controller.signal
        const applies = () => operations.current.canApply(operation, visible())
        try {
            const [config, keyList, memberships] = await Promise.all([
                loadRateConfiguration(settings, signal), loadRateKeys(settings, signal), loadToolOrganizations(settings, signal)
            ])
            if (!operations.current.reconcileRead(operation, visible(), explicit)) return
            setConfiguration(config); setKeys(keyList); setOrganizations(memberships)
            setLocked(operations.current.requiresRefresh)
            if (!operations.current.requiresRefresh) setError('')
            // Owner lookup is required only for writers and never persisted.
            if (canWriteRates(settings, memberships)) {
                try { const value = await loadRateOwners(settings, signal); if (applies()) setOwners(value) }
                catch (cause) { if (applies()) setNotice(`Owner lookup unavailable: ${message(cause)} Existing owners are preserved.`) }
            }
        } catch (cause) {
            if (applies()) setError(`${message(cause)}${operations.current.requiresRefresh ? ' The previous write outcome remains unknown; an explicit refresh is still required.' : ''}`)
        }
        finally {
            if (operations.current.finish(operation)) { running.current = false; if (visible()) setBusy(false) }
        }
    }
    function confirm(title: string, detail: string, action: (operation: RateOperation) => Promise<void>) {
        const confirmation = ++epoch.current
        if (!validRateConfirmation(confirmation, epoch.current, allowed.current, running.current, visible())) return
        Alert.alert(title, detail, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Confirm', style: 'destructive', onPress: () => {
                if (validRateConfirmation(confirmation, epoch.current, allowed.current, running.current, visible())) void mutate(action)
            } }
        ])
    }
    async function mutate(action: (operation: RateOperation) => Promise<void>) {
        if (running.current || !allowed.current || !visible() || operations.current.requiresRefresh) return
        epoch.current++; running.current = true; setBusy(true); setSecret(null); setError(''); setNotice('')
        const operation = operations.current.start('write')
        try { await action(operation) }
        catch (cause) {
            operations.current.fail(operation)
            if (operations.current.canApply(operation, visible())) {
                setLocked(true); allowed.current = false
                setError(`${message(cause)} The outcome may be uncertain. Refresh before another write; your draft is retained.`)
            }
        } finally {
            if (operations.current.finish(operation)) { running.current = false; if (visible()) setBusy(false) }
        }
    }
    function savePolicy(policy: RatePolicy) {
        confirm('Save global policy?', 'This replaces the complete policy for all new requests. Another administrator may have changed it. No automatic retry will run.', async (operation) => {
            const value = await saveRatePolicy(settings, organizations, policy, operation.controller.signal)
            if (!operations.current.canApply(operation, visible())) return
            setConfiguration((current) => current ? { ...current, settings: value } : current)
            setPolicyVersion((value) => value + 1); setNotice('Global policy saved.')
        })
    }
    function saveKey(draft: RateKeyDraft, id?: string) {
        confirm(id ? 'Save API key?' : 'Create API key?', id ? 'Replace this key’s details and scopes? Disabling it stops access.' : 'Create this key now? Its full secret will be shown once. Do not repeat creation after an uncertain response.', async (operation) => {
            const secretEpoch = epoch.current
            const result = await saveRateKey(settings, organizations, draft, operation.controller.signal, id)
            if (!operations.current.canApply(operation, visible())) return
            setKeys((items) => id ? items.map((item) => item.id === id ? result.apiKey : item) : [result.apiKey, ...items])
            if (epoch.current === secretEpoch) { setSelected(result.apiKey.id); setKeyVersion((value) => value + 1) }
            const reveal = mayRevealRateSecret(secretEpoch, epoch.current, foreground.current, focused.current, active.current)
            if (result.secret && reveal) setSecret(result.secret)
            setNotice(result.secret && !reveal ? 'Key created while hidden. Delete it and create a replacement if you could not save its secret.' : id ? 'Key saved.' : 'Key created. Save its one-time secret now.')
        })
    }
    function removeKeys(targets: RateKey[]) {
        if (!targets.length) return
        const count = targets.length
        const enabled = targets.filter(key => key.enabled).length
        const names = targets.slice(0, 5).map(key => key.name + ' · ' + key.keyPrefix)
        if (count > 5) names.push('+' + (count - 5) + ' more')
        const warning = enabled ? 'Access will stop for ' + enabled + ' enabled ' + (enabled === 1 ? 'key.' : 'keys.') : ''
        confirm(count === 1 ? 'Delete API key permanently?' : 'Delete ' + count + ' API keys?',
            [...names, warning, 'This cannot be undone.'].filter(Boolean).join('\n'), async operation => {
                setSelection(null)
                await deleteRateKeys(settings, organizations, targets.map(item => item.id), operation.controller.signal, id => {
                    if (!operations.current.canApply(operation, visible())) return
                    setKeys(items => items.filter(item => item.id !== id))
                    setSelected(null)
                })
                if (operations.current.canApply(operation, visible())) setNotice(count === 1 ? 'API key deleted.' : count + ' keys deleted.')
            })
    }
    function changeTab(value: 'keys' | 'policy') { epoch.current++; setSelection(null); setSecret(null); setTab(value) }
    const matching = keys.filter((item) => `${item.name} ${item.ownerId} ${item.keyPrefix} ${item.tier} ${item.description}`.toLowerCase().includes(search.toLowerCase()))
    const [searchOpen, setSearchOpen] = useState(false)
    const listing = tab === 'keys' && selected === null
    const pull = useScreenRefresh(busy, false, () => void load(true), listing && !locked && !secret && !selection ? () => void load(false) : undefined)
    return <Screen title='Rate Limits' {...pull}
        right={listing && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {selection ? <>
                <IconAction icon={X} label='Cancel selection' onPress={() => { epoch.current++; setSelection(null) }} />
                <IconAction icon={Trash2} danger label={'Delete selected keys (' + selection.length + ')'} disabled={!selection.length || busy || !writable}
                    onPress={() => removeKeys(matching.filter(item => selection.includes(item.id)))} />
            </> : <>
                {writable && !busy && !!matching.length && <IconAction icon={ListChecks} label='Select keys' onPress={() => setSelection([])} />}
                <ListActions search='Search client keys' open={searchOpen} toggle={() => { setSearch(''); setSearchOpen(!searchOpen) }}
                    create='Create client key' add={!busy && writable ? () => { epoch.current++; setSelected(''); setSecret(null) } : undefined} />
            </>}
        </View>}
        belowHeader={listing && searchOpen && !selection && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
            <VoiceTextInput autoFocus accessibilityLabel='Search client keys' placeholder='Search keys…' placeholderTextColor={theme.textMuted}
                value={search} onChangeText={setSearch} autoCorrect={false} autoCapitalize='none' style={{ color: theme.text, backgroundColor: theme.surfaceStrong, padding: 12, borderRadius: 15 }} />
        </View>}>
        <CompactTabs labels={['Keys', 'Policy']} selected={tab === 'keys' ? 0 : 1} onSelect={i => changeTab(i ? 'policy' : 'keys')} />
        {(!!error || !!notice || !!secret || !busy && !writable) && <View>
            <InlineNotice message={error} />
            <InlineNotice message={notice} tone='info' />
            {!busy && !writable && <RateText>{locked ? 'Writes are locked until a successful refresh.' : 'Read-only. Changes require an active Hanasand owner, admin or editor account without impersonation.'}</RateText>}
            {secret && <View style={{ gap: 8 }}>
                <Text style={{ color: theme.text, fontWeight: '700' }}>One-time API key secret</Text>
                <Text selectable style={{ color: theme.text }}>{secret}</Text>
                <RateText>This secret disappears when you leave this screen or background the app.</RateText>
                <PillButton label='Hide secret' onPress={() => setSecret(null)} />
            </View>}
        </View>}
        {configuration && <View style={{ display: tab === 'policy' ? 'flex' : 'none', gap: 16 }}><PolicyEditor key={policyVersion} policy={configuration.settings} routes={configuration.routes}
            disabled={busy || !writable} onSave={savePolicy} onDraftChange={() => { epoch.current++ }} /></View>}
        {configuration && <View style={{ display: tab === 'keys' ? 'flex' : 'none', gap: 16 }}>{(selected !== null && selected !== '' && !keys.some((item) => item.id === selected) ? <GlassCard style={{ gap: 12 }}>
            <RateText>This key is no longer in the current list. Your previous draft has not been submitted again.</RateText>
            <PillButton label='Back to keys' onPress={() => { epoch.current++; setSelected(null) }} />
        </GlassCard> : selected !== null ? <ApiKeyEditor key={`${selected}:${keyVersion}`}
            apiKey={keys.find((item) => item.id === selected) || null} routes={configuration.routes} tiers={configuration.tierPresets}
            owners={owners} disabled={busy || !writable} onDraftChange={() => { epoch.current++ }} onSave={saveKey} onDelete={key => removeKeys([key])} onClose={() => { epoch.current++; setSelected(null); setSecret(null) }} /> : <GlassCard style={{ gap: 12 }}>
            {matching.map(item => {
                const checked = selection?.includes(item.id) || false
                const row = <Pressable accessibilityRole={selection ? 'checkbox' : 'button'} accessibilityState={selection ? { checked } : {}}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}
                    onPress={() => {
                        epoch.current++
                        if (selection) setSelection(checked ? selection.filter(id => id !== item.id) : [...selection, item.id])
                        else { setSelected(item.id); setSecret(null) }
                    }}>
                    {selection && (checked ? <CircleCheck size={21} color={theme.accent} /> : <Circle size={21} color={theme.textMuted} />)}
                    <View style={{ flex: 1, gap: 5 }}>
                        <Text style={{ color: theme.text, fontWeight: '600', fontSize: 16 }}>{item.name}</Text>
                        <RateText>{item.keyPrefix} · {item.tier}</RateText>
                    </View>
                    <Text style={{ color: item.enabled ? theme.success : theme.textMuted }}>{item.enabled ? 'Enabled' : 'Disabled'}</Text>
                </Pressable>
                if (selection || busy || !writable) return <View key={item.id}>{row}</View>
                return <Swipeable key={item.id} overshootRight={false} rightThreshold={24}
                    renderRightActions={(_, __, swipe) => <View style={{ width: 60, alignItems: 'flex-end', justifyContent: 'center' }}>
                        <IconAction danger icon={Trash2} label={'Delete ' + item.name + ' ' + item.keyPrefix}
                            onPress={() => { swipe.close(); removeKeys([item]) }} />
                    </View>}>
                    {row}
                </Swipeable>
            })}
            {!matching.length && <RateText>No matching keys.</RateText>}
        </GlassCard>)}</View>}
    </Screen>
}
