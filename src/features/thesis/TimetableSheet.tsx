import { IconAction } from '../../components/CompactControls'
import { Plus, X, Pencil, Trash2, CalendarPlus, Settings2, FileDown, ChevronUp, ChevronDown, Check } from 'lucide-react-native'
import { useAppTheme } from '../../theme/context'
import { useEffect, useRef, useState } from 'react'
import * as Crypto from 'expo-crypto'
import { Pressable, View } from 'react-native'
import { GlassCard, InlineNotice, PillButton } from '../../components/ui'
import { activityError, initialTimetableYear, isTimetable, isoWeek, timetable, validDate, type Activity } from './timetableData'
import { replaceTableAt, tables, type Sheet } from './workspace'
import { Actions, ThesisField, ThesisText } from './ui'
import { exportTimetable } from './pdf'

export function TimetableSheet({ sheet, enabled, host, guard, readGuard, onChange }: { sheet: Sheet; enabled: boolean; host: number; guard: () => boolean; readGuard: () => boolean; onChange: (value: Sheet, structural?: boolean) => void }) {
    const parsed = tables(sheet.body), target = parsed.find(table => isTimetable(table.data))
    const log = sheet.activityLog || { startYear: initialTimetableYear, activities: [] }
    const model = target ? timetable(target.data, log) : null
    const theme = useAppTheme()
    const [settingsOpen, setSettingsOpen] = useState(false)
    const [form, setForm] = useState<(Omit<Activity, 'hours'> & { hours: string; existing: boolean }) | null>(null)
    const [message, setMessage] = useState('')
    const [expanded, setExpanded] = useState('')
    const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
    const [year, setYear] = useState(String(log.startYear))
    const [pdfBusy, setPdfBusy] = useState(false)
    const exporting = useRef(false), mounted = useRef(true)
    useEffect(() => () => { mounted.current = false }, [])
    function open(existing?: Activity) {
        if (!enabled || !guard()) return
        setMessage('')
        setForm(existing ? { ...existing, hours: String(existing.hours), existing: true } : { id: Crypto.randomUUID(), date, hours: '', category: model?.categories[0] || 'Research', description: '', existing: false })
    }
    function save() {
        if (!form || !enabled || !guard()) return
        const value: Activity = { id: form.id, date: form.date, hours: Number(form.hours), category: form.category.trim(), description: form.description.trim() }
        const failure = activityError(value, log.activities)
        if (failure) { setMessage(failure); return }
        if (form.existing && !log.activities.some(item => item.id === value.id)) { setMessage('This activity was removed. Review the latest log.'); return }
        onChange({ ...sheet, activityLog: { ...log, activities: form.existing ? log.activities.map(item => item.id === value.id ? value : item) : [...log.activities, value] } }, true)
        setForm(null); setMessage('')
    }
    function changeWeek(key: string | undefined, chosenDate: string) {
        if (!enabled || !guard() || !target || !model) return
        const cells = target.data.cells.map(row => [...row])
        for (const week of model.weeks) if (week.sourceRow !== undefined) cells[week.sourceRow][0] = week.key
        const existing = model.weeks.find(week => week.key === key)
        if (existing?.sourceRow !== undefined) cells.splice(existing.sourceRow, 1)
        else {
            if (!validDate(chosenDate)) { setMessage('Enter a valid date for the week.'); return }
            const chosen = isoWeek(chosenDate)
            if (model.weeks.some(week => week.key === chosen.key && week.sourceRow !== undefined)) { setMessage('That week is already planned.'); return }
            cells.push([chosen.key, ...cells[0].slice(1).map(() => '')])
        }
        const summary = cells.find(row => /^(?:total(?:\s|$)|\d+\s+weeks$)/i.test(row[0].trim()))
        if (summary) summary[0] = `${model.plannedWeeks + (existing?.sourceRow !== undefined ? -1 : 1)} weeks`
        onChange({ ...sheet, body: replaceTableAt(sheet.body, target, { ...target.data, cells, heights: [] }) }, true)
    }
    if (!model) return <View style={{ gap: 10 }}>
        <ThesisText>No timetable yet</ThesisText>
        <PillButton
            label='Create timetable'
            disabled={!enabled}
            onPress={() => { if (guard()) onChange({ ...sheet, body: sheet.body + '\n\n| Week | Research | Total |\n| --- | --- | --- |\n| ' + isoWeek(new Date().toISOString().slice(0, 10)).key + ' | | |\n' }, true) }}
        />
    </View>
    const activityForm = form && <GlassCard>
        <View style={{ gap: 10 }}>

            {!!message && <InlineNotice message={message} />}
            <ThesisText heading>{form.existing ? 'Edit activity' : 'Log activity'}</ThesisText>

            {(['date', 'hours', 'category', 'description'] as const).map(field => <ThesisField
                key={field}
                label={field.charAt(0).toUpperCase() + field.slice(1)}
                value={form[field]}
                host={host}
                enabled={enabled}
                multiline={field === 'description'}
                numeric={field === 'hours'}
                onChange={value => { if (guard()) setForm(current => current ? { ...current, [field]: value } : current) }}
            />)}

            <Actions key={host}>
                <PillButton label='Save activity' disabled={!enabled} onPress={save} />
                <IconAction icon={X} label='Close activity form' onPress={() => { setForm(null); setMessage('') }} />
            </Actions>
        </View>
    </GlassCard>
    return (
        <View style={{ gap: 12 }}>

            <View key={host} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                    <ThesisText heading>{model.totals.at(-1)} / {model.expectedHours} h</ThesisText>
                    <ThesisText muted>{model.plannedWeeks} planned weeks</ThesisText>
                </View>
                <IconAction icon={Settings2} label='Planning settings' onPress={() => setSettingsOpen(!settingsOpen)} />
                <IconAction icon={Plus} label='Log activity' disabled={!enabled || !!form} onPress={() => open()} />
                <IconAction icon={FileDown}
                    label={pdfBusy ? 'Creating PDF…' : 'Export timetable PDF'}
                    disabled={pdfBusy}
                    onPress={() => {
                        if (exporting.current || !readGuard()) return
                        exporting.current = true; setPdfBusy(true)
                        void exportTimetable(sheet.title, model, log, readGuard)
                            .catch(() => { if (readGuard()) setMessage('The PDF could not be created.') })
                            .finally(() => { exporting.current = false; if (mounted.current) setPdfBusy(false) })
                    }}
                />
            </View>
            {!form && <InlineNotice message={message} tone='info' />}
            {form && (!form.existing || !model.weeks.some(week => week.key === expanded && week.activities.some(activity => activity.id === form.id))) && activityForm}
            {settingsOpen && <GlassCard style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                    <View style={{ flex: 1 }}><ThesisField
                        label='Start year'
                        value={year}
                        onChange={value => { if (guard()) setYear(value) }}
                        enabled={enabled}
                        numeric
                        host={host}
                    />

                    </View><IconAction icon={Check}
                        key={`year:${host}`}
                        label='Apply timetable year'
                        disabled={!enabled}
                        onPress={() => { if (guard() && Number.isInteger(Number(year)) && Number(year) >= 1900 && Number(year) <= 2198) onChange({ ...sheet, activityLog: { ...log, startYear: Number(year) } }, true) }}
                    />

                </View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                    <View style={{ flex: 1 }}><ThesisField
                        label='Week date (YYYY-MM-DD)'
                        value={date}
                        onChange={value => { if (guard()) setDate(value) }}
                        enabled={enabled}
                        host={host}
                    />

                    </View><IconAction icon={CalendarPlus}
                        key={`week:${host}`}
                        label='Include week in plan'
                        disabled={!enabled}
                        onPress={() => changeWeek(undefined, date)}
                    />

                </View>
                <ThesisText muted>12 h/week before Christmas, 7.5 h/weekday from January. Norwegian holidays and weeks 51–53 are excluded from targets.</ThesisText>
            </GlassCard>}
            {model.weeks.map(week => <GlassCard key={week.key} style={{ padding: 14 }}>
                <View style={{ gap: 10 }}>
                    <Pressable accessibilityRole='button' accessibilityState={{ expanded: expanded === week.key }}
                        style={{ flexDirection: 'row', gap: 10, minHeight: 44, alignItems: 'center' }}
                        onPress={() => setExpanded(expanded === week.key ? '' : week.key)}>
                        <View pointerEvents='none' style={{ flex: 1 }}><ThesisText heading>{week.key}</ThesisText></View>
                        <View pointerEvents='none'><ThesisText>{week.values.at(-1) || '0'} / {week.expected} h</ThesisText></View>
                        {expanded === week.key ? <ChevronUp size={18} color={theme.textMuted} /> : <ChevronDown size={18} color={theme.textMuted} />}
                    </Pressable>
                    {expanded === week.key && <>
                        <ThesisText>{model.categories.map((name, i) => name + ' · ' + (week.values[i] || '0') + ' h').join('   ')}</ThesisText>
                        <ThesisText>{week.start} – {week.end}</ThesisText>

                        {!!week.exclusions.length && <ThesisText muted>{week.exclusions.join(' · ')}</ThesisText>}

                        {week.legacy && <InlineNotice
                            tone='info'
                            message='Includes hours without dated entries.'
                        />}

                        {week.activities.map(activity => form?.existing && form.id === activity.id ? <View key={activity.id}>{activityForm}</View> :
                            <View key={activity.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <View style={{ flex: 1 }}>
                                    <ThesisText>{activity.date} · {activity.hours} h · {activity.category}</ThesisText>
                                    <ThesisText>{activity.description}</ThesisText></View>
                                <Actions key={host}>
                                    <IconAction icon={Pencil} label='Edit activity' disabled={!enabled || !!form} onPress={() => open(activity)} />
                                    <IconAction icon={Trash2} danger label='Remove activity'
                                        disabled={!enabled || !!form}
                                        onPress={() => { if (guard()) onChange({ ...sheet, activityLog: { ...log, activities: log.activities.filter(item => item.id !== activity.id) } }, true) }}
                                    />
                                </Actions>
                            </View>)}

                        {!week.activities.length && <ThesisText muted>No dated activities for this week.</ThesisText>}

                        <PillButton
                            key={host}
                            label={week.sourceRow !== undefined ? 'Remove week from plan' : 'Include week in plan'}
                            disabled={!enabled}
                            onPress={() => changeWeek(week.key, week.start)}
                        />
                    </>}
                </View>
            </GlassCard>)}

            {model.notes.map((note, i) => <ThesisText key={i} muted>{note}</ThesisText>)}
        </View>
    )
}
