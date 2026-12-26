import { Eye, Pencil, Settings, Table2 } from 'lucide-react-native'
import { useAppTheme } from '../../theme/context'
import { useState } from 'react'
import * as Crypto from 'expo-crypto'
import { Pressable, Switch, View } from 'react-native'
import { DropdownMenu, GlassCard, InlineNotice, PillButton } from '../../components/ui'
import type { ThesisDocument } from './document'
import { identifiedSheets, replaceTableAt, tables, writeSheets, writeTable, type Sheet } from './workspace'
import { Actions, ThesisField, ThesisText } from './ui'
import { MarkdownView } from './MarkdownView'
import { TableEditor } from './TableEditor'
import { TimetableSheet } from './TimetableSheet'
import { PlanSheet } from './PlanSheet'

export function WorkspaceEditor({ initialSheet, value, enabled, host, guard, readGuard, onChange, onContext }: { initialSheet?: string; value: ThesisDocument; enabled: boolean; host: number; guard: () => boolean; readGuard: () => boolean; onChange: (value: ThesisDocument, group?: string, structural?: boolean) => void; onContext: () => void }) {
    const theme = useAppTheme()
    const [tool, setTool] = useState<'table' | 'settings' | null>(null)
    const sheets = identifiedSheets(value.title, value.body)
    const [selection, setSelection] = useState(() => sheets.find(sheet => sheet.id === initialSheet || (initialSheet === 'code' && sheet.name.toLowerCase() === 'code'))?.id ?? 'Overview')
    const [source, setSource] = useState(false)
    const [newName, setNewName] = useState('')
    const [deleteName, setDeleteName] = useState('')
    const [rows, setRows] = useState('3')
    const [columns, setColumns] = useState('3')
    const [selectedTable, setTable] = useState(0)
    const [error, setError] = useState('')
    const active = Math.max(0, sheets.findIndex(sheet => sheet.id === selection))
    const sheet = sheets[active], parsed = tables(sheet.body), tableIndex = Math.min(selectedTable, parsed.length - 1)
    const timetable = sheet.id === 'Timetable' || sheet.name.toLowerCase() === 'timetable'
    const plan = sheet.id === 'Plan' || sheet.name.toLowerCase() === 'plan'
    const codeEnabled = sheet.settings?.codeReview ?? sheet.name.toLowerCase() === 'code'
    function updateSheets(next: Sheet[], group?: string, structural = false) {
        if (!enabled || !guard()) return
        if (next.some(sheet => !sheet.title.trim() || sheet.title.length > 500 || sheet.name !== undefined && (!sheet.name.trim() || sheet.name.length > 100))) { setError('Enter a sheet title of 1–500 characters and a page name of 1–100 characters.'); return }
        setError('')
        onChange({ ...value, body: writeSheets(next) }, group, structural)
    }
    function update(next: Sheet, structural = false, group = '') {
        updateSheets(sheets.map((old, index) => index === active ? next : old), `${sheet.id}:${group}`, structural)
    }
    function choose(id: string) { if (!readGuard()) return; onContext(); setTool(null); setSelection(id); setDeleteName(''); setTable(0); setError('') }
    function create() {
        if (!enabled || !guard()) return
        const name = newName.trim()
        if (!name || name.length > 100) { setError('Enter a page name of 1–100 characters.'); return }
        const id = Crypto.randomUUID()
        updateSheets([...sheets, { id, name, title: '# ' + name, body: '' }], undefined, true)
        setTool(null); setSelection(id); setNewName('')
    }
    function remove() {
        if (!enabled || !guard() || sheets.length <= 1 || deleteName !== sheet.name) return
        const next = sheets.filter(item => item.id !== sheet.id)
        updateSheets(next, undefined, true); setTool(null); setSelection(next[Math.max(0, active - 1)].id); setDeleteName('')
    }
    function insertTable() {
        if (!enabled || !guard()) return
        const r = Number(rows), c = Number(columns)
        if (!Number.isInteger(r) || !Number.isInteger(c) || r < 1 || r > 100 || c < 1 || c > 20) { setError('Choose 1–100 rows and 1–20 columns.'); return }
        const cells = Array.from({ length: r }, (_, row) => Array.from({ length: c }, (_, col) => row === 0 ? `Column ${col + 1}` : ''))
        update({ ...sheet, body: sheet.body + '\n\n' + writeTable({ cells, widths: [], heights: [] }) }, true)
        setTable(parsed.length); setTool(null)
    }
    return (
        <View style={{ gap: 14 }}>

            <View key={`pages:${host}`} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                    <DropdownMenu label={sheet.name} title='Pages' items={sheets.map(item => ({ label: item.name, selected: item.id === sheet.id, onPress: () => choose(item.id) }))} />
                </View>
                <Pressable accessibilityRole='button' accessibilityLabel={source ? 'Preview' : 'Edit Markdown'} style={{ padding: 9 }}
                    onPress={() => { if (readGuard()) { onContext(); setTool(null); setSource(!source) } }}>
                    {source ? <Eye color={theme.text} size={20} /> : <Pencil color={theme.text} size={20} />}
                </Pressable>
                {enabled && sheet.settings?.insertTable !== false && <Pressable accessibilityRole='button' accessibilityLabel='Insert table' accessibilityState={{ expanded: tool === 'table' }}
                    style={{ padding: 9 }} onPress={() => setTool(tool === 'table' ? null : 'table')}><Table2 color={theme.text} size={20} /></Pressable>}
                <Pressable accessibilityRole='button' accessibilityLabel='Page settings' accessibilityState={{ expanded: tool === 'settings' }}
                    style={{ padding: 9 }} onPress={() => setTool(tool === 'settings' ? null : 'settings')}><Settings color={theme.text} size={20} /></Pressable>
            </View>
            <InlineNotice message={error} />
            <View style={{ display: tool ? 'none' : 'flex', gap: 14 }}>
                <GlassCard>
                    <View style={{ gap: 10 }}>
                        {!source && sheet.title.replace(/^#+ +/, '') !== sheet.name && <ThesisText heading>{sheet.title.replace(/^#+ +/, '')}</ThesisText>}
                        {source && <ThesisField label='Title' value={sheet.title} host={host} enabled={enabled} onChange={title => update({ ...sheet, title }, false, 'title')} />}
                        {source ? <ThesisField
                            label='Sheet Markdown'
                            value={sheet.body}
                            onChange={body => update({ ...sheet, body }, false, 'body')}
                            enabled={enabled}
                            host={host}
                            multiline
                        /> : <MarkdownView source={sheet.body} />}
                    </View>
                </GlassCard>

                {timetable && <TimetableSheet sheet={sheet} host={host} enabled={enabled} guard={guard} readGuard={readGuard} onChange={update} />}

                {plan && parsed.length > 0 && <PlanSheet
                    data={parsed[0].data}
                    host={host}
                    enabled={enabled}
                    guard={guard}
                    onChange={(data, structural) => update({ ...sheet, body: replaceTableAt(sheet.body, parsed[0], data) }, structural, 'plan')}
                />}

                {parsed.length > 0 && <GlassCard>
                    <View style={{ gap: 12 }}>

                        <ThesisText heading>Table editor</ThesisText>

                        <Actions>{parsed.map((_, index) => <PillButton key={index} label={`Table ${index + 1}`} onPress={() => { if (readGuard()) { onContext(); setTable(index) } }} />)}</Actions>

                        <TableEditor
                            key={`${sheet.id}:${tableIndex}`}
                            data={parsed[tableIndex].data}
                            enabled={enabled}
                            host={host}
                            guard={guard}
                            readGuard={readGuard}
                            onChange={(data, structural) => update({ ...sheet, body: replaceTableAt(sheet.body, parsed[tableIndex], data) }, structural, `table:${tableIndex}`)}
                        />

                        <PillButton
                            key={host}
                            label='Delete selected table'
                            disabled={!enabled}
                            tone='danger'
                            onPress={() => { if (guard()) update({ ...sheet, body: sheet.body.slice(0, parsed[tableIndex].start) + sheet.body.slice(parsed[tableIndex].end) }, true) }}
                        />
                    </View>
                </GlassCard>}

            </View>
            {tool === 'table' && sheet.settings?.insertTable !== false && <GlassCard>
                <View style={{ gap: 10 }}>

                    <ThesisText heading>Insert table</ThesisText>

                    <ThesisField
                        label='Rows (1–100)'
                        value={rows}
                        onChange={v => { if (guard()) setRows(v) }}
                        enabled={enabled}
                        numeric
                        host={host}
                    />

                    <ThesisField
                        label='Columns (1–20)'
                        value={columns}
                        onChange={v => { if (guard()) setColumns(v) }}
                        enabled={enabled}
                        numeric
                        host={host}
                    />

                    <PillButton key={host} label='Insert table' onPress={insertTable} disabled={!enabled} />
                </View>
            </GlassCard>}

            {tool === 'settings' && <GlassCard>
                <View style={{ gap: 10 }}>

                    <ThesisField
                        label='Page name'
                        value={sheet.name}
                        host={host}
                        enabled={enabled}
                        onChange={name => { if (name.length <= 100) update({ ...sheet, name }, false, 'name') }}
                    />

                    {(['insertTable', 'history', 'codeReview'] as const).map(key => {
                        const on = sheet.settings?.[key] ?? (key === 'codeReview' ? codeEnabled : true)
                        const label = key === 'insertTable' ? 'Table insertion' : key === 'history' ? 'History' : 'Code review'
                        return <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
                            <View style={{ flex: 1 }}><ThesisText>{label}</ThesisText></View>
                            <Switch accessibilityLabel={label} value={on} disabled={!enabled}
                                onValueChange={next => update({ ...sheet, settings: { ...sheet.settings, [key]: next } }, true)} />
                        </View>
                    })}

                    <ThesisField
                        label='New page name'
                        value={newName}
                        onChange={v => { if (guard()) setNewName(v) }}
                        enabled={enabled}
                        host={host}
                    />

                    <PillButton key={`new:${host}`} label='Add page' disabled={!enabled} onPress={create} />

                    <ThesisField
                        label={`Type ${sheet.name} to delete this page`}
                        value={deleteName}
                        onChange={v => { if (guard()) setDeleteName(v) }}
                        enabled={enabled}
                        host={host}
                    />

                    <PillButton
                        key={`delete:${host}`}
                        label='Delete this page'
                        tone='danger'
                        disabled={!enabled || sheets.length <= 1 || deleteName !== sheet.name}
                        onPress={remove}
                    />

                    <ThesisText muted>Deleting a page keeps earlier shared versions. Undo can restore an unsaved deletion.</ThesisText>

                </View>
            </GlassCard>}
        </View>
    )
}
