import { CompactTabs } from './CompactControls'
import { useRef, useState } from 'react'
import { VoiceTextInput } from './VoiceTextInput'
import { Alert, ScrollView, View, type TextInputProps } from 'react-native'
import { Text } from './LocalizedText'
import { GlassCard, PillButton } from './ui'
import { useAppTheme } from '../theme/context'
import { databaseCell, type SqlResult } from '../lib/database-operations'

export function DatabaseInput({ label, ...props }: TextInputProps & { label: string }) {
    const theme = useAppTheme()
    return <View style={{ gap: 6 }}><Text style={{ color: theme.textMuted }}>{label}</Text><VoiceTextInput {...props} accessibilityLabel={label} autoCorrect={false} autoCapitalize='none' spellCheck={false} autoComplete='off' placeholderTextColor={theme.textSoft} style={{ color: theme.text, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: theme.surfaceBorderSoft, backgroundColor: theme.ambientNeutral }} /></View>
}
export function DatabaseRows({ rows, fields }: { rows: Record<string, unknown>[]; fields: string[] }) {
    const theme = useAppTheme()
    return <ScrollView horizontal accessibilityLabel='Database results'><View style={{ gap: 8 }}>{rows.map((row, index) => <View key={index} style={{ flexDirection: 'row', gap: 12 }}>{fields.map(field => <View key={field} style={{ width: 180, gap: 5 }}><Text style={{ color: theme.textMuted, fontWeight: '600' }}>{field}</Text><Text selectable style={{ color: theme.text }}>{databaseCell(row[field])}</Text></View>)}</View>)}{!rows.length && <Text style={{ color: theme.textMuted }}>No rows returned.</Text>}</View></ScrollView>
}
export function DatabaseQuery({ disabled, readDisabled, reviewEpoch, onRun, onInspect }: { disabled: boolean; readDisabled: boolean; reviewEpoch: number; onRun: (sql: string, epoch: number) => Promise<SqlResult | null>; onInspect: (schema: string, table: string, limit: number, epoch: number) => Promise<SqlResult | null> }) {
    const theme = useAppTheme(), [sql, setSql] = useState(''), [result, setResult] = useState<SqlResult | null>(null)
    const [schema, setSchema] = useState('public'), [table, setTable] = useState(''), [limit, setLimit] = useState('50')
    const [mode, setMode] = useState(0)
    const latest = useRef({ mode, sql, disabled, reviewEpoch, schema, table, limit }); latest.current = { mode, sql, disabled, reviewEpoch, schema, table, limit }
    function review() {
        if (disabled || !sql.trim()) return
        const snapshot = { ...latest.current }
        Alert.alert('Execute SQL on Core?', `Target: configured Core database. The inventory selection does not change this target. SQL can modify or delete data.\n\n${snapshot.sql}`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Execute statement', style: 'destructive', onPress: () => {
            if (latest.current.mode !== 1 || latest.current.disabled || latest.current.sql !== snapshot.sql || latest.current.reviewEpoch !== snapshot.reviewEpoch) return
            void onRun(snapshot.sql, snapshot.reviewEpoch).then(value => { if (latest.current.mode === 1 && latest.current.sql === snapshot.sql && latest.current.reviewEpoch === snapshot.reviewEpoch && value) setResult(value) })
        } }])
    }
    return <GlassCard style={{ gap: 12 }}>
        <CompactTabs labels={['Core tables', 'Core SQL']} selected={mode} onSelect={next => {
            if (next !== mode) { setMode(next); setResult(null) }
        }} />
        {mode === 0 ? <>
            <DatabaseInput label='Table' value={table} onChangeText={setTable} editable={!readDisabled} />
            <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><DatabaseInput label='Schema' value={schema} onChangeText={setSchema} editable={!readDisabled} /></View>
                <View style={{ flex: 1 }}><DatabaseInput label='Rows (1–500)' value={limit} onChangeText={setLimit} keyboardType='number-pad' editable={!readDisabled} /></View>
            </View>
            <PillButton label='Inspect rows' disabled={readDisabled || !table} onPress={() => { const current = reviewEpoch, selection = { schema, table, limit }; void onInspect(schema, table, Number(limit), current).then(value => { if (latest.current.mode === 0 && latest.current.reviewEpoch === current && latest.current.schema === selection.schema && latest.current.table === selection.table && latest.current.limit === selection.limit && value) setResult(value) }) }} />
        </> : <>
            <Text style={{ color: theme.textMuted }}>SQL can change or delete data in Core.</Text>
            <DatabaseInput label='Statement' value={sql} multiline editable={!disabled} onChangeText={setSql} />
            <PillButton label='Review SQL' disabled={disabled || !sql.trim()} onPress={review} />
        </>}
        {result && <><Text style={{ color: theme.textMuted }}>{result.rowCount} returned rows</Text><DatabaseRows rows={result.rows} fields={result.fields} /></>}</GlassCard>
}
