import type { AiRunDetails } from '../types'
import type { AppLanguage } from './localization'

export function spokenReply(reply: AiRunDetails, language: AppLanguage) {
    // The fast VM endpoint returns a fixed status line independent of call locale.
    const status = /^(Started VM|Stopped|Restarted|Startet VM|Stoppet|Startet på nytt) ([a-z0-9._-]+)\.(?:\n|$)/i.exec(reply.message)
    if (status && reply.toolUses?.some(tool => tool.state === 'completed' && tool.targets?.some(t => t.type === 'vm' && t.name === status[2]))) {
        const action = /^(Stopped|Stoppet)$/i.test(status[1]) ? 1 : /^(Restarted|Startet på nytt)$/i.test(status[1]) ? 2 : 0
        const verbs = { nb: ['Startet', 'Stoppet', 'Startet på nytt'], en: ['Started', 'Stopped', 'Restarted'], es: ['He iniciado', 'He detenido', 'He reiniciado'] }
        return verbs[language][action] + ' ' + status[2] + '.'
    }
    const text = reply.message.replace(/```[\s\S]*?(?:```|$)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/https?:\/\/\S+/g, '').replace(/[*#_`|>]/g, '').replace(/\s+/g, ' ').trim()
    const card = reply.artifacts?.find(item => item.type === 'mail_message')
    const fallback = { en: 'I left the details in the chat.', nb: 'Detaljene ligger i chatten.', es: 'Dejé los detalles en el chat.' }[language]
    const targets = reply.toolUses?.flatMap(tool => tool.state === 'completed' ? tool.targets || [] : []) || []
    const count = new Set(targets.filter(target => target.type === 'vm').map(target => target.id)).size
    const inventory = count ? { en: `The chat shows ${count} virtual machines.`, nb: `Chatten viser ${count} virtuelle maskiner.`, es: `El chat muestra ${count} máquinas virtuales.` }[language] : ''
    const summary = text || card?.data.subject || inventory || fallback
    if (summary.length <= 420) return summary
    const start = summary.slice(0, 360)
    const end = Math.max(start.lastIndexOf('. '), start.lastIndexOf('? '), start.lastIndexOf('! '))
    return (end > 0 ? start.slice(0, end + 1) : start.replace(/\s+\S*$/, '') + '…') + ' ' + fallback
}

export function callLanguage(code: string, fallback: AppLanguage) {
    const value = code.split('-')[0].toLowerCase()
    if (value === 'no' || value === 'nn') return 'nb'
    return /^[a-z]{2,3}$/.test(value) ? value : fallback
}

export function callTranscript(result: string) {
    return result.replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ').replace(/\s+/g, ' ').trim()
}

// Only direct instructions change the output style. The override lasts for this call.
export function callStyle(text: string) {
    const request = text.toLowerCase().replace(/[.,!?¿¡]/g, '').trim()
        .replace(/^(?:(?:please|can you|could you|kan du|vær så snill|por favor|puedes) )+/, '')
        .replace(/ (please|takk|por favor)$/, '')
    if (/^(?:stop whispering|don['’]?t whisper|(?:speak|talk|reply|answer) normally|use your normal voice|ikke hvisk|slutt å hviske|(?:snakk|svar) (?:vanlig|normalt)|habla normal(?:mente)?|no susurres|deja de susurrar)$/.test(request)) return 'normal'
    if (/^(?:whisper(?: back| to me| from now on)?|(?:speak|answer|reply) in a whisper|hvisk(?:e)?(?: tilbake| til meg)?|susurra(?:r|me)?|háblame en susurros)$/.test(request)) return 'whisper'
    if (/^(?:match my voice|use automatic mode|whisper when i whisper|hvisk når jeg hvisker|bruk automatisk modus|susurra cuando susurre|usa el modo automático)$/.test(request)) return 'auto'
}
