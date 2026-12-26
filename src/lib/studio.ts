import type { AppSettings } from '../types'

export type StudioPage = { id: number; title: string }
export type StudioDocument = StudioPage & { body: string; revision: number }

function validPage(value: unknown): value is StudioPage {
    const page = value as StudioPage | null
    return !!page && Number.isSafeInteger(page.id) && page.id > 0 && page.id <= 32767 &&
        typeof page.title === 'string' && !!page.title.trim() && page.title.length <= 500 && !/[\r\n]/.test(page.title)
}

export function validDocument(value: unknown): value is StudioDocument {
    const doc = value as StudioDocument
    return validPage(value) && typeof doc.body === 'string' && doc.body.length <= 1_000_000 &&
        Number.isSafeInteger(doc.revision) && doc.revision >= 0
}

export function studioApi(settings: AppSettings, transport: (url: string, init: RequestInit) => Promise<Response>) {
    async function request(path: string, signal: AbortSignal, method = 'GET', document?: StudioDocument): Promise<unknown> {
        const base = new URL(settings.apiBaseUrl)
        if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('Invalid Studio address.')
        if (method !== 'GET' && (!settings.authToken || !settings.userId || settings.impersonationToken || settings.impersonatingUserId)) throw new Error('Use your own account to edit Studio.')
        const response = await transport(base.href.replace(/\/+$/, '') + '/studio' + path, {
            signal, method, credentials: 'omit', headers: { Accept: 'application/json', ...(document ? { 'Content-Type': 'application/json' } : {}) },
            body: document ? JSON.stringify(document) : method === 'POST' ? '{}' : undefined,
        })
        if (response.status === 409) throw new Error('This page changed. Copy your draft before reopening the latest version.')
        if (response.status === 403) throw new Error('Only Hanasand members can edit Studio.')
        if (!response.ok) throw new Error(method === 'GET' ? 'Couldn’t load Studio.' : 'Save unconfirmed. Check Studio before retrying.')
        return response.json()
    }
    async function read(path: string, signal: AbortSignal, method: string, id?: number, draft?: StudioDocument) {
        const value = await request(path, signal, method, draft)
        if (!validDocument(value) || (id !== undefined && value.id !== id)) throw new Error('Invalid Studio page.')
        return value
    }
    return {
        async list(signal: AbortSignal) {
            const pages = await request('/pages', signal)
            if (!Array.isArray(pages) || !pages.every(validPage)) throw new Error('Invalid Studio index.')
            return pages
        },
        open: (id: number, signal: AbortSignal) => read(`?page=${id}`, signal, 'GET', id),
        create: (signal: AbortSignal) => read('/pages', signal, 'POST'),
        save(document: StudioDocument, signal: AbortSignal) {
            if (!validDocument(document)) throw new Error('Check the page title and length.')
            return read('', signal, 'PUT', document.id, document)
        },
    }
}
