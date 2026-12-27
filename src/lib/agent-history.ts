type Agent = { reply?: string, number: number, label: string, start?: number, end?: number, failed?: boolean,
    tools: { label: string, state: string }[] }

export function groupAgents(rows: unknown) {
    const agents = new Map<number, Agent>()
    if (Array.isArray(rows)) for (const row of rows) {
        if (typeof row?.id !== 'string' || typeof row.label !== 'string') continue
        const match = /^agent-([1-9]|1\d|20)-(queued|start|end|tool)-(\d+)$/.exec(row.id)
        if (!match) continue
        const [, id, phase, value] = match
        const agent: Agent = agents.get(+id) || { number: +id, label: row.label, tools: [] }
        if (phase === 'start') agent.start = +value
        if (phase === 'end') {
            agent.end = +value
            if (typeof row.reply === 'string') agent.reply = row.reply
            agent.failed = row.state === 'error'
        }
        if (phase === 'tool') agent.tools.push({ label: row.label, state: row.state })
        agents.set(+id, agent)
    }
    return Array.from(agents.values())
}

// Older turns stored each worker's answer in the assistant Markdown.
export function agentTranscript(content: string, activities: unknown) {
    const agents = groupAgents(activities)
    if (!agents.length) return { content, agents }
    const sections = [...content.matchAll(/^(?:\d+\.\s*)?\*\*Agent (\d+):?\*\*:?[ \t]*(?:\r?\n)?/gm)]
    if (sections.length !== agents.length || sections.some((m,i) => +m[1] !== i + 1 || !agents.some(a => a.number === i + 1))) {
        return { content, agents }
    }
    for (const [i, section] of sections.entries()) {
        const agent = agents.find(a => a.number === i + 1)!
        agent.reply ||= content.slice(section.index! + section[0].length, sections[i + 1]?.index).trim()
    }
    return { content: content.slice(0, sections[0].index).trim(), agents }
}

