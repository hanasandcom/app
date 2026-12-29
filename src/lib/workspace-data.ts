import type { AppSettings } from '../types'
import { apiFetch } from './api'
import { deleteHeader, headerRecord, setHeader } from './headers'

export function workspaceAccountKey(settings: AppSettings) {
    return `${settings.apiBaseUrl.replace(/\/+$/, '')}/${settings.userId}/${settings.impersonatingUserId || ''}/${(settings as AppSettings & { selectedOrganizationId?: string }).selectedOrganizationId || ''}`
}

export class WorkspaceRequestError extends Error {
    constructor(message: string, readonly status: number) { super(message); this.name = 'WorkspaceRequestError' }
}

async function request(settings: AppSettings, service: 'api' | 'cdn', path: string, init: RequestInit = {}) {
    const base = service === 'cdn' ? settings.cdnBaseUrl : settings.apiBaseUrl
    if (!settings.userId || !settings.authToken || !base) throw new Error('Sign in to load your account.')
    const url = new URL(`${base.replace(/\/+$/, '')}/${path}`)
    if (url.protocol !== 'https:') throw new Error('A secure HTTPS connection is required.')
    const headers = headerRecord(init.headers)
    if (typeof FormData !== 'undefined' && init.body instanceof FormData) deleteHeader(headers, 'Content-Type')
    else setHeader(headers, 'Content-Type', 'application/json')
    setHeader(headers, 'Accept', 'application/json')
    if (service === 'cdn') {
        // The CDN album and favorite routes use the same session token through cookies.
        setHeader(headers, 'Cookie', `id=${encodeURIComponent(settings.userId)}; access_token=${encodeURIComponent(settings.authToken)}`)
        setHeader(headers, 'Origin', url.origin)
    }
    const response = await apiFetch(settings, url.toString(), {
        ...init,
        // iOS appends supplied Cookie headers to its shared jar unless disabled.
        // Keep the CDN cookie session tied to the currently signed-in account.
        ...(service === 'cdn' ? { credentials: 'omit' as const } : {}),
        headers,
    }, undefined, { cookieSessionOnly: service === 'cdn' })
    const body = await response.json().catch(() => null)
    if (!response.ok) throw new WorkspaceRequestError(body?.error || `Request failed (${response.status}). Please retry.`, response.status)
    if (!body || typeof body !== 'object') throw new Error('The server returned an unexpected response.')
    return body
}

export type GalleryFile = {
    id: string
    name: string
    type: string
    description?: string | null
    size_bytes?: number | string
    uploaded_at?: string
    source_modified_at?: string
    photo_taken_at?: string
    photo_taken_offset_minutes?: number
    is_favorite?: boolean
    location_label?: string
    latitude?: number | string | null
    longitude?: number | string | null
}
export type GalleryAlbum = { id: string, name: string, photo_count: number, member_role?: string }
export type GalleryFilter = { search: string, favorites: boolean, albumId: string, media?: 'images' | 'videos' | 'all', sort?: 'taken' | 'added' }
export const galleryPageSize = 60

export async function loadGalleryMetadata(settings: AppSettings, filter: GalleryFilter, offset: number, limit = 200, signal?: AbortSignal): Promise<{ files: GalleryFile[], total: number, limit: number, offset: number }> {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset), search: filter.search.trim(), media: filter.media || 'images' })
    if (filter.favorites && !filter.albumId) query.set('favorites', 'true')
    const body = await request(settings, 'cdn', `files/user/${encodeURIComponent(settings.userId)}/metadata?${query}`, { signal })
    if (!Array.isArray(body.items)) throw new Error('The image library metadata returned an unexpected response.')
    const files = body.items.filter((entry: unknown): entry is GalleryFile => Boolean(entry && typeof entry === 'object' && 'id' in entry && typeof entry.id === 'string' && 'type' in entry && typeof entry.type === 'string' && (filter.media === 'videos' ? entry.type.startsWith('video/') : filter.media === 'all' ? /^(image|video)\//.test(entry.type) : entry.type.startsWith('image/'))))
    return { files, total: Number(body.total) || 0, limit: Number(body.limit) || limit, offset: Number(body.offset) || offset }
}

export async function loadGalleryEdge(settings: AppSettings, filter: GalleryFilter, oldest: boolean, signal: AbortSignal) {
    let start = 0
    if (oldest) {
        const { total } = filter.albumId
            ? await loadGalleryPage(settings, filter, 0, signal, 1)
            : await loadGalleryMetadata(settings, filter, 0, 1, signal)
        if (signal.aborted) throw new Error('Cancelled')
        if (total == null || !Number.isSafeInteger(total) || total < 0) throw new Error('Invalid gallery count')
        start = Math.max(0, total - galleryPageSize)
    }
    const page = await loadGalleryPage(settings, filter, start, signal)
    return { ...page, start, hasMore: !oldest && page.hasMore }
}

export async function loadGalleryPage(settings: AppSettings, filter: GalleryFilter, offset: number, signal?: AbortSignal, limit = galleryPageSize) {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset), search: filter.search.trim(), media: filter.media || 'images' })
    if (filter.sort === 'added') query.set('sort', 'uploaded')
    if (filter.favorites && !filter.albumId) query.set('favorites', 'true')
    const body = await request(settings, 'cdn', filter.albumId
        ? `albums/${encodeURIComponent(filter.albumId)}?${query}`
        : `files/user/${encodeURIComponent(settings.userId)}?${query}`, { signal })
    const rows = filter.albumId ? body.items : body
    if (!Array.isArray(rows)) throw new Error('The image library returned an unexpected response.')
    const files = rows.filter((entry): entry is GalleryFile => Boolean(entry && typeof entry.id === 'string' && typeof entry.type === 'string' && (filter.media === 'videos' ? entry.type.startsWith('video/') : filter.media === 'all' ? /^(image|video)\//.test(entry.type) : entry.type.startsWith('image/'))))
    return { files, nextOffset: offset + rows.length, hasMore: filter.albumId ? offset + rows.length < Number(body.total) : rows.length === limit, total: filter.albumId ? Number(body.total) : undefined }
}

export async function loadGalleryAlbums(settings: AppSettings): Promise<GalleryAlbum[]> {
    const body = await request(settings, 'cdn', 'albums')
    if (!Array.isArray(body)) throw new Error('The albums returned an unexpected response.')
    return body.filter(entry => entry && typeof entry.id === 'string' && typeof entry.name === 'string')
}

export async function favoriteGalleryFile(settings: AppSettings, id: string, favorite: boolean) {
    await request(settings, 'cdn', `files/${encodeURIComponent(id)}/favorite`, { method: 'PATCH', body: JSON.stringify({ favorite }) })
}

export async function updateGalleryFile(settings: AppSettings, file: GalleryFile, values: { name: string }) {
    const name = values.name.trim()
    if (!name || name.length > 255 || /[\r\n\0]/.test(name)) throw new Error('Choose a valid file name.')
    const body = await request(settings, 'cdn', `files/${encodeURIComponent(file.id)}`, {
        method: 'PUT', body: JSON.stringify({ name }),
    })
    if (body.updated !== file.id) throw new Error('The image details could not be confirmed. Refresh your library.')
    return { ...file, name }
}

export async function deleteGalleryFile(settings: AppSettings, file: GalleryFile) {
    const body = await request(settings, 'cdn', `files/${encodeURIComponent(file.id)}`, { method: 'DELETE' })
    if (body.deleted !== file.id || body.trashed !== true) throw new Error('The image could not be moved to Recently Deleted. Refresh your library.')
}

export const galleryMaxPhotoBytes = 50 * 1024 * 1024
export type GalleryUploadPhoto = { uri: string, name: string, type?: string, size: number }
const galleryPhotoTypes: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
    webp: 'image/webp', avif: 'image/avif', heic: 'image/heic', heif: 'image/heif',
}

export function galleryPhotoType(name: string, mime?: string) {
    const extension = name.split('.').pop()?.toLowerCase() || ''
    return Object.values(galleryPhotoTypes).includes(mime || '') ? mime : galleryPhotoTypes[extension]
}

export async function uploadGalleryPhoto(settings: AppSettings, photo: GalleryUploadPhoto, auto?: { uploadKey: string, signal: AbortSignal }): Promise<GalleryFile> {
    if (auto && (settings.impersonatingUserId || settings.impersonationToken)) throw new Error('Switch to your own account before importing.')
    if (!/^(file|content):\/\//.test(photo.uri)) throw new Error('Choose a photo available on this device.')
    if (!photo.name.trim() || photo.name.length > 255 || /[\r\n\0]/.test(photo.name)) throw new Error('Choose a photo with a valid file name.')
    if (!Number.isFinite(photo.size) || photo.size <= 0 || photo.size > galleryMaxPhotoBytes) throw new Error('Photos must be between 1 byte and 50 MB.')
    const type = galleryPhotoType(photo.name, photo.type)
    if (!type) throw new Error('Choose a JPEG, PNG, GIF, WebP, AVIF, or HEIC photo.')
    // The upload route also permits guests. Verify the account before sending bytes.
    const session = await request(settings, 'cdn', 'auth/session', { signal: auto?.signal })
    if (session.id !== settings.userId) throw new Error('Sign in again before uploading photos.')
    const form = new FormData()
    form.append('file', { uri: photo.uri, name: photo.name, type } as unknown as Blob)
    form.append('name', photo.name)
    form.append('type', type)
    if (auto) form.append('restorePrivate', 'true')
    const body = await request(settings, 'cdn', 'files', {
        method: 'POST', body: form, signal: auto?.signal,
        headers: auto ? { 'X-CDN-Upload-Key': auto.uploadKey } : undefined,
    })
    if (auto && body.uploadKey !== auto.uploadKey) throw new Error('Photo import could not be confirmed.')
    if (typeof body.id !== 'string' || !body.id || body.owner !== settings.userId) {
        throw new Error('Upload ownership could not be confirmed. Refresh your library before retrying.')
    }
    return { id: body.id, name: photo.name, type }
}

export type PrivateChatAttachment = { id: string, name: string, type: string, size: number }

/** Chat photos are private CDN files; only the authenticated owner can fetch previews. */
export async function uploadPrivateChatAttachment(settings: AppSettings, photo: GalleryUploadPhoto, signal?: AbortSignal): Promise<PrivateChatAttachment> {
    if (!/^(file|content):\/\//.test(photo.uri)) throw new Error('Choose a file available on this device.')
    if (!photo.name.trim() || photo.name.length > 255 || /[\r\n\0]/.test(photo.name)) throw new Error('Choose a file with a valid file name.')
    if (!Number.isFinite(photo.size) || photo.size <= 0 || photo.size > 20 * 1024 * 1024) throw new Error('Files must be under 20 MB.')
    const type = galleryPhotoType(photo.name, photo.type) || photo.type || 'application/octet-stream'
    if (!/^[\w.+-]+\/[\w.+-]+$/.test(type)) throw new Error('Choose a supported file.')
    const session = await request(settings, 'cdn', 'auth/session')
    if (session.id !== settings.userId) throw new Error('Sign in again before attaching photos.')
    const form = new FormData()
    form.append('file', { uri: photo.uri, name: photo.name, type } as unknown as Blob)
    form.append('name', photo.name)
    form.append('type', type)
    form.append('restorePrivate', 'true')
    // Back off only after an explicit rate-limit response.
    const send = () => request(settings, 'cdn', 'files', { method: 'POST', body: form, signal })
    const body = await send().catch(async error => {
        if (!(error instanceof WorkspaceRequestError) || error.status !== 429) throw error
        await new Promise(resolve => setTimeout(resolve, 1050))
        if (signal?.aborted) throw error
        return send()
    })
    if (typeof body.id !== 'string' || !body.id || body.owner !== settings.userId) {
        throw new Error('The private attachment could not be confirmed. Please retry.')
    }
    return { id: body.id, name: photo.name, type, size: photo.size }
}

export function galleryImageUrl(settings: AppSettings, id: string, thumbnail = false) {
    return `${settings.cdnBaseUrl.replace(/\/+$/, '')}/files/${encodeURIComponent(id)}${thumbnail ? '?variant=thumbnail' : ''}`
}

export type WorkspaceCronJob = {
    id: string
    name: string
    description: string
    category: string
    service: string
    host?: string
    schedule: string
    enabled: boolean
    running: boolean
    status: string
    lastRunAt: string | null
    nextRunAt: string | null
    lastSuccessAt: string | null
    lastError: string | null
    logExcerpt: string | null
    controls: string[]
}

function cronJobs(body: unknown): WorkspaceCronJob[] {
    if (!Array.isArray(body)) throw new Error('Cron jobs returned an unexpected response.')
    return body.filter(entry => entry && typeof entry.id === 'string').map(entry => ({
        ...entry,
        name: entry.name || entry.id,
        description: entry.description || '',
        category: entry.category || 'Other/System',
        service: entry.service || '',
        schedule: entry.schedule || '',
        status: entry.status || 'unknown',
        controls: Array.isArray(entry.controls) ? entry.controls : [],
    }))
}

export async function loadWorkspaceCronJobs(settings: AppSettings) {
    const body = await request(settings, 'api', 'system/cron')
    return { jobs: cronJobs(body.jobs), ready: body.ready !== false }
}

export async function changeWorkspaceCronJob(settings: AppSettings, job: WorkspaceCronJob, patch: { schedule?: string, enabled?: boolean, action?: 'run_now' }) {
    if (patch.schedule !== undefined && !job.controls.includes('edit_schedule')) throw new Error('This schedule cannot be edited.')
    if (patch.action && (!job.controls.includes('run_now') || job.running)) throw new Error('This job cannot be started right now.')
    if (patch.enabled !== undefined && !(patch.enabled ? ['resume', 'enable'] : ['pause', 'disable']).some(control => job.controls.includes(control))) throw new Error('This job cannot be changed from your account.')
    const body = await request(settings, 'api', `system/cron/${encodeURIComponent(job.id)}`, { method: 'PUT', body: JSON.stringify(patch) })
    return cronJobs(body.jobs)
}
