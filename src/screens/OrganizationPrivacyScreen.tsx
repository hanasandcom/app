import { ScrollMore } from '../components/ScrollMore'
import { CompactTabs, IconAction, Metric } from '../components/CompactControls'
import { CircleAlert, Download, X, Info, RefreshCw, ShieldCheck, Trash2, Eraser } from 'lucide-react-native'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { useCallback, useEffect, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Alert, AppState, Pressable, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import * as Crypto from 'expo-crypto'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { loadPrivacy, performPrivacyAction, type PrivacyTransport } from '../features/privacy/api'
import { PrivacyController } from '../features/privacy/controller'
import { sharePrivacyExport } from '../features/privacy/export'
import { canUsePrivacyAction, privacyIntentScope, privacyScope, text, type PrivacyAction, type PrivacyExport, type PrivacyRow, type PrivacyState, PrivacyError } from '../features/privacy/model'
import { countLabel, PrivacyHistory, PrivacyRecordDetail, PrivacyText } from '../features/privacy/PrivacyHistory'

type Props = { settings: AppSettings; transport?: PrivacyTransport; exportFile?: typeof sharePrivacyExport }
export function OrganizationPrivacyScreen(props: Props) { return <PrivacyWorkspace key={privacyScope(props.settings)} {...props} /> }
function PrivacyWorkspace({ settings, transport, exportFile = sharePrivacyExport }: Props) {
    const theme = useAppTheme(), controller = useRef(new PrivacyController(privacyIntentScope(settings)))
    const [snapshot, setSnapshot] = useState<PrivacyState | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('')
    const [tab, setTab] = useState<'summary' | 'runs' | 'requests' | 'items'>('summary'), [detail, setDetail] = useState<PrivacyRow | null>(null)
    const [confirmation, setConfirmation] = useState(''), [password, setPassword] = useState(''), [exported, setExported] = useState<PrivacyExport | null>(null)
    const [, render] = useState(0), focused = useRef(false), foreground = useRef(AppState.currentState === 'active'), mounted = useRef(true)
    const draft = useRef({ confirmation, password, version: 0 }), snapshotRef = useRef(snapshot)
    const panel = useRef<'summary' | 'runs' | 'requests' | 'items'>('summary')
    snapshotRef.current = snapshot
    const ops = controller.current, captured = ops.generation
    function publish() { if (mounted.current) render(value => value + 1) }
    function clearPassword() { draft.current.password = ''; draft.current.version++; setPassword('') }
    function hide() {
        ops.hide(); clearPassword(); setExported(null); setDetail(null); setError(''); setNotice(''); publish()
    }
    async function refresh(generation: number, manual: boolean, offset = 0) {
        if (!settings.selectedOrganizationId || settings.selectedOrganizationId === 'personal') return
        const read = ops.beginRead(generation, manual)
        if (!read) return
        clearPassword(); setError(''); setDetail(null); publish()
        try {
            const state = await loadPrivacy(settings, read.controller.signal, offset, { transport })
            const previousUnknown = ops.unknown
            if (!ops.finishRead(read.ticket, state)) return
            setSnapshot(previous => offset && previous?.scope === state.scope && previous.page.nextOffset === offset ? { ...state, items: [...previous.items, ...state.items] } : state)
            if (ops.unknown) setNotice('The earlier outcome is still unconfirmed. It may be outside the latest 20 records. Do not submit it again.')
            else if (previousUnknown) setNotice(previousUnknown.action === 'export'
                ? 'The earlier export request is recorded. Its archive cannot be recovered from history; review the request status before explicitly creating another export.'
                : 'The earlier request is recorded. Review its current status in the history; processing or automatic retries may continue.')
        } catch (cause) {
            if (ops.failRead(read.ticket)) { if (cause instanceof PrivacyError && [401, 403].includes(cause.status)) setSnapshot(null); setError(message(cause)) }
        } finally { publish() }
    }
    useFocusEffect(useCallback(() => {
        mounted.current = true; focused.current = true; ops.visible = foreground.current
        if (ops.visible) void refresh(ops.generation, false)
        return () => { focused.current = false; hide() }
    }, []))
    useEffect(() => {
        mounted.current = true
        const subscription = AppState.addEventListener('change', state => {
            const wasForeground = foreground.current
            foreground.current = state === 'active'
            if (!foreground.current) hide()
            else if (!wasForeground && focused.current) { ops.visible = true; void refresh(ops.generation, false) }
        })
        return () => { mounted.current = false; ops.hide(); draft.current.password = ''; subscription.remove() }
    }, [])
    const ownOrganization = !!settings.selectedOrganizationId && settings.selectedOrganizationId !== 'personal'
    const disabled = !ops.usable(captured), canAct = (action: PrivacyAction) => !disabled && !ops.locked && canUsePrivacyAction(settings, snapshot, action)
    function confirmAction(action: PrivacyAction) {
        const state = snapshotRef.current, generation = captured, version = draft.current.version
        if (!state || panel.current !== 'summary' || !canAct(action)) return
        if (action === 'delete' && (draft.current.confirmation !== state.organization.name || !draft.current.password)) return
        Alert.alert(action === 'delete' ? 'Request privacy deletion?' : action === 'run_retention' ? 'Delete old data?' : 'Export organization data?',
            action === 'delete' ? `Delete eligible data for ${state.organization.name}. Protected evidence remains. Access to the organization may be removed.`
                : action === 'run_retention' ? `Delete ${state.organization.name} data older than ${state.organization.retentionDays} days? Protected records will be kept.`
                    : `Create a privacy request and prepare a file containing ${state.organization.name} data to share or save.`, [
                { text: 'Cancel', style: 'cancel' },
                { text: action === 'delete' ? 'Request deletion' : action === 'run_retention' ? 'Delete old data' : 'Continue', style: action !== 'export' ? 'destructive' : 'default', onPress: () => {
                    if (!ops.usable(generation) || ops.locked || panel.current !== 'summary' || snapshotRef.current !== state || version !== draft.current.version) return
                    void submit(state, action, generation)
                } },
            ])
    }
    async function submit(state: PrivacyState, action: PrivacyAction, generation: number) {
        if (!canUsePrivacyAction(settings, state, action)) return
        const requestId = Crypto.randomUUID(), deletion = action === 'delete' ? { confirmation: draft.current.confirmation, currentPassword: draft.current.password } : undefined
        const write = ops.beginWrite(generation, { action, requestId })
        if (!write) {
            clearPassword()
            if (ops.blockedReason) setError(ops.blockedReason)
            publish()
            return
        }
        clearPassword(); setError(''); setNotice(''); setExported(null); publish()
        try {
            const receipt = await performPrivacyAction(settings, state, action, requestId, write.controller.signal, deletion, { transport })
            if (!ops.finishWrite(write.generation, true)) return
            if (receipt.state) setSnapshot(receipt.state)
            setNotice(receipt.status === 'failed' ? 'The saved request reports a failure. Retention may retry automatically; review the history before taking another action.'
                : receipt.status === 'running' ? 'The request is saved and processing continues. Refresh to review progress.'
                    : action === 'delete' ? 'Privacy deletion completed. Protected evidence remains; organization access may now be removed.'
                        : action === 'export' ? 'The export is ready. Share or save the JSON file below.' : 'The retention run completed. Refresh to review the records.')
            if (receipt.exported) setExported(receipt.exported)
        } catch (cause) {
            const uncertain = !(cause instanceof PrivacyError) || cause.uncertain
            if (ops.finishWrite(write.generation, !uncertain)) setError(message(cause))
        } finally { publish() }
    }
    async function share() {
        if (!exported || !ops.usable(captured)) return
        const generation = captured
        try { await exportFile(exported, () => ops.current(generation)) }
        catch (cause) { if (ops.current(generation)) setError(message(cause)) }
    }
    function updateInput(field: 'confirmation' | 'password', value: string) {
        if (!ops.usable(captured) || ops.locked || panel.current !== 'summary' || !canUsePrivacyAction(settings, snapshotRef.current, 'delete')) return
        draft.current[field] = value; draft.current.version++
        if (field === 'password') setPassword(value); else setConfirmation(value)
    }
    function navigate(next: typeof tab, item: PrivacyRow | null = null) {
        if (!ops.navigate(captured)) return
        setDeleting(false)
        panel.current = next
        clearPassword(); draft.current.confirmation = ''; setConfirmation('')
        setTab(next); setDetail(item); publish()
    }
    const [deleting, setDeleting] = useState(false)
    const tabs = ['summary', 'runs', 'requests', 'items'] as const
    const pullRefresh = useScreenRefresh(ops.reading, disabled || !ownOrganization, () => void refresh(captured, true), ops.locked || detail || confirmation || password || exported || (tab === 'items' && snapshot?.page.offset) ? undefined : () => void refresh(captured, false))
    return <Screen title='Data & Privacy' refreshKey={`refresh-${captured}`} {...pullRefresh}>
        {!ownOrganization && <InlineNotice tone='info' message='Select an organization to view its privacy and retention.' />}
        {!!error && <InlineNotice message={error} />}
        {!!notice && <InlineNotice tone='info' message={notice} />}
        {ops.locked && <InlineNotice tone='info' message={ops.unknown ? 'The previous request may have been saved. Use Refresh to check its exact history before another action. Missing history or lost access does not confirm success.' : 'Refresh and review current permissions before another action.'} />}
        <View key={`privacy-hosts-${captured}`} style={{ gap: 14 }}>
            {snapshot && <>
                <CompactTabs labels={['Summary', 'Runs', 'Requests', 'Records']} selected={tabs.indexOf(tab)} onSelect={i => { if (!disabled) navigate(tabs[i]) }} />
                {detail ? <PrivacyRecordDetail item={detail} onBack={() => navigate(tab)} /> : tab === 'summary' ? <>
                    <GlassCard style={{ gap: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                            <PrivacyText title>Keep data for {snapshot.organization.retentionDays} days</PrivacyText>
                            <PrivacyText>{snapshot.organization.status}</PrivacyText>
                            <Pressable accessibilityRole='button' accessibilityLabel='Retention policy' hitSlop={10}
                                onPress={() => Alert.alert('Retention policy', text(snapshot.protection.explanation) || 'Protection details are unavailable.')}>
                                <Info size={19} color={theme.textMuted} />
                            </Pressable>
                        </View>
                        <Pressable accessibilityRole='button' disabled={!canAct('run_retention')} onPress={() => confirmAction('run_retention')}
                            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, opacity: canAct('run_retention') ? 1 : 0.5 }}>
                            <Trash2 color={theme.danger} size={17} />
                            <PrivacyText>Delete data older than {snapshot.organization.retentionDays} days</PrivacyText>
                        </Pressable>
                        {!!snapshot.runs.length && <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                            {Object.entries({ deleted: Trash2, redacted: Eraser, protected: ShieldCheck, failed: CircleAlert, retried: RefreshCw }).map(([key, icon]) => {
                                const count = countLabel(snapshot.runs[0][`${key}_count`])
                                return count !== 'Unavailable' && <Metric key={key} icon={icon} label={key} value={count} />
                            })}
                        </View>}
                    </GlassCard>
                    <GlassCard style={{ gap: 8 }}>
                        <PrivacyText title>Protected evidence</PrivacyText>
                        {Object.entries({ protected_events: 'Records', access_recovery_holds: 'Recovery holds', immutable_system_events: 'System events', immutable_webhook_audit_events: 'Webhook audits', immutable_log_events: 'Log events' }).map(([key, label]) => {
                            const count = countLabel(snapshot.protection[key])
                            return count !== 'Unavailable' && <View key={key} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                                <PrivacyText>{label}</PrivacyText><PrivacyText>{count}</PrivacyText>
                            </View>
                        })}
                    </GlassCard>
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12 }}>
                        <IconAction icon={Download} label='Export data' disabled={!canAct('export')} onPress={() => confirmAction('export')} />
                        <IconAction icon={deleting ? X : Trash2} label={deleting ? 'Cancel' : 'Delete data'} danger={!deleting} disabled={!canAct('delete')} onPress={() => {
                            if (deleting) { clearPassword(); draft.current.confirmation = ''; setConfirmation('') }
                            setDeleting(!deleting)
                        }} />
                    </View>
                    {deleting && <GlassCard>
                        <PrivacyText>Type {snapshot.organization.name} to confirm deletion</PrivacyText>
                        <VoiceTextInput accessibilityLabel='Organization name confirmation' value={confirmation} onChangeText={value => updateInput('confirmation', value)} editable={canAct('delete')} autoCorrect={false} autoCapitalize='none' style={{ color: theme.text, borderColor: theme.surfaceBorder, borderWidth: 1, borderRadius: 12, padding: 14, minHeight: 48 }} />
                        <PrivacyText>Current password</PrivacyText>
                        <VoiceTextInput accessibilityLabel='Current password' value={password} onChangeText={value => updateInput('password', value)} editable={canAct('delete')} secureTextEntry textContentType='password' autoCorrect={false} autoCapitalize='none' autoComplete='current-password' style={{ color: theme.text, borderColor: theme.surfaceBorder, borderWidth: 1, borderRadius: 12, padding: 14, minHeight: 48 }} />
                        <PillButton label={ops.pending ? 'Submitting…' : 'Request deletion'} tone='danger' disabled={!canAct('delete') || confirmation !== snapshot.organization.name || !password} onPress={() => confirmAction('delete')} />
                    </GlassCard>}
                </> : <>
                    <PrivacyHistory rows={snapshot[tab]} kind={tab} onOpen={item => navigate(tab, item)} />
                    {tab === 'items' && snapshot.page.nextOffset !== null && (snapshot.page.nextOffset > 100000
                        ? <PrivacyText>End of available records</PrivacyText>
                        : <ScrollMore remote disabled={disabled || !!error} load={() => void refresh(captured, false, snapshot.page.nextOffset!)} />)}
                </>}
            </>}
            {exported && <GlassCard><PrivacyText title>Export ready</PrivacyText><PrivacyText>SHA256 {exported.checksum}</PrivacyText><PillButton label='Share or save export' disabled={disabled} onPress={() => void share()} /></GlassCard>}
        </View>
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Privacy is unavailable. Refresh to retry.' }
