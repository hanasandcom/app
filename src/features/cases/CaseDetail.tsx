import { ScrollMore } from '../../components/ScrollMore'
import { Activity, ChevronDown, ChevronUp, MoreHorizontal, Timer } from 'lucide-react-native'
import { Metric } from '../../components/CompactControls'
import { Text } from '../../components/LocalizedText'
import { useAppTheme } from '../../theme/context'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { DropdownMenu, GlassCard, PillButton } from '../../components/ui'
import { CaseText, Actions, CaseInput, CaseLabels, Evidence, CheckFields } from './ui'
import { needsHumanReview, row, text, type CaseItem, type CaseChange } from './model'
import type { CaseController } from './controller'
export type CasePanel = 'overview' | 'comments' | 'events' | 'history' | 'notifications' | 'development'
export function CaseDetail({ item, panel, comment, setComment, ai, setAi, ops, host, writable, save, eventPage, onOpenHealth }: {
    item: CaseItem; panel: CasePanel; comment: string; setComment: (v: string) => void; ai: boolean; setAi: (v: boolean) => void; ops: CaseController; host: number; writable: boolean; save: (v: CaseChange, title: string) => void; eventPage: (page: number) => void; onOpenHealth?: (id: string) => void
}) {
    const theme = useAppTheme()
    const [limit, setLimit] = useState(30)
    const [commentSearch, setCommentSearch] = useState(''), [automated, setAutomated] = useState(true)
    if (panel === 'events') return <CaseEvents key={[item.id, item.eventSnapshot].join('/')} item={item} disabled={!ops.idle(host)} eventPage={eventPage} />
    if (panel === 'history') return <GlassCard>
        <View style={{ gap: 12 }}>
            <CaseText heading>Case history</CaseText>
            {item.history.length ? item.history.slice(0, limit).map((v, i) => <View key={text(v.id) || i}>
                <CaseText heading>{text(v.action).replaceAll('_', ' ')} · {eventDate(v.at)}</CaseText>
                <CaseText>{text(v.actor)}{ '\n' }{text(v.note)}</CaseText>
                <CaseText>{v.fromStatus !== v.toStatus ? `${text(v.fromStatus)} → ${text(v.toStatus)}` : ''}{v.fromSeverity !== v.toSeverity ? ` · Severity ${text(v.fromSeverity)} → ${text(v.toSeverity)}` : ''}{v.action === 'notifications_changed' ? `Notifications ${v.notificationsEnabled ? 'enabled' : 'disabled'}` : ''}</CaseText>
            </View>) : <CaseText>No case history recorded.</CaseText>}
            {item.history.length > limit && <ScrollMore load={() => setLimit(limit + 30)} />}
        </View>
    </GlassCard>
    if (panel === 'notifications') return <GlassCard>
        <View style={{ gap: 12 }}>
            <CaseText heading>Notifications</CaseText>
            <PillButton
                label={item.notificationsEnabled ? 'Disable notifications' : 'Enable notifications'}
                disabled={!writable}
                onPress={() => save({ notificationsEnabled: !item.notificationsEnabled }, 'Change notifications?')}
            />

            {item.notifications.slice(0, limit).map((v, i) => <View key={text(v.messageId) || i}>
                <CaseText heading>{v.deliveredAt ? `Delivered ${eventDate(v.deliveredAt)}` : 'Delivery pending'}</CaseText>
                {!!v.error && <CaseText>{text(v.error)}</CaseText>}
                {!!v.nextAttemptAt && <CaseText>Retry · {eventDate(v.nextAttemptAt)}</CaseText>}
                {!!v.messageId && <CaseText>{text(v.messageId)}</CaseText>}
                {v.message ? <Evidence value={row(v.message)} /> : <CaseText>Original message content is unavailable.</CaseText>}
            </View>)}

            {item.notifications.length > limit && <ScrollMore load={() => setLimit(limit + 30)} />}
            {!item.notifications.length && <CaseText>No notifications recorded.</CaseText>}

        </View>
    </GlassCard>
    if (panel === 'comments') return <GlassCard>
        <View style={{ gap: 12 }}>
            <CaseText heading>Comments</CaseText>
            <CaseInput label='Search comments' value={commentSearch} onChange={setCommentSearch} ops={ops} host={host} limit={200} />
            <PillButton
                label={automated ? 'Hide automated comments' : 'Show automated comments'}
                onPress={() => { if (ops.idle(host)) setAutomated(!automated) }}
            />

            {item.comments.filter(c => (automated || c.actorType !== 'automation') && `${text(c.author)} ${text(c.body)}`.toLowerCase().includes(commentSearch.toLowerCase())).slice(0, limit).map((v, i) => <View key={text(v.id) || i}>
                <CaseText heading>{text(v.author)} · {eventDate(v.createdAt)}{v.actorType === 'automation' ? ' · Automated' : ''}</CaseText>
                <CaseText>{text(v.body)}</CaseText>
            </View>)}

            {item.comments.filter(c => (automated || c.actorType !== 'automation') && `${text(c.author)} ${text(c.body)}`.toLowerCase().includes(commentSearch.toLowerCase())).length > limit && <ScrollMore load={() => setLimit(limit + 30)} />}
            {!item.comments.length && <CaseText>No comments yet.</CaseText>}

            <CaseInput label='Comment' disabled={!writable} value={comment} onChange={setComment} ops={ops} host={host} multiline />
            <PillButton label='Add comment' disabled={!writable || !comment.trim()} onPress={() => save({ comment }, 'Add this comment?')} />

        </View>
    </GlassCard>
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
            {!!item.summary && <CaseText>{item.summary}</CaseText>}
            {[
                ['First seen', eventDate(item.createdAt)],
                ['Last seen', eventDate(item.lastSeenAt || item.updatedAt)],
                ['Recovered', eventDate(item.resolvedAt)],
            ].map(([label, value]) => value ? <View key={label} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 }}>
                <Text style={{ color: theme.textMuted, fontSize: 13 }}>{label}</Text>
                <Text style={{ color: theme.text, fontSize: 13, fontVariant: ['tabular-nums'] }}>{value}</Text>
            </View> : null)}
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

function CaseSection({ title, children }: { title: string; children: React.ReactNode }) {
    const theme = useAppTheme()
    const [open, setOpen] = useState(false)
    const Chevron = open ? ChevronUp : ChevronDown
    return <GlassCard style={{ paddingVertical: 6, paddingHorizontal: 16 }}>
        <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>{title}</Text>
            <Chevron size={18} color={theme.textMuted} />
        </Pressable>
        {open && <View style={{ paddingBottom: 10 }}>{children}</View>}
    </GlassCard>
}

function eventDate(raw: unknown) {
    const d = new Date(text(raw))
    if (!Number.isFinite(d.getTime())) return ''
    const pad = (n: number) => String(n).padStart(2, '0')
    return [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('.') + ' ' + [d.getHours(), d.getMinutes()].map(pad).join(':')
}

function CaseEvents({ item, disabled, eventPage }: { item: CaseItem, disabled: boolean, eventPage: (page: number) => void }) {
    const [expanded, setExpanded] = useState(-1)
    const theme = useAppTheme()
    const page = item.eventPage || 0, total = item.eventTotal ?? item.events.length
    return <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
                <CaseText>{total} runs · {item.occurrences} occurrences</CaseText>
                {!!item.eventSnapshot && <CaseText>As of {eventDate(item.eventSnapshot)}</CaseText>}
            </View>
        </View>
        {!item.events.length && <CaseText>No events</CaseText>}
        {item.events.map((v, i) => {
            const open = i === expanded, Chevron = open ? ChevronUp : ChevronDown
            return <GlassCard key={text(v.id) || i} style={{ gap: 8, padding: 14 }}>
                <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setExpanded(open ? -1 : i)} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Text style={{ flex: 1, color: theme.text, fontWeight: '600' }}>{text(v.outcome) || 'Run'}</Text>
                        <Text style={{ color: theme.textMuted, fontSize: 13 }}>{eventDate(v.startedAt)}</Text>
                        <Chevron size={16} color={theme.textMuted} />
                    </View>
                    {!!text(v.message) && <Text style={{ color: theme.text }} numberOfLines={open ? undefined : 2}>{text(v.message)}</Text>}
                    {v.durationMs != null && <Metric icon={Timer} label='Duration' value={String(v.durationMs) + ' ms'} />}
                </Pressable>
                {open && <>
                    {!!eventDate(v.completedAt) && <CaseText>Completed {eventDate(v.completedAt)}</CaseText>}
                    {!!text(v.id) && <CaseText>Run ID · {text(v.id)}</CaseText>}
                    <CheckFields value={row(v.details)} />
                </>}
            </GlassCard>
        })}
        {(page + 1) * 50 < total && <ScrollMore remote disabled={disabled} load={() => eventPage(page + 1)} />}
    </View>
}
