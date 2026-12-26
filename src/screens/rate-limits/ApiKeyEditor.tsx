import { IncrementalRows } from '../../components/IncrementalRows'
import { IconAction } from '../../components/CompactControls'
import { ChevronLeft, Plus, RotateCcw, Trash2, ChevronDown, ChevronUp } from 'lucide-react-native'
import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { Text } from '../../components/LocalizedText'
import { DropdownMenu, GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { useAppTheme } from '../../theme/context'
import { keyPayload, ratePeriods, type KeyScope, type RateKey, type RateKeyDraft, type RateOwner, type RateRoute, type RateTier } from '../../lib/rate-limits'
import { fieldNumber, newRateId, numberText, RateField, RateRouteFields, RateText, RateToggle } from './RateLimitFields'

export function ApiKeyEditor({ apiKey, routes, tiers, owners, disabled, onSave, onDelete, onClose, onDraftChange }: {
    apiKey: RateKey | null; routes: RateRoute[]; tiers: RateTier[]; owners: RateOwner[]; disabled: boolean
    onSave: (draft: RateKeyDraft, id?: string) => void; onDelete: (key: RateKey) => void; onClose: () => void; onDraftChange: () => void
}) {
    const theme = useAppTheme()
    const [draft, setDraftValue] = useState<RateKeyDraft>(() => apiKey ? JSON.parse(JSON.stringify(apiKey)) as RateKeyDraft : {
        ownerId: '', name: '', tier: tiers[0]?.id || 'custom', description: '', enabled: true, expiresAt: '', scopes: []
    })
    const [metadata, setMetadata] = useState(false)
    const [choosingOwner, setChoosingOwner] = useState(false)
    const [query, setQuery] = useState('')
    const [selectedScope, setSelectedScope] = useState<string | null>(null)
    const [error, setError] = useState('')
    const setDraft: typeof setDraftValue = (value) => { onDraftChange(); setDraftValue(value) }
    const matching = owners.filter((owner) => `${owner.name} ${owner.email} ${owner.id}`.toLowerCase().includes(query.toLowerCase()))
    const tier = tiers.find((item) => item.id === draft.tier)
    const scope = draft.scopes.find((item) => item.id === selectedScope)
    const patchScope = (patch: Partial<KeyScope>) => setDraft({ ...draft, scopes: draft.scopes.map((item) => item.id === selectedScope ? { ...item, ...patch } : item) })
    function save() {
        try { const payload = keyPayload(draft); setError(''); onSave(payload, apiKey?.id) }
        catch (cause) { setError(cause instanceof Error ? cause.message : 'Check the key fields.') }
    }
    return <>
        <GlassCard style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <IconAction icon={ChevronLeft} label='Back to keys' onPress={onClose} />
                <Pressable disabled={!apiKey} accessibilityRole='button' accessibilityState={{ expanded: metadata }}
                    onPress={() => setMetadata(!metadata)} style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontSize: 18, fontWeight: '600' }}>{apiKey ? 'Edit key' : 'New key'}</Text>
                    {apiKey && <RateText>{apiKey.keyPrefix} · {apiKey.organizationId || 'Personal'} {metadata ? '⌃' : '⌄'}</RateText>}
                </Pressable>
                {apiKey && <>
                    <IconAction icon={RotateCcw} label='Reset draft' disabled={disabled} onPress={() => Alert.alert('Discard changes?', 'Restore the last loaded key and scopes.', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Discard', style: 'destructive', onPress: () => {
                            setDraft(JSON.parse(JSON.stringify(apiKey)) as RateKeyDraft); setSelectedScope(null); setError('')
                        } },
                    ])} />
                    <IconAction icon={Trash2} label='Delete key permanently' danger disabled={disabled} onPress={() => onDelete(apiKey)} />
                </>}
            </View>
            {metadata && apiKey && <>
                {Object.entries({ Created: apiKey.createdAt, Updated: apiKey.updatedAt, 'Last used': apiKey.lastUsedAt }).map(([label, date]) =>
                    date ? <RateText key={label}>{label} · {new Date(date).toLocaleString()}</RateText> : null)}
            </>}
            <RateField label='Key name' value={draft.name} onChange={(name) => setDraft({ ...draft, name })} disabled={disabled} />
            <RateField label='Description' value={draft.description} onChange={(description) => setDraft({ ...draft, description })} disabled={disabled} />
            <Pressable accessibilityRole='button' accessibilityState={{ expanded: choosingOwner }} disabled={disabled}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 }}
                onPress={() => { setQuery(''); setChoosingOwner(!choosingOwner) }}>
                <Text style={{ flex: 1, color: theme.text }}>Owner · {owners.find(owner => owner.id === draft.ownerId)?.name || draft.ownerId || 'Choose account'}</Text>
                {choosingOwner ? <ChevronUp color={theme.textMuted} size={18} /> : <ChevronDown color={theme.textMuted} size={18} />}
            </Pressable>
            {choosingOwner && !disabled && <>
                <RateField label='Search owners' value={query} onChange={setQuery} placeholder='Name, email or ID' />
                {!matching.length && <RateText>No matches</RateText>}
                <IncrementalRows key={query} rows={matching} batch={12} render={owner => <Pressable key={owner.id} accessibilityRole='button' style={{ minHeight: 44 }}
                    onPress={() => { setDraft({ ...draft, ownerId: owner.id }); setChoosingOwner(false) }}>
                    <Text style={{ color: owner.id === draft.ownerId ? theme.accent : theme.text }}>{owner.name}</Text>
                    <RateText>{owner.email || owner.id}</RateText>
                </Pressable>} />
            </>}
            <RateField label='Expiry (ISO date or timestamp)' value={draft.expiresAt} onChange={(expiresAt) => setDraft({ ...draft, expiresAt })} placeholder='2027-12-31T23:59:59.999Z' disabled={disabled} />
            <RateToggle label='Key enabled' value={draft.enabled} onChange={(enabled) => setDraft({ ...draft, enabled })} disabled={disabled} />
            <DropdownMenu title='Tier' label={'Tier · ' + (tier?.label || draft.tier)} disabled={disabled}
                items={tiers.map(item => ({ label: item.label, disabled, selected: draft.tier === item.id, onPress: () => setDraft({ ...draft, tier: item.id }) }))} />
            {tier && !!draft.scopes.length && <PillButton small label='Apply tier limits to all scopes' disabled={disabled}
                onPress={() => tier && setDraft({ ...draft, scopes: draft.scopes.map((item) => ({ ...item, limits: { ...tier.defaultLimits } })) })} />}
        </GlassCard>
        <GlassCard style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ color: theme.text, fontSize: 18, fontWeight: '600' }}>Routes · {draft.scopes.length}</Text>
                <IconAction icon={Plus} label='Add route scope' disabled={disabled} onPress={() => {
                    const item: KeyScope = { id: newRateId(), method: 'GET', route: '/api/', enabled: true,
                        limits: tier ? { ...tier.defaultLimits } : { perSecond: null, perMinute: null, perHour: null, perDay: null } }
                    setDraft({ ...draft, scopes: [...draft.scopes, item] }); setSelectedScope(item.id)
                }} />
            </View>
            {!!draft.scopes.length && <DropdownMenu title='Route scope' label={scope ? scope.method + ' ' + scope.route : 'Choose route'}
                items={draft.scopes.map(item => ({ label: item.method + ' ' + item.route + (item.enabled ? '' : ' · Disabled'),
                    selected: item.id === selectedScope, onPress: () => setSelectedScope(item.id) }))} />}
            {scope && <View style={{ gap: 12 }}>
                <RateToggle label='Scope enabled' value={scope.enabled} disabled={disabled} onChange={(enabled) => patchScope({ enabled })} />
                <RateRouteFields {...scope} routes={routes} disabled={disabled} onChange={patchScope} />
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                    {ratePeriods.map(period => <View key={period} style={{ flexBasis: '46%', flexGrow: 1 }}><RateField label={period.replace('per', 'Per ')} value={numberText(scope.limits[period])}
                        numeric disabled={disabled} placeholder='No limit' onChange={(value) => patchScope({ limits: { ...scope.limits, [period]: value.trim() ? fieldNumber(value) : null } })} /></View>)}
                </View>
                <PillButton label='Remove route' tone='danger' disabled={disabled} onPress={() => {
                    setDraft({ ...draft, scopes: draft.scopes.filter((item) => item.id !== selectedScope) }); setSelectedScope(null)
                }} />
            </View>}
        </GlassCard>
        <InlineNotice message={error} />
        <PillButton label={apiKey ? 'Review changes' : 'Review new key'} tone='accent' disabled={disabled} onPress={save} />
    </>
}
