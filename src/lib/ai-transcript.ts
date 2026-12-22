// Older clients saved the tool renderer's Markdown in the assistant body.
// Treat output as opaque until its closing fence or an explicit answer boundary.
const heading = /^\s*\*\*Tool Call:\s*[^\n]+\*\*\s*$/i
const status = /^\s*Status:\s*(completed|running|failed|error|pending|cancelled|canceled)\s*$/i

export function publicAnswer(raw: string) {
    // A serialized chart is rendered through the artifact channel, including on replay.
    if (/^\s*(?:```(?:json)?\s*)?\[?\s*\{/.test(raw) && /"(?:kind|type)"\s*:\s*"visualization"|"sections"\s*:\s*\[\s*\{\s*"type"\s*:\s*"(?:metrics|bars|line|steps|table)"/i.test(raw)) {
        return { content: '', incomplete: true }
    }
    let content = raw
    if (/<(?:tool_call|function=)/i.test(raw)) {
        content = raw.replace(/<tool_call\b[^>]*>[\s\S]*?(?:<\/tool_call>|$)/gi, '')
            .replace(/<function=[a-z0-9_]+>[\s\S]*?(?:<\/function>|$)/gi, '')
    }
    if (!/\*\*Tool Call:/i.test(content)) return { content, incomplete: !!raw.trim() && !content.trim() }
    const lines = content.split(/\r?\n/)
    const visible: string[] = []
    let trace = false
    let fenced = false
    let lastTrace = -1
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]
        if (!fenced && heading.test(line) && status.test(lines[i + 1] || '')) {
            trace = true
            lastTrace = visible.length
            i++
            continue
        }
        if (/^\s*```/.test(line)) {
            fenced = !fenced
            if (trace) {
                if (!fenced) trace = false
                continue
            }
        }
        if (trace && !fenced && /^\s*(?:\*\*)?(?:Final answer|Answer):(?:\*\*)?/i.test(line)) trace = false
        if (!trace) visible.push(line)
    }
    if (lastTrace < 0) return { content, incomplete: false }
    const answer = visible.slice(lastTrace).join('\n').trim()
    return { content: answer, incomplete: !answer }
}
