import { apiFetch } from '../../lib/api'
import type { AppSettings } from '../../types'
import { requireOwn, VmError } from './transport'

export async function consoleTicket(s: AppSettings, target: string, signal: AbortSignal, request = apiFetch) {
    requireOwn(s)
    const url = new URL('/api/vm-console-ticket/' + encodeURIComponent(target), s.siteBaseUrl)
    if (url.origin !== 'https://hanasand.com' || url.username || url.password) throw new VmError('Invalid console ticket service.')
    const workspace = s.selectedOrganizationId && s.selectedOrganizationId !== 'personal' ? s.selectedOrganizationId : ''
    const cookie = ['id=' + encodeURIComponent(s.userId), 'access_token=' + encodeURIComponent(s.authToken)]
    if (workspace) cookie.push('hanasand_workspace=' + encodeURIComponent(JSON.stringify({
        userId: s.userId, organizationId: workspace, name: 'Selected workspace',
    })))
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (signal.aborted) abort()
    signal.addEventListener('abort', abort)
    const timer = setTimeout(abort, 10000)
    try {
        const response = await request(s, url.href, {
            method: 'GET', cache: 'no-store', redirect: 'error', credentials: 'omit', signal: controller.signal,
            headers: { Accept: 'application/json', Cookie: cookie.join('; ') },
        })
        if (response.status === 404) throw new VmError('This VM is not available in the selected workspace.')
        if (!response.ok) throw new VmError('Could not verify console access for this workspace.', response.status)
        const data = await response.json()
        if (typeof data?.ticket !== 'string' || data.ticket.length > 8192 || !/^[\w-]+\.[\w-]+$/.test(data.ticket)) throw new VmError('Invalid console authorization.')
        return data.ticket as string
    } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
    }
}
