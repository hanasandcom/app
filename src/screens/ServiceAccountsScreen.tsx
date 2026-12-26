import { ArrowDownAZ, Ban, Trash2, CalendarDays, Clock, KeyRound, Pencil, ArrowDownZA, ChevronLeft, ChevronRight, Search, SearchX, SquareTerminal, X } from 'lucide-react-native'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { findingTime } from '../lib/findings'
import { CompactTabs, IconAction, Metric } from '../components/CompactControls'
import { Text } from '../components/LocalizedText'
import { useAppTheme } from '../theme/context'
import { useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { serviceAccountServices, type Services } from '../features/service-accounts/api'
import { accountRows, own, sessionScope } from '../features/service-accounts/model'
import { useAccounts } from '../features/service-accounts/useAccounts'
import { AccountEditor } from '../features/service-accounts/AccountEditor'
import { AccountField, AccountText } from '../features/service-accounts/ui'
export type ServiceAccountsScreenProps = { settings: AppSettings; services?: Services }
export function ServiceAccountsScreen(props: ServiceAccountsScreenProps) { return <AccountWorkspace key={sessionScope(props.settings)} {...props} /> }
function AccountWorkspace({ settings, services: injected }: ServiceAccountsScreenProps) {
    const services = useMemo(() => injected || serviceAccountServices, [injected]), w = useAccounts(settings, services)
    const [query, setQuery] = useState(''), [order, setOrder] = useState<'asc' | 'desc'>('asc'), [revoked, setRevoked] = useState(false)
    const [editing, setEditing] = useState(false), [expanded, setExpanded] = useState('')
    const [selected, setSelected] = useState(''), [limit, setLimit] = useState(30)
    const g = w.controller.generation, current = w.directory?.accounts.find(account => account.id === selected)
    const visible = w.directory ? accountRows(w.directory, query, order, revoked) : []
    const change = (run: () => void) => { if (w.controller.idle(g)) run() }
    const navigate = (id: string) => { if (w.controller.navigate(g)) { setEditing(false); setExpanded(''); setSelected(id); w.clearPrivate(); w.publish() } }
    const [search, setSearch] = useState(false)
    const theme = useAppTheme()
    const EmptyIcon = query.trim() ? SearchX : SquareTerminal
    const empty = w.directory && !visible.length && !w.error && !selected
    const refresh = useScreenRefresh(w.controller.reading, !w.visible || !!w.secret || !w.controller.idle(g), () => void w.refresh(g, true),
        selected || search || w.controller.unknown ? undefined : () => void w.refresh(g, false))
    const icon = { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center', justifyContent: 'center' } as const
    return <Screen title='Service accounts' {...refresh}
        left={selected ? <Pressable accessibilityLabel='Back to accounts' accessibilityRole='button' hitSlop={8} onPress={() => navigate('')}><ChevronLeft color={theme.text} size={22} /></Pressable> : undefined}
        right={!selected && <View key={g} style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable accessibilityRole='button' accessibilityLabel={search ? 'Close search' : 'Search accounts'} style={icon} onPress={() => change(() => { setSearch(!search); setQuery(''); setLimit(30) })}>
                {search ? <X color={theme.text} size={19} /> : <Search color={theme.text} size={19} />}
            </Pressable>
            <Pressable accessibilityRole='button' accessibilityLabel={order === 'asc' ? 'Sort descending' : 'Sort ascending'} style={icon} onPress={() => change(() => setOrder(order === 'asc' ? 'desc' : 'asc'))}>
                {order === 'asc' ? <ArrowDownAZ color={theme.text} size={19} /> : <ArrowDownZA color={theme.text} size={19} />}
            </Pressable>
        </View>}
        onScroll={({ nativeEvent: e }) => { if (!selected && limit < visible.length && e.contentOffset.y + e.layoutMeasurement.height >= e.contentSize.height - 300) setLimit(limit + 30) }}>
        <View key={`account-controls:${g}`} style={{ gap: 12, flexGrow: empty ? 1 : 0 }}>
            {!!w.error && <InlineNotice message={w.error} tone='error' />}{!!w.message && <InlineNotice message={w.message} />}
            {!own(settings) && <InlineNotice message='Changing service accounts is unavailable during impersonation.' />}
            {w.access?.canRead && !w.access.canWrite && <InlineNotice message='Read-only access. Current Hanasand owner, admin or editor access is required for changes.' />}
            {w.controller.writing && <InlineNotice message='A reviewed operation is in progress. Leaving may require manual outcome reconciliation.' />}
            {w.controller.unknown && <GlassCard>
                <AccountText strong>Uncertain {w.controller.unknown.action}</AccountText>
                <AccountText>{w.controller.unknown.action === 'create' ? 'Creation may have succeeded. Review the complete list before creating another account. A lost once-only key cannot be recovered; revoke an unwanted account explicitly.' : `Review ${w.controller.unknown.target}, its active state and retained key history.`} Refresh explicitly; no automatic retry has been made. Acknowledging permits a new reviewed action and does not establish the earlier outcome.</AccountText>
                <PillButton label='Acknowledge reviewed current accounts' disabled={!w.controller.canAcknowledge} onPress={() => { const token = w.controller.unknown?.token; if (token && w.controller.acknowledge(g, token)) w.publish() }} />
            </GlassCard>}
            {!selected && <>
                {search && <AccountField label='Search accounts and scopes' value={query} onChange={value => change(() => { setQuery(value); setLimit(30) })} enabled={w.controller.idle(g)} max={300} />}
                <CompactTabs labels={['Active', 'All accounts']} selected={revoked ? 1 : 0} onSelect={index => change(() => { setRevoked(index === 1); setLimit(30) })} />
                {empty && <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 28, gap: 10 }}>
                    <EmptyIcon size={36} strokeWidth={1.5} color={theme.textMuted} />
                    <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 17, fontWeight: '600', textAlign: 'center' }}>
                        {query.trim() ? 'No results' : revoked ? 'No service accounts' : 'No active accounts'}
                    </Text>
                </View>}
                {!!visible.length && <GlassCard style={{ gap: 0, paddingVertical: 4 }}>
                    {visible.slice(0, limit).map((account, i) => <Pressable key={account.id} accessibilityRole='button' disabled={!w.controller.idle(g)} onPress={() => navigate(account.id)}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderColor: theme.surfaceBorderSoft }}>
                        <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>{account.name}</Text>
                        {!account.active && <Metric icon={account.deletionAt ? Trash2 : Ban} label={account.deletionAt ? 'Scheduled deletion' : 'Revoked'} value={account.deletionAt ? findingTime(account.deletionAt).split(' ')[0] : account.revokedAt ? findingTime(account.revokedAt).split(' ')[0] : 'Revoked'} />}
                        <ChevronRight color={theme.textMuted} size={16} />
                    </Pressable>)}
                </GlassCard>}
            </>}
            {current && <GlassCard style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View accessibilityLabel={current.active ? 'Active' : 'Revoked'} accessible style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: current.active ? theme.success : theme.danger }} />
                    <View style={{ flex: 1 }}><AccountText strong>{current.name}</AccountText></View>
                    {current.active && <IconAction icon={editing ? X : Pencil} label={editing ? 'Close editor' : 'Edit account'} disabled={!w.writable} onPress={() => setEditing(!editing)} />}
                    {current.active && <IconAction icon={Ban} label='Review revocation' danger disabled={!w.writable} onPress={() => w.request(g, 'revoke', current.id, `Revoke ${current.name} (${current.id})? All its API keys and sessions will be revoked. Account deletion will be scheduled in 30 days.`, async (op, grant) => (await services.revokeAccount(settings, grant.access, current.id, op.signal)).message)} />}
                </View>
                {!!current.description && <AccountText>{current.description}</AccountText>}
                {!!current.createdAt && <Metric icon={CalendarDays} label='Created' value={findingTime(current.createdAt)} />}
                {!current.active && <Metric icon={Trash2} label='Deletion' value={current.deletionAt ? 'Scheduled ' + findingTime(current.deletionAt) : 'No deletion scheduled'} />}
                {editing && <AccountText>{current.id}</AccountText>}
                {current.keys.map(key => <View key={key.id} style={{ gap: 6, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft, paddingTop: 10 }}>
                    <Pressable accessibilityRole='button' accessibilityState={{ expanded: expanded === key.id }}
                        onPress={() => setExpanded(expanded === key.id ? '' : key.id)} style={{ minHeight: 44, gap: 6 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <KeyRound accessibilityLabel={key.enabled ? 'Enabled' : 'Disabled'} color={key.enabled ? theme.success : theme.textMuted} size={16} />
                            <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>{key.prefix}</Text>
                            <ChevronRight size={16} color={theme.textMuted} style={{ transform: [{ rotate: expanded === key.id ? '90deg' : '0deg' }] }} />
                        </View>
                        <Metric icon={Clock} label='Last used' value={key.lastUsedAt ? 'Last used ' + findingTime(key.lastUsedAt) : 'Never used'} />
                    </Pressable>
                    {expanded === key.id && <>
                        <AccountText>{key.enabled ? 'Enabled' : 'Disabled'}{key.createdAt && ' · Created ' + findingTime(key.createdAt)}</AccountText>
                        {key.scopes.map(scope => <AccountText key={`${scope.method} ${scope.route}`}>{scope.method} {scope.route}{!scope.enabled ? ' · Disabled scope' : ''}{scope.label ? ` · ${scope.label}` : ''}</AccountText>)}
                    </>}
                </View>)}
            </GlassCard>}
        </View>
        {!!selected && editing && <AccountEditor key={selected} settings={settings} services={services} workspace={w} account={current} target={selected} />}
        {!!selected && !current && <InlineNotice message='The selected account is unavailable in the current list. Refresh before changing it.' />}
        {!!w.secret && <GlassCard key={`once-key:${g}`}>
            <AccountText strong>Save this key now</AccountText><AccountText>This key is shown once. Store it securely before refreshing or changing selection. It also clears when leaving or backgrounding. Send it in the X-API-Key request header.</AccountText>
            <AccountText>{w.secret}</AccountText>
            <PillButton label='Dismiss key' onPress={() => { if (w.controller.idle(g)) w.clearPrivate() }} />
        </GlassCard>}
    </Screen>
}
