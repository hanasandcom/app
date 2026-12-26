import { ChevronDown, ChevronRight, Ellipsis } from 'lucide-react-native'
import { findingTime } from '../lib/findings'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { useEffect, useRef, useState } from 'react'
import { AppState, Pressable, View, type ScrollView } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { BackupActions, backupLabels } from '../components/BackupActions'
import { BackupFiles, BackupHistory } from '../components/BackupFiles'
import { GlassCard, InlineNotice, DropdownMenu, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { currentBackupError, databaseScope, DatabaseError, loadBackupDashboard, loadDatabaseAccess, performBackupAction, type BackupDashboard, type BackupDraft, type BackupAction, type DatabaseAccess } from '../lib/database-operations'

export function BackupsScreen({ settings }: { settings: AppSettings }) { return <BackupWorkspace key={databaseScope(settings)} settings={settings} /> }
function BackupWorkspace({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme(), focused = useIsFocused()
    const [revision, setRevision] = useState(0), [page, setPage] = useState<BackupDashboard | null>(null), [access, setAccess] = useState<DatabaseAccess | null>(null), [file, setFile] = useState('')
    const [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState(''), [reviewRequired, setReviewRequired] = useState(false), [reviewEpoch, setReviewEpoch] = useState(0)
    const [action, setAction] = useState<BackupAction | null>(null)
    const scroll = useRef<ScrollView>(null)
    const active = useRef(false), epoch = useRef(0), controller = useRef<AbortController | null>(null), writing = useRef(false), live = useRef(true), blocked = useRef(false)
    const meta = { color: theme.textMuted, lineHeight: 20 }
    function invalidate() { active.current = false; epoch.current++; controller.current?.abort(); setAccess(null); setAction(null); setFile(''); setNotice(''); setReviewEpoch(epoch.current) }
    useEffect(() => { live.current = true; const subscription = AppState.addEventListener('change', state => { if (state !== 'active') invalidate(); else setRevision(value => value + 1) }); return () => { live.current = false; epoch.current++; controller.current?.abort(); subscription.remove() } }, [])
    useEffect(() => {
        if (!focused || AppState.currentState !== 'active') { invalidate(); return }
        active.current = true; const current = ++epoch.current, cancel = new AbortController(); controller.current = cancel; setReviewEpoch(current); setLoading(true); setError(''); setAccess(null)
        void Promise.all([loadBackupDashboard(settings, cancel.signal), loadDatabaseAccess(settings, cancel.signal).catch(() => null)]).then(([dashboard, permissions]) => {
            if (!live.current || cancel.signal.aborted || epoch.current !== current) return
            setPage(dashboard); setAccess(permissions); setFile(previous => dashboard.files.some(item => item.file === previous) ? previous : '')
        }).catch(cause => {
            if (cancel.signal.aborted || current !== epoch.current) return
            if (cause instanceof DatabaseError && (cause.status === 401 || cause.status === 403)) {
                setPage(null); setFile('')
            }
            setError(message(cause))
        }).finally(() => { if (!cancel.signal.aborted && current === epoch.current) setLoading(false) })
        return () => { active.current = false; epoch.current++; cancel.abort() }
    }, [focused, revision])
    function refresh() { if (writing.current) return; active.current = false; epoch.current++; controller.current?.abort(); setReviewEpoch(epoch.current); blocked.current = false; setReviewRequired(false); setRevision(value => value + 1) }
    async function run(draft: BackupDraft, reviewed: number) {
        if (writing.current || blocked.current || !active.current || reviewed !== epoch.current || !page || !access?.canWrite || !controller.current) return
        writing.current = true; setBusy(true); setError(''); setNotice(''); const current = epoch.current
        try {
            const result = await performBackupAction(settings, access, page, draft, controller.current.signal)
            if (live.current && current === epoch.current && active.current) { setNotice(`${result.message} Status: ${result.operation.status}.`); setReviewRequired(true); blocked.current = true }
        } catch (cause) {
            if (live.current && current === epoch.current) setError(message(cause))
            if (!(cause instanceof DatabaseError) || cause.uncertain || cause.status === 409 || cause.status === 401 || cause.status === 403) { blocked.current = true; if (live.current) setReviewRequired(true) }
        } finally { writing.current = false; if (live.current) { setBusy(false); if (current !== epoch.current) { blocked.current = true; setReviewRequired(true) } } }
    }
    const [expanded, setExpanded] = useState('')
    const disabled = !active.current || !access?.canWrite || busy || loading || reviewRequired || Boolean(page?.backups.some(service => service.currentOperation)) || Boolean(page?.errors.length)
    const pullRefresh = useScreenRefresh(loading, busy, refresh, file || reviewRequired ? undefined : () => setRevision(n => n + 1))
    return <Screen scrollViewRef={scroll} title='Backups' {...pullRefresh}
        right={page && access?.canWrite && <DropdownMenu iconOnly outlined label='Backup actions' title='Backup actions'
            icon={<Ellipsis size={20} color={theme.text} />} disabled={disabled}
            items={(Object.keys(backupLabels) as BackupAction[]).map(key => ({
                label: backupLabels[key], destructive: key === 'delete' || key === 'restore-live',
                onPress: () => { setAction(key); scroll.current?.scrollTo({ y: 0, animated: true }) }
            }))} />}>
        <InlineNotice message={error} />
        {page?.errors.map((value, index) => <InlineNotice key={index} message={value} />)}
        {page?.backups.map(service => <InlineNotice key={service.id} title={service.database || service.name} message={currentBackupError(service) || undefined} />)}
        <InlineNotice message={notice} tone='success' />
        {reviewRequired && <InlineNotice tone='info' message='Refresh and check History before submitting again.' />}
        {loading && !page && <Text style={meta}>Loading backup information…</Text>}
        {page && <>{page.backups.map(service => <GlassCard key={service.id} style={{ gap: 10 }}>
            <Pressable accessibilityRole='button' accessibilityState={{ expanded: expanded === service.id }}
                onPress={() => setExpanded(expanded === service.id ? '' : service.id)} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ flex: 1, color: theme.text, fontSize: 17, fontWeight: '600' }}>{service.database || service.name}</Text>
                    <Text style={meta}>{service.status}</Text>
                    {expanded === service.id ? <ChevronDown size={16} color={theme.textMuted} /> : <ChevronRight size={16} color={theme.textMuted} />}
                </View>
                <Text style={meta}>{[service.lastSuccess ? findingTime(service.lastSuccess) : 'No successful backup', service.latestSize, service.latestDuration].filter(Boolean).join(' · ')}</Text>
                {service.scheduleEnabled === false ? <Text style={meta}>Paused</Text> : !!service.nextBackup && <Text style={meta}>Next · {findingTime(service.nextBackup)}</Text>}
            </Pressable>
            {service.currentOperation && <Text style={meta}>{service.currentOperation.kind} · {service.currentOperation.stage}</Text>}
            {expanded === service.id && <>
                {!!service.latestVerifiedAt && <Text style={meta}>Verified · {findingTime(service.latestVerifiedAt)}</Text>}
                {!service.nextBackup && service.scheduleEnabled !== false && <Text style={meta}>No scheduled run</Text>}
                {service.lastAttempt && <Text style={meta}>Attempt · {findingTime(service.lastAttempt)}</Text>}
                {service.lastFailure && <Text style={meta}>Previous failure · {findingTime(service.lastFailure)}</Text>}
                <Text selectable style={meta}>{[service.schedule, service.scheduleTimezone, service.retention, service.storageTarget, service.latestFile,
                    service.latestChecksum && 'SHA-256 · ' + service.latestChecksum, service.releaseCommit && 'Release · ' + service.releaseCommit].filter(Boolean).join('\n')}</Text>
                {service.retentionOutcome && <Text style={meta}>{service.retentionOutcome.examined} examined · {service.retentionOutcome.deleted} deleted · {findingTime(service.retentionOutcome.cutoffAt)}</Text>}
            </>}
        </GlassCard>)}
        {action && <BackupActions key={JSON.stringify([action, file, reviewEpoch])} action={action} dashboard={page} file={file} disabled={disabled} reviewEpoch={reviewEpoch} onRun={(draft, reviewed) => { setAction(null); void run(draft, reviewed) }} />}
        <BackupFiles files={page.files} selected={file} onSelect={value => { if (!writing.current && !loading) { setFile(value); setReviewEpoch(++epoch.current); scroll.current?.scrollTo({ y: 0, animated: false }) } }} />
        <BackupHistory operations={page.backups.flatMap(service => service.operations)} />
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Backup information is unavailable. Refresh to try again.' }
