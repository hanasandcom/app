import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton } from '../components/ui'
import { loadPublicThreatFeedPage, type PublicThreatFeedPage } from '../lib/threat-search'
import { feedDate } from '../lib/feed-date'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'

export type IntelFeedControl = { loadMore: () => void }
type Story = PublicThreatFeedPage['data'][number]

export const IntelFeed = forwardRef<IntelFeedControl, { settings: AppSettings; revision: number; onSearch: (query: string) => void; onLogin?: () => void }>(
    function IntelFeed({ settings, revision, onSearch, onLogin }, ref) {
        const theme = useAppTheme()
        const [items, setItems] = useState<Story[]>([])
        const [nextPage, setNextPage] = useState<number | null>(1)
        const [access, setAccess] = useState<PublicThreatFeedPage['access'] | null>(null)
        const [loading, setLoading] = useState(false)
        const [error, setError] = useState('')
        const request = useRef<AbortController | null>(null)
        const inFlight = useRef(false)
        const loadMore = useCallback(async () => {
            if (!nextPage || inFlight.current) return
            const page = nextPage
            const controller = new AbortController()
            request.current?.abort()
            request.current = controller
            inFlight.current = true
            setLoading(true)
            setError('')
            try {
                const result = await loadPublicThreatFeedPage(settings, page, controller.signal)
                if (controller.signal.aborted) return
                setItems(current => {
                    const byId = new Map(current.map(item => [item.id, item]))
                    for (const item of result.data) byId.set(item.id, item)
                    return [...byId.values()].sort((a, b) => (b.firstSeenAt || '').localeCompare(a.firstSeenAt || ''))
                })
                setAccess(result.access)
                setNextPage(result.pagination.nextPage)
            } catch (cause) {
                if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The threat feed is unavailable.')
            } finally {
                if (request.current === controller) { inFlight.current = false; setLoading(false) }
            }
        }, [settings, nextPage])
        useImperativeHandle(ref, () => ({ loadMore }), [loadMore])
        useEffect(() => {
            request.current?.abort()
            request.current = null
            inFlight.current = false
            setItems([])
            setNextPage(1)
            setAccess(null)
            setError('')
        }, [settings, revision])
        useEffect(() => { if (nextPage === 1 && !items.length) void loadMore() }, [nextPage, items.length, loadMore])
        useEffect(() => () => request.current?.abort(), [])
        return <>
            {!!error && <InlineNotice message={error} />}
            {items.map(item => <GlassCard key={item.id} style={{ gap: 9 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <PillButton small label={item.actorAttribution?.canonicalName || 'Threat activity'} onPress={() => item.actorAttribution?.canonicalName && onSearch(item.actorAttribution.canonicalName)} />
                    <Text style={{ color: theme.textSoft, fontSize: 12 }}>{item.firstSeenAt ? feedDate(item.firstSeenAt) : ''}</Text>
                </View>
                <Pressable accessibilityRole='button' onPress={() => onSearch(item.actorAttribution?.canonicalName || item.title)}>
                    <Text numberOfLines={4} style={{ color: theme.text, fontWeight: '700', fontSize: 17, lineHeight: 23 }}>{item.title}</Text>
                    {!!item.summary && <Text numberOfLines={3} style={{ color: theme.textMuted, fontSize: 13, lineHeight: 19, marginTop: 8 }}>{item.summary}</Text>}
                </Pressable>
            </GlassCard>)}
            {loading && <Text style={{ color: theme.textSoft, textAlign: 'center', paddingVertical: 12 }}>Loading more…</Text>}
            {!!access?.loginRequired && <PillButton label='Log in to see more' onPress={() => onLogin?.()} />}
            {!!access?.upgradeRequired && <InlineNotice message='You’ve reached the free feed limit. Upgrade your plan to see more incidents.' />}
            {!!access?.contactRequired && <InlineNotice message='You’ve reached the highest feed limit. Contact us to verify your use and request more access.' />}
        </>
    },
)
