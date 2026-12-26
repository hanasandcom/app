import type { RootTabParamList } from '../types'

type Page = { [K in keyof RootTabParamList]: undefined extends RootTabParamList[K] ? K : never }[keyof RootTabParamList]
const pages: Record<string, Page> = {
    images: 'Images', photos: 'Images', gallery: 'Images', bilder: 'Images', galleri: 'Images', fotos: 'Images',
    ai: 'Home', chat: 'Home', 'hanasand ai': 'Home', chatgpt: 'Home', ki: 'Home',
    mail: 'Mail', inbox: 'Mail', email: 'Mail', 'e-post': 'Mail', innboks: 'Mail', correo: 'Mail',
    infra: 'VirtualMachines', vms: 'VirtualMachines', 'virtual machines': 'VirtualMachines', hosts: 'VirtualMachines',
    feed: 'Intelligence', intel: 'Intelligence', intelligence: 'Intelligence', 'threat intelligence': 'Intelligence',
    dashboard: 'Explore', menu: 'Explore', meny: 'Explore', profile: 'Profile', profil: 'Profile', notes: 'Notes', notater: 'Notes',
    scan: 'Scan', 'document scanner': 'Scan', organisasjoner: 'Organizations',
    watchlists: 'Watchlists', automations: 'Automations', automatiseringer: 'Automations',
}

export function assistantNavigation(input: string): { page: Page | 'projects' | 'studio'; query?: string } | undefined {
    const command = input.trim().replace(/[.!?]+$/, '').replace(/^(?:(?:can|could|would) you |kan du )?(?:please )?/i, '')
    const lookup = command.match(/^(?:look up|slå opp|search (?:in )?(?:threat )?intel(?:ligence)?(?: for)?|søk i intel(?: etter)?|buscar en intel)\s+(.{2,200})$/i)
        || command.match(/^(?:search for|find|søk etter|finn)\s+(apt[- ]?\d+|cve-\d{4}-\d+)(?: (?:in|on|i) (?:threat )?intel(?:ligence)?)?$/i)
    if (lookup && (!/^(?:look up|slå opp) /i.test(command) || !/\b(?:(?:e-?)?mails?|messages?|vms?|hosts?|services?|e-post|eposten|meldingen)\b/i.test(lookup[1]))) {
        return { page: 'Intelligence', query: lookup[1].replace(/ (?:in|on|i) (?:threat )?intel(?:ligence)?$/i, '').trim() }
    }
    const destination = command.match(/^(?:go to|open|show(?: me)?|take me to|gå til|åpne|vis|ir a|abre)\s+(?:the |la |el )?(.+?)(?: tab| page| fanen|[- ]?siden|-fanen)?$/i)?.[1].toLowerCase()
    if (destination === 'projects' || destination === 'repositories' || destination === 'prosjekter') return { page: 'projects' }
    if (destination === 'studio') return { page: 'studio' }
    if (destination && Object.hasOwn(pages, destination)) return { page: pages[destination] }
}
