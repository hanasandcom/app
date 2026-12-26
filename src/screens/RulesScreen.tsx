import { ruleCopy } from '../lib/rule-copy'
import { ReadRetry } from '../components/ReadRetry'
import { PreviewMore } from '../components/PreviewMore'
import { ScrollMore } from '../components/ScrollMore'
import { IconAction, CompactTabs } from '../components/CompactControls'
import { useEffect, useMemo, useRef, useState } from 'react'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { ChevronDown, ChevronLeft, RotateCcw, Trash2, Plus, Search, X } from 'lucide-react-native'
import { useVisibleRequests } from '../hooks/useVisibleRequests'
import { ActivityIndicator, Alert, FlatList, Pressable, Switch, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import type { AppSettings } from '../types'
import { DropdownMenu, GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { createRuleDraft, ruleDraftChanged, rulesImpersonationActive, canPreviewOrganizationRule, createOrganizationRule, loadOrganizationRule, loadOrganizationRules, olderRuleHistory, previewOrganizationRule, RuleRequestError, rulePreviewWindow, rulesAccountScope, setOrganizationRuleEnabled, updateOrganizationRule, type OrganizationRule, type RuleCategory, type RuleCondition, type RuleDefinition, type RuleDetail, type RuleDraft, type RulePreview, type RulePreviewWindow, type RulesContext } from '../lib/organization-rules'

export function RulesScreen(props: { settings: AppSettings, category: RuleCategory }) {
    const identity = rulesAccountScope(props.settings)
    const account = useRef({ identity, revision: 0 })
    if (account.current.identity !== identity) account.current = { identity, revision: account.current.revision + 1 }
    return <RulesWorkspace key={`${account.current.revision}/${props.category}`} {...props} />
}
const categoryName = { match: 'Match rules', analysis: 'Analysis rules', detection: 'Detection rules' }
function draftOf(rule: OrganizationRule): RuleDraft {
    return JSON.parse(JSON.stringify({ name: rule.name, explanation: rule.explanation, severity: rule.severity, enabled: rule.enabled, definition: rule.definition })) as RuleDraft
}
function RulesWorkspace({ settings, category }: { settings: AppSettings, category: RuleCategory }) {
    const theme = useAppTheme()
    const [context, setContext] = useState<RulesContext | null>(null)
    const [detail, setDetail] = useState<RuleDetail | null>(null)
    const [draft, setDraft] = useState<RuleDraft | null>(null)
    const [definitionJson, setDefinitionJson] = useState('')
    const [query, setQuery] = useState('')
    const [searchOpen, setSearchOpen] = useState(false)
    const [pulling, setPulling] = useState(false)
    const list = useRef<FlatList<OrganizationRule>>(null)
    const [loading, setLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [conflict, setConflict] = useState(false)
    const [preview, setPreview] = useState<RulePreview | null>(null)
    const [expandedEvent, setExpandedEvent] = useState('')
    const [previewWindow, setPreviewWindow] = useState<RulePreviewWindow | null>(null)
    const [hours, setHours] = useState<1 | 24 | 168>(24)
    const operation = useRef(false)
    const sequence = useRef(0)
    const controller = useRef<AbortController | null>(null)
    const interrupted = useRef<(() => void) | null>(null)
    const { visible, finishWhenVisible } = useVisibleRequests(() => {
        if (operation.current) return
        if (interrupted.current) interrupted.current()
        else if (!draft) void loadList()
    }, () => {
        sequence.current++
        controller.current?.abort()
    })
    useEffect(() => {
        if (draft || loading || busy) return
        const timer = setInterval(() => { if (visible.current) void loadList() }, 30_000)
        return () => clearInterval(timer)
    }, [draft, loading, busy])
    const text = { color: theme.textMuted, fontSize: 14, lineHeight: 21 }
    const heading = { color: theme.text, fontSize: 19, fontWeight: '600' as const }
    const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, alignItems: 'center' as const }
    const input = { color: theme.text, backgroundColor: theme.surfaceStrong, padding: 12, borderRadius: 12, fontSize: 15 }
    const impersonating = rulesImpersonationActive(settings)
    const editable = !impersonating && !!context?.canManage && (!detail || detail.canEdit && !detail.isHistorical)
        && (draft?.definition.stage !== 'analyze' || context?.canManageRetention === true)
    const filtered = context?.rules.map(ruleCopy).filter(rule => `${rule.name} ${rule.id} ${rule.explanation} ${rule.family || ''}`.toLowerCase().includes(query.trim().toLowerCase())) || []
    const isBuiltin = detail?.rule.source === 'hanasand'
    const canPreview = useMemo(() => {
        try { return canPreviewOrganizationRule(isBuiltin ? JSON.parse(definitionJson) : draft?.definition) }
        catch { return false }
    }, [isBuiltin, definitionJson, draft])
    const dirty = !!draft && (ruleDraftChanged(draft, detail ? draftOf(detail.rule) : createRuleDraft(category)) || isBuiltin && definitionJson !== JSON.stringify(detail.rule.definition, null, 2))
    function startRead(retry: () => void) {
        interrupted.current = retry
        controller.current?.abort(); controller.current = new AbortController()
        return { request: ++sequence.current, signal: controller.current.signal }
    }
    function current(request: number) { return visible.current && request === sequence.current }
    function confirm(title: string, message: string, action: () => void, danger = false) {
        Alert.alert(title, message, [{ text: 'Cancel', style: 'cancel' }, { text: 'Continue', style: danger ? 'destructive' : 'default', onPress: () => { if (visible.current) action() } }])
    }
    async function loadList() {
        if (!visible.current) return
        const { request, signal } = startRead(() => void loadList())
        setLoading(true); setError('')
        try { const result = await loadOrganizationRules(settings, category, signal); if (current(request)) setContext(result) }
        catch (cause) {
            if (current(request)) {
                if (cause instanceof RuleRequestError && [401, 403].includes(cause.status)) setContext(null)
                setError(message(cause))
            }
        }
        finally { if (current(request)) { interrupted.current = null; setLoading(false); setPulling(false) } }
    }
    async function open(id: string) {
        if (!visible.current || !context) return
        const { request, signal } = startRead(() => void open(id))
        setLoading(true); setError(''); setPreview(null); setPreviewWindow(null)
        try {
            const result = await loadOrganizationRule(settings, context, id, signal)
            if (!current(request)) return
            setDetail(result); setDraft(draftOf(result.rule)); setDefinitionJson(JSON.stringify(result.rule.definition, null, 2)); setConflict(false)
        } catch (cause) { if (current(request)) setError(message(cause)) }
        finally { if (current(request)) { interrupted.current = null; setLoading(false); setPulling(false) } }
    }
    function closeEditor() {
        const close = () => { interrupted.current = null; sequence.current++; controller.current?.abort(); setDetail(null); setDraft(null); setPreview(null); setError(''); setConflict(false); setLoading(false); void loadList() }
        if (dirty) confirm('Discard unsaved changes?', 'Your changes have not been saved.', close, true)
        else close()
    }
    function change(next: RuleDraft) {
        setDraft(next); setPreview(null); setPreviewWindow(null)
    }
    function definition(next: RuleDefinition) { if (draft) change({ ...draft, definition: next, severity: next.action === 'drop' ? 'low' : draft.severity }) }
    async function write(action: () => Promise<OrganizationRule>) {
        if (operation.current || !visible.current || !context || conflict) return
        operation.current = true; setBusy(true); setError(''); setNotice('')
        function finish(apply: () => void) {
            finishWhenVisible(() => {
                operation.current = false
                setBusy(false)
                apply()
            })
        }
        try {
            const result = await action()
            finish(() => {
                setNotice('Rule saved.')
                setDraft(draftOf(result)); setDefinitionJson(JSON.stringify(result.definition, null, 2))
                setDetail({ scope: context.scope, organizationId: context.organization.id, canEdit: false, isHistorical: false, rule: { ...result, version: result.version! }, audit: [], nextOffset: null })
                void open(result.id)
            })
        } catch (cause) {
            finish(() => {
                setError(message(cause))
                if (cause instanceof RuleRequestError && cause.status === 409) setConflict(true)
            })
        }
    }
    function preparedDraft(): RuleDraft {
        if (!draft) throw new Error('Open a rule first.')
        if (!isBuiltin) return draft
        let value: unknown
        try { value = JSON.parse(definitionJson) } catch { throw new Error('The rule definition is not valid JSON.') }
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Use a JSON object for the rule definition.')
        return { ...draft, definition: value as RuleDefinition }
    }
    function save() {
        if (!context || !draft || !editable || conflict) return
        let value: RuleDraft
        try { value = preparedDraft() } catch (cause) { setError(message(cause)); return }
        confirm(detail ? 'Save rule changes?' : 'Create enabled rule?', `${context.organization.name}: ${value.definition.action === 'drop' ? 'This Analyze rule can drop eligible future events.' : 'This rule will apply to new events.'} Existing events will not be reprocessed.`, () => { void write(() => detail ? updateOrganizationRule(settings, context, detail, value) : createOrganizationRule(settings, context, value)) }, value.definition.action === 'drop')
    }
    async function checkMatches(next = false) {
        if (!visible.current || !context || !draft || operation.current || loading) return
        const { request, signal } = startRead(() => void checkMatches(next))
        setLoading(true); setError('')
        try {
            const value = preparedDraft()
            const window = next && previewWindow ? previewWindow : rulePreviewWindow(hours)
            const result = await previewOrganizationRule(settings, context, value.definition, window, next ? preview?.cursor || null : null, signal)
            if (!current(request)) return
            setPreview(next && preview ? {
                count: preview.count + result.count, scanned: preview.scanned + result.scanned,
                events: [...preview.events, ...result.events.filter(row => !preview.events.some(old => old.id === row.id))],
                cursor: result.cursor?.id === preview.cursor?.id && result.cursor?.time === preview.cursor?.time ? null : result.cursor,
            } : result)
            setPreviewWindow(window)
        } catch (cause) { if (current(request)) setError(message(cause)) }
        finally { if (current(request)) { interrupted.current = null; setLoading(false); setPulling(false) } }
    }
    function field(label: string, value: string, onChange: (value: string) => void, maxLength: number, multiline = false) {
        return <View style={{ gap: 6 }}><Text style={text}>{label}</Text><VoiceTextInput accessibilityLabel={label} style={[input, multiline && { minHeight: 90, textAlignVertical: 'top' }]} value={value} onChangeText={onChange} maxLength={maxLength} multiline={multiline} editable={editable && !busy && !loading && !conflict} autoCorrect={false} autoCapitalize='none' /></View>
    }
    const icon = { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: theme.surfaceBorder, alignItems: 'center' as const, justifyContent: 'center' as const }
    const canCreate = !impersonating && context?.canManage && (category !== 'analysis' || context.canManageRetention)
    if (!draft) return <Screen key='list' title={categoryName[category]} scroll={false} contentStyle={{ paddingBottom: 0, paddingHorizontal: 0 }}
        right={<View style={row}>
            <Pressable accessibilityRole='button' accessibilityLabel={searchOpen ? 'Close search' : 'Search rules'} style={icon}
                onPress={() => { setSearchOpen(!searchOpen); setQuery('') }}>
                {searchOpen ? <X size={20} color={theme.text} /> : <Search size={20} color={theme.text} />}
            </Pressable>
            {canCreate && <Pressable accessibilityRole='button' accessibilityLabel='Create rule' style={icon} disabled={busy || loading}
                onPress={() => { setDetail(null); setDraft(createRuleDraft(category)); setConflict(false); setNotice(''); setPreview(null); setError('') }}>
                <Plus size={21} color={theme.text} />
            </Pressable>}
        </View>}
        belowHeader={searchOpen && <View style={{ marginHorizontal: 20, marginBottom: 12 }}>
            <VoiceTextInput autoFocus accessibilityLabel='Search rules' autoCorrect={false} autoCapitalize='none' placeholder='Search rules…'
                placeholderTextColor={theme.textSoft} value={query} onChangeText={value => { setQuery(value); list.current?.scrollToOffset({ offset: 0, animated: false }) }} style={input} />
        </View>}>
        <FlatList ref={list} data={filtered} keyExtractor={item => item.id} style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 168, gap: 12 }} keyboardDismissMode='on-drag' keyboardShouldPersistTaps='handled'
            indicatorStyle={theme.isLight ? 'black' : 'white'} refreshing={pulling}
            onRefresh={() => { if (!loading && !busy) { setPulling(true); void loadList() } }}
            ListHeaderComponent={error || notice || (!context && loading && !pulling) ? <View style={{ gap: 8 }}>
                {!!error && <InlineNotice message={error} />}
                {!!notice && <InlineNotice message={notice} />}
                {!context && loading && !pulling && <ActivityIndicator />}
            </View> : null}
            ListEmptyComponent={context && !loading ? <Text style={text}>{query ? 'No matching rules' : 'No rules yet'}</Text> : null}
            renderItem={({ item }) => <Pressable accessibilityRole='button' disabled={busy} onPress={() => { setNotice(''); void open(item.id) }}>
                <GlassCard style={{ gap: 6 }}>
                    <Text style={heading}>{item.name}</Text>
                    {!!item.explanation && <Text numberOfLines={2} style={text}>{item.explanation}</Text>}
                    <View style={row}>
                        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: item.enabled ? theme.success : theme.textSoft }} />
                        <Text style={text}>{item.enabled ? 'Enabled' : 'Disabled'} · {item.severity}</Text>
                        {item.hitCount != null && item.hitCount > 0 && <Text style={[text, { marginLeft: 'auto' }]}>{item.hitCount} {item.hitCount === 1 ? 'hit' : 'hits'}</Text>}
                    </View>
                </GlassCard>
            </Pressable>} />
    </Screen>
    const locked = !editable || busy || loading || conflict
    return <Screen key='editor' title={categoryName[category]}
        left={<IconAction icon={ChevronLeft} label='Back to rules' disabled={busy || loading} onPress={closeEditor} />}
        right={detail && <IconAction icon={RotateCcw} label='Reset draft' disabled={busy || loading}
            onPress={() => confirm('Reset draft?', 'Discard local changes and load the latest rule?', () => { void open(detail.rule.id) }, true)} />}>
        {!!error && <InlineNotice title={conflict ? 'Rule changed remotely' : 'Rules unavailable'} message={error} />}
        {!!notice && <InlineNotice title='Rule saved' message={notice} />}
        {loading && <ActivityIndicator />}
        {draft && context && <>
            <GlassCard style={{ gap: 10 }}>
                {detail && <Text style={text}>{[ 'v' + detail.rule.version, detail.rule.source, detail.isHistorical ? 'Historical · Read only' : !editable ? 'Read only' : '' ].filter(Boolean).join(' · ')}</Text>}
                {field('Rule name', draft.name, name => change({ ...draft, name }), 120)}
                {field('Description', draft.explanation, explanation => change({ ...draft, explanation }), 500, true)}
                <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                        <Text style={text}>Severity</Text>
                        <DropdownMenu title='Severity' label={draft.severity} disabled={locked || draft.definition.action === 'drop'}
                            items={['low', 'medium', 'high', 'critical'].map(value => ({ label: value, selected: value === draft.severity, disabled: locked || draft.definition.action === 'drop', onPress: () => change({ ...draft, severity: value }) }))} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={text}>Stage</Text>
                        <DropdownMenu title='Stage' label={draft.definition.stage || 'Match'} disabled={locked || !!detail}
                            items={(['match', 'analyze', 'detect'] as const).map(value => ({ label: value, selected: value === draft.definition.stage,
                                disabled: locked || !!detail || value === 'analyze' && !context.canManageRetention, onPress: () => definition({ ...draft.definition, stage: value, action: 'keep' }) }))} />
                    </View>
                </View>
                {!isBuiltin && draft.definition.stage === 'analyze' ? <>
                    <View pointerEvents={locked ? 'none' : 'auto'} style={{ opacity: locked ? 0.65 : 1 }}>
                        <CompactTabs labels={['Store', 'Drop eligible events']} selected={draft.definition.action === 'drop' ? 1 : 0}
                            onSelect={i => { if (!locked) definition({ ...draft.definition, action: i ? 'drop' : 'keep' }) }} />
                    </View>
                    {draft.definition.action === 'keep' && <DropdownMenu title='Store scope' label={'Store · ' + (draft.definition.storeScope || 'all').replaceAll('_', ' ')}
                        disabled={locked || !detail} items={(['all', 'custom_drop'] as const).map(value => ({ label: value.replaceAll('_', ' '), disabled: locked || !detail, selected: value === (draft.definition.storeScope || 'all'),
                            onPress: () => definition({ ...draft.definition, storeScope: value }) }))} />}
                </> : <Text style={text}>{draft.definition.action === 'drop' ? 'Drop' : 'Store'}</Text>}
                {isBuiltin ? <><Text style={text}>Definition · JSON</Text><VoiceTextInput accessibilityLabel='Complete rule definition JSON' value={definitionJson} onChangeText={value => { setDefinitionJson(value); setPreview(null); setPreviewWindow(null) }} multiline autoCorrect={false} autoCapitalize='none' maxLength={100000} editable={editable && !busy && !loading && !conflict} style={[input, { minHeight: 260, fontFamily: 'monospace', textAlignVertical: 'top' }]} /></>
                    : <><View style={[row, { justifyContent: 'space-between' }]}><Text style={heading}>Match all</Text><IconAction icon={Plus} label='Add condition' disabled={!editable || busy || loading || conflict || (draft.definition.conditions?.length || 0) >= 8} onPress={() => definition({ ...draft.definition, conditions: [...draft.definition.conditions || [], { path: 'event_type', operator: 'equals', value: '' } as RuleCondition] })} /></View>{(draft.definition.conditions || []).map((condition, index) => <View key={index} style={{ gap: 8, paddingVertical: 10 }}>
                        {field(`Condition ${index + 1} field`, condition.path, path => definition({ ...draft.definition, conditions: draft.definition.conditions?.map((item, i) => i === index ? { ...item, path } : item) }), 80)}
                        <DropdownMenu title='Operator' label={condition.operator} disabled={locked}
                            items={(['equals', 'contains', 'regex'] as const).map(operator => ({ label: operator, disabled: locked, selected: operator === condition.operator,
                                onPress: () => definition({ ...draft.definition, conditions: draft.definition.conditions?.map((item, i) => i === index ? { ...item, operator } : item) }) }))} />
                        {field(`Condition ${index + 1} value`, condition.value, value => definition({ ...draft.definition, conditions: draft.definition.conditions?.map((item, i) => i === index ? { ...item, value } : item) }), 200)}
                        <View style={row}><Text style={text}>Case sensitive</Text><Switch accessibilityLabel={`Condition ${index + 1} case sensitive`} value={condition.caseSensitive === true} disabled={!editable || busy || loading || conflict} onValueChange={caseSensitive => definition({ ...draft.definition, conditions: draft.definition.conditions?.map((item, i) => i === index ? { ...item, caseSensitive } : item) })} /><IconAction danger icon={Trash2} label={`Remove condition ${index + 1}`} disabled={!editable || busy || loading || conflict || (draft.definition.conditions?.length || 0) <= 1} onPress={() => definition({ ...draft.definition, conditions: draft.definition.conditions?.filter((_, i) => i !== index) })} /></View>
                    </View>)}</>}
                <PillButton label={detail ? 'Save rule changes' : 'Create enabled rule'} tone='accent' disabled={!editable || busy || loading || conflict} onPress={save} />
                {detail && <PillButton label={detail.rule.enabled ? 'Disable rule' : 'Enable rule'} tone={detail.rule.enabled ? 'danger' : 'default'} disabled={!editable || busy || loading || conflict} onPress={() => confirm(detail.rule.enabled ? 'Disable rule?' : 'Enable rule?', 'This changes handling of future events. The rule and its history are retained; Unsaved editor changes will be discarded.', () => { void write(() => setOrganizationRuleEnabled(settings, context, detail, !detail.rule.enabled)) }, detail.rule.enabled)} />}
            </GlassCard>
            {canPreview && <GlassCard style={{ gap: 10 }}>
                <Text style={heading}>Sample matches</Text>
                {isBuiltin && <Text style={text}>Field conditions only. Thresholds and correlations are excluded.</Text>}
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                        <CompactTabs labels={['1h', '24h', '7d']} selected={[1, 24, 168].indexOf(hours)} onSelect={i => {
                            if (busy || loading) return
                            setHours(([1, 24, 168] as const)[i]); setPreview(null); setPreviewWindow(null)
                        }} />
                    </View>
                    <IconAction icon={Search} label='Check matches' disabled={busy || loading} onPress={() => void checkMatches()} />
                </View>
                {preview && <><Text style={text}>{preview.count} of {preview.scanned} matched</Text>
                    {preview.events.map(event => {
                        const open = expandedEvent === event.id
                        const summary = event.normalized.message || event.normalized.service || event.normalized.event_type
                        return <View key={event.id} style={{ gap: 6 }}>
                            <Pressable accessibilityRole='button' accessibilityState={{ expanded: open }} onPress={() => setExpandedEvent(open ? '' : event.id)}
                                style={[row, { minHeight: 48 }]}>
                                <View style={{ flex: 1 }}>
                                    {typeof summary === 'string' && <Text numberOfLines={2} style={{ color: theme.text }}>{summary}</Text>}
                                    <Text style={text}>{new Date(event.timestamp).toLocaleString()}</Text>
                                </View>
                                <ChevronDown size={16} color={theme.textMuted} style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }} />
                            </Pressable>
                            {open && <Text selectable style={[text, { fontFamily: 'monospace', fontSize: 12 }]}>{JSON.stringify(event.normalized, null, 2)}</Text>}
                        </View>
                    })}
                    {preview.cursor && <PreviewMore cursor={preview.cursor} count={preview.events.length} disabled={busy || loading || !!error} load={() => void checkMatches(true)} />}</>}
            </GlassCard>}
            {detail && context && <RuleHistory key={detail.rule.id + ':' + detail.rule.version} settings={settings} context={context} detail={detail} />}
        </>}
    </Screen>
}
function message(cause: unknown) { return cause instanceof Error ? cause.message : 'Unable to load rules. Please retry.' }

function RuleHistory({ settings, context, detail }: { settings: AppSettings; context: RulesContext; detail: RuleDetail }) {
    const theme = useAppTheme()
    const [history, setHistory] = useState(detail)
    const [pending, setPending] = useState(false)
    const [error, setError] = useState('')
    const request = useRef<AbortController | null>(null)
    const { visible } = useVisibleRequests(() => {
        if (request.current?.signal.aborted) { request.current = null; void more() }
    }, () => request.current?.abort())
    useEffect(() => {
        setHistory(detail); setPending(false); setError('')
        return () => { request.current?.abort(); request.current = null }
    }, [detail])
    async function more() {
        if (!visible.current || request.current || history.nextOffset === null) return
        const controller = new AbortController()
        request.current = controller
        setPending(true); setError('')
        try {
            const next = await olderRuleHistory(settings, context, history, controller.signal)
            if (!controller.signal.aborted) setHistory(next)
        } catch (cause) {
            if (!controller.signal.aborted) setError(message(cause))
        } finally {
            if (request.current === controller && !controller.signal.aborted) { request.current = null; setPending(false) }
        }
    }
    return <GlassCard style={{ gap: 12 }}>
        <Text style={{ color: theme.text, fontSize: 17, fontWeight: '600' }}>History</Text>
        {!history.audit.length && !pending && !error && <Text style={{ color: theme.textMuted }}>No changes yet</Text>}
        {history.audit.map(event => <View key={event.id} style={{ gap: 3 }}>
            <Text style={{ color: theme.text }}>{event.event_type.replaceAll('_', ' ')}</Text>
            <Text style={{ color: theme.textMuted, fontSize: 13 }}>{new Date(event.created_at).toLocaleString()}</Text>
        </View>)}
        {pending && <ActivityIndicator accessibilityLabel='Loading history' />}
        {!!error && <><InlineNotice message={error} /><ReadRetry read={() => void more()} /></>}
        {history.nextOffset !== null && <ScrollMore remote disabled={pending || !!error} load={() => void more()} />}
    </GlassCard>
}
