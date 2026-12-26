import { ScrollMore } from '../../components/ScrollMore'
import { IconAction, CompactTabs } from '../../components/CompactControls'
import { ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react-native'
import { useAppTheme } from '../../theme/context'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { DropdownMenu, GlassCard, PillButton } from '../../components/ui'
import { planModel, statuses, subgoals, updatePlan, writeGoals } from './plan'
import type { TableData } from './workspace'
import { Actions, ThesisField, ThesisText } from './ui'
import { thesisGoalKey } from './policy'

export function PlanSheet({ data, enabled, host, guard, onChange }: { data: TableData; enabled: boolean; host: number; guard: () => boolean; onChange: (data: TableData, structural?: boolean) => void }) {
    const theme = useAppTheme()
    const [board, setBoard] = useState(false)
    const [sprint, setSprint] = useState('')
    const [expanded, setExpanded] = useState(-1)
    const [newGoal, setNewGoal] = useState('')
    const [limit, setLimit] = useState(30)
    const model = planModel(data), fields = model.fields
    const tasks = model.tasks.filter(({ row }) => !sprint || fields.sprint >= 0 && row[fields.sprint] === sprint)
    const groups = new Map<string, typeof tasks>(statuses.map(status => [status, []]))
    if (board) for (const task of tasks) {
        const status = task.row[fields.status] || 'Planned'
        if (!groups.has(status)) groups.set(status, [])
        groups.get(status)?.push(task)
    }
    const columns = Array.from(groups, ([status, rows]) => ({ status, rows })).filter(group => group.rows.length)
    function update(row: number, col: number, value: string, structural = false) { if (enabled && guard()) onChange(updatePlan(data, row, col, value), structural) }
    const card = ({ row, index }: { row: string[]; index: number }) => (
        <GlassCard key={index}>

            <View style={{ gap: 10 }}>

                <Pressable accessibilityRole='button' accessibilityState={{ expanded: expanded === index }}
                    onPress={() => { setExpanded(expanded === index ? -1 : index); setNewGoal('') }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}>
                    <View pointerEvents='none' style={{ flex: 1 }}>
                        <ThesisText heading>{row[fields.task] || 'Task ' + index}</ThesisText>
                        <ThesisText muted>{[!board && row[fields.status], row[fields.sprint], row[fields.hours] && row[fields.hours] + ' h',
                            row[fields.progress] && row[fields.progress].replace(/%$/, '') + '%'].filter(Boolean).join(' · ')}</ThesisText>
                    </View>
                    {expanded === index ? <ChevronUp size={18} color={theme.textMuted} /> : <ChevronDown size={18} color={theme.textMuted} />}
                </Pressable>
                {expanded === index && <>
                    {fields.task >= 0 && <ThesisField label='Task' host={host} value={row[fields.task] || ''} enabled={enabled}
                        onChange={value => update(index, fields.task, value)} />}
                    {fields.status >= 0 && <DropdownMenu key={host} title='Status' label={row[fields.status] || 'Planned'} disabled={!enabled}
                        items={statuses.map(status => ({ label: status, selected: status === row[fields.status], disabled: !enabled, onPress: () => update(index, fields.status, status) }))} />}
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                        {(['hours', 'progress', 'sprint'] as const).filter(name => fields[name] >= 0).map(name =>
                            <View key={name} style={{ flex: 1, minWidth: 100 }}>
                                <ThesisField label={name === 'hours' ? 'Hours' : name === 'progress' ? 'Progress' : 'Sprint'} host={host}
                                    value={row[fields[name]] || ''} enabled={enabled} numeric={name !== 'sprint'} onChange={value => update(index, fields[name], value)} />
                            </View>)}
                    </View>
                    {(['notes', 'details', 'subgoals'] as const).filter(name => fields[name] >= 0).map(name => <ThesisField
                        key={name}
                        host={host}
                        label={name.charAt(0).toUpperCase() + name.slice(1)}
                        value={row[fields[name]] || ''}
                        enabled={enabled}
                        multiline
                        onChange={value => update(index, fields[name], value)}
                    />)}
                    {fields.subgoals >= 0 && <View style={{ gap: 8 }}>

                        {subgoals(row[fields.subgoals] || '').map((goal, i) => <Actions key={thesisGoalKey(host, index, i, goal.text)}>
                            <PillButton
                                label={`${goal.done ? '☑' : '☐'} ${goal.text}`}
                                disabled={!enabled}
                                onPress={() => { const goals = subgoals(row[fields.subgoals]); goals[i].done = !goals[i].done; update(index, fields.subgoals, writeGoals(goals)) }}
                            />
                            <IconAction icon={Trash2} danger label='Remove subgoal'
                                disabled={!enabled}
                                onPress={() => update(index, fields.subgoals, writeGoals(subgoals(row[fields.subgoals]).filter((_, at) => at !== i)), true)}
                            />
                        </Actions>)}

                        <ThesisField
                            label='New subgoal'
                            host={host}
                            value={newGoal}
                            enabled={enabled}
                            onChange={value => { if (guard()) setNewGoal(value) }}
                        />

                        <IconAction icon={Plus}
                            key={host}
                            label='Add subgoal'
                            disabled={!enabled || !newGoal.trim()}
                            onPress={() => { if (!guard()) return; update(index, fields.subgoals, writeGoals([...subgoals(row[fields.subgoals]), { done: false, text: newGoal.trim() }]), true); setNewGoal('') }}
                        />
                    </View>}
                </>}
            </View>
        </GlassCard>
    )
    return <View style={{ gap: 12 }}>

        <ThesisText>{model.completed}/{model.tasks.length} done · {model.completedHours}/{model.hours} h</ThesisText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {fields.status >= 0 && <View style={{ flex: 1 }}>
                <CompactTabs labels={['List', 'Board']} selected={board ? 1 : 0} onSelect={i => setBoard(i === 1)} />
            </View>}
            {fields.sprint >= 0 && <View style={{ flex: 1 }}>
                <DropdownMenu title='Sprint' label={sprint || 'All sprints'}
                    items={['', ...new Set(model.tasks.map(({ row }) => row[fields.sprint]).filter(Boolean))].map(value => ({
                        label: value || 'All sprints', selected: sprint === value, onPress: () => { setSprint(value); setLimit(30) }
                    }))} />
            </View>}
        </View>
        {!tasks.length && <ThesisText muted>No tasks</ThesisText>}
        {board && fields.status >= 0 ? columns.map(({ status, rows }) => <View key={status} style={{ gap: 10 }}>
            <ThesisText heading>{status}</ThesisText>
            {rows.slice(0, limit).map(card)}
        </View>) : tasks.slice(0, limit).map(card)}

        {(board ? columns.some(group => group.rows.length > limit) : tasks.length > limit) && <ScrollMore load={() => setLimit(limit + 30)} />}
    </View>
}
