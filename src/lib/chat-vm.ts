import type { AiToolTargetSummary as Target } from '../types'

export function resolveVmStart(text: string, rows: Target[]) {
    const match = /^(?:please |vær så snill )?(start(?: opp)?|slå på|stop|stopp|slå av|restart|reboot|start på nytt) (?:the |den )?(top|first|last|bottom|øverste|første|nederste|siste)(?: one| vm| vm-en)?[.!?]?$/i.exec(text.trim())
    if (!match) return
    const row = /^(last|bottom|nederste|siste)$/i.test(match[2]) ? rows.at(-1) : rows[0]
    if (!row || row.type !== 'vm' || !/^[a-z0-9][a-z0-9._-]{0,62}$/i.test(row.name) || row.name.endsWith('.')) return null
    const nb = /øverste|første|siste|nederste/i.test(match[2])
    const verb = match[1].toLowerCase()
    const restart = /^(restart|reboot|start på nytt)$/.test(verb)
    const stop = /^(stop|stopp|slå av)$/.test(verb)
    if (row.canManage === false) return null
    if (restart || stop) {
        if (!/^(running|online)$/i.test(row.state || '')) return null
        const cmd = restart ? nb ? 'Start på nytt' : 'Restart' : nb ? 'Stopp' : 'Stop'
        return { prompt: cmd + ' VM ' + row.name, label: (restart ? nb ? 'Starter på nytt ' : 'Restarting ' : nb ? 'Stopper ' : 'Stopping ') + row.name + '…' }
    }
    if (!/^(stopped|offline|off)$/i.test(row.state || '')) return null
    return { prompt: nb ? 'Start den VM ' + row.name : 'Start VM ' + row.name, label: (nb ? 'Starter ' : 'Starting ') + row.name + '…' }
}
