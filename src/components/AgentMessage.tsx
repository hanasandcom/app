import { useState } from 'react'
import { Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { Bot, Flower2, Orbit, Atom, Hexagon, Clock, X } from 'lucide-react-native'
import { useAppTheme } from '../theme/context'
import { agentTranscript } from '../lib/agent-history'
import type { AiChatMessage } from '../types'
import { MarkdownView } from './MarkdownView'

const icons = [Bot, Flower2, Orbit, Atom, Hexagon]
const colors = ['#ef71b6','#37cbb6','#e7ae28','#51bff4','#ac89fc']

export function AgentMessage({ message, nb }: { message: Pick<AiChatMessage, 'content' | 'pending' | 'toolActivities'>; nb: boolean }) {
    const theme = useAppTheme()
    const [selected, select] = useState<number>()
    const { content, agents } = agentTranscript(message.content, message.toolActivities)
    const agent = agents.find(a => a.number === selected)
    const [times, showTimes] = useState(false)
    const close = () => { showTimes(false); select(undefined) }
    const time = (value: number) => new Date(value).toTimeString().slice(0,8)
    return <>
        {!!content.trim() && <MarkdownView chat source={content} fontSize={13} compact />}
        {!!agents.length && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }}>
                {agents.map((a,i) => {
                    const Icon = icons[i % icons.length]
                    return <Pressable key={a.number} accessibilityRole="button" accessibilityLabel={`Agent ${a.number}`}
                        onPress={() => select(a.number)} style={{ width: 40, height: 40, borderRadius: 20, marginLeft: i ? -10 : 0,
                            alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.surfaceBorder,
                            boxShadow: '-3px 1px 5px rgba(0,0,0,0.72), inset 0 0 0 1px rgba(255,255,255,0.12)',
                            backgroundColor: theme.surface }}>
                        <Icon size={19} color={colors[i % colors.length]} />
                    </Pressable>
                })}
            </ScrollView>
            <Text style={{ color: theme.textMuted }}>{agents.length} {agents.length === 1 ? 'agent' : nb ? 'agenter' : 'agents'}</Text>
        </View>}
        {agent && <Modal transparent animationType="fade" onRequestClose={close}>
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, backgroundColor: '#0009' }}>
                <Pressable onPress={close} style={{ position: 'absolute', inset: 0 }} />
                <View style={{ width: '100%', maxWidth: 540, maxHeight: '80%', borderRadius: 24, padding: 20, backgroundColor: theme.surface }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                        <Text style={{ color: theme.text, fontWeight: '700' }}>Agent {agent.number} · {agent.failed ? nb ? 'Feil' : 'Failed'
                            : agent.end ? nb ? 'Ferdig' : 'Finished' : message.pending ? nb ? 'Jobber' : 'Working' : nb ? 'Avbrutt' : 'Interrupted'}</Text>
                        <Pressable onPress={close} hitSlop={12} accessibilityLabel={nb ? 'Lukk' : 'Close'}><X color={theme.text} size={20} /></Pressable>
                    </View>
                    <ScrollView contentContainerStyle={{ gap: 12 }}>
                        {!!agent.reply && <MarkdownView chat source={agent.reply} fontSize={15} compact />}
                        {!!agent.start && !!agent.end && <Pressable accessibilityRole="button" accessibilityState={{ expanded: times }}
                            onPress={() => showTimes(!times)} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Clock size={14} color={theme.textMuted} />
                            <Text style={{ color: theme.textMuted }}>{((agent.end - agent.start) / 1000).toFixed(2)}s</Text>
                            {times && <Text style={{ color: theme.textMuted }}>{time(agent.start)} → {time(agent.end)}</Text>}
                        </Pressable>}
                        <Text style={{ color: theme.textMuted }}>{nb ? 'Oppgave' : 'Assignment'}</Text>
                        <Text selectable style={{ color: theme.text }}>{agent.label}</Text>
                        {agent.tools.map((tool,i) => <Text key={i} style={{ color: theme.text }}>{tool.label} · {tool.state}</Text>)}
                    </ScrollView>
                </View>
            </View>
        </Modal>}
    </>
}
