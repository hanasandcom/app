import { IncrementalRows } from '../components/IncrementalRows'
import { BadgeCheck, CalendarClock, CalendarPlus, Ellipsis, ScanLine } from 'lucide-react-native'
import { CompactTabs, IconAction } from '../components/CompactControls'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { ActivityIndicator, Alert, AppState, Switch, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { DropdownMenu, GlassCard, InlineNotice, PillButton, Screen, SectionTitle } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { createScannerApi, scannerEngineLabel, scannerHasActiveWork, type ScannerAsset, type ScannerDashboard, type ScannerEngineId, type ScannerFinding, type ScannerRun } from '../features/scanner/api'

const launchableEngines: ScannerEngineId[] = ['nmap', 'naabu', 'tenable-vm', 'gvm', 'zap', 'testssl', 'nuclei']
const runningStatuses = new Set(['queued', 'running', 'cancelling', 'pending'])

export function SecurityScannerScreen({ settings }: { settings: AppSettings }) {
    const key = JSON.stringify([settings.apiBaseUrl, settings.userId, settings.authToken, settings.selectedOrganizationId, settings.impersonationToken])
    return <ScannerWorkspace key={key} settings={settings} />
}

function ScannerWorkspace({ settings }: { settings: AppSettings }) {
    const [tab, setTab] = useState(0)
    const theme = useAppTheme(), focused = useIsFocused()
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [pulling, setPulling] = useState(false)
    const [dashboard, setDashboard] = useState<ScannerDashboard | null>(null)
    const [hostname, setHostname] = useState('')
    const [assessmentEngines, setAssessmentEngines] = useState<ScannerEngineId[]>(['nmap'])
    const [loading, setLoading] = useState(true), [busy, setBusy] = useState(''), [error, setError] = useState(''), [revision, setRevision] = useState(0)
    const mounted = useRef(true), pending = useRef(false), activeWork = useRef(false)
    const organizationId = settings.selectedOrganizationId
    const api = useMemo(() => { try { return createScannerApi(settings) } catch { return null } }, [settings])
    const personal = !organizationId || organizationId === 'personal'

    useEffect(() => {
        mounted.current = true
        const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'))
        return () => { mounted.current = false; subscription.remove() }
    }, [])

    const refresh = useCallback(async (quiet = false) => {
        if (!api || personal) {
            setLoading(false)
            if (!personal && (!settings.userId || !settings.authToken)) setError('Sign in to use Security Scanner.')
            return
        }
        if (pending.current) return
        pending.current = true
        if (!quiet) setLoading(true)
        try {
            const data = await api.getDashboard()
            if (!mounted.current) return
            setDashboard(data); activeWork.current = scannerHasActiveWork(data); setError(data.scannerError || '')
        } catch (cause) {
            if (!mounted.current) return
            setError(cause instanceof Error ? cause.message : 'Scanner service is unavailable.')
        } finally {
            pending.current = false
            if (mounted.current) setLoading(false)
        }
    }, [api, personal, settings.authToken, settings.userId])

    useEffect(() => {
        if (!focused || !foreground || personal) return
        let timer: ReturnType<typeof setTimeout> | undefined
        let active = true
        const poll = async () => {
            await refresh(true)
            if (!active) return
            timer = setTimeout(() => { void poll() }, activeWork.current ? 8_000 : 30_000)
        }
        void refresh().finally(() => { if (active) timer = setTimeout(() => { void poll() }, activeWork.current ? 8_000 : 30_000) })
        return () => { active = false; if (timer) clearTimeout(timer) }
    }, [focused, foreground, personal, revision, refresh])

    async function createAsset() {
        const value = hostname.trim().toLowerCase()
        if (!api || busy || !value || value.length > 253) return
        setBusy('asset'); setError('')
        try { await api.createAsset(value); setHostname(''); setRevision(current => current + 1) }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'The asset could not be added.') }
        finally { setBusy('') }
    }

    function verifyAsset(asset: ScannerAsset) {
        Alert.alert('Verify domain control?', `Scanner will check the DNS TXT record for ${asset.hostname}. Publish the record shown below first.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Check DNS record', onPress: () => { void (async () => {
                if (!api || busy) return
                setBusy(asset.id); setError('')
                try { await api.verifyAsset(asset.id); setRevision(value => value + 1) }
                catch (cause) { setError(cause instanceof Error ? cause.message : 'DNS verification could not be completed.') }
                finally { setBusy('') }
            })() } },
        ])
    }

    function launchScan(asset: ScannerAsset, engine: ScannerEngineId) {
        if (!api || busy || asset.verificationStatus !== 'verified') return
        const enabledTemplates = (dashboard?.tenableScans || []).filter(scan => scan.enabled)
        if (engine === 'tenable-vm' && !enabledTemplates.length) { setError('No enabled Tenable VM scan template is available for this organization.'); return }
        const template = enabledTemplates[0]
        Alert.alert(`Run ${scannerEngineLabel(engine)} scan?`, `Confirm you have permission to scan ${asset.hostname}.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Queue scan', onPress: () => { void (async () => {
                if (!api || busy) return
                setBusy(`${asset.id}:${engine}`); setError('')
                try { await api.startScan(asset.id, engine, true, template?.id); setRevision(value => value + 1) }
                catch (cause) { setError(cause instanceof Error ? cause.message : `${scannerEngineLabel(engine)} scan could not start.`) }
                finally { setBusy('') }
            })() } },
        ])
    }

    function cancelRun(run: ScannerRun) {
        if (!api || busy) return
        Alert.alert('Cancel this scan?', `${scannerEngineLabel(run.engine)} on ${run.target} will be asked to stop.`, [
            { text: 'Keep running', style: 'cancel' },
            { text: 'Cancel scan', style: 'destructive', onPress: () => { void (async () => {
                if (!api || busy) return
                setBusy(run.id); setError('')
                try { await api.cancelRun(run.id); setRevision(value => value + 1) }
                catch (cause) { setError(cause instanceof Error ? cause.message : 'The scan could not be cancelled.') }
                finally { setBusy('') }
            })() } },
        ])
    }

    function updateFinding(finding: ScannerFinding, status: string) {
        if (!api || busy) return
        Alert.alert(`${status.replaceAll('_', ' ')}?`, `Update “${finding.title}” for ${finding.asset}?`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Update finding', onPress: () => { void (async () => {
                if (!api || busy) return
                setBusy(finding.id); setError('')
                try { await api.updateFinding(finding.id, status); setRevision(value => value + 1) }
                catch (cause) { setError(cause instanceof Error ? cause.message : 'The finding could not be updated.') }
                finally { setBusy('') }
            })() } },
        ])
    }

    function scheduleAsset(asset: ScannerAsset, enabled: boolean) {
        if (!api || busy) return
        const action = enabled ? 'Enable daily Nmap scans' : 'Pause recurring scans'
        Alert.alert(`${action}?`, enabled
            ? `This will run a standard Nmap scan on ${asset.hostname} every 24 hours from Hanasand’s scanner server. Confirm you control this domain or have permission to scan it.`
            : `Future scheduled scans for ${asset.hostname} will be paused.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: action, onPress: () => { void (async () => {
                if (!api || busy) return
                setBusy(`${asset.id}:schedule`); setError('')
                try { await api.scheduleAsset(asset.id, { enabled, intervalMinutes: enabled ? 1440 : asset.intervalMinutes || 1440, authorized: true }); setRevision(value => value + 1) }
                catch (cause) { setError(cause instanceof Error ? cause.message : 'The scan schedule could not be updated.') }
                finally { setBusy('') }
            })() } },
        ])
    }

    function startAssessment() {
        if (!api || busy || !dashboard) return
        const assets = dashboard.assets.filter(asset => asset.verificationStatus === 'verified')
        const engines = dashboard.engines.filter(engine => engine.status === 'available' && assessmentEngines.includes(engine.id as ScannerEngineId)).map(engine => engine.id as ScannerEngineId)
        if (!assets.length) { setError('Verify at least one asset before starting an assessment.'); return }
        if (!engines.length) { setError('Select an available scan engine for this assessment.'); return }
        Alert.alert('Start security assessment?', `This queues ${engines.map(scannerEngineLabel).join(', ')} scans for ${assets.length} verified organization assets on Hanasand’s scanner server. Confirm that you are authorized to scan all selected domains.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Queue assessment', onPress: () => { void (async () => {
                if (!api || busy) return
                setBusy('assessment'); setError('')
                try { await api.startAssessment(assets.map(asset => asset.id), engines, true); setRevision(value => value + 1) }
                catch (cause) { setError(cause instanceof Error ? cause.message : 'The security assessment could not start.') }
                finally { setBusy('') }
            })() } },
        ])
    }

    function cancelAssessment(assessmentId: string) {
        if (!api || busy) return
        Alert.alert('Cancel assessment?', 'The server will be asked to cancel the assessment and its queued scan jobs.', [
            { text: 'Keep running', style: 'cancel' },
            { text: 'Cancel assessment', style: 'destructive', onPress: () => { void (async () => {
                if (!api || busy) return
                setBusy(assessmentId); setError('')
                try { await api.cancelAssessment(assessmentId); setRevision(value => value + 1) }
                catch (cause) { setError(cause instanceof Error ? cause.message : 'The assessment could not be cancelled.') }
                finally { setBusy('') }
            })() } },
        ])
    }

    function pullToRefresh() {
        if (pending.current || !focused || !foreground) return
        setPulling(true)
        void refresh(true).finally(() => { if (mounted.current) setPulling(false) })
    }

    return <Screen title='Security Scanner' refreshing={pulling} onRefresh={personal ? undefined : pullToRefresh}>
        {personal && <InlineNotice tone='info' message='Choose an organization.' />}
        {!!error && <InlineNotice message={error === 'authentication_required' ? 'Sign in again to view scanner data.' : error} />}
        {!personal && loading && !dashboard && <ActivityIndicator accessibilityLabel='Loading scanner workspace' color={theme.accent} />}
        {!personal && !loading && !dashboard && !error && <GlassCard style={{ gap: 8 }}><SectionTitle title='No scanner data yet' /></GlassCard>}
        {!!dashboard && <>
            <CompactTabs labels={['Assets', 'Scans', 'Engines', 'Findings']} selected={tab} onSelect={setTab} />
            {tab === 0 && <>
                <GlassCard style={{ gap: 12 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <VoiceTextInput accessibilityLabel='Domain to add' value={hostname} onChangeText={setHostname} autoCapitalize='none' autoCorrect={false} keyboardType='url' placeholder='example.com' placeholderTextColor={theme.textSoft} style={{ flex: 1, minHeight: 44, borderWidth: 1, borderColor: theme.surfaceBorderSoft, borderRadius: 14, paddingHorizontal: 12, color: theme.text, backgroundColor: theme.backgroundRaised }} />
                        <PillButton small label={busy === 'asset' ? 'Adding…' : 'Add domain'} disabled={!hostname.trim() || !!busy} onPress={() => void createAsset()} />
                    </View>
                </GlassCard>
                {dashboard.assets.map(asset => <GlassCard key={asset.id} style={{ gap: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {asset.verificationStatus === 'verified' && <BadgeCheck accessible accessibilityLabel="Verified domain" color={theme.success} size={20} />}
                        <Text style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '700' }}>{asset.hostname}</Text>
                        {asset.verificationStatus === 'disabled' && <Text style={{ color: theme.textMuted }}>Disabled</Text>}
                        {asset.verificationStatus === 'pending' && <PillButton small label={busy === asset.id ? 'Checking…' : 'Check DNS'} disabled={!!busy} onPress={() => verifyAsset(asset)} />}
                        {asset.verificationStatus === 'verified' && <>
                            {busy.startsWith(asset.id + ':') && <ActivityIndicator />}
                            <IconAction icon={asset.scheduleEnabled ? CalendarClock : CalendarPlus}
                                label={asset.scheduleEnabled ? 'Pause schedule for ' + asset.hostname : 'Enable daily Nmap for ' + asset.hostname}
                                disabled={!!busy} onPress={() => scheduleAsset(asset, !asset.scheduleEnabled)} />
                            <DropdownMenu iconOnly icon={<ScanLine color={theme.text} size={20} />} title={'Scan ' + asset.hostname} label="Scan" disabled={!!busy}
                                items={dashboard.engines.filter(engine => launchableEngines.includes(engine.id as ScannerEngineId)).map(engine => ({
                                    label: scannerEngineLabel(engine.id), disabled: engine.status !== 'available',
                                    onPress: () => launchScan(asset, engine.id as ScannerEngineId),
                                }))} />
                        </>}
                    </View>
                    {asset.scheduleEnabled && asset.nextRunAt && <Text style={{ color: theme.textMuted, fontSize: 12 }}>Next scan · {formatDate(asset.nextRunAt)}</Text>}
                    {asset.verificationStatus === 'pending' && <View style={{ gap: 5, padding: 10, borderRadius: 12, backgroundColor: theme.backgroundRaised }}>
                        <Text style={{ color: theme.textMuted, fontSize: 12 }}>Publish this DNS TXT record</Text>
                        <Text selectable style={{ color: theme.text, fontSize: 12 }}>Name: {asset.verificationRecordName}</Text>
                        <Text selectable style={{ color: theme.text, fontSize: 12 }}>Value: {asset.verificationRecordValue}</Text>
                    </View>}
                </GlassCard>)}
            </>}
            {tab === 1 && <>
                <GlassCard style={{ gap: 10 }}>
                    <SectionTitle title='Verified assets' />
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                        {dashboard.engines.filter(engine => launchableEngines.includes(engine.id as ScannerEngineId)).map(engine => {
                            const selected = assessmentEngines.includes(engine.id as ScannerEngineId)
                            return <View key={engine.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Switch accessibilityLabel={`Include ${engine.name} in assessment`} value={selected} disabled={engine.status !== 'available'} onValueChange={value => setAssessmentEngines(current => value ? [...new Set([...current, engine.id as ScannerEngineId])] : current.filter(id => id !== engine.id))} thumbColor={selected ? theme.accent : theme.textSoft} trackColor={{ false: theme.surfaceBorderSoft, true: theme.surfaceBorder }} /><Text style={{ color: engine.status === 'available' ? theme.textMuted : theme.textSoft, fontSize: 12 }}>{engine.name}</Text></View>
                        })}
                    </View>
                    <PillButton label={busy === 'assessment' ? 'Queueing…' : 'Start assessment'} disabled={!!busy || !dashboard.assets.some(asset => asset.verificationStatus === 'verified')} onPress={startAssessment} />
                    {dashboard.assessments.map(assessment => <View key={assessment.id} style={{ gap: 5, paddingVertical: 10, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                        <View style={{ flexDirection: 'row', gap: 8 }}><Text style={{ flex: 1, color: theme.text, fontWeight: '700' }}>Assessment · {assessment.status}</Text><Text style={{ color: theme.textSoft, fontSize: 11 }}>{formatDate(assessment.createdAt)}</Text></View>
                        <IncrementalRows rows={assessment.jobs} batch={12} render={job => <Text key={job.id} style={{ color: theme.textMuted, fontSize: 12 }}>{scannerEngineLabel(job.engine)} · {job.asset} · {job.status}{job.error ? ` · ${job.error}` : ''}</Text>} />
                        {runningStatuses.has(assessment.status.toLowerCase()) && <PillButton small tone='danger' label={busy === assessment.id ? 'Cancelling…' : 'Cancel assessment'} disabled={!!busy} onPress={() => cancelAssessment(assessment.id)} />}
                    </View>)}
                </GlassCard>
                <GlassCard style={{ gap: 10 }}>
                    <SectionTitle title='Recent scans' />
                    {!dashboard.runs.length && <Text style={{ color: theme.textMuted, fontSize: 13 }}>No recent scans</Text>}
                    <IncrementalRows rows={dashboard.runs} render={run => <View key={run.id} style={{ gap: 4, paddingVertical: 10, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><Text style={{ flex: 1, color: theme.text, fontSize: 14, fontWeight: '700' }}>{scannerEngineLabel(run.engine)} · {run.target}</Text><Text style={{ color: runningStatuses.has(run.status.toLowerCase()) ? theme.warning : theme.textMuted, fontSize: 12, textTransform: 'capitalize' }}>{run.status}</Text></View>
                        {!!run.error && <Text style={{ color: theme.danger, fontSize: 12 }}>{run.error}</Text>}
                        <Text style={{ color: theme.textSoft, fontSize: 11 }}>{formatDate(run.startedAt || run.createdAt)}{run.finishedAt ? ` · Finished ${formatDate(run.finishedAt)}` : ''}</Text>
                        {runningStatuses.has(run.status.toLowerCase()) && <PillButton small label={busy === run.id ? 'Cancelling…' : 'Cancel scan'} tone='danger' disabled={!!busy} onPress={() => cancelRun(run)} />}
                    </View>} />
                </GlassCard>
            </>}
            {tab === 2 && <>
                <GlassCard style={{ gap: 8 }}>
                    <SectionTitle title='Engines' />
                    {dashboard.engines.map(engine => <View key={engine.id} style={{ flexDirection: 'row', gap: 8, paddingVertical: 6, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft }}><Text style={{ flex: 1, color: theme.text, fontSize: 13 }}>{engine.name}</Text><Text style={{ color: engine.status === 'available' ? theme.success : theme.textMuted, fontSize: 12 }}>{engine.status}</Text></View>)}
                </GlassCard>
            </>}
            {tab === 3 && !dashboard.findings.length && <Text style={{ color: theme.textMuted }}>No findings</Text>}
            {tab === 3 && !!dashboard.findings.length && <GlassCard style={{ gap: 0 }}>
                <IncrementalRows rows={dashboard.findings} render={(finding, index) =>
                    <View key={finding.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10,
                        borderTopWidth: index ? 1 : 0, borderColor: theme.surfaceBorderSoft }}>
                        <View style={{ flex: 1, gap: 4 }}>
                            <Text style={{ color: theme.text, fontWeight: '600' }}>{finding.title}</Text>
                            <Text style={{ color: theme.textMuted, fontSize: 13 }}>{finding.asset} · {scannerEngineLabel(finding.engine)}</Text>
                            <Text style={{ color: theme.textMuted, fontSize: 12, textTransform: 'capitalize' }}>
                                {finding.severity} · {finding.status.replaceAll('_', ' ')}
                            </Text>
                        </View>
                        {busy === finding.id ? <ActivityIndicator /> : <DropdownMenu iconOnly icon={<Ellipsis size={20} color={theme.text} />}
                            label='Status' title={`Update ${finding.title}`} disabled={!!busy}
                            items={[['in_progress', 'In progress'], ['accepted_risk', 'Accept risk'], ['false_positive', 'False positive'], ['resolved', 'Resolved']]
                                .filter(([status]) => status !== finding.status)
                                .map(([status, label]) => ({ label, onPress: () => updateFinding(finding, status) }))} />}
                    </View>} />
            </GlassCard>}
        </>}
    </Screen>
}

function formatDate(value: string) {
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Date unavailable'
}
