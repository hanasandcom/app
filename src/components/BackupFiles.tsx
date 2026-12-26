import { IconAction, Metric } from './CompactControls'
import { Search, X, ShieldCheck, ShieldAlert, Clock, CheckCircle2, AlertCircle } from 'lucide-react-native'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Text } from './LocalizedText'
import { filterBackupFiles, type BackupFile, type BackupOperation } from '../lib/database-operations'
import { GlassCard, InlineNotice, DropdownMenu, SectionTitle } from './ui'
import { DatabaseInput } from './DatabaseQuery'
import { useAppTheme } from '../theme/context'

function localTime(value?: string | null) {
    if (!value || !Number.isFinite(Date.parse(value))) return ''
    const d = new Date(value)
    const pad = (n: number) => String(n).padStart(2, '0')
    return [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('.') + ' ' + [d.getHours(), d.getMinutes()].map(pad).join(':')
}

export function BackupFiles({ files, selected, onSelect }: { files: BackupFile[]; selected: string; onSelect: (file: string) => void }) {
    const theme = useAppTheme(), [service, setService] = useState(''), [date, setDate] = useState(''), [search, setSearch] = useState('')
    const [filters, setFilters] = useState(false)
    const matches = filterBackupFiles(files, service, date, search)
    return <GlassCard style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <SectionTitle title='Archives' />
            <IconAction icon={filters ? X : Search} label={filters ? 'Clear filters' : 'Search archives'} onPress={() => {
                setFilters(!filters); setSearch(''); setService(''); setDate('')
            }} />
        </View>
        {filters && <>
            <DatabaseInput label='Filename' value={search} onChangeText={setSearch} />
            <DatabaseInput label='Date (YYYY-MM-DD)' value={date} onChangeText={setDate} />
            <DropdownMenu title='Service' label={service || 'All services'} items={['', ...new Set(files.map(file => file.service))].map(value => ({
                label: value || 'All services', selected: service === value, onPress: () => setService(value)
            }))} />
        </>}
        {matches.map(file => {
            const active = selected === file.file
            const Badge = file.verified ? ShieldCheck : ShieldAlert
            return <View key={file.file} style={{ gap: 6 }}>
                <Pressable accessibilityRole='button' accessibilityState={{ selected: active }} onPress={() => onSelect(file.file)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
                    <Badge size={19} accessibilityLabel={file.verified ? 'Verified' : 'Unverified'} color={file.verified ? theme.success : theme.warning} />
                    <View style={{ flex: 1 }}>
                        <Text numberOfLines={active ? undefined : 1} ellipsizeMode='middle' style={{ color: active ? theme.accent : theme.text, fontWeight: '600' }}>{localTime(file.mtime) || file.service}</Text>
                        <Text style={{ color: theme.textMuted }}>{[localTime(file.mtime) && file.service.replace(/_database$/, ''), file.size].filter(Boolean).join(' · ')}</Text>
                    </View>
                </Pressable>
                {active && <>
                    <Text selectable style={{ color: theme.textMuted }}>{file.file}</Text>
                    {!!file.checksumSha256 && <Text selectable style={{ color: theme.text }}>SHA-256 · {file.checksumSha256}</Text>}
                    <Text style={{ color: theme.textMuted }}>{file.verified ? 'Verified ' + localTime(file.verifiedAt) : 'Unverified'}{file.releaseCommit && ' · ' + file.releaseCommit}</Text>
                </>}
            </View>
        })}
        {!matches.length && <Text style={{ color: theme.textMuted }}>{files.length ? 'No matches' : 'No archives'}</Text>}
    </GlassCard>
}
export function BackupHistory({ operations }: { operations: BackupOperation[] }) {
    const theme = useAppTheme()
    return <View style={{ gap: 14 }}>
        <SectionTitle title='History' />
        {operations.map(operation => {
            const Status = operation.error ? AlertCircle : CheckCircle2
            return <GlassCard key={operation.id} style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Status size={19} color={operation.error ? theme.danger : operation.status === 'succeeded' ? theme.success : theme.textMuted} accessibilityLabel={operation.status} />
                    <Text style={{ flex: 1, color: theme.text, fontWeight: '600', textTransform: 'capitalize' }}>{operation.kind.replaceAll('_', ' ')}</Text>
                    <Text style={{ color: theme.textMuted }}>{localTime(operation.startedAt)}</Text>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
                    <Text style={{ color: operation.error ? theme.danger : theme.textMuted }}>{operation.status.replaceAll('_', ' ')}</Text>
                    {operation.durationMs != null && <Metric icon={Clock} label='Duration' value={(operation.durationMs / 1000).toFixed(1) + ' s'} />}
                    {!!operation.targetDatabase && <Text style={{ color: theme.textMuted }}>{operation.targetDatabase}</Text>}
                </View>
                {operation.stage && operation.status !== 'succeeded' && <Text style={{ color: theme.textMuted }}>{operation.stage.replaceAll('_', ' ')}</Text>}
                {operation.retention && <Text style={{ color: theme.textMuted }}>{operation.retention.deleted} archives deleted · {operation.retention.examined} checked</Text>}
                <InlineNotice message={operation.error?.startsWith('The backup service needs attention') ? 'No failure cause was recorded.' : operation.error || undefined} />
            </GlassCard>
        })}
        {!operations.length && <Text style={{ color: theme.textMuted }}>No recorded operations.</Text>}
    </View>
}
