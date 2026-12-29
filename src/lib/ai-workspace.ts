import { visualization } from './visualization'
import { publicAnswer } from './ai-transcript'
import * as Crypto from 'expo-crypto'
import type { AiChatMessage, AiRunDetails, AiStructuredArtifact, AppSettings } from '../types'
import { apiFetch } from './api'
import { headerRecord, setHeader } from './headers'
import { createDeviceProof, getDevicePublicJwk } from './device-proof'

export type WorkspaceMessage = Omit<AiChatMessage, 'role'> & {
    role: 'user' | 'assistant' | 'tool'
    modelName?: string | null
    metadata?: Record<string, unknown>
    interrupted?: boolean
    previewImages?: string[]
    previewSlots?: import('./ai-image-slots').ImageBatch['files']
}
export type AiConversation = {
    id: string
    title: string
    messages: WorkspaceMessage[]
    archivedAt?: string | null
    workspaceMeta?: Record<string, unknown>
    updatedAt: string
    collaboration?: { role?: string }
}
export type PromptPortalItem = {
    id: string
    conversationId?: string
    threadId?: string
    prompt: string
    status: 'queued' | 'running' | 'done' | 'error'
    priority: 'now' | 'next'
    createdAt: string
    startedAt?: string
    completedAt?: string
    result?: string
    files?: Array<{ id: string; name?: string }>
}
export type PromptContextMessage = { role: 'user' | 'assistant'; content: string; modelName?: string; files?: Array<{ itemId: string; fileId: string }> }
export type AiPromptImage = { name: string; mimeType: string; dataUrl: string; preview?: string; uri?: string; size?: number }
export type AiPromptAttachment = { id: string; name: string; type: string; size: number }

export type AiMembershipState = { scope: string; status: 'loading' | 'member' | 'nonmember' | 'error'; error?: string }
export type AiPortalHistoryState = { scope: string; status: 'loading' | 'ready' | 'error' }
class AiServiceHttpError extends Error {
    constructor(message: string, readonly status: number) { super(message) }
}
export function aiAccountScope(settings: AppSettings) {
    // Memory-only scope: never persist, render, or log credentials.
    return JSON.stringify([settings.siteBaseUrl, settings.apiBaseUrl, settings.userId, settings.authToken, settings.impersonatingUserId, settings.impersonationToken, settings.selectedOrganizationId])
}
export function aiPortalHistoryScope(account: string, conversationId: string) { return JSON.stringify([account, conversationId]) }
export function aiConversationContextReady(account: string, conversationId: string, persisted: boolean, membership: AiMembershipState, history: AiPortalHistoryState) {
    if (!persisted) return true
    if (membership.scope !== account || membership.status === 'loading' || membership.status === 'error') return false
    return membership.status === 'nonmember' || history.scope === aiPortalHistoryScope(account, conversationId) && history.status === 'ready'
}
export function aiAgentCanSubmit(agent: 'hanasand' | 'chatgpt', contextReady: boolean, account: string, membership: AiMembershipState, uncertain: boolean) {
    return contextReady && (agent === 'hanasand' || membership.scope === account && membership.status === 'member' && !uncertain)
}
export function aiMessageLabel(message: WorkspaceMessage) {
    return message.role === 'user' ? 'You' : message.modelName || (message.role === 'tool' ? 'Tool' : 'Assistant')
}

function endpoint(base: string, path: string) {
    const url = `${base.trim().replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
    if (new URL(url).protocol !== 'https:') throw new Error('Use HTTPS for AI services.')
    return url
}
async function request<T>(settings: AppSettings, url: string, init: RequestInit = {}, timeoutMs = 20000): Promise<T> {
    if (!settings.userId || !settings.authToken) throw new Error('Sign in to use your AI workspace.')
    const headers = headerRecord(init.headers)
    setHeader(headers, 'Authorization', `Bearer ${settings.authToken}`)
    setHeader(headers, 'id', settings.userId)
    const multipart = typeof FormData !== 'undefined' && init.body instanceof FormData
    if (init.body && !multipart) setHeader(headers, 'Content-Type', 'application/json')
    const controller = new AbortController()
    const abort = () => controller.abort()
    let timedOut = false
    const timeout = setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs)
    init.signal?.addEventListener('abort', abort, { once: true })
    if (init.signal?.aborted) controller.abort()
    let response: Response
    let body
    try {
        response = await apiFetch(settings, url, { ...init, headers, signal: controller.signal })
        body = await response.json().catch(() => null)
    } catch (cause) {
        if (timedOut) throw new Error('The AI service request timed out.', { cause })
        throw cause
    } finally {
        clearTimeout(timeout)
        init.signal?.removeEventListener('abort', abort)
    }
    if (!response.ok) throw new AiServiceHttpError(typeof body?.error === 'string' ? body.error : body?.error?.message || `AI service request failed (${response.status}).`, response.status)
    if (response.status === 204) return {} as T
    if (!body || typeof body !== 'object') throw new Error('The AI service returned an invalid response.')
    return body as T
}
function workspaceUrl(settings: AppSettings, path: string) { return endpoint(settings.apiBaseUrl, `ai/${path}`) }
function normalizeMessage(value: Omit<WorkspaceMessage, 'createdAt'> & { createdAt: number | string }): WorkspaceMessage {
    const createdAt = typeof value.createdAt === 'number' ? value.createdAt : Date.parse(value.createdAt)
    return {
        ...value, previewImages: undefined, previewSlots: undefined, createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
        durationMs: value.durationMs ?? (typeof value.metadata?.durationMs === 'number' ? value.metadata.durationMs : undefined),
        thoughtSummary: value.thoughtSummary ?? (typeof value.metadata?.thoughtSummary === 'string' ? value.metadata.thoughtSummary : undefined),
        toolProgressLabel: value.toolProgressLabel ?? (typeof value.metadata?.toolProgressLabel === 'string' ? value.metadata.toolProgressLabel : undefined),
        toolActivities: value.toolActivities ?? (Array.isArray(value.metadata?.toolActivities) ? value.metadata.toolActivities as AiChatMessage['toolActivities'] : undefined),
        fileSummaries: value.fileSummaries ?? (Array.isArray(value.metadata?.fileSummaries) ? value.metadata.fileSummaries as AiChatMessage['fileSummaries'] : undefined),
        imageNames: value.imageNames ?? (Array.isArray(value.metadata?.imageNames) ? value.metadata.imageNames as string[] : undefined),
        artifacts: Array.isArray(value.artifacts) ? sanitizeAiArtifacts(value.artifacts) : (Array.isArray(value.metadata?.artifacts) ? sanitizeAiArtifacts(value.metadata.artifacts) : undefined),
    }
}
function normalizeConversation(value: AiConversation): AiConversation {
    if (!value.id || !Array.isArray(value.messages)) throw new Error('The AI service returned an invalid conversation.')
    const messages = value.messages.map(normalizeMessage)
    // Older native single-turn chats could persist both rows in the same millisecond.
    // Keep ambiguous multi-turn and tool histories in their original server order.
    if (messages.length === 2 && messages[0].role === 'assistant' && messages[1].role === 'user'
        && messages[0].createdAt === messages[1].createdAt) messages.reverse()
    return { ...value, messages, title: value.title || 'New chat' }
}
export function nextAiMessageTimestamp(messages: Pick<WorkspaceMessage, 'createdAt'>[], now = Date.now()) {
    return messages.reduce((next, message) => Number.isFinite(message.createdAt) ? Math.max(next, message.createdAt + 1) : next, now)
}
export function newConversation(): AiConversation {
    return { id: Crypto.randomUUID(), title: 'New chat', messages: [], updatedAt: new Date().toISOString() }
}
export async function fetchAiWorkspace(settings: AppSettings, signal?: AbortSignal): Promise<AiConversation[]> {
    const body = await request<{ conversations?: AiConversation[] }>(settings, workspaceUrl(settings, 'workspace'), { signal })
    if (!Array.isArray(body.conversations)) throw new Error('The AI service returned an invalid workspace.')
    return body.conversations.map(normalizeConversation)
}
function retryableReadFailure(error: unknown) {
    if (error instanceof AiServiceHttpError) return error.status === 429 || error.status >= 500
    if (error instanceof TypeError) return /network request failed|failed to fetch|network error/i.test(error.message)
    return error instanceof Error && error.message === 'The AI service request timed out.'
}
function waitForReadRetry(signal: AbortSignal | undefined, delayMs: number) {
    return new Promise<void>((resolve, reject) => {
        if (signal?.aborted) { reject(signal.reason || new Error('Workspace lookup was cancelled.')); return }
        const timer = setTimeout(() => { signal?.removeEventListener('abort', cancel); resolve() }, delayMs)
        const cancel = () => { clearTimeout(timer); reject(signal?.reason || new Error('Workspace lookup was cancelled.')) }
        signal?.addEventListener('abort', cancel, { once: true })
    })
}
export function interruptedReply(error: unknown) {
    if (!(error instanceof Error) || error.name === 'AbortError') return false
    if (error instanceof AiServiceHttpError) return retryableReadFailure(error)
    return ('interrupted' in error && error.interrupted === true) || retryableReadFailure(error) ||
        /connection (closed|failed)|timed out|no final answer|has not finished this turn|reconnecting|no live model|broker busy/i.test(error.message)
}

// Recovery requests must use recoverResponse, never resubmit the original tool-enabled turn.
export async function recoverReply<T>(signal: AbortSignal, attempt: () => Promise<T>, delays = [800, 2500]) {
    for (let i = 0; ; i++) {
        if (signal.aborted) throw new Error('Answer recovery cancelled.')
        try { return await attempt() }
        catch (error) {
            if (signal.aborted || i >= delays.length || !interruptedReply(error)) throw error
            await waitForReadRetry(signal, delays[i])
        }
    }
}

export function completedReply(messages: WorkspaceMessage[], id: string) {
    return workspaceMessages(messages, []).find(row => row.id === id && row.role === 'assistant' &&
        !row.pending && !row.error && !row.interrupted)
}

/** Retry one transient API workspace read; never replay writes or auth failures. */
export async function fetchAiWorkspaceWithRetry(settings: AppSettings, signal?: AbortSignal, retryDelayMs = 400) {
    try {
        return await fetchAiWorkspace(settings, signal)
    } catch (error) {
        if (signal?.aborted || !retryableReadFailure(error)) throw error
        await waitForReadRetry(signal, retryDelayMs)
        return fetchAiWorkspace(settings, signal)
    }
}
export async function createAiConversation(settings: AppSettings, conversation: AiConversation): Promise<AiConversation> {
    const body = await request<AiConversation>(settings, workspaceUrl(settings, 'conversations'), {
        method: 'POST', body: JSON.stringify({ id: conversation.id, title: conversation.title, modelStrategy: 'auto' }),
    })
    // The creation response has no message rows; preserve the local draft until hydration.
    return normalizeConversation({ ...body, messages: body.messages || [] })
}
export async function patchAiConversation(settings: AppSettings, conversation: AiConversation, patch: Partial<AiConversation>) {
    const next = { ...conversation, ...patch }
    // PUT preserves omitted fields. A rename must never detach the repo, reset
    // the selected model, clear shares or overwrite a newer pin from a peer.
    const body = await request<AiConversation>(settings, workspaceUrl(settings, `conversations/${encodeURIComponent(conversation.id)}`), {
        method: 'PUT', body: JSON.stringify({
            title: patch.title,
            workspaceMeta: patch.workspaceMeta,
            archivedAt: patch.archivedAt,
        }),
    })
    return normalizeConversation({ ...next, ...body, messages: next.messages })
}
export async function deleteAiConversation(settings: AppSettings, conversationId: string) {
    await request<{ ok?: boolean }>(settings, workspaceUrl(settings, `conversations/${encodeURIComponent(conversationId)}`), { method: 'DELETE', body: '{}' })
}
export async function persistAiMessage(settings: AppSettings, conversationId: string, message: WorkspaceMessage) {
    await request(settings, workspaceUrl(settings, `conversations/${encodeURIComponent(conversationId)}/messages`), {
        method: 'PUT', body: JSON.stringify({
            ...message, createdAt: new Date(message.createdAt).toISOString(),
            pending: Boolean(message.pending), error: Boolean(message.error), modelName: message.modelName || null,
            metadata: { ...message.metadata, durationMs: message.durationMs, thoughtSummary: message.thoughtSummary, toolProgressLabel: message.toolProgressLabel, toolActivities: message.toolActivities, fileSummaries: message.fileSummaries, imageNames: message.imageNames, artifacts: message.artifacts?.map(artifact => ({ kind: artifact.type, data: artifact.data, ...(artifact.type === 'visualization' ? { title: artifact.title } : {}) })) },
        }),
    })
}
export function chatGptThreadId(conversationId: string) { return `chatgpt-${conversationId}` }
function portalUrl(settings: AppSettings, conversationId?: string) {
    const url = endpoint(settings.apiBaseUrl, 'prompt')
    return conversationId ? `${url}?${new URLSearchParams({ conversationId, threadId: chatGptThreadId(conversationId) })}` : url
}
function portalItems(payload: { items?: PromptPortalItem[] }, conversationId: string) {
    if (!Array.isArray(payload.items)) throw new Error('ChatGPT returned an invalid activity list.')
    return payload.items.filter(item => item.threadId ? item.threadId === chatGptThreadId(conversationId) : item.conversationId === conversationId)
        .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id))
}
export async function fetchChatGptActivity(settings: AppSettings, conversationId: string, signal?: AbortSignal) {
    return portalItems(await request(settings, portalUrl(settings, conversationId), { signal }), conversationId)
}
export async function fetchChatGptActivityWithRetry(settings: AppSettings, conversationId: string, signal?: AbortSignal, retryDelayMs = 400) {
    try {
        return await fetchChatGptActivity(settings, conversationId, signal)
    } catch (error) {
        if (signal?.aborted || !retryableReadFailure(error)) throw error
        await waitForReadRetry(signal, retryDelayMs)
        return fetchChatGptActivity(settings, conversationId, signal)
    }
}
export async function submitChatGptPrompt(settings: AppSettings, conversationId: string, prompt: string, context: PromptContextMessage[], signal?: AbortSignal) {
    const form = new FormData()
    form.append('prompt', prompt)
    form.append('conversationId', conversationId)
    form.append('threadId', chatGptThreadId(conversationId))
    form.append('priority', 'next')
    form.append('context', JSON.stringify(context))
    return portalItems(await request(settings, portalUrl(settings), { method: 'POST', body: form, signal }), conversationId)
}
export function portalMessages(items: PromptPortalItem[]): WorkspaceMessage[] {
    return items.flatMap(item => {
        const pending = item.status === 'queued' || item.status === 'running'
        const statusText = item.status === 'queued' ? (item.priority === 'now' ? 'Up next' : 'In the queue')
            : item.status === 'running' ? 'ChatGPT is working' : item.status === 'done' ? 'Finished' : 'Could not complete'
        const metadata = { promptPortalId: item.id, promptPortalStatus: item.status, threadId: item.threadId, statusText, files: item.files }
        return [
            { id: `${item.id}-request`, role: 'user' as const, content: item.prompt, createdAt: Date.parse(item.createdAt), modelName: 'ChatGPT', metadata },
            { id: `${item.id}-response`, role: 'assistant' as const, content: pending ? `${statusText}…` : item.result || (item.status === 'error' ? 'The request could not be completed.' : 'Completed without a text response.'), createdAt: Date.parse(item.completedAt || item.startedAt || item.createdAt), modelName: 'ChatGPT', pending, error: item.status === 'error', metadata },
        ]
    })
}
// Allow one minute beyond the 12-minute inactivity timeout for clock
// skew and reconciliation before releasing an orphaned assistant placeholder.
export const turnExpiryMs = 13 * 60_000
export function lastTurnActivity(message: WorkspaceMessage, now: number) {
    let latest = message.createdAt
    for (const time of [message.metadata?.retryStartedAt, message.metadata?.lastProgressAt]) {
        if (typeof time === 'number' && time > latest && time <= now) latest = time
    }
    return latest
}
export function expiredTurn(message: WorkspaceMessage, now: number) {
    return message.role === 'assistant' && message.pending && !message.metadata?.promptPortalId && now - lastTurnActivity(message, now) >= turnExpiryMs
}
export function workspaceMessages(messages: WorkspaceMessage[], portal: PromptPortalItem[], now = Date.now()): WorkspaceMessage[] {
    return [...messages, ...portalMessages(portal)]
        .filter(message => message.role !== 'tool')
        .map(message => {
            if (message.role !== 'assistant') return message
            const { content, incomplete } = publicAnswer(message.content)
            const hasResult = message.artifacts?.length || message.toolActivities?.some(tool => tool.targets?.length)
            if (expiredTurn(message, now)) return { ...message, content: '', pending: false, interrupted: true, error: true }
            if (!message.pending && !hasResult && (incomplete || !content.trim())) {
                return { ...message, content: '', interrupted: true, error: true }
            }
            return content === message.content ? message : { ...message, content }
        })
        .sort((left, right) => left.createdAt - right.createdAt)
}
export function conversationContext(messages: WorkspaceMessage[], portal: PromptPortalItem[]): PromptContextMessage[] {
    return workspaceMessages(messages, portal)
        .filter(message => !message.pending && !message.error && (message.content.trim() || message.artifacts?.some(item => item.type === 'mail_message')))
        .map((message, index, rows) => {
            let content = message.content
            if (message.role === 'assistant') {
                const opened = message.artifacts?.find(item => item.type === 'mail_message')
                const search = message.artifacts?.find(item => item.type === 'mail_search_results')
                if (opened && !content.trim()) content = 'Opened email ' + JSON.stringify({ messageId: opened.data.messageId, mailboxId: opened.data.mailboxId, mailboxUser: opened.data.mailboxUser })
                if (!opened && search && index === rows.length - 1 && search.data.results.length) {
                    const targets = search.data.results.map(({ messageId, mailboxId, mailboxUser }) => ({ messageId, mailboxId, mailboxUser }))
                    content += '\nMail result IDs in display order: ' + JSON.stringify(targets)
                }
            }
            const itemId = String(message.metadata?.promptPortalId || '')
            const files = itemId && Array.isArray(message.metadata?.files)
                ? (message.metadata.files as Array<{ id?: string }>).flatMap(file => file.id ? [{ itemId, fileId: file.id }] : []) : []
            return { role: message.role === 'user' ? 'user' : 'assistant', content, ...(message.modelName ? { modelName: message.modelName } : {}), ...(files.length ? { files } : {}) }
        })
}

export function visibleAiResponse(content: string) {
    return publicAnswer(content).content
        .replace(/(?:^|\n)\s*\*\*Tool Call:[^\n]*(?:\nStatus:[^\n]*)?$/i, '')
        .replace(/<(?:t|to|too|tool|tool_|tool_c|tool_ca|tool_cal|tool_call|function)[^>\s]*$/i, '')
}

function safeArtifactText(value: unknown, limit: number) {
    return typeof value === 'string' ? value.slice(0, limit) : ''
}
function safeArtifactAddresses(value: unknown) {
    if (!Array.isArray(value)) return []
    return value.slice(0, 50).flatMap(item => {
        if (!item || typeof item !== 'object') return []
        const entry = item as Record<string, unknown>
        const email = safeArtifactText(entry.email, 320)
        const name = safeArtifactText(entry.name, 160)
        return email || name ? [{ ...(name ? { name } : {}), ...(email ? { email } : {}) }] : []
    })
}
/** Keep persisted/rendered artifacts to the documented, user-visible fields. */
export function sanitizeAiArtifacts(value: unknown): AiStructuredArtifact[] {
    if (!Array.isArray(value)) return []
    const safe: AiStructuredArtifact[] = []
    for (const item of value.slice(0, 20)) {
        if (!item || typeof item !== 'object') continue
        const artifact = item as Record<string, unknown>
        const data = artifact.data && typeof artifact.data === 'object' ? artifact.data as Record<string, unknown> : {}
        const kind = artifact.kind ?? artifact.type
        if (kind === 'visualization') {
            const chart = visualization(artifact.title, data)
            if (chart) safe.push(chart)
        } else if (kind === 'desktop_required') {
            const capability = data.capability
            if (capability === 'native_app' || capability === 'local_file' || capability === 'screen_control') {
                safe.push({ type: kind, data: { capability } })
            }
        } else if (kind === 'app_navigation') {
            const destination = safeArtifactText(data.destination, 40)
            if (['chat', 'control', 'dashboard', 'workspace', 'ide', 'studio', 'projects', 'mail', 'documents', 'images', 'infrastructure', 'updates', 'settings'].includes(destination)) {
                safe.push({ type: kind, data: { destination, label: destination === 'dashboard' ? 'Menu' : safeArtifactText(data.label, 100) || destination } })
            }
        } else if (kind === 'host_power_preview') {
            const host = data.host as Record<string, unknown> | undefined
            const id = safeArtifactText(host?.id, 80)
            if (!id || (data.action !== 'poweroff' && data.action !== 'reboot')
                || !Number.isSafeInteger(data.runningVmCount) || !Number.isSafeInteger(data.unverifiedVmCount)
                || Number(data.runningVmCount) < 0 || Number(data.unverifiedVmCount) < 0) continue
            safe.push({ type: kind, data: {
                host: { id, displayName: safeArtifactText(host?.displayName, 100) || id }, action: data.action,
                runningVmCount: Number(data.runningVmCount), unverifiedVmCount: Number(data.unverifiedVmCount),
                checkedAt: safeArtifactText(data.checkedAt, 64),
            } })
        } else if (kind === 'mail_search_results') {
            const results = Array.isArray(data.results) ? data.results.slice(0, 50).flatMap(result => {
                if (!result || typeof result !== 'object') return []
                const entry = result as Record<string, unknown>
                const messageId = safeArtifactText(entry.messageId, 200)
                const mailboxUser = safeArtifactText(entry.mailboxUser, 320)
                if (!messageId || !mailboxUser) return []
                const mailboxId = safeArtifactText(entry.mailboxId, 200)
                const mailboxName = safeArtifactText(entry.mailboxName, 160)
                return [{
                    messageId, mailboxUser,
                    ...(mailboxId ? { mailboxId } : {}), ...(mailboxName ? { mailboxName } : {}),
                    subject: safeArtifactText(entry.subject, 500), from: safeArtifactAddresses(entry.from),
                    ...(typeof entry.receivedAt === 'string' ? { receivedAt: safeArtifactText(entry.receivedAt, 80) } : {}),
                    ...(typeof entry.preview === 'string' ? { preview: safeArtifactText(entry.preview, 1200) } : {}),
                    ...(typeof entry.hasAttachment === 'boolean' ? { hasAttachment: entry.hasAttachment } : {}),
                }]
            }) : []
            safe.push({ type: 'mail_search_results', data: { query: safeArtifactText(data.query, 300), results, ...(data.searchTruncated === true ? { searchTruncated: true } : {}) } })
        } else if (kind === 'mail_message') {
            const messageId = safeArtifactText(data.messageId, 200)
            const mailboxUser = safeArtifactText(data.mailboxUser, 320)
            if (!messageId || !mailboxUser) continue
            const mailboxId = safeArtifactText(data.mailboxId, 200)
            const attachments = Array.isArray(data.attachments) ? data.attachments.slice(0, 100).flatMap(file => {
                if (!file || typeof file !== 'object') return []
                const entry = file as Record<string, unknown>
                const name = safeArtifactText(entry.name, 255)
                if (!name) return []
                const blobId = safeArtifactText(entry.blobId, 200)
                return [{ ...(blobId ? { blobId } : {}), name, type: safeArtifactText(entry.type, 160), size: Number.isFinite(entry.size) ? Math.max(0, Number(entry.size)) : 0 }]
            }) : []
            safe.push({ type: 'mail_message', data: {
                messageId, mailboxUser, ...(mailboxId ? { mailboxId } : {}),
                subject: safeArtifactText(data.subject, 500), from: safeArtifactAddresses(data.from), to: safeArtifactAddresses(data.to),
                ...(typeof data.receivedAt === 'string' ? { receivedAt: safeArtifactText(data.receivedAt, 80) } : {}),
                text: safeArtifactText(data.text, 20_000), attachments,
            } })
        }
    }
    return safe
}

async function prepareAiSocket(sessionSettings: AppSettings, signal: AbortSignal) {
    const httpsSocketUrl = endpoint(sessionSettings.apiBaseUrl, 'client/ws/gpt')
    const socketUrl = httpsSocketUrl.replace(/^https:/, 'wss:')
    if (!sessionSettings.userId || !sessionSettings.authToken) throw new Error('Sign in to use Hanasand AI.')
    const proof = await createDeviceProof(sessionSettings.authToken, 'GET', httpsSocketUrl)
    if (signal.aborted) throw Object.assign(new Error('Stopped listening for this response.'), { name: 'AbortError' })
    const NativeSocket = WebSocket as unknown as new (url: string, protocols?: string[], options?: { headers: Record<string, string> }) => WebSocket
    const headers: Record<string, string> = {
        Authorization: `Bearer ${sessionSettings.authToken}`,
        id: sessionSettings.userId,
        dpop: proof.proof,
        'x-device-proof-url': proof.url,
        'x-device-proof-method': 'GET',
        'x-device-public-jwk': JSON.stringify(await getDevicePublicJwk()),
        ...(sessionSettings.impersonationToken ? { 'x-impersonation-token': sessionSettings.impersonationToken } : {}),
    }
    if (signal.aborted) throw new Error('Observer closed.')
    return { createSocket: () => new NativeSocket(socketUrl, undefined, { headers }), proof }
}

/** Reuse the authenticated observer for voice turns, with one scoped listener per turn. */
export function observeAiWorkspace(settings: AppSettings, receive: (event: Record<string, unknown>) => void, onReconnect?: () => void) {
    const controller = new AbortController()
    let active: WebSocket | undefined
    let authenticated = false
    let timer: ReturnType<typeof setTimeout>
    let backoff = 1000
    let hasConnected = false
    let clients: Array<{ name?: string; model?: { tps?: number } }> = []
    const turns = new Set<{ message(event: MessageEvent): void; close(): void }>()
    function disconnectTurns() {
        clients = []
        for (const turn of [...turns]) turn.close()
        turns.clear()
    }
    const uploads = new Map<string, { expiresAt: number; frames: string[] }>()
    const reconnect = () => {
        disconnectTurns()
        if (controller.signal.aborted) return
        clearTimeout(timer)
        active = undefined
        authenticated = false
        timer = setTimeout(connect, backoff)
        backoff = Math.min(backoff * 2, 30000)
    }
    async function connect() {
        if (!settings.userId || !settings.authToken || controller.signal.aborted) return
        try {
            const { createSocket, proof } = await prepareAiSocket(settings, controller.signal)
            const socket = createSocket()
            if (controller.signal.aborted) { socket.close(); return }
            active = socket
            timer = setTimeout(() => socket.close(), 15000)
            socket.onopen = () => socket.send(JSON.stringify({ type: 'auth', id: settings.userId, token: settings.authToken, dpop: proof.proof }))
            socket.onclose = reconnect
            socket.onerror = () => socket.close()
            socket.onmessage = event => {
                if (controller.signal.aborted || active !== socket) return
                try {
                    const body = JSON.parse(String(event.data))
                    if (body.type === 'snapshot') clients = Array.isArray(body.clients) ? body.clients : []
                    if (authenticated && (body.assistantMessageId || body.type === 'prompt_error')) for (const turn of turns) turn.message(event)
                    if (body.type === 'auth_error') { socket.close(); return }
                    if (body.type === 'auth_ok') {
                        clearTimeout(timer)
                        backoff = 1000
                        authenticated = true
                        for (const [id, batch] of uploads) {
                            if (batch.expiresAt <= Date.now()) uploads.delete(id)
                            else for (const frame of batch.frames) socket.send(frame)
                        }
                        if (hasConnected) onReconnect?.()
                        hasConnected = true
                    } else if (authenticated && typeof body.conversationId === 'string') receive(body)
                } catch { /* Ignore an invalid observer event without interrupting the prompt socket. */ }
            }
        } catch { reconnect() }
    }
    void connect()
    return {
        voice(session: AppSettings, id: string) {
            const socket = active
            if (!authenticated || !clients.length || !socket || socket.readyState !== WebSocket.OPEN ||
                aiAccountScope(settings) !== aiAccountScope(session) || controller.signal.aborted) return
            const turn = {
                message(event: MessageEvent) {
                    const body = JSON.parse(String(event.data))
                    if (body.assistantMessageId === id || (!body.assistantMessageId && body.type === 'prompt_error')) channel.onmessage?.(event)
                },
                close() { channel.onclose?.() },
            }
            const channel = {
                onopen: null as (() => void) | null,
                onmessage: null as ((event: MessageEvent) => void) | null,
                onerror: null as (() => void) | null,
                onclose: null as (() => void) | null,
                send(data: string) { socket.send(data) },
                close() { turns.delete(turn) },
            }
            turns.add(turn)
            return { channel, clients }
        },
        input(event: object) {
            if (!controller.signal.aborted && authenticated && active?.readyState === WebSocket.OPEN) {
                try { active.send(JSON.stringify(event)) } catch { active.close() }
            }
        },
        send(notice: import('./ai-image-slots').ImageNotice) {
            if (controller.signal.aborted) return
            const serialized = JSON.stringify(notice)
            if (notice.type === 'image_slots') {
                if (!notice.count) uploads.delete(notice.messageId)
                else uploads.set(notice.messageId, { expiresAt: Date.now() + 120000, frames: [serialized] })
            } else uploads.get(notice.messageId)?.frames.push(serialized)
            if (authenticated && active?.readyState === WebSocket.OPEN) {
                try { active.send(serialized); return } catch { active.close() }
            }
        },
        close() {
            controller.abort()
            disconnectTurns()
            clearTimeout(timer)
            active?.close()
        },
    }
}

/** The authenticated server owns tool execution and keeps the model turn running through its final answer. */
export async function runHanasandPrompt(
    settings: AppSettings,
    conversationId: string,
    prompt: string,
    context: PromptContextMessage[],
    onDelta: (content: string) => void,
    signal: AbortSignal,
    onToolUpdate?: (tools: AiRunDetails['toolUses']) => void,
    refreshSession?: () => Promise<AppSettings>,
    images: AiPromptImage[] = [],
    assistantMessageId?: string,
    userMessageId?: string,
    attachments: AiPromptAttachment[] = [],
    options?: { received?: () => void; onRestart?: (waiting: boolean) => void; guest?: boolean; layoutPrompt?: string; recoverResponse?: boolean; visibleVmIds?: string[]; voiceLanguage?: string; voiceVmName?: string; stream?: ReturnType<typeof observeAiWorkspace> | null },
): Promise<AiRunDetails> {
    const guest = options?.guest === true
    if (guest && (settings.authToken || settings.userId || settings.impersonationToken || refreshSession || options?.stream)) {
        throw new Error('Guest chats must use a signed-out session.')
    }
    if (guest && images.length > 10) throw new Error('Choose up to 10 images.')
    const authRefreshWindowMs = 30_000
    let activeSettings = settings
    const expiresAt = Date.parse(settings.authTokenExpiresAt || '')
    if (refreshSession && Number.isFinite(expiresAt) && expiresAt <= Date.now() + authRefreshWindowMs) {
        activeSettings = await refreshSession()
    }
    const toolUses: NonNullable<AiRunDetails['toolUses']> = []
    let artifacts: AiStructuredArtifact[] = []
    const connectAndRun = async (sessionSettings: AppSettings) => {
        const warm = options?.voiceLanguage && assistantMessageId ? options.stream?.voice(sessionSettings, assistantMessageId) : undefined
        const cold = warm || guest ? undefined : await prepareAiSocket(sessionSettings, signal)
        const socket = guest
            ? new WebSocket(endpoint(sessionSettings.apiBaseUrl, 'client/ws/gpt?guest=1').replace(/^https:/, 'wss:'))
            : warm?.channel ?? cold!.createSocket()
        return await new Promise<string>((resolve, reject) => {
            let sent = false
            let content = ''
            let settled = false
            let authenticated = guest || !!warm
            let snapshotClients: Array<{ name?: string; model?: { tps?: number } }> | null = warm?.clients ?? null
            const cleanup = () => { clearTimeout(timeout); signal.removeEventListener('abort', abort); socket.onclose = null; socket.onerror = null; socket.close() }
            const finish = (error?: Error, result?: string) => {
                if (settled) return
                settled = true
                cleanup()
                if (error) reject(Object.assign(error, { submitted: sent }))
                else resolve(visibleAiResponse(result || ''))
            }
            const abort = () => finish(Object.assign(new Error('Stopped listening for this response.'), { name: 'AbortError' }))
            const submitWhenReady = () => {
                if (sent || !authenticated || !snapshotClients) return
                const client = snapshotClients.slice().sort((a, b) => (b.model?.tps || 0) - (a.model?.tps || 0))[0]
                if (!client?.name) { finish(Object.assign(new Error('No live model is connected.'), { restarting: true })); return }
                const call = options?.voiceLanguage
                    ? [{ role: 'system', content: 'Live voice call. Respond in the spoken language (' + options.voiceLanguage + '). Prefer one or two short sentences. Leave details in chat cards. No markdown or URLs.' }]
                    : []
                const content = images.length
                    ? [{ type: 'text', text: prompt || 'Please describe these images.' }, ...images.map(image => ({ type: 'image_url', image_url: { url: image.dataUrl } }))]
                    : prompt
                socket.send(JSON.stringify({
                    type: 'prompt_request', conversationId, assistantMessageId, clientName: client.name,
                    ...(options?.received ? {durableSend:true,recoverResponse:true} : {}),
                    ...(options?.visibleVmIds ? { visibleVmIds: options.visibleVmIds } : {}),
                    ...(options?.recoverResponse || options?.layoutPrompt ? { recoverResponse: true } : {}),
                    userMessage: userMessageId ? {
                        id: userMessageId,
                        content: prompt,
                        createdAt: new Date().toISOString(),
                        ...(attachments.length ? { files: attachments.map(({ id, name, type }) => ({ id, name, type })) } : {}),
                    } : undefined,
                    ...(call.length ? { priority: 'instant', voiceVmName: options?.voiceVmName } : {}),
                    messages: [...call, ...context.map(({ role, content }) => ({ role, content })), { role: 'user', content: options?.layoutPrompt ?? content }],
                    temperature: 0.35,
                }))
                sent = true
                options?.onRestart?.(false)
                refreshIdleTimeout()
            }
            function refreshIdleTimeout() {
                clearTimeout(timeout)
                timeout = setTimeout(() => finish(new Error('The live model has not finished this turn. Refresh the conversation before sending again.')), 12 * 60_000)
            }
            let timeout = setTimeout(() => finish(Object.assign(new Error('The live model connection is unavailable.'), { authRecovery: true })), 15000)
            signal.addEventListener('abort', abort, { once: true })
            if (signal.aborted) { abort(); return }
            socket.onopen = () => {
                if (guest) return
                clearTimeout(timeout)
                timeout = setTimeout(() => finish(Object.assign(new Error('AI authentication timed out.'), { authRecovery: true })), 7000)
                socket.send(JSON.stringify({ type: 'auth', id: sessionSettings.userId, token: sessionSettings.authToken, dpop: cold!.proof.proof }))
            }
            socket.onerror = () => finish(new Error('The live model connection failed.'))
            socket.onclose = () => finish(Object.assign(new Error('The live model connection closed before the answer finished.'), { authRecovery: !authenticated }))
            socket.onmessage = (event: MessageEvent) => {
                if (settled) return
                try {
                    const body = JSON.parse(String(event.data))
                    if (body.type === 'auth_error') { finish(Object.assign(new Error(String(body.error || 'Sign in to use Hanasand AI.')), { authRecovery: true })); return }
                    if (body.type === 'auth_ok') { authenticated = true; submitWhenReady(); return }
                    if (body.type === 'snapshot' && !sent) {
                        snapshotClients = Array.isArray(body.clients) ? body.clients : []
                        submitWhenReady()
                        return
                    }
                    const turnId = body.assistantMessageId ?? body.turnId
                    if (!sent || body.conversationId !== conversationId || (assistantMessageId && turnId && turnId !== assistantMessageId)) return
                    if (options?.received && turnId === assistantMessageId &&
                        ['prompt_received','prompt_already_received','prompt_complete'].includes(body.type)) {
                        options.received()
                        if (body.type === 'prompt_already_received') {
                            finish(Object.assign(new Error('Message already received. Refreshing the conversation.'), { duplicate:true }))
                            return
                        }
                    }
                    if ((!assistantMessageId || turnId === assistantMessageId) && (body.type === 'prompt_tool' || (body.type === 'prompt_delta' && body.delta))) {
                        refreshIdleTimeout()
                    }
                    if (body.type === 'prompt_tool') {
                        const id = String(body.toolId || `tool-${toolUses.length}`)
                        const index = toolUses.findIndex(tool => tool.id === id)
                        const state = body.toolState === 'completed' || body.toolState === 'error' ? body.toolState : 'running'
                        const tool = {
                            id,
                            reply: typeof body.agentReply === 'string' ? body.agentReply : undefined,
                            name: typeof body.toolProgressLabel === 'string' && body.toolProgressLabel.trim()
                                ? body.toolProgressLabel.trim().slice(0, 100)
                                : index >= 0 ? toolUses[index].name : 'Working on your request',
                            ...(Array.isArray(body.toolTargets) ? { targets: body.toolTargets.filter((target: unknown) => {
                                if (!target || typeof target !== 'object') return false
                                const value = target as Record<string, unknown>
                                return typeof value.id === 'string' && typeof value.name === 'string' && (value.type === 'vm' || value.type === 'host')
                            }).map((target: Record<string, unknown>) => ({
                                id: String(target.id), name: String(target.name), type: target.type as 'vm' | 'host',
                                ...(typeof target.state === 'string' ? { state: target.state } : {}),
                                ...(typeof target.canManage === 'boolean' ? { canManage: target.canManage } : {}),
                            })) } : {}),
                            state,
                        } as const
                        if (index >= 0) toolUses[index] = tool
                        else toolUses.push(tool)
                        onToolUpdate?.([...toolUses])
                    }
                    if (body.type === 'prompt_delta') { content += String(body.delta || ''); onDelta(visibleAiResponse(content)) }
                    if (body.type === 'prompt_complete') {
                        artifacts = sanitizeAiArtifacts(body.artifacts)
                        finish(undefined, String(body.content ?? content))
                    }
                    if (body.type === 'prompt_error') finish(new Error(String(body.error || 'The model failed to answer.')))
                } catch { finish(new Error('The live model returned an invalid response.')) }
            }
            if (warm) submitWhenReady()
        })
    }
    let message: string
    let refreshed = false
    let delay = 1000
    for (;;) {
        try {
            message = await connectAndRun(activeSettings)
            break
        } catch (error) {
            const failure = error as { submitted?: boolean; authRecovery?: boolean; restarting?: boolean }
            if (signal.aborted || failure.submitted) throw error
            if (failure.authRecovery && !refreshed && refreshSession) {
                activeSettings = await refreshSession()
                refreshed = true
                continue
            }
            if (!options?.onRestart || !(failure.restarting || (failure.submitted === false && error instanceof Error &&
                /connection (failed|closed|is unavailable)/i.test(error.message)))) throw error
            options.onRestart(true)
            await waitForReadRetry(signal, delay)
            delay = Math.min(10000, delay * 2)
        }
    }
    if (!message.trim() && !artifacts.length && !toolUses.some(tool => tool.targets?.length)) throw Object.assign(new Error('No final answer was received.'), { submitted: true, interrupted: true })
    return { message, ...(toolUses.length ? { toolUses } : {}), ...(artifacts.length ? { artifacts } : {}) }
}

// Voice buffers stay transient. Only the accepted transcript enters the workspace.
export function transcribeCall(settings: AppSettings, pcm: string, signal: AbortSignal) {
    return request<{ text?: string; language?: string; repeat?: boolean }>(settings, workspaceUrl(settings, 'voice/transcribe'),
        { method: 'POST', body: JSON.stringify({ pcm }), signal }, 9000)
}

export function synthesizeCall(settings: AppSettings, text: string, language: string, signal: AbortSignal) {
    return request<{ pcm: string }>(settings, workspaceUrl(settings, 'voice/synthesize'),
        { method: 'POST', body: JSON.stringify({ text, language: language === 'nb' ? 'no' : language }), signal }, 4000)
}

export function draftRequest(settings:AppSettings,chat:string,suffix:string,body?:unknown) {
    return request<{revision:string;data:string}>(settings,workspaceUrl(settings,'conversations/'+encodeURIComponent(chat)+'/draft'+suffix),
        body ? {method:'PUT',body:JSON.stringify(body)} : {method:'GET'})
}
