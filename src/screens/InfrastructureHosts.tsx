import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { Info, KeyRound, Terminal } from 'lucide-react-native'
import type { AppSettings } from '../types'
import { accountToolKey, loadHostAccess } from '../lib/account-system-tools'
import { openHostConsole } from '../lib/host-console'
import { TerminalSurface } from '../features/terminal/TerminalSurface'
import type { TerminalChannel } from '../features/terminal/channel'
import { useRefreshOnReentry } from '../hooks/useRefreshOnReentry'
import { GlassCard, InlineNotice, PillButton, useBottomBarRefreshReporter } from '../components/ui'
import { useAppTheme } from '../theme/context'

type HostAccess = Awaited<ReturnType<typeof loadHostAccess>>
export type InfrastructureHost = HostAccess['hosts'][number]

export function InfrastructureHosts({ settings, search = '', status = '', selectedHostId, onOpenHostDetails }: { settings: AppSettings; search?: string; status?: string; selectedHostId?: string; onOpenHostDetails?: (id: string) => void }) {
    return <InfrastructureHostsForAccount key={accountToolKey(settings)} settings={settings} search={search} status={status} selectedHostId={selectedHostId} onOpenHostDetails={onOpenHostDetails} />
}

function InfrastructureHostsForAccount({ settings, search, status, selectedHostId, onOpenHostDetails }: { settings: AppSettings; search: string; status: string; selectedHostId?: string; onOpenHostDetails?: (id: string) => void }) {
    const theme = useAppTheme()
    const [data, setData] = useState<HostAccess | null>(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [expandedHost, setExpandedHost] = useState('')
    const [detailsHost, setDetailsHost] = useState('')
    const [consoleHost, setConsoleHost] = useState<string>('')
    const [channel, setChannel] = useState<(TerminalChannel & { close(): void }) | null>(null)
    const refreshSource = useId()
    const reportRefreshState = useBottomBarRefreshReporter()
    const request = useRef<AbortController | null>(null)
    const run = useCallback(() => {
        request.current?.abort()
        const controller = new AbortController()
        request.current = controller
        setLoading(true); setError('')
        void loadHostAccess(settings, controller.signal).then(value => {
            if (request.current === controller) setData(value)
        }).catch(cause => {
            if (request.current !== controller) return
            setError(cause instanceof Error ? cause.message : 'Unable to load hosts.')
            if (cause && typeof cause === 'object' && 'status' in cause && [401, 403].includes(Number(cause.status))) setData(null)
        }).finally(() => {
            if (request.current === controller) { request.current = null; setLoading(false) }
        })
    }, [settings])
    useEffect(() => {
        run()
        return () => { request.current?.abort(); request.current = null }
    }, [run])
    useEffect(() => {
        reportRefreshState?.(refreshSource, loading)
        return () => reportRefreshState?.(refreshSource, false)
    }, [reportRefreshState, refreshSource, loading])
    useRefreshOnReentry(run, Boolean(settings.authToken && settings.userId))
    useEffect(() => () => channel?.close(), [channel])

    const showConsole = (id: string) => {
        channel?.close()
        setError('')
        try {
            const next = openHostConsole(settings, id)
            setChannel(next)
            setConsoleHost(id)
        } catch (cause) {
            setError(cause instanceof Error ? cause.message : 'Unable to open this host console.')
            setConsoleHost('')
        }
    }
    const closeConsole = () => { channel?.close(); setChannel(null); setConsoleHost('') }
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 20 }
    const detail = (label: string, value: string) => <View key={label} style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text style={{ color: theme.textMuted, fontSize: 13 }}>{label}</Text>
        <Text selectable style={{ color: theme.text, fontSize: 15, fontWeight: '600', lineHeight: 20 }}>{value || 'Not reported'}</Text>
    </View>
    const needle = search.trim().toLocaleLowerCase()
    const hosts = data?.hosts.filter(host => {
        const queryMatches = !needle || [host.name, host.address, host.username, host.hostname, host.operatingSystem, host.status].some(value => String(value || '').toLocaleLowerCase().includes(needle))
        const statusMatches = !status || status === 'running' && host.status === 'online' || status === 'stopped' && host.status === 'offline'
        return queryMatches && statusMatches
    }) || []
    const displayedHosts = selectedHostId ? data?.hosts.filter(host => host.id === selectedHostId) || [] : hosts
    const filteredHosts = Boolean(needle || status)

    return <View style={{ gap: 10 }}>
        <Text accessibilityRole='header' style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Hosts</Text>
        {!!error && <InlineNotice message={error} tone='error' />}
        {loading && !data && <Text style={text}>Loading accessible hosts…</Text>}
        {data?.hosts.length === 0 && <Text style={text}>No hosts are currently available to this account.</Text>}
        {filteredHosts && data && data.hosts.length > 0 && hosts.length === 0 && <Text style={text}>No hosts match these filters.</Text>}
        {displayedHosts.map(host => <GlassCard key={host.id} style={{ gap: 14, padding: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Pressable accessibilityRole='button' accessibilityLabel={`Open ${host.name} details`} onPress={() => onOpenHostDetails?.(host.id)} style={{ flex: 1, minHeight: 40, justifyContent: 'center' }}><Text accessibilityRole='header' style={{ color: theme.text, fontSize: 21, fontWeight: '700' }}>{host.name}</Text></Pressable>
                <Pressable accessibilityRole='button' accessibilityLabel={`Open ${host.name} host console`} disabled={Boolean(settings.impersonationToken || settings.impersonatingUserId)} onPress={() => showConsole(host.id)} style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.backgroundRaised, opacity: pressed ? 0.7 : 1 })}>
                    <Terminal size={19} color={theme.textMuted} />
                </Pressable>
                <Pressable accessibilityRole='button' accessibilityLabel={`${expandedHost === host.id ? 'Hide' : 'Show'} SSH users for ${host.name}`} accessibilityState={{ expanded: expandedHost === host.id }} onPress={() => setExpandedHost(current => current === host.id ? '' : host.id)} style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.backgroundRaised, opacity: pressed ? 0.7 : 1 })}>
                    <KeyRound size={19} color={expandedHost === host.id ? theme.accent : theme.textMuted} />
                </Pressable>
                <Pressable accessibilityRole='button' accessibilityLabel={`${detailsHost === host.id ? 'Hide' : 'Show'} connection details for ${host.name}`} accessibilityState={{ expanded: detailsHost === host.id }} onPress={() => setDetailsHost(current => current === host.id ? '' : host.id)} style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.backgroundRaised, opacity: pressed ? 0.7 : 1 })}>
                    <Info size={19} color={detailsHost === host.id ? theme.accent : theme.textMuted} />
                </Pressable>
            </View>
            <Pressable accessibilityRole='button' accessibilityLabel={`Open ${host.name} details`} onPress={() => onOpenHostDetails?.(host.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: host.status === 'online' ? theme.success : host.status === 'offline' ? theme.danger : theme.textSoft }} />
                <Text style={{ ...text, color: host.status === 'online' ? theme.success : host.status === 'offline' ? theme.danger : theme.textMuted }}>{host.status === 'online' ? 'Online' : host.status === 'offline' ? 'Offline' : 'Status not reported'}</Text>
            </Pressable>
            {(detailsHost === host.id || selectedHostId === host.id) && <>
                <View style={{ height: 1, backgroundColor: theme.surfaceBorderSoft }} />
                <View style={{ flexDirection: 'row', gap: 18 }}>
                    {detail('Address', host.address)}
                    {detail('SSH user', host.username)}
                </View>
                <View style={{ flexDirection: 'row', gap: 18 }}>
                    {detail('Hostname', host.hostname)}
                    {detail('Operating system', host.operatingSystem)}
                </View>
            </>}
            {expandedHost === host.id && <View style={{ gap: 8, paddingTop: 10, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                <Text style={{ color: theme.text, fontSize: 14, fontWeight: '700' }}>Users with SSH keys</Text>
                {!data?.users.length && <Text style={text}>No SSH keys reported.</Text>}
                {data?.users.map(user => <View key={user.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ color: theme.text, fontSize: 13, flex: 1 }}>{user.name} · @{user.username}{user.id === settings.userId ? ' · You' : ''}</Text>
                    <Text style={{ color: theme.textMuted, fontSize: 12 }}>{user.keyCount === null ? 'Count unavailable' : `${user.keyCount} ${user.keyCount === 1 ? 'key' : 'keys'}`}</Text>
                </View>)}
            </View>}
            {consoleHost === host.id && channel && <View style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: theme.text, fontWeight: '700' }}>{host.name} console</Text>
                    <PillButton small label='Close console' onPress={closeConsole} />
                </View>
                <TerminalSurface channel={channel} active onFailure={() => { channel.close(); setError('Host console display stopped. Reopen the console to reconnect.') }} />
            </View>}
        </GlassCard>)}
    </View>
}
