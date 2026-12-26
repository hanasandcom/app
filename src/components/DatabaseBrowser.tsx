import { DatabaseEngineIcon } from './DatabaseEngineIcon'
import { ReadRetry } from './ReadRetry'
import { usePageReady } from './usePageReady'
import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Database, Hash, Table2 } from 'lucide-react-native'
import { IconAction, ListActions } from './CompactControls'
import { ActivityIndicator, Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { Text } from './LocalizedText'
import type { AppSettings } from '../types'
import { DatabaseError, browseDatabase, databaseBytes, type DatabaseInstance, type DatabaseItem, type DatabasePage } from '../lib/database-operations'
import { GlassCard, InlineNotice } from './ui'
import { DatabaseInput, DatabaseRows } from './DatabaseQuery'
import { useAppTheme } from '../theme/context'

export function DatabaseBrowser({ settings, instances, stale, signal }: { settings: AppSettings; instances: DatabaseInstance[]; stale: boolean; signal: AbortSignal }) {
    const theme = useAppTheme(), [selection, setSelection] = useState<{ instance: string; database: string } | null>(null)
    const [items, setItems] = useState<DatabaseItem[]>([]), [item, setItem] = useState<DatabaseItem | null>(null), [page, setPage] = useState<DatabasePage | null>(null)
    const [search, setSearch] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [count, setCount] = useState<number | null>(null)
    const epoch = useRef(0), pending = useRef<AbortController | null>(null)
    const [searchOpen, setSearchOpen] = useState(false)
    const [contentsCursor, setContentsCursor] = useState<string | null>(null)
    const { height } = useWindowDimensions()
    const [retry, setRetry] = useState<'contents' | 'rows' | 'count' | null>(null)
    const row = { flexDirection: 'row', alignItems: 'center', gap: 8 } as const
    const meta = { color: theme.textMuted, fontSize: 13 }
    const disabled = busy || stale || signal.aborted
    const resume = useRef<{ mode: 'contents' | 'rows' | 'count'; cursor?: string } | null>(null)
    // The parent remounts this browser when the account or workspace changes.
    // A focus change only interrupts the active read.
    useEffect(() => {
        const cancel = () => {
            epoch.current++
            pending.current?.abort()
            pending.current = null
            setBusy(false)
        }
        signal.addEventListener('abort', cancel)
        return () => {
            signal.removeEventListener('abort', cancel)
            cancel()
        }
    }, [signal])
    useEffect(() => {
        const interrupted = resume.current
        if (interrupted && selection && !disabled && !pending.current) {
            void load(selection, item, interrupted.mode, interrupted.cursor)
        }
    }, [signal, disabled, selection, item])
    async function load(selected: { instance: string; database: string }, table: DatabaseItem | null, mode: 'contents' | 'rows' | 'count', cursor?: string) {
        if (stale || signal.aborted || pending.current) return
        const current = ++epoch.current; const controller = new AbortController(); pending.current = controller
        resume.current = { mode, cursor }
        setBusy(true); setError(''); setRetry(null)
        try {
            const value = await browseDatabase(settings, { ...selected, mode, ...(table ? { schema: table.schema, table: table.name } : {}), ...(cursor ? { cursor } : {}) }, controller.signal)
            if (controller.signal.aborted || signal.aborted || current !== epoch.current) return
            if (mode === 'count') setCount(value.totalRows ?? null)
            else if (mode === 'contents') { setContentsCursor(value.nextCursor); setItems(previous => cursor ? [...previous, ...(value.items || [])] : value.items || []) }
            else setPage(previous => cursor ? { ...value, rows: [...(previous?.rows || []), ...(value.rows || [])], fields: [...new Set([...(previous?.fields || []), ...(value.fields || [])])] } : value)
        } catch (cause) {
            if (!controller.signal.aborted && current === epoch.current) {
                if (cause instanceof DatabaseError && (cause.status === 401 || cause.status === 403)) {
                    setSelection(null); setItem(null); setPage(null); setItems([]); setSearch(''); setCount(null); setContentsCursor(null)
                    setError(cause.message)
                    return
                }
                setError(mode === 'count' ? 'Could not count rows.' : 'Could not load database results.')
                setRetry(mode)
            }
        } finally {
            if (current === epoch.current) { resume.current = null; pending.current = null; setBusy(false) }
        }
    }
    function back() {
        resume.current = null
        epoch.current++
        pending.current?.abort()
        pending.current = null
        setRetry(null)
        setBusy(false)
        setError('')
        setPage(null)
        setCount(null)
        if (item) setItem(null)
        else {
            setSelection(null)
            setItems([])
            setContentsCursor(null)
            setSearch('')
            setSearchOpen(false)
        }
    }
    function entry(name: string, detail: string, open: () => void) {
        const Icon = selection ? Table2 : Database
        return <Pressable key={name} accessibilityRole='button' disabled={disabled} onPress={open}
            style={({ pressed }) => [row, { minHeight: 44, opacity: pressed ? 0.6 : 1, borderBottomWidth: 1, borderColor: theme.surfaceBorderSoft }]}>
            <Icon size={16} color={theme.textMuted} />
            <Text style={{ flex: 1, color: theme.text }}>{name}</Text>
            {!!detail && <Text style={meta}>{detail}</Text>}
            <ChevronRight size={16} color={theme.textMuted} />
        </Pressable>
    }
    const cursor = item ? page?.nextCursor : contentsCursor
    const filter = item ? '' : search.trim().toLowerCase()
    const matches = filter ? items.filter(value => `${value.schema}.${value.name}`.toLowerCase().includes(filter)) : items
    const pageKey = cursor && !stale && !signal.aborted && !retry ? JSON.stringify([cursor, filter]) : null
    const ready = usePageReady(pageKey, !!filter || (item ? !page?.rows?.length : !matches.length))
    function results(children: React.ReactNode) {
        return <DatabaseResults key={item ? 'rows' : 'contents'} height={height * 0.5}
            pageKey={pageKey} empty={item ? !page?.rows?.length : !matches.length}
            more={selection && cursor && !disabled && ready
                ? () => void load(selection, item, item ? 'rows' : 'contents', cursor) : undefined}>
            {children}
        </DatabaseResults>
    }
    if (!selection) return <>
        {stale && <Text style={meta}>Inventory out of date</Text>}
        {!instances.length && <Text style={meta}>No databases</Text>}
        {instances.map(instance => <GlassCard key={instance.id} style={{ gap: 6 }}>
            <View accessible accessibilityLabel={[instance.id, instance.engine, instance.status].join(', ')} style={row}>
                <DatabaseEngineIcon engine={instance.engine} color={theme.textMuted} />
                <Text style={{ flex: 1, color: theme.text, fontSize: 16, fontWeight: '600' }}>{instance.id}</Text>
                <View style={{ width: 8, height: 8, borderRadius: 4,
                    backgroundColor: /^(healthy|online|running|up)$/i.test(instance.status) ? theme.success
                        : /^(unhealthy|offline|down|failed|error|stopped)$/i.test(instance.status) ? theme.danger : theme.textMuted }} />
            </View>
            {instance.databases.map(database => entry(database.name, database.sizeBytes == null ? '' : databaseBytes(database.sizeBytes), () => {
                const next = { instance: instance.id, database: database.name }
                setSelection(next)
                void load(next, null, 'contents')
            }))}
        </GlassCard>)}
    </>
    return <GlassCard style={{ gap: 12 }}>
        <View style={row}>
            {selection && <IconAction icon={ChevronLeft} label={item ? 'Back to tables' : 'Back to databases'} onPress={back} />}
            <View style={{ flex: 1 }}>
                <Text style={{ color: theme.text, fontWeight: '600', fontSize: 17 }}>{item?.name ?? selection?.database ?? 'Databases'}</Text>
                {selection && <Text style={meta}>{[selection.instance, item && selection.database, item?.schema].filter(Boolean).join(' / ')}</Text>}
            </View>
            {selection && !item && <ListActions search='Search tables or keys' open={searchOpen} toggle={() => { setSearch(''); setSearchOpen(!searchOpen) }} />}
            {item && selection && <IconAction icon={Hash} label='Count rows' disabled={disabled} onPress={() => void load(selection, item, 'count')} />}
        </View>
        {stale && <Text style={meta}>Inventory out of date</Text>}
        {item ? <>
            { (item.sizeBytes != null || count !== null) && <Text style={meta}>{[item.sizeBytes != null && databaseBytes(item.sizeBytes), count !== null && `${count.toLocaleString()} rows`].filter(Boolean).join(' · ')}</Text>}
            {page?.rows && results(<DatabaseRows rows={page.rows} fields={page.fields || item.columns || []} />)}
        </> : <>
            {searchOpen && <DatabaseInput autoFocus label='Search tables or keys' value={search} onChangeText={setSearch} />}
            {results(matches.map(value => entry([value.schema, value.name].filter(Boolean).join('.'), value.type || '', () => {
                setItem(value)
                void load(selection, value, 'rows')
            })))}
            {!matches.length && !cursor && !busy && !error && <Text style={meta}>{search ? 'No matches' : 'No tables or keys'}</Text>}
        </>}
        {(busy || (!!pageKey && !item && !matches.length)) && <ActivityIndicator accessibilityLabel='Loading database results' />}
        <InlineNotice message={error} />
        {selection && retry && <ReadRetry disabled={disabled}
            read={() => void load(selection, item, retry, retry === 'count' ? undefined : cursor ?? undefined)} />}
    </GlassCard>
}

// Keep the query tools below the browser reachable as results grow.
function DatabaseResults({ height, pageKey, empty, more, children }: {
    height: number; pageKey: string | null; empty: boolean; more?: () => void; children: React.ReactNode
}) {
    const viewport = useRef(0), content = useRef(0), position = useRef(0)
    const needsCheck = useRef(false)
    useEffect(() => { needsCheck.current = true }, [pageKey])
    function check() {
        if (!more || !needsCheck.current || (!empty && (!viewport.current || !content.current))) return
        needsCheck.current = false
        if (empty || content.current - position.current - viewport.current <= 80) more()
    }
    useEffect(check, [more])
    return <ScrollView nestedScrollEnabled keyboardShouldPersistTaps='handled' style={{ maxHeight: height }}
        scrollEventThrottle={100}
        onLayout={event => { viewport.current = event.nativeEvent.layout.height; needsCheck.current = true; check() }}
        onContentSizeChange={(_, size) => { content.current = size; needsCheck.current = true; check() }}
        onScroll={({ nativeEvent }) => {
            const y = Math.max(0, nativeEvent.contentOffset.y)
            const down = y > position.current
            position.current = y
            if (down) { needsCheck.current = true; check() }
        }}>
        {children}
    </ScrollView>
}
