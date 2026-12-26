import { IconAction } from '../../components/CompactControls'
import { RotateCcw, Plus } from 'lucide-react-native'
import { useState } from 'react'
import { Alert, View } from 'react-native'
import { Text } from '../../components/LocalizedText'
import { DropdownMenu, GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { useAppTheme } from '../../theme/context'
import { policyPayload, rateScopes, type RateOverride, type RatePolicy, type RateRoute } from '../../lib/rate-limits'
import { fieldNumber, newRateId, numberText, RateField, RateRouteFields, RateText, RateToggle } from './RateLimitFields'

export function PolicyEditor({ policy, routes, disabled, onSave, onDraftChange }: {
    policy: RatePolicy; routes: RateRoute[]; disabled: boolean; onSave: (value: RatePolicy) => void; onDraftChange: () => void
}) {
    const theme = useAppTheme()
    const [draft, setDraftValue] = useState<RatePolicy>(() => JSON.parse(JSON.stringify(policy)) as RatePolicy)
    const [selected, setSelected] = useState<string | null>(null)
    const [error, setError] = useState('')
    const setDraft: typeof setDraftValue = (value) => { onDraftChange(); setDraftValue(value) }
    const override = draft.overrides.find((item) => item.id === selected)
    const update = (patch: Partial<RateOverride>) => setDraft((value) => ({ ...value,
        overrides: value.overrides.map((item) => item.id === selected ? { ...item, ...patch } : item)
    }))
    function save() {
        try { policyPayload(draft); setError(''); onSave(draft) }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Check the policy fields.') }
    }
    const row = { flexDirection: 'row', alignItems: 'center', gap: 10 } as const
    return <>
        <GlassCard style={{ gap: 12 }}>
            <View style={row}>
                <View style={{ flex: 1 }}>
                    <RateToggle label='Global rate limits' value={draft.enabled} disabled={disabled} onChange={enabled => setDraft({ ...draft, enabled })} />
                </View>
                <IconAction icon={RotateCcw} label='Reset policy draft' disabled={disabled} onPress={() => Alert.alert('Discard policy changes?', 'Restore the last loaded policy.', [
                    { text: 'Cancel', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => {
                        setDraft(JSON.parse(JSON.stringify(policy)) as RatePolicy); setSelected(null); setError('')
                    } },
                ])} />
            </View>
            {!!policy.updatedAt && <RateText>{[new Date(policy.updatedAt).toLocaleString(), policy.updatedBy].filter(Boolean).join(' · ')}</RateText>}
            {rateScopes.map(scope => <View key={scope} style={{ gap: 6 }}>
                <Text style={{ color: theme.text, fontWeight: '600', textTransform: 'capitalize' }}>{scope}</Text>
                <View style={row}>
                    <View style={{ flex: 1 }}><RateField label='Window (ms)' numeric disabled={disabled} value={numberText(draft.defaults[scope].windowMs)}
                        onChange={value => setDraft({ ...draft, defaults: { ...draft.defaults, [scope]: { ...draft.defaults[scope], windowMs: fieldNumber(value) } } })} /></View>
                    <View style={{ flex: 1 }}><RateField label='Max requests' numeric disabled={disabled} value={numberText(draft.defaults[scope].maxRequests)}
                        onChange={value => setDraft({ ...draft, defaults: { ...draft.defaults, [scope]: { ...draft.defaults[scope], maxRequests: fieldNumber(value) } } })} /></View>
                </View>
            </View>)}
        </GlassCard>
        <GlassCard style={{ gap: 12 }}>
            <View style={row}>
                <Text style={{ flex: 1, color: theme.text, fontSize: 17, fontWeight: '600' }}>Overrides · {draft.overrides.length}</Text>
                <IconAction icon={Plus} label='Add override' disabled={disabled} onPress={() => {
                    const item: RateOverride = { id: newRateId(), enabled: true, method: 'GET', route: '/api/', scope: 'authenticated', windowMs: 60000, maxRequests: 60 }
                    setDraft({ ...draft, overrides: [...draft.overrides, item] }); setSelected(item.id)
                }} />
            </View>
            {!!draft.overrides.length && <DropdownMenu label={override ? override.method + ' ' + override.route : 'Choose route'} title='Route overrides'
                items={draft.overrides.map(item => ({ label: item.method + ' ' + item.route + ' · ' + item.scope + (item.enabled ? '' : ' · Off'),
                    selected: selected === item.id, onPress: () => setSelected(item.id) }))} />}
            {override && <View style={{ gap: 12 }}>
                <RateToggle label='Override enabled' value={override.enabled} disabled={disabled} onChange={(enabled) => update({ enabled })} />
                <DropdownMenu label={override.scope} title='Scope' disabled={disabled}
                    items={rateScopes.map(scope => ({ label: scope, disabled, selected: scope === override.scope, onPress: () => update({ scope }) }))} />
                <RateRouteFields key={override.id} {...override} routes={routes} disabled={disabled} onChange={update} />
                <View style={row}><View style={{ flex: 1 }}><RateField label='Window (ms)' value={numberText(override.windowMs)} numeric disabled={disabled} onChange={(value) => update({ windowMs: fieldNumber(value) })} />
                </View><View style={{ flex: 1 }}><RateField label='Max requests' value={numberText(override.maxRequests)} numeric disabled={disabled} onChange={(value) => update({ maxRequests: fieldNumber(value) })} />
                </View></View>
                <PillButton small label='Remove override' tone='danger' disabled={disabled} onPress={() => {
                    setDraft({ ...draft, overrides: draft.overrides.filter((item) => item.id !== selected) }); setSelected(null)
                }} />
            </View>}
        </GlassCard>
        <InlineNotice message={error} />
        <PillButton label='Review global policy' tone='accent' disabled={disabled} onPress={save} />
    </>
}
