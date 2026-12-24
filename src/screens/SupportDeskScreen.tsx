import { useEffect, useRef, useState } from 'react'
import { Image, Alert, AppState, Pressable, View, type ScrollView } from 'react-native'
import { Text } from '../components/LocalizedText'
import { useIsFocused } from '@react-navigation/native'
import { History, Inbox, Search, X } from 'lucide-react-native'
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg'
import { randomUUID } from 'expo-crypto'
import type { AppSettings } from '../types'
import type { SupportMessage } from '../lib/profile-api'
import { ProfileSupportPanel } from '../components/ProfileSupportPanel'
import { SupportAccountEditor } from '../components/SupportAccountEditor'
import { SupportDeskFilters, SupportDeskInput } from '../components/SupportDeskFilters'
import { GlassCard, InlineNotice, PillButton, Screen, SectionTitle } from '../components/ui'
import { useAppTheme } from '../theme/context'
import {
    canEditDeskInput, deskInputKey, changeDeskAccount, deskFilterQuery, emptyDeskFilters, loadDeskMessages, loadSupportDesk,
    replyToDeskTicket, setDeskTicketStatus, supportDeskScope, validateSupportAccountChange,
    visibleDeskTickets, type DeskFilters, type DeskTicket, type SupportDesk
} from '../lib/support-desk'
import { startSupportLive, type SupportLiveAdapter } from '../lib/support-live'

export function SupportDeskScreen({ settings, liveAdapter }: { settings: AppSettings; liveAdapter?: SupportLiveAdapter }) {
    return <SupportDeskWorkspace key={supportDeskScope(settings)} settings={settings} liveAdapter={liveAdapter} />
}
function SupportDeskWorkspace({ settings, liveAdapter }: { settings: AppSettings; liveAdapter?: SupportLiveAdapter }) {
    const theme = useAppTheme(), focused = useIsFocused(), scroll = useRef<ScrollView>(null)
    const [foreground, setForeground] = useState(AppState.currentState === 'active')
    const [desk, setDesk] = useState<SupportDesk | null>(null), [messages, setMessages] = useState<SupportMessage[]>([])
    const [filters, setFilters] = useState<DeskFilters>({ ...emptyDeskFilters }), [filterOpen, setFilterOpen] = useState(false)
    const [selected, setSelected] = useState(''), [draft, setDraft] = useState(''), [accountOpen, setAccountOpen] = useState(false)
    const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [verified, setVerified] = useState(false)
    const [error, setError] = useState(''), [notice, setNotice] = useState(''), [uncertain, setUncertain] = useState(false)
    const [reconnect, setReconnect] = useState(0)
    const [accountClear, setAccountClear] = useState(0), [customerRevision, setCustomerRevision] = useState(0)
    const live = useRef(true), visible = useRef(false), epoch = useRef(0), review = useRef(0), locked = useRef(false)
    const reading = useRef<AbortController | null>(null), writing = useRef<AbortController | null>(null), queued = useRef(false)
    const selectedId = useRef(''), applied = useRef<DeskFilters>({ ...emptyDeskFilters })
    const drafts = useRef<Record<string, string>>({}), requestId = useRef<{ ticket: string; body: string; id: string } | null>(null)
    const sync = useRef<() => void>(() => {}), inputAllowed = useRef(false), inputEpoch = useRef(0)
    visible.current = focused && foreground
    const ticket = desk?.tickets.find(row => row.id === selected)
    const writable = verified && desk?.isSupport === true && !settings.impersonationToken
        && !settings.impersonatingUserId && !busy && !loading && !uncertain && visible.current
    const queueHasOtherFilters = !!(applied.current.search || applied.current.from || applied.current.to
        || applied.current.stars !== 'all' || applied.current.feedback !== 'all')
    const queue = desk && !ticket ? visibleDeskTickets(desk.tickets, applied.current.status) : []
    const emptyInbox = applied.current.status === 'open' && !queueHasOtherFilters
    inputAllowed.current = writable
    const inputGeneration = inputEpoch.current
    function editAllowed(id: string) {
        return canEditDeskInput({ alive: live.current, visible: visible.current, allowed: inputAllowed.current,
            reading: !!reading.current, writing: !!writing.current, locked: locked.current, ticket: id, selected: selectedId.current, generation: inputEpoch.current, capturedGeneration: inputGeneration })
    }
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 20 }
    const iconButton = { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder,
        alignItems: 'center' as const, justifyContent: 'center' as const }
    function hide() {
        epoch.current++; review.current++; inputEpoch.current++; queued.current = false
        reading.current?.abort(); reading.current = null
        if (writing.current) {
            locked.current = true; setUncertain(true)
            setError('A change was interrupted. Its outcome is unknown. Refresh and review before another change.')
            writing.current.abort(); writing.current = null
        }
        setVerified(false); setLoading(false); setBusy(false); setAccountOpen(false); setAccountClear(value => value + 1)
    }
    useEffect(() => {
        const subscription = AppState.addEventListener('change', state => {
            if (state !== 'active') { visible.current = false; hide() }
            setForeground(state === 'active')
        })
        return () => subscription.remove()
    }, [])
    useEffect(() => {
        live.current = true
        return () => { live.current = false; epoch.current++; review.current++; reading.current?.abort(); writing.current?.abort() }
    }, [])
    useEffect(() => {
        if (!focused || !foreground) { hide(); return }
        void load(false)
        return () => { review.current++; reading.current?.abort() }
    }, [focused, foreground])
    useEffect(() => {
        if (!focused || !foreground) return
        const timer = setInterval(() => void load(false), 30_000)
        return () => clearInterval(timer)
    }, [focused, foreground])
    sync.current = () => { if (!live.current || !visible.current) return; setCustomerRevision(value => value + 1); void load(false) }
    const liveEnabled = desk?.realtime === true
    useEffect(() => {
        if (!focused || !foreground || !liveEnabled) return
        const controller = new AbortController()
        let stop = () => {}
        try { stop = startSupportLive(settings, { status: () => {}, changed: () => sync.current() }, controller.signal, liveAdapter) }
        catch { /* Periodic refresh remains available if live updates cannot connect. */ }
        return () => { controller.abort(); stop() }
    }, [focused, foreground, liveEnabled, reconnect, liveAdapter])
    async function load(explicit: boolean, target = selectedId.current) {
        if (!live.current || !visible.current) return
        if (writing.current || reading.current) { if (!explicit) queued.current = true; return }
        const controller = new AbortController(), own = ++epoch.current
        reading.current = controller; review.current++; inputEpoch.current++; setLoading(true); setVerified(false)
        const current = () => live.current && visible.current && epoch.current === own && !controller.signal.aborted
        try {
            const next = await loadSupportDesk(settings, applied.current, controller.signal)
            if (!current()) return
            const id = next.isSupport && target ? next.tickets.find(item => item.id === target)?.id || '' : ''
            const rows = id ? await loadDeskMessages(settings, id, controller.signal) : []
            if (!current()) return
            setDesk(next); setMessages(rows); selectedId.current = id; setSelected(id)
            inputEpoch.current++; setDraft(drafts.current[id] || ''); setVerified(true)
            if (explicit) { locked.current = false; setUncertain(false); setError(''); setReconnect(value => value + 1) }
            else if (!locked.current) setError('')
        } catch (cause) { if (current()) setError(message(cause)) }
        finally {
            if (reading.current === controller) {
                reading.current = null
                if (current()) { setLoading(false); if (queued.current) { queued.current = false; void load(false) } }
            }
        }
    }
    function select(next: DeskTicket) {
        if (busy || loading) return
        inputEpoch.current++; drafts.current[selectedId.current] = draft
        selectedId.current = next.id; setSelected(next.id); setDraft(drafts.current[next.id] || '')
        setMessages([]); setAccountOpen(false); setNotice(''); review.current++
        scroll.current?.scrollTo({ y: 0, animated: false }); void load(false, next.id)
    }
    function confirm(title: string, body: string, action: (signal: AbortSignal) => Promise<string>) {
        if (!writable || !ticket) return
        const version = ++review.current, target = ticket.id
        Alert.alert(title, body, [{ text: 'Cancel', style: 'cancel' }, {
            text: 'Confirm', style: 'destructive', onPress: () => {
                if (review.current !== version || selectedId.current !== target || !visible.current || locked.current) return
                void mutate(action)
            }
        }])
    }
    async function mutate(action: (signal: AbortSignal) => Promise<string>) {
        if (!visible.current || writing.current || reading.current || locked.current || !desk?.isSupport
            || settings.impersonationToken || settings.impersonatingUserId) return
        const controller = new AbortController(), own = ++epoch.current
        writing.current = controller; review.current++; inputEpoch.current++; setBusy(true); setError(''); setNotice(''); setAccountClear(value => value + 1)
        const current = () => live.current && visible.current && epoch.current === own && !controller.signal.aborted
        let succeeded = false
        try {
            const result = await action(controller.signal)
            if (!current()) return
            succeeded = true; setNotice(result)
        } catch (cause) {
            if (current()) { locked.current = true; setUncertain(true); setVerified(false); setError(message(cause)) }
        } finally {
            if (writing.current === controller) {
                writing.current = null; inputEpoch.current++
                if (current()) { setAccountClear(value => value + 1); setBusy(false); if (succeeded) void load(false) }
            }
        }
    }
    function reply() {
        if (!ticket || !desk) return
        const body = draft.trim(), target = ticket
        if (!requestId.current || requestId.current.ticket !== target.id || requestId.current.body !== body)
            requestId.current = { ticket: target.id, body, id: randomUUID() }
        const id = requestId.current.id
        confirm('Send support reply?', `Send this reply to ${target.user_name || 'the selected customer'} in “${target.subject}”?`, async signal => {
            await replyToDeskTicket(settings, desk, target, body, id, signal)
            if (!signal.aborted) { drafts.current[target.id] = ''; setDraft('') }
            return 'Reply sent.'
        })
    }
    function status() {
        if (!ticket || !desk) return
        const target = ticket, next = target.status === 'closed' ? 'open' : 'closed'
        confirm(next === 'closed' ? 'Resolve conversation?' : 'Reopen conversation?',
            `${next === 'closed' ? 'Resolve' : 'Reopen'} “${target.subject}” for ${target.user_name || 'this customer'}?`, async signal => {
                await setDeskTicketStatus(settings, desk, target, next, signal)
                return next === 'closed' ? 'Conversation resolved.' : 'Conversation reopened.'
            })
    }
    const historyOpen = applied.current.status === 'resolved'
    function toggleHistory() {
        const status = historyOpen ? 'open' : 'resolved'
        applied.current = { ...applied.current, status }
        setFilters(current => ({ ...current, status }))
        setFilterOpen(false)
        scroll.current?.scrollTo({ y: 0, animated: false })
    }
    function account(field: 'password' | 'email', value: string) {
        if (!ticket || !desk) return
        try { validateSupportAccountChange(field, value) } catch (cause) { setError(message(cause)); return }
        const target = ticket
        confirm(`Change customer ${field}?`, `Change ${field} for ${target.user_name || target.user_id} in “${target.subject}”?`
            + (field === 'password' ? ' Existing customer sessions will be revoked.' : ` New address: ${value}`), async signal => {
            await changeDeskAccount(settings, desk, target, field, value, signal)
            return field === 'password' ? 'Password changed. Existing customer sessions were revoked.' : 'Customer email address changed.'
        })
    }
    const actions = desk?.isSupport && <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable accessibilityRole='button' accessibilityLabel={filterOpen ? 'Hide filters' : 'Find conversations'}
            accessibilityState={{ expanded: filterOpen }} hitSlop={5} style={iconButton}
            onPress={() => { review.current++; setFilterOpen(value => !value); scroll.current?.scrollTo({ y: 0, animated: false }) }}>
            {filterOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
        </Pressable>
        {!ticket && <Pressable accessibilityRole='button' accessibilityLabel={historyOpen ? 'View open conversations' : 'View resolved conversations'}
            hitSlop={5} style={iconButton} onPress={toggleHistory}>
            {historyOpen ? <Inbox size={20} color={theme.text} /> : <History size={20} color={theme.text} />}
        </Pressable>}
    </View>
    return <Screen title='Support' scrollViewRef={scroll} right={actions} contentStyle={{ flexGrow: 1 }}>
        <InlineNotice message={error} /><InlineNotice message={notice} tone='success' />
        {uncertain && <InlineNotice message='Refresh and review the conversation before another change. Server work may continue after this screen closes.' />}
        {desk?.isSupport === false && <ProfileSupportPanel settings={settings} revision={customerRevision} active={focused && foreground} />}
        {desk?.isSupport && <>
            {filterOpen && <SupportDeskFilters filters={filters} disabled={busy || loading}
                onChange={value => { review.current++; setFilters(value) }} onApply={() => {
                    try { deskFilterQuery(filters); applied.current = { ...filters }; setFilterOpen(false); void load(false) }
                    catch (cause) { setError(message(cause)) }
                }} />}
            {ticket && <GlassCard style={{ gap: 12 }}>
                <PillButton small label='Back to queue' disabled={busy || loading} onPress={() => { review.current++; setSelected(''); selectedId.current = ''; setAccountOpen(false) }} />
                <SectionTitle eyebrow={ticket.status === 'closed' ? 'Resolved' : 'Open'} title={ticket.subject} body={ticket.user_name || ticket.user_id || 'Visitor'} />
                <Text style={meta}>Updated {date(ticket.updated_at)} · Channel: {ticket.channel || 'Not supplied'}</Text>
                {ticket.feedback_rating != null && <Text style={meta}>Customer feedback: {ticket.feedback_rating}/5{ticket.feedback_comment ? ` · ${ticket.feedback_comment}` : ''}</Text>}
                <PillButton label={ticket.status === 'closed' ? 'Reopen' : 'Resolve conversation'} disabled={!writable} onPress={status} />
                {messages.map(item => <View key={item.id} style={{ gap: 5, paddingVertical: 8, borderTopWidth: 1, borderColor: theme.surfaceBorderSoft }}>
                    <Text style={{ color: theme.text, fontWeight: '700' }}>{item.sender_name}</Text>
                    <Text selectable style={{ color: theme.text, lineHeight: 22 }}>{item.body}</Text>{!!item.screenshot_jpeg && <Image resizeMode='contain' source={{ uri: 'data:image/jpeg;base64,' + item.screenshot_jpeg }} style={{ width: '100%', height: 360 }} />}
                    <Text style={meta}>{date(item.created_at)}</Text>
                </View>)}
                {!messages.length && !loading && <Text style={meta}>No messages returned.</Text>}
                <SupportDeskInput key={deskInputKey(ticket.id, accountClear)} label='Reply to customer' value={draft} multiline maxLength={10000}
                    editable={writable && ticket.status !== 'closed'} onChangeText={value => {
                        if (!editAllowed(ticket.id) || ticket.status === 'closed') return
                        review.current++; drafts.current[ticket.id] = value; setDraft(value)
                    }} />
                <PillButton label='Review and send reply' tone='accent' disabled={!writable || ticket.status === 'closed' || !draft.trim()} onPress={reply} />
                {ticket.user_id && ticket.channel === 'human' && <PillButton label='Customer account changes' disabled={!writable}
                    onPress={() => { review.current++; setAccountOpen(value => !value) }} />}
            </GlassCard>}
            {accountOpen && ticket?.user_id && <SupportAccountEditor key={deskInputKey(ticket.id, accountClear)} active={visible.current}
                disabled={!writable} clearRevision={accountClear} onDirty={() => {
                    if (!editAllowed(ticket.id)) return false
                    review.current++; return true
                }} onReview={account} />}
            {queue.map(item => <GlassCard key={item.id} style={{ gap: 8 }}>
                <Text style={{ color: theme.text, fontWeight: '700' }}>{item.subject}</Text>
                <Text style={meta}>{item.user_name || item.user_id || 'Visitor'} · {item.status} · {date(item.updated_at)}</Text>
                {!!item.last_message && <Text numberOfLines={2} style={meta}>{item.last_message}</Text>}
                <PillButton small label={item.status === 'closed' ? 'Reopen' : 'Open'} disabled={busy || loading} onPress={() => select(item)} />
            </GlassCard>)}
            {!ticket && !queue.length && !error && (emptyInbox
                ? <EmptySupportInbox />
                : <Text style={meta}>No conversations match these filters.</Text>)}
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Support is unavailable. Refresh to try again.' }
function date(value: string) { return Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Date unavailable' }

function EmptySupportInbox() {
    const theme = useAppTheme()
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 28, gap: 8 }}>
        <Svg width={184} height={150} viewBox='0 0 184 150' accessible={false}>
            <Defs>
                <RadialGradient id='inboxGlow' cx='50%' cy='50%' r='50%'>
                    <Stop offset='0%' stopColor={theme.success} stopOpacity={0.28} />
                    <Stop offset='100%' stopColor={theme.success} stopOpacity={0} />
                </RadialGradient>
            </Defs>
            <Circle cx={92} cy={75} r={75} fill='url(#inboxGlow)' />
            <Circle cx={92} cy={75} r={60} fill='none' stroke={theme.success} strokeOpacity={0.22} strokeDasharray='3 6' />
            <Path d='M68 44 H116 Q132 44 132 60 V84 Q132 100 116 100 H88 L67 114 V100 Q52 100 52 84 V60 Q52 44 68 44Z'
                fill={theme.surface} stroke={theme.textMuted} strokeWidth={2} strokeLinejoin='round' />
            <Path d='M70 65 H111 M70 79 H95' stroke={theme.textSoft} strokeWidth={4} strokeLinecap='round' />
            <Circle cx={125} cy={96} r={21} fill={theme.success} stroke={theme.background} strokeWidth={4} />
            <Path d='M117 96 L123 102 L134 90' fill='none' stroke={theme.background} strokeWidth={3} strokeLinecap='round' strokeLinejoin='round' />
            <Path d='M45 29 L47 36 L54 38 L47 40 L45 47 L43 40 L36 38 L43 36Z M143 45 L145 50 L150 52 L145 54 L143 59 L141 54 L136 52 L141 50Z' fill={theme.success} />
        </Svg>
        <Text accessibilityRole='header' style={{ fontSize: 21, fontWeight: '700', color: theme.text, textAlign: 'center' }}>No open conversations</Text>
        <Text style={{ fontSize: 15, lineHeight: 22, color: theme.textMuted, textAlign: 'center', maxWidth: 280 }}>New support requests will appear here.</Text>
    </View>
}
