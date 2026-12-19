import type { AiRunDetails } from '../types'

// Only the originating client can hand off the original request. Text and replayed events
// cannot select a device or provide a desktop command.
export function needsDesktop(reply: AiRunDetails, imageCount: number) {
    return !imageCount && !reply.toolUses?.length && reply.artifacts?.length === 1
        && reply.artifacts[0].type === 'desktop_required'
}

export async function desktopFallback(
    available: () => Promise<{ ok: boolean }>,
    stillActive: () => boolean,
    send: () => Promise<{ ok: boolean; message?: string }>,
    norwegian: boolean,
) {
    const unavailable = norwegian ? 'Oppgaven krever en tilkoblet datamaskin. Ingen er tilgjengelig nå.'
        : 'This task needs a connected computer. None is available right now.'
    if (!stillActive() || !(await available().catch(() => null))?.ok || !stillActive()) return unavailable
    const result = await send().catch(() => null)
    if (!result?.ok) return norwegian ? 'Kunne ikke bekrefte at datamaskinen mottok oppgaven.' : 'I couldn’t verify that the computer received this task.'
    return result.message || (norwegian ? 'Oppgaven ble sendt til datamaskinen.' : 'Sent the task to your computer.')
}
