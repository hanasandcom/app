import type { AiToolActivity, AiToolTargetSummary } from '../types'

// Preserve the card's filter. The server resolves intent against its own ordered message.
export function visibleVmIds(prior: { role: string; id: string; toolActivities?: AiToolActivity[] } | undefined,
    visible: Map<string, AiToolTargetSummary[]>) {
    if (prior?.role !== 'assistant') return
    const lists = prior.toolActivities?.filter(tool => tool.targets?.length)
    if (lists?.length !== 1) return
    const list = lists[0]
    const rows = visible.get(prior.id + ':' + (list.id || '')) ?? list.targets
    if (rows?.every(row => row.type === 'vm')) return rows.map(row => row.id)
}
