import { ScrollMore } from '../../components/ScrollMore'
import { Bell, BellOff, BotMessageSquare, CircleX, Search, SquarePen, Send, X, Activity, CalendarDays, CircleCheck, Clock, ChevronDown, ChevronUp, MoreHorizontal, Timer } from 'lucide-react-native'
import { IconAction, roundIconStyle, Metric } from '../../components/CompactControls'
import { Text } from '../../components/LocalizedText'
import { useAppTheme } from '../../theme/context'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { DropdownMenu, GlassCard, PillButton } from '../../components/ui'
import { CaseText, Actions, CaseInput, CaseLabels, Evidence, CheckFields } from './ui'
import { eventDate, needsHumanReview, row, text, type CaseItem, type CaseChange } from './model'
import type { CaseController } from './controller'
export type CasePanel = 'overview' | 'comments' | 'events' | 'history' | 'notifications' | 'development'
export function CaseDetail({ item, panel, comment, setComment, ai, setAi, ops, host, writable, save, eventPage, onOpenHealth }: {
    item: CaseItem; panel: CasePanel; comment: string; setComment: (v: string) => void; ai: boolean; setAi: (v: boolean) => void; ops: CaseController; host: number; writable: boolean; save: (v: CaseChange, title: string) => void; eventPage: (page: number) => void; onOpenHealth?: (id: string) => void
}) {
    const theme = useAppTheme()
    const [limit, setLimit] = useState(30)
    const [commentSearch, setCommentSearch] = useState(''), [automated, setAutomated] = useState(true)
    if (panel === 'events') return <CaseEvents key={[item.id, item.eventSnapshot].join('/')} item={item} disabled={!ops.idle(host)} eventPage={eventPage} />
    const [searching, setSearching] = useState(false)
    const [composing, setComposing] = useState(false)
    if (panel === 'history') return <View>
        {item.history.slice(0, limit).map((v, i) => {
            const change = [
                v.fromStatus !== v.toStatus && [v.fromStatus, v.toStatus].filter(Boolean).join(' → '),
                v.fromSeverity !== v.toSeverity && [v.fromSeverity, v.toSeverity].filter(Boolean).join(' → '),
                v.action === 'notifications_changed' && (v.notificationsEnabled ? 'Notifications on' : 'Notifications off'),
            ].filter(Boolean).join(' · ').replaceAll('_', ' ')
            return <CaseRow key={text(v.id) || i} title={change || text(v.action).replaceAll('_', ' ')} date={eventDate(v.at)}>
                {!!text(v.actor) && <CaseText>{text(v.actor)}</CaseText>}
                {!!text(v.note) && <CaseSummary summary={text(v.note)} />}
            </CaseRow>
        })}
        {!item.history.length && <CaseText>No history</CaseText>}
        {item.history.length > limit && <ScrollMore load={() => setLimit(limit + 30)} />}
    </View>
    if (panel === 'notifications') return <View>
        <View style={{ alignSelf: 'flex-end' }}>
            <IconAction icon={item.notificationsEnabled ? Bell : BellOff} label={item.notificationsEnabled ? 'Disable notifications' : 'Enable notifications'}
                disabled={!writable} onPress={() => save({ notificationsEnabled: !item.notificationsEnabled }, item.notificationsEnabled ? 'Disable notifications?' : 'Enable notifications?')} />
        </View>
        {item.notifications.slice(0, limit).map((v, i) => <CaseSection key={text(v.messageId) || i}
            title={v.deliveredAt ? 'Delivered' : v.error ? 'Failed' : 'Pending'} date={eventDate(v.deliveredAt || v.createdAt)}>
            {!!v.error && <CaseText>{text(v.error)}</CaseText>}
            {!!v.nextAttemptAt && <CaseText>Retry · {eventDate(v.nextAttemptAt)}</CaseText>}
            {!!v.messageId && <CaseText>{text(v.messageId)}</CaseText>}
            {!!v.message && <Evidence value={row(v.message)} />}
        </CaseSection>)}
        {item.notifications.length > limit && <ScrollMore load={() => setLimit(limit + 30)} />}
        {!item.notifications.length && <CaseText>No notifications</CaseText>}
    </View>
    if (panel === 'comments') {
        const matches = item.comments.filter(c => (automated || c.actorType !== 'automation') && (text(c.author) + ' ' + text(c.body)).toLowerCase().includes(commentSearch.toLowerCase()))
        return <View>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                <IconAction icon={searching ? X : Search} label={searching ? 'Close search' : 'Search comments'} onPress={() => { setSearching(!searching); setCommentSearch('') }} />
                <Pressable accessibilityRole='togglebutton' accessibilityState={{ checked: automated }} accessibilityLabel='Automated comments'
                    style={roundIconStyle(automated ? theme.accent : theme.surfaceBorder)} onPress={() => setAutomated(!automated)}>
                    <BotMessageSquare size={19} color={automated ? theme.accent : theme.textMuted} />
                </Pressable>
                {item.canManage && <IconAction icon={composing ? X : SquarePen} label={composing ? 'Close editor' : 'Add comment'} disabled={!writable} onPress={() => setComposing(!composing)} />}
            </View>
            {searching && <CaseInput label='Search comments' value={commentSearch} onChange={setCommentSearch} ops={ops} host={host} limit={200} />}
            {composing && <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                <View style={{ flex: 1 }}><CaseInput label='Comment' disabled={!writable} value={comment} onChange={setComment} ops={ops} host={host} multiline /></View>
                <IconAction icon={Send} label='Send comment' disabled={!writable || !comment.trim()} onPress={() => save({ comment }, 'Add this comment?')} />
            </View>}
            {matches.slice(0, limit).map((v, i) => <CaseRow key={text(v.id) || i} title={text(v.author)} date={eventDate(v.createdAt)} automated={v.actorType === 'automation'}>
                <CaseSummary summary={text(v.body)} />
            </CaseRow>)}
            {matches.length > limit && <ScrollMore load={() => setLimit(limit + 30)} />}
            {!matches.length && <CaseText>{item.comments.length ? 'No results' : 'No comments'}</CaseText>}
        </View>
    }
    if (panel !== 'overview') return null
    const title = item.title.startsWith(item.id + ' · ') ? item.title.slice(item.id.length + 3) : item.title
    const finished = ['closed', 'resolved'].includes(item.status)
    const statusAction = finished ? 'Reopen case' : item.status === 'in_progress' ? 'Set as open' : 'Start progress'
    return <View style={{ gap: 12 }}>
        <GlassCard style={{ gap: 10, padding: 16 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1 }}><CaseText heading>{title || item.id}</CaseText></View>
                {(writable || onOpenHealth) && <DropdownMenu title='Case actions' label='' iconOnly outlined
                    icon={<MoreHorizontal size={19} color={theme.text} />} disabled={!ops.idle(host)}
                    items={[
                        ...(onOpenHealth ? [{ label: 'View health check', onPress: () => { if (ops.idle(host)) onOpenHealth(item.automationId) } }] : []),
                        ...(writable ? [
                            { label: statusAction, onPress: () => save({ status: item.status === 'open' ? 'in_progress' : 'open' }, statusAction + '?') },
                            ...['low', 'medium', 'high', 'critical'].map(severity => ({
                                label: 'Severity · ' + severity, selected: severity === item.severity, disabled: severity === item.severity,
                                onPress: () => save({ severity }, 'Change severity to ' + severity + '?'),
                            })),
                        ] : []),
                    ]} />}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <CaseLabels status={item.status} severity={item.severity} />
                <Metric icon={Activity} label='Occurrences' value={item.occurrences.toLocaleString()} />
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
                {([
                    [CalendarDays, 'First seen', eventDate(item.createdAt)],
                    [Clock, 'Last seen', eventDate(item.lastSeenAt || item.updatedAt)],
                    [CircleCheck, 'Recovered', eventDate(item.resolvedAt)],
                ] as const).map(([Icon, label, value]) => value ? <View key={label} accessible accessibilityLabel={label + ', ' + value}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Icon size={14} color={theme.textMuted} />
                    <Text style={{ color: theme.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] }}>{value}</Text>
                </View> : null)}
            </View>
            {!!item.summary && <CaseSummary key={item.id} summary={item.summary} />}
        </GlassCard>

        {item.resolution && <GlassCard>
            <View style={{ gap: 8 }}>
                <CaseText heading>{item.resolution.type === 'ai' ? 'Resolved by AI' : item.resolution.type === 'automation' ? 'Recovered automatically' : item.resolution.type === 'unknown' ? 'Resolver not recorded' : 'Resolved by a person'}</CaseText>
                <CaseText>{text(item.resolution.actor) || 'Identity unavailable'} · {eventDate(item.resolution.at)}{ '\n' }{text(item.resolution.note)}</CaseText>
                {item.resolution.confirmedAt ? <CaseText>Confirmed by {text(item.resolution.confirmedBy)} · {eventDate(item.resolution.confirmedAt)}</CaseText> : needsHumanReview(item) && <><CaseText>Awaiting human confirmation.</CaseText><PillButton
                    label='Confirm resolution'
                    disabled={!writable}
                    onPress={() => save({ confirmResolutionId: text(item.resolution?.id) }, 'Confirm this resolution was reviewed?')}
                /></>}
            </View>
        </GlassCard>}

        {!finished && item.canManage && <CaseSection title='Resolve or close'>
            <View style={{ gap: 8 }}>
                <CaseInput label='Resolution comment' disabled={!writable} value={comment} onChange={setComment} ops={ops} host={host} multiline />
                <PillButton
                    label={`${ai ? '✓ ' : ''}AI resolution · Review required`}
                    disabled={!writable}
                    onPress={() => { if (ops.idle(host)) setAi(!ai) }}
                />
                <Actions>
                    {['resolved', 'closed'].map(status => <PillButton
                        key={status}
                        label={status === 'resolved' ? 'Resolve' : 'Close'}
                        disabled={!writable || !comment.trim()}
                        onPress={() => save({ status, comment, ...(ai ? { resolutionMethod: 'ai' as const } : {}) }, `${status === 'resolved' ? 'Resolve' : 'Close'} this case?`)}
                    />)}
                </Actions>
            </View>
        </CaseSection>}

        <CaseSection title='Technical details'>
            <View style={{ gap: 10 }}>
                <CaseText>{item.events[0]?.details ? 'Event configuration' : 'Current configuration'}</CaseText>
                <CheckFields value={row(item.events[0]?.details || item.currentCheck)} />
                {item.events[0] && <View><CaseText heading>Latest result · {eventDate(item.eventSnapshot)}</CaseText><CaseText>{text(item.events[0].message)}{ '\n' }Duration: {item.events[0].durationMs == null ? 'Not recorded' : `${item.events[0].durationMs} ms`}</CaseText></View>}
                {item.relatedChecks.map((v, i) => <View key={text(v.id) || i}>
                    <CaseText heading>{text(v.name)} · {text(v.outcome)}</CaseText>
                    <CaseText>{text(v.message)}{ '\n' }{eventDate(v.completedAt)}</CaseText>
                </View>)}
            </View>
        </CaseSection>

        {!!Object.keys(item.diskDiagnostics).length && <GlassCard>
            <CaseText heading>Disk usage diagnostics</CaseText>
            <CaseText>Directory sizes can overlap. A partial scan may omit inaccessible or unmeasured directories.</CaseText>
            <Evidence value={item.diskDiagnostics} />
        </GlassCard>}

    </View>
}

function CaseRow({ title, date, automated, children }: { title: string; date: string; automated?: boolean; children: React.ReactNode }) {
    const theme = useAppTheme()
    return <View style={{ gap: 4, paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.surfaceBorder }}>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
            {automated && <BotMessageSquare size={16} color={theme.textMuted} accessibilityLabel='Automated' />}
            <Text style={{ flex: 1, color: theme.text, fontSize: 15, fontWeight: '600' }}>{title}</Text>
            <Text style={{ fontSize: 12, color: theme.textMuted }}>{date}</Text>
        </View>
        {children}
    </View>
}

function CaseSummary({ summary }: { summary: string }) {
    const theme = useAppTheme()
    const [open, setOpen] = useState(false)
    if (summary.length <= 40 && !summary.includes('\n')) return <CaseText>{summary}</CaseText>
    const Chevron = open ? ChevronUp : ChevronDown
    return <Pressable accessibilityRole='button' accessibilityLabel={summary} accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text numberOfLines={open ? undefined : 2} style={{ flex: 1, color: theme.textMuted, fontSize: 14, lineHeight: 20 }}>{summary}</Text>
        <Chevron size={16} color={theme.textMuted} />
    </Pressable>
}

function CaseSection({ title, date, children }: { title: string; date?: string; children: React.ReactNode }) {
    const theme = useAppTheme()
    const [open, setOpen] = useState(false)
    const Chevron = open ? ChevronUp : ChevronDown
    return <View style={{ paddingVertical: 4, borderBottomWidth: 1, borderColor: theme.surfaceBorder }}>
        <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>{title}</Text>
            {!!date && <Text style={{ fontSize: 12, color: theme.textMuted, marginRight: 8 }}>{date}</Text>}
            <Chevron size={18} color={theme.textMuted} />
        </Pressable>
        {open && <View style={{ paddingBottom: 10 }}>{children}</View>}
    </View>
}

function CaseEvents({ item, disabled, eventPage }: { item: CaseItem, disabled: boolean, eventPage: (page: number) => void }) {
    const [expanded, setExpanded] = useState(-1)
    const theme = useAppTheme()
    const page = item.eventPage || 0, total = item.eventTotal ?? item.events.length
    return <View>
        {!item.events.length && <CaseText>No events</CaseText>}
        {item.events.map((v, i) => {
            const open = i === expanded, Chevron = open ? ChevronUp : ChevronDown
            const outcome = text(v.outcome) || 'Run'
            const failed = outcome === 'failure' || outcome === 'failed'
            const passed = outcome === 'success' || outcome === 'passed'
            const Icon = failed ? CircleX : passed ? CircleCheck : Activity
            return <View key={text(v.id) || i} style={{ borderBottomWidth: 1, borderColor: theme.surfaceBorder }}>
                <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? -1 : i)}
                    style={{ minHeight: 52, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                    <Icon size={18} accessibilityLabel={outcome} color={failed ? theme.danger : passed ? theme.success : theme.textMuted} />
                    <Text style={{ flexGrow: 1, color: theme.text, fontSize: 13 }}>{eventDate(v.startedAt)}</Text>
                    {v.durationMs != null && <Metric icon={Timer} label='Duration' value={String(v.durationMs) + ' ms'} />}
                    <Chevron size={16} color={theme.textMuted} />
                </Pressable>
                {open && <View style={{ gap: 6, paddingBottom: 12 }}>
                    <CaseText>{[outcome, text(v.message)].filter(Boolean).join(' · ')}</CaseText>
                    {!!eventDate(v.completedAt) && <CaseText>Completed {eventDate(v.completedAt)}</CaseText>}
                    {!!text(v.id) && <CaseText>Run ID · {text(v.id)}</CaseText>}
                    {!!v.details && <CheckFields value={row(v.details)} />}
                </View>}
            </View>
        })}
        {(page + 1) * 50 < total && <ScrollMore remote disabled={disabled} load={() => eventPage(page + 1)} />}
    </View>
}
