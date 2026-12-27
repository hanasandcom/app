import { sanitizeAiArtifacts, visibleAiResponse, type WorkspaceMessage } from './ai-workspace'
import type { AiToolActivity } from '../types'

// Observers only render. The submitting client owns writes, navigation and execution.
export function mergeObserverTurn(messages: WorkspaceMessage[], event: Record<string, unknown>, buffers: Map<string, string>) {
    const id = event.assistantMessageId
    if (typeof id !== 'string' || !id || id.length > 160) return messages
    const key = JSON.stringify([event.conversationId, id])
    const assistant = messages.find(message => message.id === id)
    if (event.type === 'prompt_started') {
        const user = event.userMessage as Record<string, unknown> | undefined
        if (!user || typeof user.id !== 'string' || typeof user.content !== 'string' || !user.id || user.id === id
            || buffers.has(key) || (assistant && (!assistant.pending || assistant.role !== 'assistant'))) return messages
        const createdAt = Date.parse(String(user.createdAt)) || Date.now()
        buffers.set(key, assistant?.content || '')
        const rows = messages.slice()
        if (!rows.some(row => row.id === user.id)) rows.push({
            id: user.id, content: user.content, createdAt, role: 'user',
            metadata: { files: Array.isArray(user.files) ? user.files.slice(0, 25) : [] },
        })
        if (!assistant) rows.push({ id, role: 'assistant', pending: true, content: '', createdAt: createdAt + 1, modelName: 'Hanasand GPT' })
        return rows
    }
    if (!assistant?.pending || assistant.role !== 'assistant') return messages
    const next: WorkspaceMessage = { ...assistant, metadata: { ...assistant.metadata, lastProgressAt: Date.now() } }
    if (event.type === 'prompt_tool') {
        const activities = assistant.toolActivities?.slice() || []
        const toolId = String(event.toolId || 'activity')
        const index = activities.findIndex(activity => activity.id === toolId)
        const activity: AiToolActivity = {
            id: toolId,
            reply: typeof event.agentReply === 'string' ? event.agentReply : undefined,
            label: typeof event.toolProgressLabel === 'string' ? event.toolProgressLabel : activities[index]?.label || 'Thinking…',
            state: event.toolState === 'completed' || event.toolState === 'error' ? event.toolState : 'running',
            targets: Array.isArray(event.toolTargets) ? event.toolTargets : activities[index]?.targets,
        }
        if (index >= 0) activities[index] = activity
        else activities.push(activity)
        next.toolActivities = activities
        next.toolProgressLabel = activities.filter(activity => activity.state === 'running').at(-1)?.label
    } else if (event.type === 'prompt_delta' && typeof event.delta === 'string') {
        const content = ((buffers.get(key) ?? assistant.content) + event.delta).slice(0, 100000)
        buffers.set(key, content)
        next.content = visibleAiResponse(content)
    } else if (event.type === 'prompt_complete' || event.type === 'prompt_error') {
        next.pending = false
        next.toolProgressLabel = undefined
        next.error = event.type === 'prompt_error'
        next.content = next.error ? 'The model failed to answer.' : visibleAiResponse(String(event.content ?? assistant.content))
        next.artifacts = sanitizeAiArtifacts(event.artifacts)
        buffers.delete(key)
    } else return messages
    return messages.map(row => row === assistant ? next : row)
}
