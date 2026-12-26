import { IncrementalRows } from './IncrementalRows'
import { IconAction, CompactTabs } from './CompactControls'
import { CalendarDays, Plus, Minus, ChevronLeft, Search, X, ArrowRight, Share2, Repeat, Radio, RadioOff, Info } from 'lucide-react-native'
import { useState } from 'react'
import { VoiceTextInput } from './VoiceTextInput'
import { Pressable, TextInput, View } from 'react-native'
import { Text } from './LocalizedText'
import Svg, { Polyline } from 'react-native-svg'
import { GlassCard, PillButton, SectionTitle } from './ui'
import { useAppTheme } from '../theme/context'
import { loadPresets, type LoadHistoryRow, type LoadDraft, type LoadQuota, type LoadSummary, type LoadTest } from '../lib/load-tests'

function Copy({ children }: { children: React.ReactNode }) {
    const theme = useAppTheme()
    return <Text selectable style={{ color: theme.textMuted, lineHeight: 21 }}>{children}</Text>
}
const number = (value: number | null | undefined, suffix = '') => value == null ? 'Unavailable' : `${value.toLocaleString()}${suffix}`
const date = (value: string) => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'Unavailable'
function Input({ label, value, onChange, disabled, numeric = false, nativeKey }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean; numeric?: boolean; nativeKey: number }) {
    const theme = useAppTheme()
    const Field = numeric ? TextInput : VoiceTextInput
    return <View style={{ gap: 5, flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
        <Copy>{label}</Copy>
        <Field key={nativeKey} accessibilityLabel={label} value={value} editable={!disabled} onChangeText={onChange}
            maxLength={numeric ? 6 : 2000} autoCapitalize='none' autoCorrect={false} spellCheck={false} autoComplete='off'
            keyboardType={numeric ? 'number-pad' : 'url'} textContentType={numeric ? 'none' : 'URL'}
            style={{ color: theme.text, borderColor: theme.surfaceBorderSoft, borderWidth: 1, borderRadius: 10, padding: 12 }} />
    </View>
}
export function LoadTestLaunch({ draft, onDraft, disabled, hostRevision, quota, onReview }: {
    draft: LoadDraft; onDraft: (value: LoadDraft, structural?: boolean) => void; disabled: boolean; hostRevision: number; quota: LoadQuota | null; onReview: () => void
}) {
    const theme = useAppTheme()
    return <GlassCard style={{ gap: 12 }}>
        <Input nativeKey={hostRevision} label='Endpoint URL' value={draft.url} disabled={disabled} onChange={url => onDraft({ ...draft, url })} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {loadPresets.map(preset => <PillButton key={`${preset.name}:${hostRevision}`} small label={preset.name} disabled={disabled}
                onPress={() => onDraft({ ...draft, timeout: preset.timeout, stages: preset.stages.map(stage => ({ ...stage })) }, true)} />)}
        </View>
        <Input nativeKey={hostRevision} label='Timeout (1–120 s)' value={draft.timeout ? String(draft.timeout) : ''} numeric disabled={disabled} onChange={value => onDraft({ ...draft, timeout: Number(value) })} />

        {draft.stages.map((stage, index) => <View key={index} style={{ flexDirection: 'row', gap: 10 }}>
            <Input nativeKey={hostRevision} label={`Stage ${index + 1} (s)`} value={String(stage.duration.endsWith('s') ? stage.duration.slice(0, -1) : stage.duration.endsWith('m') ? Number(stage.duration.slice(0, -1)) * 60 : stage.duration)} numeric disabled={disabled}
                onChange={value => onDraft({ ...draft, stages: draft.stages.map((item, i) => i === index ? { ...item, duration: `${value}s` } : item) })} />
            <Input nativeKey={hostRevision} label='Users (0–100)' value={Number.isFinite(stage.target) ? String(stage.target) : ''} numeric disabled={disabled}
                onChange={value => onDraft({ ...draft, stages: draft.stages.map((item, i) => i === index ? { ...item, target: value === '' ? Number.NaN : Number(value) } : item) })} />
            {draft.stages.length > 1 && <View style={{ alignSelf: 'flex-end', paddingBottom: 3 }}>
                <IconAction key={`remove:${hostRevision}`} icon={Minus} label={`Remove stage ${index + 1}`} disabled={disabled}
                    onPress={() => onDraft({ ...draft, stages: draft.stages.filter((_, i) => i !== index) }, true)} />
            </View>}
        </View>)}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
                {quota && <View accessible accessibilityLabel={`${quota.remaining} of ${quota.limit} runs remaining${quota.resetsAt ? ', resets ' + date(quota.resetsAt) : ''}`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <CalendarDays size={16} color={theme.textMuted} />
                    <Text style={{ color: quota.remaining ? theme.textMuted : theme.danger, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                        {`${quota.remaining}/${quota.limit}`}
                    </Text>
                </View>}
            </View>
            <IconAction key={`add:${hostRevision}`} icon={Plus} label='Add stage' disabled={disabled || draft.stages.length >= 8}
                onPress={() => onDraft({ ...draft, stages: [...draft.stages, { duration: '10s', target: 1 }] }, true)} />
            <IconAction icon={ArrowRight} label='Review test' disabled={disabled || !quota || quota.remaining <= 0 || !draft.url.trim()} onPress={onReview} />
        </View>
    </GlassCard>
}
export function LoadTestHistory({ rows, lane, onLane, onSelect, query, onQuery, onLookup, disabled, hostRevision }: {
    rows: LoadHistoryRow[] | null; lane: 'mine' | 'recent'; onLane: (value: 'mine' | 'recent') => void; onSelect: (id: string) => void
    query: string; onQuery: (value: string) => void; onLookup: () => void; disabled: boolean; hostRevision: number
}) {
    const [search, setSearch] = useState(false)
    const theme = useAppTheme()
    return <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
                <CompactTabs labels={['Mine', 'Global']} selected={lane === 'mine' ? 0 : 1}
                    onSelect={index => { if (!disabled) onLane(index ? 'recent' : 'mine') }} />
            </View>
            <IconAction icon={search ? X : Search} label={search ? 'Close search' : 'Find scan'} onPress={() => setSearch(!search)} />
        </View>
        {search && <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <Input nativeKey={hostRevision} label='Scan ID' value={query} disabled={disabled} onChange={onQuery} />
            <IconAction icon={ArrowRight} label='Open scan' disabled={disabled || !query.trim()} onPress={onLookup} />
        </View>}
        {rows === null ? <Copy>History unavailable</Copy> : !rows.length ? <Copy>No checks yet</Copy> :
            rows.map(item => <Pressable key={item.id} accessibilityRole='button' disabled={disabled} onPress={() => onSelect(item.id)}>
                <GlassCard style={{ gap: 5, padding: 14 }}>
                    <Text numberOfLines={1} ellipsizeMode='middle' style={{ color: theme.text, fontWeight: '600' }}>{item.url}</Text>
                    <Text style={{ color: theme.textMuted }}>{item.status} · {date(item.createdAt)}{item.p95 != null ? ' · p95 ' + number(item.p95, ' ms') : ''}</Text>
                </GlassCard>
            </Pressable>)}
    </View>
}
function Summary({ value, title }: { value: LoadSummary; title: string }) {
    const theme = useAppTheme()
    const [details, setDetails] = useState(false)
    const samples = value.series.flatMap(series => series.points.map(point => ({ ...point, name: series.name })))
    return <View style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ fontWeight: '600', color: theme.text }}>{title}</Text>
            {!!samples.length && <IconAction icon={details ? X : Info} label={details ? 'Hide samples' : 'Show samples'} onPress={() => setDetails(!details)} />}
        </View>
        <Copy>{[value.requests != null && number(value.requests) + ' requests', value.checks != null && number(value.checks) + ' checks',
            value.failures != null && number(value.failures) + ' failures', value.failureRate != null && (value.failureRate * 100).toFixed(2) + '% failed'].filter(Boolean).join(' · ') || 'No totals yet'}</Copy>
        <Copy>{Object.entries(value.duration).filter(([, v]) => v != null).map(([key, v]) => key + ' ' + number(v, ' ms')).join(' · ')}</Copy>
        {value.series.map(series => {
            const keys = [...new Set(series.points.flatMap(point => Object.keys(point.values)))]
            return <View key={series.name} style={{ gap: 5 }}>
                <Copy>{series.name === 'rps' ? 'Requests per second' : series.name === 'latency' ? 'Latency · milliseconds' : 'Errors · count'}</Copy>
                <Svg width='100%' height={100} viewBox='0 0 300 100' accessibilityLabel={`${series.name} chart. Use Show samples for values.`}>
                    {keys.map((key, index) => {
                        const values = series.points.flatMap((point, i) => Object.hasOwn(point.values, key) ? [{ value: point.values[key], index: i }] : []), max = Math.max(1, ...series.points.flatMap(point => Object.values(point.values)))
                        return <Polyline key={key} points={values.map(point => `${point.index * 300 / Math.max(1, series.points.length - 1)},${95 - point.value / max * 90}`).join(' ')} fill='none' stroke={index ? theme.textMuted : theme.text} strokeWidth={2} />
                    })}
                </Svg>
            </View>
        })}
        {details && <IncrementalRows rows={samples} batch={25} render={(sample, index) => <Copy key={index}>{sample.name} · {sample.time}: {Object.entries(sample.values).map(([key, value]) => `${key} ${value}`).join(' · ')}</Copy>} />}
    </View>
}
export function LoadTestReport({ test, disabled, busy, liveStatus, participants, onBack, onRerun, onJoin, onStop, onShare }: {
    test: LoadTest; disabled: boolean; busy: boolean; liveStatus: string; participants: number | null
    onBack: () => void; onRerun: () => void; onJoin: () => void; onStop: () => void; onShare: () => void
}) {
    const [output, setOutput] = useState<'logs' | 'errors'>('logs')
    const [details, setDetails] = useState(false)
    const listening = liveStatus.startsWith('Live') || liveStatus.startsWith('Connecting')
    const rows = test[output]
    return <>
        <GlassCard style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <IconAction icon={ChevronLeft} label='Back to checks' disabled={busy} onPress={onBack} />
                <IconAction icon={details ? X : Info} label={details ? 'Hide run details' : 'Run details'} onPress={() => setDetails(!details)} />
                <IconAction icon={listening ? RadioOff : Radio} label={listening ? 'Stop listening' : 'Review public live join'} disabled={!listening && disabled} onPress={listening ? onStop : onJoin} />
                <IconAction icon={Share2} label='Share result link' onPress={onShare} />
                <IconAction icon={Repeat} label='Review rerun' disabled={disabled || ['queued', 'running'].includes(test.status)} onPress={onRerun} />
            </View>
            <SectionTitle title={test.status} body={test.url} />
            <Copy>{[date(test.createdAt), test.durationMs != null && number(test.durationMs, ' ms'), test.queuePosition != null && 'Queue ' + test.queuePosition].filter(Boolean).join(' · ')}</Copy>
            {liveStatus !== 'Not listening' && <Copy>{liveStatus}{participants != null && ' · ' + participants + ' viewers'}</Copy>}
            {details && <>
                <Copy>{test.id}</Copy>
                <Copy>{[test.startedAt && 'Started ' + date(test.startedAt), test.finishedAt && 'Finished ' + date(test.finishedAt),
                    test.runNumber != null && 'Run ' + test.runNumber, test.timeout != null && 'Timeout ' + test.timeout + 's',
                    test.exitCode != null && 'Exit ' + test.exitCode, test.visits != null && test.visits + ' visits'].filter(Boolean).join(' · ')}</Copy>
                {!!test.stages.length && <Copy>{test.stages.map(stage => stage.duration + ' → ' + stage.target + ' users').join(', ')}</Copy>}
            </>}
        </GlassCard>
        <GlassCard style={{ gap: 12 }}>
            <Summary value={test.summary} title='Latest run' />
            {test.p95Delta != null && <Copy>p95 improvement {number(test.p95Delta, ' ms')}</Copy>}
            {test.previous && <Summary value={test.previous} title='Previous run' />}
        </GlassCard>
        <GlassCard style={{ gap: 12 }}>
            <CompactTabs labels={['Logs · ' + test.logs.length, 'Errors · ' + test.errors.length]} selected={output === 'logs' ? 0 : 1}
                onSelect={index => setOutput(index ? 'errors' : 'logs')} />
            {test.outputLimited && <Copy>Output truncated</Copy>}
            <IncrementalRows key={test.id + output} rows={rows} render={(line, index) => <Copy key={index}>{line}</Copy>} />
            {!rows.length && <Copy>No {output}</Copy>}
        </GlassCard>
    </>
}
