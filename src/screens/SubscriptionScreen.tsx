import { CalendarX, RefreshCw, CreditCard, X, ExternalLink } from 'lucide-react-native'
import { IconAction, Metric } from '../components/CompactControls'
import { useVisibleMinute } from '../hooks/useVisibleMinute'
import { useVisibleSignal } from '../hooks/useVisibleRequests'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { useEffect, useRef, useState } from 'react'
import { openBrowserAsync } from 'expo-web-browser'
import { Pressable, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { accountToolKey, createAccountBillingPortal, loadAccountSubscription, periodCountdown } from '../lib/account-system-tools'
import { GlassCard, InlineNotice, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'

const label = (value: string) => value.split(/[-_]/).map(part => part[0]?.toUpperCase() + part.slice(1)).join(' ')
export function SubscriptionScreen({ settings }: { settings: AppSettings }) { return <AccountSubscription key={accountToolKey(settings)} settings={settings} /> }
function AccountSubscription({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme()
    const [data, setData] = useState<Awaited<ReturnType<typeof loadAccountSubscription>> | null>(null)
    const [loading, setLoading] = useState(false)
    const [billing, setBilling] = useState(false)
    const [opening, setOpening] = useState(false)
    const [error, setError] = useState('')
    const visible = useVisibleSignal()
    const [revision, setRevision] = useState(0)
    const portalRequest = useRef<AbortController | null>(null)
    useEffect(() => {
        setOpening(false)
        return () => { portalRequest.current?.abort(); portalRequest.current = null }
    }, [visible])
    useEffect(() => {
        if (!visible || visible.aborted) return
        const controller = new AbortController()
        const cancel = () => controller.abort()
        visible.addEventListener('abort', cancel)
        const timeout = setTimeout(cancel, 15000)
        let current = true
        setLoading(true); setError('')
        void loadAccountSubscription(settings, controller.signal).then(value => { if (current && !visible.aborted) setData(value) })
            .catch(cause => { if (current && !visible.aborted) setError(controller.signal.aborted ? 'Subscription loading timed out. Refresh to try again.' : message(cause)) })
            .finally(() => { if (current && !visible.aborted) setLoading(false); clearTimeout(timeout) })
        return () => { current = false; visible.removeEventListener('abort', cancel); cancel(); clearTimeout(timeout) }
    }, [visible, revision])
    async function openPortal() {
        if (!visible || visible.aborted || portalRequest.current) return
        const controller = new AbortController()
        portalRequest.current = controller
        const cancel = () => controller.abort()
        visible.addEventListener('abort', cancel)
        const timeout = setTimeout(() => controller.abort(), 15000)
        setOpening(true); setError('')
        try {
            const url = await createAccountBillingPortal(settings, controller.signal)
            if (visible.aborted || controller.signal.aborted) return
            clearTimeout(timeout)
            await openBrowserAsync(url).catch(() => { throw new Error('Unable to open secure billing management.') })
        } catch (cause) { if (!visible.aborted) setError(controller.signal.aborted ? 'Billing management timed out. Try again.' : message(cause)) }
        finally {
            visible.removeEventListener('abort', cancel)
            clearTimeout(timeout)
            if (portalRequest.current === controller) portalRequest.current = null
            if (!visible.aborted) setOpening(false)
        }
    }
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 21 }
    const heading = { color: theme.text, fontSize: 18, fontWeight: '700' as const }
    const subscription = data?.subscription
    const now = useVisibleMinute(visible)
    const countdown = (value: string) => periodCountdown(value, now, settings.language)
    const remaining = subscription && countdown(subscription.currentPeriodEnd)
    const quotaNames: Record<string, string> = { logBytes: 'Log bytes', aiTokens: 'AI tokens', compute: 'VMs & containers', browser: 'Sandbox runs', checks: 'Load tests', seats: 'Seats', searchesPerDay: 'Daily searches', watchTerms: 'Watch terms', monitoredTargets: 'Monitored targets' }
    const reload = () => setRevision(value => value + 1)
    const refresh = useScreenRefresh(loading, opening, reload, reload)
    const quotas = data?.quotas.filter(q => q.limit !== null || q.remaining !== null || q.used !== null) ?? []
    return <Screen title='Subscription' {...refresh} right={<IconAction icon={billing ? X : CreditCard} label={billing ? 'Close billing' : 'Billing details'} onPress={() => setBilling(!billing)} />} >
        {!!error && <InlineNotice message={error} />}
        {data && <>
            <GlassCard style={{ gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                    <Text accessibilityRole='header' style={heading}>{subscription ? label(subscription.planId) : 'No subscription reported'}</Text>
                    {subscription && <Text style={text}>{label(subscription.status)}</Text>}
                </View>
                {subscription?.cancelAtPeriodEnd
                    ? <Metric icon={CalendarX} label='Cancellation' value={remaining ? 'Cancels ' + remaining : 'Cancellation scheduled'} />
                    : !!remaining && <Metric icon={RefreshCw} label='Period ends' value={remaining} />}
                {billing && <>
                    {[['Period start', subscription?.currentPeriodStart], [subscription?.cancelAtPeriodEnd ? 'Cancels' : 'Period end', subscription?.currentPeriodEnd]].map(([name, date]) =>
                        date && Number.isFinite(Date.parse(date)) ? <View key={name} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                            <Text style={text}>{name}</Text><Text style={text}>{new Date(date).toLocaleDateString()}</Text>
                        </View> : null)}
                    {data.entitlements.map(plan => plan.features.length > 0 && <Text key={plan.planId} style={text}>{plan.features.map(label).join(' · ')}</Text>)}
                    {!settings.impersonationToken && !settings.impersonatingUserId && <Pressable accessibilityRole='button' disabled={opening}
                        style={{ minHeight: 40, flexDirection: 'row', gap: 6, alignItems: 'center' }} onPress={() => void openPortal()}>
                        <Text style={{ color: theme.text }}>{opening ? 'Opening…' : 'Manage payments in Stripe'}</Text><ExternalLink size={15} color={theme.textMuted} />
                    </Pressable>}
                </>}
                <Pressable accessibilityRole='link' style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    onPress={() => void openBrowserAsync('https://hanasand.com/subscription?view=analytics').catch(() => setError('Could not open usage history.'))}>
                    <Text style={{ color: theme.text }}>Usage analytics</Text><ExternalLink size={15} color={theme.textMuted} />
                </Pressable>
                {!!quotas.length && <View style={{ height: 1, backgroundColor: theme.surfaceBorderSoft }} />}
                {quotas.map(quota => <View key={quota.key} style={{ gap: 5 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                        <Text style={{ color: theme.text, fontWeight: '600' }}>{quotaNames[quota.key] || label(quota.key)}</Text>
                        <Text style={text}>{quota.remaining !== null ? quota.remaining.toLocaleString() + ' left' : quota.used !== null ? quota.used.toLocaleString() + ' used' : 'Limit ' + quota.limit?.toLocaleString()}</Text>
                    </View>
                    {quota.limit !== null && quota.limit > 0 && quota.used !== null && <View accessibilityLabel={quota.used + ' of ' + quota.limit + ' used'} accessible style={{ height: 4, backgroundColor: theme.surfaceBorder, borderRadius: 2 }}>
                        <View style={{ height: 4, borderRadius: 2, backgroundColor: theme.accent, width: `${Math.min(100, 100 * quota.used / quota.limit)}%` }} />
                    </View>}
                    {!!quota.resetsAt && !!countdown(quota.resetsAt) && <Metric icon={RefreshCw} label='Resets' value={countdown(quota.resetsAt)} />}
                </View>)}
            </GlassCard>
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Unable to load billing information.' }
