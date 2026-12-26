import { useVisibleMinute } from '../hooks/useVisibleMinute'
import { useVisibleSignal } from '../hooks/useVisibleRequests'
import { nearEnd } from '../lib/near-end'
import { Clock, Shield, PackageCheck } from 'lucide-react-native'
import { ListActions, CompactTabs, Metric } from '../components/CompactControls'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { feedDate } from '../lib/feed-date'
import { useEffect, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { Alert, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { accountToolKey, loadHostUpdates, packageGroups, type HostUpdates, type UpdateHost } from '../lib/account-system-tools'
import { GlassCard, InlineNotice, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'

export function HostUpdatesScreen({ settings }: { settings: AppSettings }) { return <AccountHostUpdates key={accountToolKey(settings)} settings={settings} /> }
function AccountHostUpdates({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme()
    const [host, setHost] = useState<UpdateHost>('inspur')
    const [reports, setReports] = useState<Partial<Record<UpdateHost, HostUpdates>>>({})
    const data = reports[host]
    const [search, setSearch] = useState(false)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    const visible = useVisibleSignal()
    const now = useVisibleMinute(visible)
    const date = (value: string) => feedDate(value, now, settings.language) || 'Not reported'
    const [revision, setRevision] = useState(0)
    const [view, setView] = useState<'pending' | 'history' | 'installed'>('pending')
    const [query, setQuery] = useState('')
    const [limit, setLimit] = useState(30)
    useEffect(() => {
        if (!visible || visible.aborted) return
        const controller = new AbortController()
        const cancel = () => controller.abort()
        visible.addEventListener('abort', cancel)
        const timeout = setTimeout(cancel, 15000)
        let current = true
        setLoading(true); setError('')
        void loadHostUpdates(settings, host, controller.signal).then(value => { if (current && !visible.aborted) setReports(prev => ({ ...prev, [host]: value })) })
            .catch(cause => { if (current && !visible.aborted) setError(controller.signal.aborted ? 'The host took too long to respond. Refresh to try again.' : cause instanceof Error ? cause.message : 'Unable to load host updates.') })
            .finally(() => { if (current && !visible.aborted) setLoading(false); clearTimeout(timeout) })
        return () => { current = false; visible.removeEventListener('abort', cancel); cancel(); clearTimeout(timeout) }
    }, [visible, host, revision])
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 21 }
    const heading = { color: theme.text, fontSize: 17, fontWeight: '700' as const }
    const pending = data?.pending.filter(item => `${item.name} ${item.version} ${item.security ? 'security' : 'regular'}`.toLowerCase().includes(query.toLowerCase().trim())) || []
    const installed = data?.installed.filter(item => `${item.name} ${item.version}`.toLowerCase().includes(query.toLowerCase().trim())) || []
    const history = data?.history.filter(item => `${item.status} ${item.packages.join(' ')} ${item.error}`.toLowerCase().includes(query.toLowerCase().trim())) || []
    const visibleCount = view === 'pending' ? pending.length : view === 'installed' ? installed.length : history.length
    const refresh = () => setRevision(value => value + 1)
    const pull = useScreenRefresh(loading, false, refresh, refresh)
    const tabs = ['pending', 'history', 'installed'] as const
    return <Screen title='Host updates' onScroll={event => {
        if (visibleCount > limit && nearEnd(event)) setLimit(limit + 30)
    }} {...pull} right={<ListActions search='Search updates' open={search} toggle={() => { setQuery(''); setSearch(!search) }} />}
    belowHeader={search && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
        <VoiceTextInput autoFocus accessibilityLabel='Search updates' value={query} onChangeText={value => { setQuery(value); setLimit(30) }}
            placeholder='Package or status' placeholderTextColor={theme.textSoft} autoCapitalize='none' autoCorrect={false}
            style={{ minHeight: 44, color: theme.text, borderColor: theme.surfaceBorderSoft, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12 }} />
    </View>}>
        <CompactTabs labels={['Inspur', 'OVH']} selected={host === 'inspur' ? 0 : 1} onSelect={i => { setHost(i ? 'ovhcloud' : 'inspur'); setLimit(30) }} />
        {!!error && <InlineNotice message={error} />}
        {data && <>
            {!!data.error && <InlineNotice message={data.error} />}
            <CompactTabs labels={['Pending', 'History', 'Installed'].map((name, i) => data[tabs[i]].length ? name + ' · ' + data[tabs[i]].length : name)}
                selected={tabs.indexOf(view)} onSelect={i => { setView(tabs[i]); setQuery(''); setLimit(30) }} />
            <GlassCard style={{ gap: 12 }}>
                {view === 'installed' && !!data.lastUpdateAt && <Metric icon={PackageCheck} label='Last installed' value={date(data.lastUpdateAt)} />}
                {!visibleCount && <Text style={text}>{query ? 'No matching records.' : view === 'pending' ? data.status === 'unknown' ? 'No verified package report yet.' : 'No pending packages reported.' : `No ${view} reported.`}</Text>}
                {view === 'pending' && packageGroups(pending.slice(0, limit), data.policy.delayHours, now.getTime()).map((group, index) =>
                    <View key={index} style={{ gap: 8 }}>
                        <Pressable accessibilityRole='button' accessibilityLabel={'Package version ' + group.version} onPress={() => Alert.alert('Package version', group.version)}>
                            <Text style={[text, { fontSize: 13 }]}>{group.version.replace(/^\d+:/, '').split('-')[0]}</Text>
                        </Pressable>
                        {group.names.map((name, i) => <Text selectable key={i} style={{ color: theme.text, fontSize: 15, fontWeight: '600',
                            paddingTop: i ? 8 : 0, borderTopWidth: i ? 0.5 : 0, borderColor: theme.surfaceBorderSoft }}>{name}</Text>)}
                        <Pressable accessibilityRole='button' accessibilityLabel={'Update delay: ' + group.timing} onPress={() => {
                            const item = pending.find(item => item.name === group.names[0])
                            const delay = data.policy.delayHours
                            const eligible = item?.firstSeen != null && delay != null ? item.firstSeen * 1000 + delay * 3600000 : null
                            const elapsed = item?.firstSeen != null ? Math.max(0, (now.getTime() - item.firstSeen * 1000) / 3600000) : null
                            const timing = eligible != null ? `\n\nEligible: ${new Date(eligible).toLocaleString()}${elapsed != null ? `\nElapsed: ${Math.floor(elapsed)} hours\nRemaining: ${Math.max(0, Math.ceil((eligible - now.getTime()) / 3600000))} hours` : ''}` : '\n\nTiming has not been reported by this host.'
                            Alert.alert('Update delay', item?.security ? 'Security updates follow the host’s immediate installation policy.' : `Regular updates are held for ${delay ?? 'the configured number of'} hours before automatic installation to reduce supply-chain exposure. This delay does not guarantee that an update is safe.${timing}`)
                        }}><Metric icon={Clock} label='Update delay' value={group.timing.replace(/(\d+) of (\d+) hours elapsed/, '$1/$2h')} /></Pressable>
                    </View>)}
                {view === 'installed' && installed.slice(0, limit).map((item, index) => <View key={`${item.name}:${index}`} style={{ gap: 5 }}><Text selectable style={heading}>{item.name}</Text><Text selectable style={text}>{item.version || 'Version not reported'}</Text></View>)}
                {view === 'history' && history.slice(0, limit).map((item, index) => <View key={`${item.id}:${index}`} style={{ gap: 5 }}><Text style={heading}>{date(item.occurredAt)} · {item.status || 'Unknown'}</Text><Text selectable style={text}>{item.packages.length ? item.packages.join(', ') : 'No installed packages reported.'}</Text>{!!item.error && <InlineNotice message={item.error} />}</View>)}
            </GlassCard>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                {!!data.checkedAt && <View accessible accessibilityLabel={'Last checked ' + date(data.checkedAt)} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Clock size={12} color={theme.textSoft} /><Text style={{ color: theme.textSoft, fontSize: 12 }}>{date(data.checkedAt)}</Text>
                </View>}
                {!!data.pending.some(item => item.security) && <Metric icon={Shield} label='Security updates' value={data.pending.filter(item => item.security).length} />}
            </View>
        </>}
    </Screen>
}
