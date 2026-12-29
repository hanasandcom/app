import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test'
const calls: Array<{ url: string; init: RequestInit }> = []
let payload: unknown = { conversations: [] }
let status = 200
let networkFailures = 0
let transientHttpResponses = 0
let completionArtifacts: unknown
mock.module('./api', () => ({ apiFetch: async (_settings: unknown, url: string, init: RequestInit) => { calls.push({ url, init }); if (networkFailures > 0) { networkFailures--; throw new TypeError('Network request failed') } if (transientHttpResponses > 0) { transientHttpResponses--; return new Response(JSON.stringify(payload), { status: 503 }) } return new Response(JSON.stringify(payload), { status }) } }))
mock.module('expo-crypto', () => ({ randomUUID: () => '11111111-1111-4111-8111-111111111111' }))
mock.module('./device-proof', () => ({ createDeviceProof: async () => ({ proof: 'proof', url: 'https://api.example.test/api/client/ws/gpt' }), getDevicePublicJwk: async () => ({}) }))
const api = await import('./ai-workspace')
const settings = { siteBaseUrl: 'https://example.test', apiBaseUrl: 'https://api.example.test/api', codexApiPath: '/tools/ai', authToken: 'token', userId: 'user' } as Parameters<typeof api.fetchAiWorkspace>[0]
const item = (id: string, createdAt: string, state: 'queued' | 'running' | 'done' | 'error' = 'queued', conversationId = 'conversation-1') => ({ id, createdAt, status: state, conversationId, threadId: `chatgpt-${conversationId}`, prompt: `Prompt ${id}`, priority: 'next' as const, result: state === 'done' ? `Result ${id}` : undefined })
let socketMode = 'complete'
class FakeSocket {
    static OPEN = 1
    readyState = 1
    onopen: (() => void) | null = null
    onclose: (() => void) | null = null
    onerror: (() => void) | null = null
    onmessage: ((event: { data: string }) => void) | null = null
    static sent: object[] = []
    static closed = 0
    static url = ''
    static authCount = 0
    constructor(url: string) {
        FakeSocket.url = url
        queueMicrotask(() => {
            if (socketMode === 'hold') return
            if (socketMode === 'unavailable') this.onerror?.()
            else {
                this.onopen?.()
                this.onmessage?.({ data: JSON.stringify({ type: 'snapshot', clients: [{ name: 'Model' }] }) })
            }
        })
    }
    send(raw: string) {
        const request = JSON.parse(raw)
        if (request.type === 'auth') {
            FakeSocket.authCount++
            queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ type: 'auth_ok' }) }))
            return
        }
        FakeSocket.sent.push(request)
        queueMicrotask(() => {
            if (socketMode === 'heartbeats') {
                const tool = { type: 'prompt_tool', conversationId: request.conversationId, toolId: 'task', toolState: 'running', toolProgressLabel: 'Working' }
                for (const assistantMessageId of ['other', request.assistantMessageId, request.assistantMessageId]) {
                    this.onmessage?.({ data: JSON.stringify({ ...tool, assistantMessageId }) })
                }
            }
            if (socketMode === 'broker-error') {
                this.onmessage?.({ data: JSON.stringify({ type: 'prompt_error', conversationId: request.conversationId, error: 'Broker busy' }) })
                return
            }
            if (socketMode === 'after-submit-error') { this.onclose?.(); return }
            this.onmessage?.({ data: JSON.stringify({ type: 'prompt_delta', conversationId: 'another-thread', delta: 'Wrong response' }) })
            this.onmessage?.({ data: JSON.stringify({ type: 'prompt_delta', conversationId: request.conversationId, delta: 'Hello' }) })
            this.onmessage?.({ data: JSON.stringify({ type: 'prompt_complete', conversationId: request.conversationId, assistantMessageId: request.assistantMessageId, content: 'Hello world', ...(completionArtifacts ? { artifacts: completionArtifacts } : {}) }) })
        })
    }
    close() { FakeSocket.closed++ }
}
const originalSocket = globalThis.WebSocket
beforeEach(() => {
    calls.length = 0; status = 200; payload = { conversations: [] }; networkFailures = 0; transientHttpResponses = 0; completionArtifacts = undefined; socketMode = 'complete'; FakeSocket.sent = []; FakeSocket.closed = 0
    globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket
})
afterEach(() => { globalThis.WebSocket = originalSocket })
describe('shared mobile AI workspace', () => {
    it('loads the workspace directly from the AI API and hydrates ISO dates', async () => {
        payload = { conversations: [{ id: 'thread', title: 'Existing chat', messages: [{ id: 'message', role: 'user', content: 'Hi', createdAt: '2026-10-22T12:00:00Z' }] }] }
        const values = await api.fetchAiWorkspace(settings)
        expect(calls[0].url).toBe('https://api.example.test/api/ai/workspace')
        expect(values[0].messages[0].createdAt).toBe(Date.parse('2026-10-22T12:00:00Z'))
    })
    it('retries one transient workspace network error and does not retry authorization failures', async () => {
        networkFailures = 1
        expect(await api.fetchAiWorkspaceWithRetry(settings, undefined, 0)).toEqual([])
        expect(calls).toHaveLength(2)
        calls.length = 0
        status = 401; payload = { error: 'Unauthorized.' }
        await expect(api.fetchAiWorkspaceWithRetry(settings, undefined, 0)).rejects.toThrow('Unauthorized.')
        expect(calls).toHaveLength(1)
    })
    it('retries transient ChatGPT history server errors but preserves the original error', async () => {
        payload = { items: [] }; transientHttpResponses = 1
        expect(await api.fetchChatGptActivityWithRetry(settings, 'conversation-1', undefined, 0)).toEqual([])
        expect(calls).toHaveLength(2)
        expect(calls[0].url).toBe('https://api.example.test/api/prompt?conversationId=conversation-1&threadId=chatgpt-conversation-1')
        status = 401; payload = { error: 'Unauthorized.' }; calls.length = 0
        await expect(api.fetchChatGptActivityWithRetry(settings, 'conversation-1', undefined, 0)).rejects.toThrow('Unauthorized.')
        expect(calls).toHaveLength(1)
    })
    it('persists a new turn strictly after prior history even when the wall clock moves backward', async () => {
        const future = Date.parse('2026-10-22T12:00:01Z')
        const user = { id: 'z-user', role: 'user' as const, content: 'Question', createdAt: api.nextAiMessageTimestamp([{ createdAt: future }], future - 1000) }
        const assistant = { id: 'a-assistant', role: 'assistant' as const, content: 'OK', createdAt: user.createdAt + 1 }
        expect(user.createdAt).toBe(future + 1)
        expect(assistant.createdAt).toBeGreaterThan(user.createdAt)
        expect(api.nextAiMessageTimestamp([assistant], future - 1000)).toBe(assistant.createdAt + 1)
        payload = {}
        await api.persistAiMessage(settings, 'thread', user)
        await api.persistAiMessage(settings, 'thread', assistant)
        const canonical = calls.map(call => JSON.parse(String(call.init.body)))
            .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt) || left.id.localeCompare(right.id))
        expect(canonical.map(message => message.id)).toEqual(['z-user', 'a-assistant'])
        payload = { conversations: [{ id: 'thread', title: 'Chat', messages: canonical }] }
        expect((await api.fetchAiWorkspace(settings))[0].messages.map(message => message.id)).toEqual(['z-user', 'a-assistant'])
    })
    it('repairs an equal-timestamp legacy single turn after canonical UUID ordering', async () => {
        const createdAt = '2026-10-22T12:00:00Z'
        payload = { conversations: [{ id: 'thread', messages: [
            { id: 'a-assistant', role: 'assistant', content: 'OK', createdAt },
            { id: 'z-user', role: 'user', content: 'Question', createdAt },
        ] }] }
        const conversation = (await api.fetchAiWorkspace(settings))[0]
        expect(conversation.messages.map(message => message.id)).toEqual(['z-user', 'a-assistant'])
        expect(conversation.messages.every(message => message.createdAt === Date.parse(createdAt))).toBe(true)
    })
    it('preserves the five weekly orders sections through completion, save and replay', async () => {
        const items = ['Mon', 'Tue', 'Wed'].map((label, i) => ({ label, value: [12, 18, 15][i] }))
        const sections = ['metrics', 'bars', 'line', 'steps', 'table'].map(type => ({
            type, items: type === 'metrics' ? [{ label: 'Total', value: 45 }] : items,
        }))
        const chart = { kind: 'visualization', title: 'Weekly orders', data: { version: 1, sections } }
        completionArtifacts = [{ ...chart, action: 'ignored' }]
        const result = await api.runHanasandPrompt(settings, 'orders', 'Visualize synthetic weekly orders Mon 12 Tue 18 Wed 15 as a metric total, bar chart, trend line, processing steps and table in one card.', [], () => {}, new AbortController().signal)
        const message = { id: 'answer', role: 'assistant' as const, content: '', createdAt: Date.now(), artifacts: result.artifacts }
        await api.persistAiMessage(settings, 'orders', message)
        const metadata = JSON.parse(String(calls[0].init.body)).metadata
        expect(metadata.artifacts).toEqual([chart])
        payload = { conversations: [{ id: 'orders', messages: [{ ...message, artifacts: undefined, metadata, content: JSON.stringify(chart) }] }] }
        const rows = api.workspaceMessages((await api.fetchAiWorkspace(settings))[0].messages, [])
        expect(rows[0].artifacts).toEqual(result.artifacts)
        expect(rows[0].content).toBe('')
        expect(rows[0].interrupted).toBeFalsy()
        for (const invalid of [[], Array(7).fill(sections[0]), Array(3).fill({ type: 'table', items: Array(22).fill(items[0]) }),
            [{ type: 'bars', items: [{ label: 'Bad', value: Infinity }] }], [{ type: 'line', items: [{ label: 'Missing' }] }],
            [{ type: 'steps', items: [{ label: '<script>' }] }]]) {
            expect(api.sanitizeAiArtifacts([{ ...chart, data: { version: 1, sections: invalid } }])).toEqual([])
        }
    })
    it('keeps only safe, replayable mail artifact fields and hydrates them from message metadata', async () => {
        const sanitized = api.sanitizeAiArtifacts([{ type: 'mail_search_results', data: { query: 'photoshoot', accessToken: 'secret', results: [{ messageId: 'message-1', mailboxUser: 'mail@example.test', mailboxId: 'inbox', subject: 'Photoshoot', from: [{ name: 'Alex', email: 'alex@example.test', token: 'secret' }], receivedAt: '2026-12-19T10:00:00Z', preview: 'Photos are ready', hasAttachment: true, url: 'https://private.example.test' }] } }, { type: 'mail_message', data: { messageId: 'message-1', mailboxUser: 'mail@example.test', subject: 'Photoshoot', from: [], to: [], text: 'Here are the photos', attachments: [{ blobId: 'blob-1', name: 'IMG.png', type: 'image/png', size: 42, url: 'https://private.example.test' }], rawMime: 'secret' } }])
        expect(sanitized).toEqual([
            { type: 'mail_search_results', data: { query: 'photoshoot', results: [{ messageId: 'message-1', mailboxUser: 'mail@example.test', mailboxId: 'inbox', subject: 'Photoshoot', from: [{ name: 'Alex', email: 'alex@example.test' }], receivedAt: '2026-12-19T10:00:00Z', preview: 'Photos are ready', hasAttachment: true }] } },
            { type: 'mail_message', data: { messageId: 'message-1', mailboxUser: 'mail@example.test', subject: 'Photoshoot', from: [], to: [], text: 'Here are the photos', attachments: [{ blobId: 'blob-1', name: 'IMG.png', type: 'image/png', size: 42 }] } },
        ])
        payload = { conversations: [{ id: 'mail-chat', messages: [{ id: 'assistant', role: 'assistant', content: 'Found one email.', createdAt: '2026-12-19T10:01:00Z', metadata: { artifacts: sanitized } }] }] }
        expect((await api.fetchAiWorkspace(settings))[0].messages[0].artifacts).toEqual(sanitized)
        calls.length = 0
        payload = {}
        await api.persistAiMessage(settings, 'mail-chat', { id: 'assistant', role: 'assistant', content: 'Found one email.', createdAt: Date.now(), artifacts: sanitized })
        const stored = JSON.parse(String(calls[0].init.body)).metadata.artifacts
        expect(stored).toEqual(sanitized.map(({ type, data }) => ({ kind: type, data })))
        expect(api.sanitizeAiArtifacts(stored)).toEqual(sanitized)
    })
    it('preserves ambiguous equal-time tool and multi-turn histories', async () => {
        const createdAt = '2026-10-22T12:00:00Z'
        const toolHistory = [
            { id: 'call', role: 'assistant', content: 'Calling tool', createdAt },
            { id: 'tool', role: 'tool', content: 'Tool output', createdAt },
            { id: 'user', role: 'user', content: 'Question', createdAt },
        ]
        const multiTurn = [
            { id: 'answer-1', role: 'assistant', content: 'First answer', createdAt },
            { id: 'question-1', role: 'user', content: 'First question', createdAt },
            { id: 'answer-2', role: 'assistant', content: 'Second answer', createdAt },
            { id: 'question-2', role: 'user', content: 'Second question', createdAt },
        ]
        payload = { conversations: [{ id: 'tools', messages: toolHistory }, { id: 'multiple', messages: multiTurn }] }
        const conversations = await api.fetchAiWorkspace(settings)
        expect(conversations[0].messages.map(message => message.id)).toEqual(toolHistory.map(message => message.id))
        expect(conversations[1].messages.map(message => message.id)).toEqual(multiTurn.map(message => message.id))
    })
    it('preserves an assistant-first conversation when its timestamps differ', async () => {
        payload = { conversations: [{ id: 'thread', messages: [
            { id: 'welcome', role: 'assistant', content: 'Welcome', createdAt: 1 },
            { id: 'user', role: 'user', content: 'Question', createdAt: 2 },
        ] }] }
        expect((await api.fetchAiWorkspace(settings))[0].messages.map(message => message.id)).toEqual(['welcome', 'user'])
    })
    it('preserves existing conversation identity and scopes chronological portal history', async () => {
        payload = { items: [item('new', '2026-10-22T12:00:00Z', 'running'), item('foreign', '2026-10-22T13:00:00Z', 'done', 'other'), item('old', '2026-10-22T11:00:00Z', 'done')] }
        const values = await api.fetchChatGptActivity(settings, 'conversation-1')
        expect(values.map(value => value.id)).toEqual(['old', 'new'])
        expect(calls[0].url).toContain('threadId=chatgpt-conversation-1')
        expect(api.portalMessages(values).at(-1)?.pending).toBe(true)
        expect(api.portalMessages(values).at(-1)?.content).toContain('working')
    })
    it('keeps both agents in the visible conversation after reopening or switching agents', () => {
        const native = [{ id: 'native-user', role: 'user' as const, content: 'Hanasand question', createdAt: Date.parse('2026-10-22T10:00:00Z') }, { id: 'native-answer', role: 'assistant' as const, content: 'Hanasand answer', createdAt: Date.parse('2026-10-22T10:00:01Z'), modelName: 'Hanasand GPT' }]
        const portal = [item('done', '2026-10-22T11:00:00Z', 'done')]
        const visible = api.workspaceMessages(native, portal)
        expect(visible.map(row => row.id)).toEqual(['native-user', 'native-answer', 'done-request', 'done-response'])
        expect(visible.at(-1)?.content).toBe('Result done')
        expect(native).toHaveLength(2)
        expect(api.workspaceMessages([], portal)).toHaveLength(2)
        expect(api.conversationContext(native, portal).map(row => row.content)).toEqual(visible.map(row => row.content))
    })
    it('sends role-preserving prior context once and native multipart without a JSON content type', async () => {
        payload = { items: [] }
        const prior = api.conversationContext([{ id: 'u', role: 'user', content: 'Earlier', createdAt: 1 }, { id: 'a', role: 'assistant', content: 'Earlier answer', createdAt: 2 }, { id: 'p', role: 'assistant', content: 'In line', createdAt: 3, pending: true }], [])
        await api.submitChatGptPrompt(settings, 'conversation-1', 'New question', prior)
        expect(calls[0].url).toBe('https://api.example.test/api/prompt')
        const form = calls[0].init.body as FormData
        expect(JSON.parse(String(form.get('context')))).toEqual([{ role: 'user', content: 'Earlier' }, { role: 'assistant', content: 'Earlier answer' }])
        expect(form.get('prompt')).toBe('New question')
        expect(form.get('threadId')).toBe('chatgpt-conversation-1')
        expect(new Headers(calls[0].init.headers).has('content-type')).toBe(false)
    })
    it('shows queued, running and terminal states without treating progress as a completed response', () => {
        const messages = api.portalMessages([item('q', '2026-10-22T11:00:00Z'), item('r', '2026-10-22T12:00:00Z', 'running'), item('d', '2026-10-22T13:00:00Z', 'done')])
        expect(messages.filter(message => message.role === 'assistant').map(message => [message.pending, message.content])).toEqual([[true, 'In the queue…'], [true, 'ChatGPT is working…'], [false, 'Result d']])
    })
    it('retains stable live conversation ID and appends the new prompt only once', async () => {
        const updates: string[] = []
        completionArtifacts = [{ type: 'mail_search_results', data: { query: 'photoshoot', results: [{ messageId: 'mail-1', mailboxUser: 'mail@example.test', subject: 'Photoshoot', from: [{ email: 'sender@example.test' }], extra: 'discard' }] } }]
        const result = await api.runHanasandPrompt(settings, 'stable-conversation', 'New prompt', [{ role: 'assistant', content: 'Previous answer' }], text => updates.push(text), new AbortController().signal)
        expect(FakeSocket.sent).toEqual([{ type: 'prompt_request', conversationId: 'stable-conversation', clientName: 'Model', messages: [{ role: 'assistant', content: 'Previous answer' }, { role: 'user', content: 'New prompt' }], temperature: 0.35 }])
        expect(updates).toEqual(['Hello'])
        expect(result.message).toBe('Hello world')
        expect(result.artifacts).toEqual([{ type: 'mail_search_results', data: { query: 'photoshoot', results: [{ messageId: 'mail-1', mailboxUser: 'mail@example.test', subject: 'Photoshoot', from: [{ email: 'sender@example.test' }] }] } }])
        expect(calls).toHaveLength(0)
    })
    it('never submits a second model request after the live prompt was accepted', async () => {
        socketMode = 'after-submit-error'
        await expect(api.runHanasandPrompt(settings, 'thread', 'Prompt', [], () => {}, new AbortController().signal)).rejects.toThrow('closed')
        expect(FakeSocket.sent).toHaveLength(1)
        expect(calls).toHaveLength(0)
    })
    it('does not submit a prompt through another endpoint when the live socket is unavailable', async () => {
        socketMode = 'unavailable'
        await expect(api.runHanasandPrompt(settings, 'thread', 'Prompt', [], () => {}, new AbortController().signal)).rejects.toThrow('connection failed')
        expect(FakeSocket.sent).toHaveLength(0)
        expect(calls).toHaveLength(0)
    })
    it('cancels the live listener without submitting a fallback request', async () => {
        socketMode = 'hold'
        const controller = new AbortController()
        const pending = api.runHanasandPrompt(settings, 'thread', 'Prompt', [], () => {}, controller.signal)
        controller.abort()
        await expect(pending).rejects.toThrow('Stopped listening')
        expect(FakeSocket.closed).toBe(0)
        expect(calls).toHaveLength(0)
    })
})


describe('AI history readiness', () => {
    const account = api.aiAccountScope(settings)
    const member = { scope: account, status: 'member' as const }
    const ready = { scope: api.aiPortalHistoryScope(account, 'chat'), status: 'ready' as const }
    it('requires complete current portal history for both agents in a persisted eligible chat', () => {
        expect(api.aiConversationContextReady(account, 'chat', true, member, ready)).toBe(true)
        for (const state of ['loading', 'error'] as const) {
            expect(api.aiConversationContextReady(account, 'chat', true, member, { ...ready, status: state })).toBe(false)
            expect(api.aiConversationContextReady(account, 'chat', true, { scope: account, status: state }, ready)).toBe(false)
        }
        expect(api.aiConversationContextReady(account, 'other-chat', true, member, ready)).toBe(false)
    })
    it('old account/service/organization/impersonation readiness cannot unlock a new scope', () => {
        for (const changed of [{ authToken: 'new-token' }, { userId: 'other' }, { selectedOrganizationId: 'other-org' }, { siteBaseUrl: 'https://other.test' }, { apiBaseUrl: 'https://other.test/api' }, { impersonatingUserId: 'other' }, { impersonationToken: 'other-token' }]) {
            const next = api.aiAccountScope({ ...settings, ...changed })
            expect(next).not.toBe(account)
            expect(api.aiConversationContextReady(next, 'chat', true, member, ready)).toBe(false)
            expect(api.aiConversationContextReady(next, 'chat', true, { ...member, scope: next }, ready)).toBe(false)
        }
    })
    it('fresh Hanasand chats have no history dependency; verified nonmembers need no portal request', () => {
        for (const status of ['loading', 'error'] as const) expect(api.aiConversationContextReady(account, 'fresh', false, { scope: '', status }, { scope: '', status: 'loading' })).toBe(true)
        expect(api.aiConversationContextReady(account, 'chat', true, { scope: account, status: 'nonmember' }, { scope: '', status: 'loading' })).toBe(true)
        expect(api.aiConversationContextReady(account, 'chat', true, { scope: 'old', status: 'nonmember' }, ready)).toBe(false)
    })
    it('a successful scoped retry restores readiness without accepting old history', () => {
        const failed = { scope: ready.scope, status: 'error' as const }
        expect(api.aiConversationContextReady(account, 'chat', true, member, failed)).toBe(false)
        expect(api.aiConversationContextReady(account, 'chat', true, member, ready)).toBe(true)
    })
    it('requires verified membership for fresh ChatGPT while preserving fresh Hanasand and uncertain-submit guards', () => {
        for (const status of ['loading', 'error', 'nonmember'] as const) {
            const lookup = { scope: account, status }
            expect(api.aiAgentCanSubmit('hanasand', true, account, lookup, false)).toBe(true)
            expect(api.aiAgentCanSubmit('chatgpt', true, account, lookup, false)).toBe(false)
        }
        expect(api.aiAgentCanSubmit('chatgpt', true, account, member, false)).toBe(true)
        expect(api.aiAgentCanSubmit('chatgpt', true, account, member, true)).toBe(false)
        expect(api.aiAgentCanSubmit('chatgpt', true, 'other', member, false)).toBe(false)
        expect(api.aiAgentCanSubmit('hanasand', false, account, member, false)).toBe(false)
    })
    it('historical assistant labels use message provenance, never composer selection', () => {
        const assistant = { id: 'legacy', role: 'assistant' as const, content: 'Old answer', createdAt: 1 }
        expect(api.aiMessageLabel(assistant)).toBe('Assistant')
        expect(api.aiMessageLabel({ ...assistant, modelName: null })).toBe('Assistant')
        expect(api.aiMessageLabel({ ...assistant, modelName: 'Hanasand GPT' })).toBe('Hanasand GPT')
        expect(api.aiMessageLabel({ ...assistant, modelName: 'ChatGPT' })).toBe('ChatGPT')
        expect(api.aiMessageLabel({ ...assistant, role: 'user' })).toBe('You')
    })
})

describe('shared conversation observer', () => {
    it('queues a tiny image envelope until authentication then closes without submitting a prompt', async () => {
        const stream = api.observeAiWorkspace(settings, () => {})
        const notice = { type: 'image_slots' as const, count: 25, conversationId: 'chat', messageId: 'user' }
        stream.send(notice)
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(FakeSocket.sent).toEqual([notice])
        stream.close()
        expect(FakeSocket.closed).toBe(1)
    })

    it('merges a companion turn by ID, hides tool markup and keeps its ordered result without execution', async () => {
        const { mergeObserverTurn } = await import('./ai-observer')
        const buffers = new Map<string, string>()
        const base = { conversationId: 'chat', assistantMessageId: 'assistant' }
        const started = { ...base, type: 'prompt_started', userMessage: { id: 'user', content: 'Show my VMs', files: [{ id: 'photo' }] } }
        let messages = mergeObserverTurn([], started, buffers)
        messages = mergeObserverTurn(messages, started, buffers)
        expect(messages).toHaveLength(2)
        expect(messages[0].metadata?.files).toEqual([{ id: 'photo' }])
        messages = mergeObserverTurn(messages, { ...base, type: 'prompt_delta', delta: 'Hello <tool_call>foo' }, buffers)
        expect(messages[1].content).toBe('Hello ')
        messages = mergeObserverTurn(messages, { ...base, type: 'prompt_tool', toolId: 'one', toolProgressLabel: 'Checking VM access' }, buffers)
        expect(messages[1].toolProgressLabel).toBe('Checking VM access')
        messages = mergeObserverTurn(messages, { ...base, type: 'prompt_tool', toolId: 'one', toolState: 'completed' }, buffers)
        messages = mergeObserverTurn(messages, { ...base, type: 'prompt_complete', content: 'Done' }, buffers)
        expect(messages[1].toolActivities).toHaveLength(1)
        expect(messages[1].pending).toBeFalse()
        expect(messages[1].content).toBe('Done')
        expect(buffers.size).toBe(0)
        expect(mergeObserverTurn(messages, started, buffers)).toBe(messages)
    })
})

it('renames and unarchives without resetting repository, model, shares or pins', async () => {
    const chat = { ...api.newConversation(), workspaceMeta: { repositoryId: 'repo', sidebarPinnedAt: '2026-12-18T10:00:00Z' } }
    payload = { ...chat, title: 'Renamed' }
    await api.patchAiConversation(settings, chat, { title: 'Renamed' })
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ title: 'Renamed' })
    await api.patchAiConversation(settings, chat, { archivedAt: null })
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ archivedAt: null })
})

describe('public transcript', () => {
    const trace = ['Checking the project.', '', '**Tool Call: List Directory**', 'Status: Completed', '', '# Files in /workspace/quickstart', 'No files found.', '', '**Tool Call: Terminal**', 'Status: Completed', '', 'Terminal:', '```', 'root private output', '```'].join('\n')
    const row = { role: 'assistant' as const, id: 'a', createdAt: 1, content: trace }
    it('marks the saved directory and terminal turn as incomplete without sending it back to the model', () => {
        expect(api.workspaceMessages([row], [])[0]).toMatchObject({ content: '', interrupted: true })
        expect(api.conversationContext([row], [])).toEqual([])
        expect(row.content).toBe(trace)
    })
    it('keeps final prose and code and never leaks an unfinished terminal block', () => {
        const answer = 'Here is your answer.\n```js\nreturn 1\n```'
        expect(api.visibleAiResponse(trace + '\n\n' + answer)).toBe(answer)
        expect(api.visibleAiResponse(trace.slice(0, -5))).toBe('')
        expect(api.visibleAiResponse('Hello <tool_ca')).toBe('Hello ')
        expect(api.workspaceMessages([{ ...row, pending: true }], [], 2)[0].interrupted).toBeUndefined()
    })
    it('keeps user text and structured results, hides internal rows', () => {
        const messages = api.workspaceMessages([{ ...row, role: 'user' }, { ...row, role: 'tool' },
            { ...row, toolActivities: [{ id: '1', label: 'Checking VM access', state: 'completed', targets: [{ id: '1', name: 'VM', type: 'vm' }] }] }], [])
        expect(messages).toHaveLength(2)
        expect(messages[0].content).toBe(trace)
        expect(messages[1].interrupted).toBeUndefined()
        expect(messages[1].toolActivities?.[0].targets).toHaveLength(1)
    })
})

it('releases an orphaned placeholder after broker expiry but never expires queued portal work', () => {
    const row = { id: 'a', role: 'assistant' as const, content: 'checking', createdAt: 1, pending: true }
    expect(api.workspaceMessages([row], [], api.turnExpiryMs)[0].pending).toBeTrue()
    expect(api.workspaceMessages([row], [], api.turnExpiryMs + 1)[0]).toMatchObject({ pending: false, interrupted: true })
    expect(api.workspaceMessages([{ ...row, metadata: { promptPortalId: 'queued' } }], [], api.turnExpiryMs + 1)[0].pending).toBeTrue()
})

it('keeps the original follow-up in history and forwards the visible selection', async () => {
    await api.runHanasandPrompt(settings, 'stable-conversation', 'start den øverste', [],
        () => {}, new AbortController().signal, undefined, undefined, [], 'reply', 'question', [], { visibleVmIds: ['example'] })
    expect(FakeSocket.sent[0]).toMatchObject({ visibleVmIds: ['example'], messages: [{ role: 'user', content: 'start den øverste' }], userMessage: { content: 'start den øverste' } })
})

it('keeps the displayed order for mail follow-ups without sending bodies or snippets', () => {
    const results = ['sent', 'inbox'].map(mailboxId => ({ mailboxId, mailboxUser: 'owner', messageId: mailboxId + '-id', subject: 'Private subject', preview: 'Private snippet', from: [] }))
    const prior = api.conversationContext([{ role: 'assistant', id: 'a', createdAt: 1, content: 'Choose one', artifacts: [{ type: 'mail_search_results', data: { query: 'x', results } }] }], [])
    expect(prior[0].content).toBe('Choose one\nMail result IDs in display order: ' + JSON.stringify(results.map(({ messageId, mailboxId, mailboxUser }) => ({ messageId, mailboxId, mailboxUser }))))
    const card = { role: 'assistant' as const, id: 'b', createdAt: 2, content: '', artifacts: [{ type: 'mail_message' as const, data: { ...results[0], to: [], text: 'Private body', attachments: [] } }] }
    expect(api.workspaceMessages([card], [])[0].interrupted).toBeUndefined()
    expect(api.conversationContext([card], [])[0].content).not.toContain('Private body')
})

it('keeps call instructions out of the synced transcript and preserves tool selection', async () => {
    await api.runHanasandPrompt(settings, 'voice-chat', 'start den øverste', [],
        () => {}, new AbortController().signal, undefined, undefined, [], 'reply', 'spoken', [], { voiceLanguage: 'nb', visibleVmIds: ['example'] })
    expect(FakeSocket.sent[0]).toMatchObject({
        userMessage: { id: 'spoken', content: 'start den øverste' },
        visibleVmIds: ['example'],
        priority: 'instant',
        messages: [{ role: 'system', content: expect.stringContaining('Live voice call') }, { role: 'user', content: 'start den øverste' }],
    })
})

it('sends layout generation without executing power commands or replacing the user turn', async () => {
    await api.runHanasandPrompt(settings, 'widgets', 'Make a widget to stop alpha', [],
        () => {}, new AbortController().signal, undefined, undefined, [], 'reply', 'question', [], { layoutPrompt: 'Design only' })
    expect(FakeSocket.sent[0]).toMatchObject({
        recoverResponse: true, userMessage: { content: 'Make a widget to stop alpha' },
        messages: [{ role: 'user', content: 'Design only' }],
    })
})

it('shares a signed-in socket for voice, isolates sessions and leaves the observer open', async () => {
    const stream = api.observeAiWorkspace(settings, () => {})
    await new Promise(resolve => setTimeout(resolve, 5))
    expect(stream.voice({ ...settings, authToken: 'other' }, 'wrong')).toBeUndefined()
    const result = await api.runHanasandPrompt(settings, 'call', 'check the VM', [], () => {}, new AbortController().signal,
        undefined, undefined, [], 'answer', 'question', [], { voiceLanguage: 'en', stream })
    expect(result.message).toBe('Hello world')
    expect(FakeSocket.sent).toHaveLength(1)
    expect(FakeSocket.closed).toBe(0)
    stream.close()
    expect(FakeSocket.closed).toBe(1)
})

it('ends a warm voice turn on conversation-scoped broker errors without resending', async () => {
    socketMode = 'broker-error'
    const stream = api.observeAiWorkspace(settings, () => {})
    await new Promise(resolve => setTimeout(resolve, 5))
    await expect(api.runHanasandPrompt(settings, 'call', 'start VM alpha', [], () => {}, new AbortController().signal,
        undefined, undefined, [], 'answer', 'question', [], { voiceLanguage: 'en', voiceVmName: 'alpha', stream })).rejects.toThrow('Broker busy')
    expect(FakeSocket.sent).toHaveLength(1)
    expect(FakeSocket.sent[0]).toMatchObject({ voiceVmName: 'alpha' })
    stream.close()
})

it('keeps speech out of chat writes and uses the voice endpoints only', async () => {
    calls.length = 0
    status = 200
    const { signal } = new AbortController()
    payload = { repeat: true }
    expect(await api.transcribeCall(settings, 'AA==', signal)).toEqual({ repeat: true })
    payload = { pcm: 'AA==' }
    expect(await api.synthesizeCall(settings, 'Hei', 'nb', signal)).toEqual({ pcm: 'AA==' })
    expect(calls.map(({ url, init }) => [url, JSON.parse(String(init.body))])).toEqual([
        ['https://api.example.test/api/ai/voice/transcribe', { pcm: 'AA==' }],
        ['https://api.example.test/api/ai/voice/synthesize', { text: 'Hei', language: 'no' }],
    ])
})

it('allows a guest chat without a token, proof or workspace writes', async () => {
    FakeSocket.authCount = 0
    const guest = { ...settings, userId: '', authToken: '' }
    const answer = await api.runHanasandPrompt(guest, 'guest-conversation', 'Hi', [], () => {}, new AbortController().signal,
        undefined, undefined, [], undefined, undefined, [], { guest: true })
    expect(answer.message).toBe('Hello world')
    expect(FakeSocket.url).toBe('wss://api.example.test/api/client/ws/gpt?guest=1')
    expect(FakeSocket.authCount).toBe(0)
    expect(FakeSocket.sent).toHaveLength(1)
    expect(calls).toHaveLength(0)
})

it('keeps guest prompts isolated and enforces the ten-image limit', async () => {
    const run = (session: typeof settings, count: number) => api.runHanasandPrompt(session, 'guest', 'Hi', [], () => {}, new AbortController().signal,
        undefined, undefined, Array(count).fill({ name: 'test', mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AA==' }), undefined, undefined, [], { guest: true })
    await expect(run(settings, 0)).rejects.toThrow('signed-out')
    const guest = { ...settings, userId: '', authToken: '' }
    await expect(run(guest, 11)).rejects.toThrow('10 images')
    expect(FakeSocket.sent).toHaveLength(0)
    await run(guest, 10)
    expect(FakeSocket.sent).toHaveLength(1)
})

it('writes directly to the API when the website is unavailable', async () => {
    const offline = { ...settings, siteBaseUrl: 'https://unreachable.invalid' }
    const chat = api.newConversation()
    payload = chat
    await api.createAiConversation(offline, chat)
    await api.patchAiConversation(offline, chat, { title: 'Updated' })
    await api.persistAiMessage(offline, chat.id, { id: 'm', role: 'user', content: 'Hi', createdAt: 1 })
    await api.deleteAiConversation(offline, chat.id)
    const base = 'https://api.example.test/api/ai/conversations'
    expect(calls.map(({ url, init }) => [init.method, url])).toEqual([
        ['POST', base], ['PUT', base + '/' + chat.id],
        ['PUT', base + '/' + chat.id + '/messages'], ['DELETE', base + '/' + chat.id],
    ])
    expect(calls[3].init.body).toBe('{}')
})

it('rearms the idle timeout on repeated matching tool activity only', async () => {
    socketMode = 'heartbeats'
    const timers = spyOn(globalThis, 'setTimeout')
    try {
        const reply = await api.runHanasandPrompt(settings, 'chat', 'test', [], () => {}, new AbortController().signal, undefined, undefined, [], 'answer')
        expect(timers.mock.calls.filter(call => call[1] === 12 * 60_000)).toHaveLength(3)
        expect(reply.toolUses).toHaveLength(1)
    } finally { timers.mockRestore() }
})

it('expires recovered turns from the most recent progress or retry', () => {
    const row = { id: 'a', role: 'assistant' as const, content: '', createdAt: 1, pending: true }
    const now = api.turnExpiryMs * 2
    const active = { ...row, metadata: { lastProgressAt: now, retryStartedAt: 2 } }
    expect(api.expiredTurn(active, now)).toBeFalse()
    expect(api.expiredTurn(active, now + api.turnExpiryMs)).toBeTrue()
    expect(api.expiredTurn({ ...row, metadata: { lastProgressAt: now + 1 } }, now)).toBeTrue()
})

describe('automatic interrupted reply recovery', () => {
    it('recovers the same assistant turn without replaying the original action', async () => {
        const signal = new AbortController().signal
        socketMode = 'after-submit-error'
        const result = await api.recoverReply(signal, async () => {
            if (FakeSocket.sent.length) socketMode = 'complete'
            return api.runHanasandPrompt(settings, 'thread', 'Start it', [], () => {}, signal,
                undefined, undefined, [], 'answer', undefined, [], { recoverResponse: true })
        }, [0])
        expect(result.message).toBe('Hello world')
        expect(FakeSocket.sent).toHaveLength(2)
        for (const request of FakeSocket.sent) {
            expect(request).toMatchObject({ assistantMessageId: 'answer', recoverResponse: true })
            expect(request).not.toHaveProperty('userMessage')
        }
    })
    it('bounds transient failures and stops on cancellation or permanent errors', async () => {
        const controller = new AbortController()
        const fail = mock(async () => { throw new Error('No final answer was received.') })
        await expect(api.recoverReply(controller.signal, fail, [0, 0])).rejects.toThrow()
        expect(fail).toHaveBeenCalledTimes(3)
        const denied = mock(async () => { throw new Error('Access denied') })
        await expect(api.recoverReply(controller.signal, denied)).rejects.toThrow('Access denied')
        expect(denied).toHaveBeenCalledTimes(1)
        controller.abort()
        await expect(api.recoverReply(controller.signal, fail)).rejects.toThrow()
        expect(fail).toHaveBeenCalledTimes(3)
    })
    it('accepts an already saved reply but rejects stale pending or interrupted rows', () => {
        const row = { role: 'assistant' as const, id: 'a', content: 'Done', createdAt: Date.now() }
        expect(api.completedReply([row], 'a')).toEqual(row)
        expect(api.completedReply([row], 'b')).toBeUndefined()
        expect(api.completedReply([{ ...row, pending: true }], 'a')).toBeUndefined()
        expect(api.completedReply([{ ...row, content: '' }], 'a')).toBeUndefined()
    })
})

it('accepts Studio and Projects navigation and redirects legacy Dashboard labels', () => {
    const links = ['projects', 'studio', 'dashboard'].map(destination => ({ type: 'app_navigation' as const, data: { destination, label: destination } }))
    expect(api.sanitizeAiArtifacts(links)).toEqual([links[0], links[1], { type: 'app_navigation', data: { destination: 'dashboard', label: 'Menu' } }])
})

it('holds an unsent message through restart and sends once on recovery', async () => {
    socketMode = 'unavailable'
    const states: boolean[] = []
    const result = await api.runHanasandPrompt(settings, 'thread', 'hello', [], () => {}, new AbortController().signal,
        undefined, undefined, [], 'answer', 'question', [], { onRestart: waiting => {
            states.push(waiting)
            socketMode = 'complete'
        } })
    expect(states).toEqual([true, false])
    expect(FakeSocket.sent).toHaveLength(1)
    expect(result.message).toBe('Hello world')
})

it('keeps live durable submissions tool-enabled and only marks actual recovery read-only',async()=>{
    let receipts=0
    for(const recoverResponse of [false,true]){
        await api.runHanasandPrompt(settings,'thread','read this',[],()=>{},new AbortController().signal,
            undefined,undefined,[],'answer','question',[],{received:()=>{receipts++},recoverResponse})
        const frame=FakeSocket.sent.at(-1) as {durableSend?:boolean;recoverResponse?:boolean}
        expect(frame.durableSend).toBe(true)
        expect(Boolean(frame.recoverResponse)).toBe(recoverResponse)
    }
    expect(receipts).toBe(2)
})
