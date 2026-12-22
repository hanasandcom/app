import { useEffect, useState } from 'react'
import { ActivityIndicator, Linking, Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton } from '../components/ui'
import { searchThreatIntel, type ThreatSearchResult } from '../lib/threat-search'
import { feedDate } from '../lib/feed-date'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'

type Story = ThreatSearchResult['activity'][number] & { actor: string }

function headline(title: string, actor: string) {
    const prefix = 'Google News threat RSS: ' + actor + ' '
    if (!title.startsWith(prefix)) return title
    const text = title.slice(prefix.length)
    const repeated = text.indexOf(text.slice(0, 16), 16)
    return (repeated > 0 ? text.slice(0, repeated) : text).trim()
}

export function IntelFeed({ settings, revision, onSearch }: { settings: AppSettings; revision: number; onSearch: (query: string) => void }) {
    const theme = useAppTheme()
    const [items, setItems] = useState<Story[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')
    useEffect(() => {
        const controller = new AbortController()
        let active = true
        const timeout = setTimeout(() => controller.abort(), 12000)
        setLoading(true)
        setError('')
        const stories = new Map<string, Story>()
        void Promise.allSettled(['APT29', 'Lazarus Group', 'Sandworm Team'].map(async actor => {
            const result = await searchThreatIntel(settings, actor, controller.signal)
            if (!active) return
            for (const item of result.activity) {
                const title = headline(item.title, actor)
                if (title) stories.set(item.url || title, { ...item, actor, title })
            }
            setItems([...stories.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 25))
        })).then(() => {
            clearTimeout(timeout)
            if (!active) return
            setLoading(false)
            if (!stories.size) setError('No recent activity available. Pull down to refresh or try a search.')
        })
        return () => { active = false; clearTimeout(timeout); controller.abort() }
    }, [settings, revision])
    return <>
        {loading && <ActivityIndicator color={theme.accent} />}
        {!!error && <InlineNotice message={error} />}
        {items.map(item => <GlassCard key={item.url || item.title} style={{ gap: 9 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <PillButton small label={item.actor} onPress={() => onSearch(item.actor)} />
                <Text style={{ color: theme.textSoft, fontSize: 12 }}>{feedDate(item.date)}</Text>
            </View>
            <Pressable accessibilityRole='button' onPress={() => item.url ? void Linking.openURL(item.url).catch(() => setError('Unable to open this source.')) : onSearch(item.actor)}>
                <Text numberOfLines={4} style={{ color: theme.text, fontWeight: '700', fontSize: 17, lineHeight: 23 }}>{item.title}</Text>
                {!!item.url && <Text numberOfLines={1} style={{ color: theme.textMuted, fontSize: 13, marginTop: 8 }}>{new URL(item.url).hostname}</Text>}
            </Pressable>
        </GlassCard>)}
    </>
}
