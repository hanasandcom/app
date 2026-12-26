import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton } from '../components/ui'
import { loadPublicThreatFeedPage, mergePublicThreatFeedItems, type PublicThreatFeedPage } from '../lib/threat-search'
import { feedDate } from '../lib/feed-date'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'

export type IntelFeedControl = { loadMore: () => void }
type Story = PublicThreatFeedPage['data'][number]
type FeedSnapshot = { items: Story[]; nextPage: number | null; access: PublicThreatFeedPage['access'] | null }

// Keep the last visible feed in process-local storage while the screen remounts
// or refreshes. The key is memory-only and never contains persisted credentials.
const feedSnapshots = new Map<string, FeedSnapshot>()

export const IntelFeed = forwardRef<IntelFeedControl, { settings: AppSettings; active?: boolean; revision: number; onSearch: (query: string) => void; onLogin?: () => void }>(
    function IntelFeed({ settings, active = true, revision, onSearch, onLogin }, ref) {
        const theme = useAppTheme()
        const [now, setNow] = useState(() => new Date())
        useEffect(() => {
            const timer = setInterval(() => setNow(new Date()), 30_000)
            return () => clearInterval(timer)
        }, [])
        const cacheKey = JSON.stringify([settings.apiBaseUrl, settings.userId, settings.impersonatingUserId, settings.selectedOrganizationId])
        const [snapshot, setSnapshot] = useState<FeedSnapshot>(() => feedSnapshots.get(cacheKey) || { items: [], nextPage: 1, access: null })
        const { items, nextPage, access } = snapshot
        const [loading, setLoading] = useState(false)
        const [error, setError] = useState('')
        const request = useRef<AbortController | null>(null)
        const inFlight = useRef(false)
        const loadPage = useCallback(async (page: number) => {
            if (!active || inFlight.current) return
            const controller = new AbortController()
            request.current?.abort()
            request.current = controller
            inFlight.current = true
            setLoading(true)
            setError('')
            try {
                const result = await loadPublicThreatFeedPage(settings, page, controller.signal)
                if (controller.signal.aborted) return
                setSnapshot(current => {
                    const next: FeedSnapshot = {
                        items: mergePublicThreatFeedItems(current.items, result.data),
                        nextPage: result.pagination.nextPage,
                        access: result.access,
                    }
                    feedSnapshots.set(cacheKey, next)
                    return next
                })
            } catch (cause) {
                if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The threat feed is unavailable.')
            } finally {
                if (request.current === controller) { inFlight.current = false; setLoading(false) }
            }
        }, [settings, cacheKey, active])
        const loadMore = useCallback(() => {
            if (nextPage) void loadPage(nextPage)
        }, [loadPage, nextPage])
        useImperativeHandle(ref, () => ({ loadMore }), [loadMore])
        useEffect(() => {
            request.current?.abort()
            request.current = null
            inFlight.current = false
            if (!active) { setLoading(false); return }
            const cached = feedSnapshots.get(cacheKey)
            const initial = cached || { items: [], nextPage: 1, access: null }
            setSnapshot(initial)
            setError('')
            // Refresh page one in place. Existing cards stay rendered while the
            // response arrives, then new incidents merge into the same snapshot.
            void loadPage(1)
        }, [cacheKey, revision, loadPage, active])
        useEffect(() => () => request.current?.abort(), [])
        return <>
            {!!error && <InlineNotice message={error} />}
            {items.map(item => <GlassCard key={item.id} style={{ gap: 9 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                    {!!item.actorAttribution?.canonicalName && <PillButton small label={item.actorAttribution.canonicalName} onPress={() => onSearch(item.actorAttribution?.canonicalName || '')} />}
                    <Text style={{ color: theme.textSoft, fontSize: 12 }}>{item.firstSeenAt ? feedDate(item.firstSeenAt, now, settings.language) : ''}</Text>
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
