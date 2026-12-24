import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, AppState, FlatList, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen, SectionTitle } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { loadTiCollectionRuns, mergeTiRuns, tiRunTotals, TiRunsAccessError, tiRunsAccountKey, type TiCollectionRunsPage } from '../lib/ti-runs'

type Mode = 'refresh' | 'pull' | 'more'
export function TiCollectionRunsScreen({ settings }: { settings: AppSettings }) {
    return <TiCollectionRunsWorkspace key={tiRunsAccountKey(settings)} settings={settings} />
}

function TiCollectionRunsWorkspace({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme(), focused = useIsFocused()
    const [foreground, setForeground] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive')
    const [data, setData] = useState<TiCollectionRunsPage | null>(null)
    const [pending, setPending] = useState<Mode | null>(null)
    const [error, setError] = useState(''), [moreError, setMoreError] = useState('')
    const loaded = useRef<TiCollectionRunsPage | null>(null), read = useRef<AbortController | null>(null)
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 19 }
    const totals = useMemo(() => tiRunTotals(data?.runs ?? []), [data])

    const load = useCallback(async (mode: Mode) => {
        if (!focused || !foreground || (read.current && mode !== 'pull')) return
        const page = mode === 'more' ? loaded.current?.nextPage : 1
        if (!page) return
        read.current?.abort()
        const controller = new AbortController()
        read.current = controller
        setPending(mode)
        try {
            const result = await loadTiCollectionRuns(settings, page, controller.signal)
            if (controller.signal.aborted) return
            loaded.current = mergeTiRuns(loaded.current, result)
            setData(loaded.current)
            setError('')
            if (mode !== 'refresh' || !loaded.current.nextPage) setMoreError('')
        } catch (cause) {
            if (controller.signal.aborted) return
            const message = cause instanceof Error ? cause.message : 'Collection history is unavailable.'
            if (cause instanceof TiRunsAccessError) {
                loaded.current = null
                setData(null); setMoreError(''); setError(message)
            } else if (mode === 'more') setMoreError(message)
            else setError(message)
        } finally {
            if (read.current === controller) { read.current = null; setPending(null) }
        }
    }, [settings, focused, foreground])

    useEffect(() => {
        const listener = AppState.addEventListener('change', state => setForeground(state === 'active'))
        return () => listener.remove()
    }, [])
    useEffect(() => {
        if (!focused || !foreground) return
        void load('refresh')
        const timer = setInterval(() => void load('refresh'), 30_000)
        return () => { clearInterval(timer); read.current?.abort(); read.current = null }
    }, [focused, foreground, load])

    return <Screen title='TI collection' scroll={false} contentStyle={{ paddingBottom: 0, paddingHorizontal: 0 }}>
        <FlatList data={data?.runs ?? []} keyExtractor={run => run.id}
            style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 168, gap: 12 }}
            showsVerticalScrollIndicator indicatorStyle={theme.isLight ? 'black' : 'white'}
            maintainVisibleContentPosition={{ minIndexForVisible: 1, autoscrollToTopThreshold: 32 }}
            refreshing={pending === 'pull'} onRefresh={() => void load('pull')}
            onEndReachedThreshold={0.75} onEndReached={() => { if (!moreError) void load('more') }}
            ListHeaderComponent={<View style={{ gap: 12 }}>
                {!!error && <InlineNotice message={error} />}
                {data && <GlassCard style={{ gap: 12 }}>
                    <SectionTitle title={`${data.total.toLocaleString()} total runs`} />
                    <View style={{ flexDirection: 'row', gap: 5 }}>
                        {Object.entries(totals).map(([label, value]) => <View key={label}
                            style={{ flex: label === 'Completed' ? 1.32 : label === 'Captures' ? 1.12 : 1, minWidth: 0, gap: 5,
                                paddingVertical: 10, paddingHorizontal: 3, alignItems: 'center', borderWidth: 1,
                                borderColor: theme.surfaceBorderSoft, backgroundColor: theme.surfaceStrong, borderRadius: 14 }}>
                            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: theme.textMuted, fontSize: 12 }}>{label}</Text>
                            <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: theme.text, fontSize: 17, fontWeight: '700' }}>{value.toLocaleString()}</Text>
                        </View>)}
                    </View>
                </GlassCard>}
                {!!data?.runs.length && <Text style={meta}>{data.runs.length.toLocaleString()} runs loaded</Text>}
            </View>}
            ListEmptyComponent={pending === 'refresh' ? <ActivityIndicator accessibilityLabel='Loading runs' color={theme.accent} />
                : data && !error ? <Text style={meta}>No collection runs recorded.</Text> : null}
            ListFooterComponent={pending === 'more' ? <ActivityIndicator accessibilityLabel='Loading more runs' color={theme.accent} />
                : moreError ? <View style={{ gap: 8 }}><InlineNotice message={moreError} />
                    <PillButton label='Retry loading more runs' onPress={() => void load('more')} /></View> : null}
            renderItem={({ item: run }) => <GlassCard style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                    <Text numberOfLines={2} style={{ flex: 1, color: theme.text, fontSize: 15, fontWeight: '700' }}>{run.sourceName}</Text>
                    <Text style={{ color: run.status === 'failed' ? theme.danger : run.status === 'completed' ? theme.success : theme.accent, fontSize: 12, fontWeight: '700', textTransform: 'uppercase' }}>{run.status}</Text>
                </View>
                <Text style={meta}>{run.sourceFamily} · {run.trigger} · {formatDate(run.startedAt)}</Text>
                <Text style={meta}>{run.captures.toLocaleString()} captures · {run.screenshots.toLocaleString()} screenshots · {run.rows.toLocaleString()} rows</Text>
                {!!run.finishedAt && <Text style={meta}>Finished {formatDate(run.finishedAt)}</Text>}
            </GlassCard>} />
    </Screen>
}

function formatDate(value: string) {
    const date = new Date(value)
    return Number.isFinite(date.getTime()) ? date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Oslo' }) : 'not recorded'
}
