import { IconAction } from './CompactControls'
import { Search, X, ShieldCheck, ShieldAlert, ChevronDown, ChevronUp } from 'lucide-react-native'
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
    const theme = useAppTheme(), [selected, setSelected] = useState('')
    return <GlassCard style={{ gap: 12 }}>
        <SectionTitle title='History' />
        {operations.map(operation => <View key={operation.id} style={{ gap: 8 }}>
            <Pressable accessibilityRole='button' accessibilityState={{ expanded: selected === operation.id }}
                style={{ flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 48 }}
                onPress={() => setSelected(selected === operation.id ? '' : operation.id)}>
                <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.text, fontWeight: '600' }}>{operation.kind.replaceAll('_', ' ')}</Text>
                    <Text style={{ color: operation.error ? theme.danger : theme.textMuted }}>{operation.status}</Text>
                </View>
                <Text style={{ color: theme.textMuted }}>{localTime(operation.startedAt)}</Text>
                {selected === operation.id ? <ChevronUp color={theme.textMuted} size={16} /> : <ChevronDown color={theme.textMuted} size={16} />}
            </Pressable>
            {selected === operation.id && <><Text style={{ color: theme.text }}>Stage: {operation.stage} · Trigger: {operation.trigger} · Actor: {operation.actorId}</Text>
                <Text style={{ color: theme.textMuted }}>Archive: {operation.file || 'Not assigned'}{operation.targetDatabase ? `\nTarget: ${operation.targetDatabase}` : ''}{operation.finishedAt ? `\nFinished: ${localTime(operation.finishedAt)}` : ''}{operation.durationMs !== null ? `\nDuration: ${(operation.durationMs / 1000).toFixed(1)} seconds` : ''}</Text>
                <Text selectable style={{ color: theme.textMuted }}>Checksum: {operation.checksumSha256 || 'Not recorded'} · Archive entries: {operation.archiveEntries ?? 'Not recorded'}{operation.releaseCommit ? `\nRelease: ${operation.releaseCommit}` : ''}</Text>{operation.retention && <Text style={{ color: theme.textMuted }}>Retention: {operation.retention.examined} examined / {operation.retention.deleted} deleted · Cutoff {localTime(operation.retention.cutoffAt)}</Text>}
                {operation.sourceIntegrity && <Text style={{ color: theme.textMuted }}>Source: {operation.sourceIntegrity.schemas} schemas / {operation.sourceIntegrity.tables} tables / {operation.sourceIntegrity.estimatedRows} estimated rows</Text>}
                {operation.restoredIntegrity && <Text style={{ color: theme.textMuted }}>Restored: {operation.restoredIntegrity.schemas} schemas / {operation.restoredIntegrity.tables} tables / {operation.restoredIntegrity.estimatedRows} estimated rows</Text>}
                {operation.targetRemoved !== null && <Text style={{ color: theme.textMuted }}>Temporary target removed: {operation.targetRemoved ? 'Yes' : 'No'}</Text>}
                <InlineNotice message={operation.error?.startsWith('The backup service needs attention') ? 'No failure cause was recorded.' : operation.error || undefined} /></>}</View>)}{!operations.length && <Text style={{ color: theme.textMuted }}>No recorded operations.</Text>}</GlassCard>
}
