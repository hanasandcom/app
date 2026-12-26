import { IconAction } from '../../components/CompactControls'
import { ChevronLeft, Info, Network, ChevronRight, Search, X, ArrowDownAZ, ListOrdered } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import * as Crypto from 'expo-crypto'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { Text } from '../../components/LocalizedText'
import { DropdownMenu, GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { ThesisError, type Inventory, type ReviewEvent, type SourceNode, type ThesisApi } from './api'
import { Actions, ThesisField, ThesisText } from './ui'
import { DependencyGraph } from './DependencyGraph'
import { useAppTheme } from '../../theme/context'
import { canReadThesis, sourceReviewMatches } from './policy'

export const reviewStatus = (item: SourceNode) => !item.review ? 'unreviewed' : item.review.review_hash !== item.reviewHash ? 'changed' : item.review.approved ? 'approved' : 'unreviewed'
export function reviewPriority(item: SourceNode, now = Date.now()) {
    if (reviewStatus(item) === 'approved') return 2
    return item.review?.approved && reviewStatus(item) === 'changed' && now - Date.parse(item.review.reviewed_at) < 14 * 86400000 ? 1 : 0
}
type PendingReview = { item: SourceNode; approved: boolean; eventId: string }
export function CodeInventory({ nextSource, refreshSource, api, canReview, guard, readGuard, host }: { nextSource: { current: null | (() => void) }; refreshSource: { current: null | (() => void) }; api: ThesisApi; canReview: boolean; guard: () => boolean; readGuard: () => boolean; host: number }) {
    const theme = useAppTheme()
    const [inventory, setInventory] = useState<Inventory | null>(null)
    const [detail, setDetail] = useState<{ item: SourceNode; history: ReviewEvent[] } | null>(null)
    const [selected, select] = useState('')
    const [query, setQuery] = useState(''), [kind, setKind] = useState('all'), [filter, setFilter] = useState('all'), [priority, setPriority] = useState(true), [limit, setLimit] = useState(100)
    const [error, setError] = useState(''), [message, setMessage] = useState(''), [busy, setBusy] = useState(false), [denied, setDenied] = useState(false)
    const [pending, setPending] = useState<PendingReview | null>(null), [manualChecked, setManualChecked] = useState(false)
    const [moreHistory, setMoreHistory] = useState(false)
    const [searching, setSearching] = useState(false)
    const [showList, setShowList] = useState(true)
    const [graph, setGraph] = useState(false)
    const [hashes, setHashes] = useState(false)
    const sourcePending = useRef(false), readBlocked = useRef(false)
    const reviewGeneration = useRef(0)
    const [reviewHost, setReviewHost] = useState(0)
    const capturedGeneration = reviewGeneration.current
    const renewReview = () => { reviewGeneration.current++; setReviewHost(reviewGeneration.current) }
    const mounted = useRef(true), epoch = useRef(0), reading = useRef(false), writing = useRef(false), requests = useRef(new Set<AbortController>())
    const latest = useRef({ inventory, detail, selected, canReview, guard, pending, manualChecked, denied })
    latest.current = { inventory, detail, selected, canReview, guard, pending, manualChecked, denied }
    useEffect(() => () => { mounted.current = false; epoch.current++; requests.current.forEach(controller => controller.abort()) }, [])
    function begin() { const controller = new AbortController(); requests.current.add(controller); return controller }
    function failure(cause: unknown) {
        if (!mounted.current) return
        setError((cause as Error).message)
        readBlocked.current = true
        if (cause instanceof ThesisError && [401, 403].includes(cause.status)) { latest.current.denied = true; setDenied(true) }
    }
    async function load(manual = false) {
        if (reading.current || writing.current || !mounted.current || latest.current.denied && !manual) return false
        reading.current = true
        const request = begin(), captured = epoch.current
        try {
            const old = latest.current.inventory
            const result = await api.inventory(request.signal, manual || !old ? undefined : `${old.hash}:${old.revision || ''}`)
            if (request.signal.aborted || !mounted.current || captured !== epoch.current) return false
            if (result) setInventory(result)
            setError(''); if (manual) setDenied(false)
            return true
        } catch (cause) { if (!request.signal.aborted) failure(cause); return false }
        finally { requests.current.delete(request); reading.current = false }
    }
    useEffect(() => { void load(); const timer = setInterval(() => void load(), 3000); return () => clearInterval(timer) }, [api])
    async function source(id: string, older = false, manual = false) {
        if (writing.current || !mounted.current) return
        const captured = ++epoch.current, request = begin()
        sourcePending.current = true
        if (!older) { select(id); if (latest.current.detail?.item.id !== id) setDetail(null); setShowList(false); setHashes(false); setGraph(false) }
        setBusy(true)
        try {
            const result = await api.source(id, request.signal, older ? latest.current.detail?.history.at(-1)?.event_id : undefined)
            if (!mounted.current || request.signal.aborted || captured !== epoch.current) return
            const previous = latest.current.detail
            if (older && previous && !sourceReviewMatches(previous.item, result.item, result.item)) {
                setError('Source changed. Pull down to reload.')
                setMoreHistory(false)
                return
            }
            setDetail(older && previous ? { item: previous.item, history: [...previous.history, ...result.history] } : result)
            setMoreHistory(result.history.length === 50); setError('')
            if (manual) {
                readBlocked.current = false
                setManualChecked(true)
                const action = latest.current.pending
                if (action && result.history.some(event => event.event_id === action.eventId && event.item_id === action.item.id && event.review_hash === action.item.reviewHash && event.content_hash === action.item.sha256 && event.approved === action.approved)) {
                    setPending(null); setMessage('The previous review is recorded.')
                }
            }
        } catch (cause) { if (!request.signal.aborted && captured === epoch.current) failure(cause) }
        finally { requests.current.delete(request); if (captured === epoch.current) { sourcePending.current = false; if (mounted.current) setBusy(false) } }
    }
    function eligible(action: PendingReview) {
        const value = latest.current
        const current = value.inventory?.nodes.find(node => node.id === action.item.id)
        return mounted.current && !writing.current && !reading.current && !sourcePending.current && !readBlocked.current && value.canReview && value.guard() && !value.denied
            && value.selected === action.item.id && sourceReviewMatches(action.item, current, value.detail?.item)
            && (!value.inventory?.sync || value.inventory.sync.phase === 'ready' && !value.inventory.sync.error)
            && (!value.pending || value.pending.eventId === action.eventId && value.manualChecked)
    }
    function review(approved: boolean, retry = false) {
        const item = latest.current.detail?.item
        if (!item) return
        const action: PendingReview = retry && latest.current.pending ? latest.current.pending : { item, approved, eventId: Crypto.randomUUID() }
        const captured = epoch.current
        if (!eligible(action)) return
        Alert.alert(action.approved ? 'Approve this source?' : 'Revoke this approval?', `${action.item.file}\n${action.item.sha256}\nRecord your review of the current source and its dependencies.`, [
            { text: 'Cancel', style: 'cancel' },
            { text: retry ? 'Retry same review' : 'Record review', onPress: () => {
                if (captured !== epoch.current || !eligible(action)) return
                writing.current = true; setBusy(true); setManualChecked(false)
                renewReview()
                const request = begin()
                let accepted = false
                void api.review(action.item, action.approved, action.eventId, request.signal).then(receipt => {
                    if (!mounted.current) return
                    accepted = true
                    setPending(null); setMessage(`Review recorded at ${receipt.reviewed_at}.`); setError('')
                }).catch(cause => {
                    if (!mounted.current) return
                    setPending(action); failure(cause); setMessage('The review outcome is uncertain. Refresh this source before retrying the same review.')
                }).finally(() => {
                    requests.current.delete(request); writing.current = false
                    if (mounted.current) { renewReview(); setBusy(false); if (accepted) { void source(action.item.id); void load() } }
                })
            } },
        ])
    }
    useEffect(() => {
        refreshSource.current = () => {
            if (!readGuard() || !canReadThesis({ alive: mounted.current, generation: capturedGeneration, currentGeneration: reviewGeneration.current, reading: reading.current || sourcePending.current, saving: writing.current })) return
            void load(true).then(ok => { if (!ok) return; if (selected) return source(selected, false, true); readBlocked.current = false })
        }
        return () => { refreshSource.current = null }
    })
    const nodes = (inventory?.nodes || []).filter(node => (kind === 'all' || node.kind === kind) && (filter === 'all' || reviewStatus(node) === filter) && `${node.title} ${node.file}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => (priority ? reviewPriority(a) - reviewPriority(b) : 0) || a.title.localeCompare(b.title))
    const node = detail?.item
    useEffect(() => {
        nextSource.current = () => {
            if (graph || busy || !readGuard()) return
            if (showList && nodes.length > limit) setLimit(limit + 100)
            if (!showList && !error && node && moreHistory && !sourcePending.current && !writing.current) void source(node.id, true)
        }
        return () => { nextSource.current = null }
    })
    const currentNode = inventory?.nodes.find(item => item.id === selected)
    const stale = node && (node.reviewHash !== currentNode?.reviewHash || node.sha256 !== currentNode?.sha256)
    return (
        <View style={{ gap: 14 }}>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                {!showList && <IconAction icon={ChevronLeft} label='Source files' onPress={() => { setGraph(false); setShowList(true) }} />}
                <View style={{ flex: 1 }}>
                    <ThesisText muted>{inventory ? inventory.release : 'Loading…'}</ThesisText>
                </View>
                <IconAction icon={Network} label={graph ? 'Close dependency graph' : 'Dependency graph'} onPress={() => setGraph(!graph)} />
                {!showList && !graph && <IconAction icon={Info} label='Source identifiers' onPress={() => setHashes(!hashes)} />}
                {showList && !graph && <>
                    <IconAction icon={priority ? ArrowDownAZ : ListOrdered} label={priority ? 'Sort alphabetically' : 'Review priority'} onPress={() => setPriority(!priority)} />
                    <IconAction icon={searching ? X : Search} label={searching ? 'Clear search' : 'Search files'} onPress={() => { setSearching(!searching); setQuery(''); setLimit(100) }} />
                </>}
            </View>
            <InlineNotice message={error || inventory?.sync?.error || inventory?.sync?.warning || ''} />
            <InlineNotice message={message} tone='info' />
            {!graph && showList && <View style={{ gap: 10 }}>
                {searching && <ThesisField label='Find source files' value={query} onChange={text => { setQuery(text); setLimit(100) }} host={host} />}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}><DropdownMenu label={kind === 'all' ? 'All files' : kind} title='File type'
                        items={['all', 'frontend', 'api', 'database', 'source'].map(value => ({ label: value, selected: kind === value,
                            onPress: () => { setKind(value); setLimit(100) } }))} /></View>
                    <View style={{ flex: 1 }}><DropdownMenu label={filter === 'all' ? 'All reviews' : filter} title='Review status'
                        items={['all', 'unreviewed', 'changed', 'approved'].map(value => ({ label: value, selected: filter === value,
                            onPress: () => { setFilter(value); setLimit(100) } }))} /></View>
                </View>
                {inventory && !nodes.length && <ThesisText muted>No matches</ThesisText>}
                {nodes.slice(0, limit).map(item => <Pressable key={item.id} accessibilityRole='button' disabled={busy}
                    onPress={() => void source(item.id)} style={{ paddingVertical: 8, borderBottomWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                    <Text numberOfLines={1} style={{ color: theme.text, fontWeight: '600' }}>{item.title}</Text>
                    <Text numberOfLines={1} ellipsizeMode='middle' style={{ color: theme.textMuted }}>{reviewStatus(item)} · {item.file}</Text>
                </Pressable>)}

            </View>}
            {!graph && !showList && node && <GlassCard>
                <View style={{ gap: 10 }}>

                    <ThesisText heading>{node.title}</ThesisText>

                    <ThesisText>{node.file}{node.line ? `:${node.line}` : ''}</ThesisText>

                    {hashes && <ThesisText muted>Content SHA256 {node.sha256}{'\n'}Review hash {node.reviewHash}</ThesisText>}

                    {stale && <InlineNotice message='This source changed. Pull down to review the latest version.' tone='info' />}

                    <ScrollView horizontal>
                        <Text selectable style={{ color: theme.text, fontFamily: 'Courier', fontSize: 12 }}>{node.content}</Text>
                    </ScrollView>

                    {!!node.dependencies.length && <ThesisText heading>Dependencies</ThesisText>}

                    {node.dependencies.map(id => <Pressable key={id} accessibilityRole='button' disabled={busy} onPress={() => void source(id)}
                        style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderColor: theme.surfaceBorderSoft, minHeight: 44 }}>
                        <Text style={{ flex: 1, color: theme.text }}>{inventory?.nodes.find(item => item.id === id)?.title || id}</Text>
                        <ChevronRight size={16} color={theme.textMuted} />
                    </Pressable>)}

                    {node.unresolved.length > 0 && <ThesisText muted>Inspect manually: {node.unresolved.join(' · ')}</ThesisText>}

                    <Actions key={`${host}:${reviewHost}:${node.id}:${node.reviewHash}`}>

                        {!pending && canReview && <PillButton
                            label={reviewStatus(node) === 'approved' ? 'Revoke approval' : 'Approve source'}
                            disabled={busy || !!stale || denied}
                            onPress={() => review(reviewStatus(node) !== 'approved')}
                        />}

                        {pending && <PillButton
                            label='Retry same review'
                            disabled={busy || !manualChecked || pending.item.id !== node.id || !!stale || denied}
                            onPress={() => review(pending.approved, true)}
                        />}
                    </Actions>

                    {!!detail.history.length && <ThesisText heading>Review history</ThesisText>}

                    {detail.history.map(event => <ThesisText key={event.event_id}>{event.approved ? 'Approved' : 'Revoked'} · {event.reviewer} · {new Date(event.reviewed_at).toLocaleString()}{event.review_hash === node.reviewHash ? ' · current source' : ' · earlier source'}</ThesisText>)}

                </View>
            </GlassCard>}

            {graph && inventory && <DependencyGraph nodes={inventory.nodes} selected={selected} onSelect={id => void source(id)} />}
        </View>
    )
}
