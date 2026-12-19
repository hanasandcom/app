import { expect, test } from 'bun:test'
import { ConversationUpdates } from './conversation-updates'
import type { AiConversation } from './ai-workspace'

const initial: AiConversation = { id: 'a', title: 'Old', updatedAt: '2026-12-18T10:00:00Z', messages: [],
    workspaceMeta: { repositoryId: 'repo' } }
const event = { type: 'conversation_updated', conversationId: 'b', title: 'New', pinned: true, archived: false,
    sidebarPinnedAt: '2026-12-18T10:01:00Z', archivedAt: null, updatedAt: '2026-12-18T10:02:00Z' }

test('updates nonselected rows without replacing messages, metadata or unaffected conversations', () => {
    const updates = new ConversationUpdates()
    const chats = [initial, { ...initial, id: 'b' }]
    const next = updates.receive(chats, event)
    expect(next[0]).toBe(chats[0])
    expect(next[1].messages).toBe(chats[1].messages)
    expect(next[1].title).toBe('New')
    expect(next[1].workspaceMeta).toEqual({ repositoryId: 'repo', sidebarPinnedAt: event.sidebarPinnedAt })
    expect(updates.receive(next, event)).toBe(next)
    const archived = updates.receive(next, { ...event, pinned: false, archived: true, updatedAt: '2026-12-18T11:00:00Z' })
    expect(archived[1].archivedAt).toBe('2026-12-18T11:00:00Z')
    expect(archived[1].workspaceMeta?.sidebarPinnedAt).toBeNull()
    expect(updates.receive(archived, event)).toBe(archived)
})

test('events arriving during a fetch survive stale snapshots and stay scoped to the signed-in workspace', () => {
    const updates = new ConversationUpdates()
    const chat = { ...initial, id: 'b' }
    expect(updates.receive([], event)).toEqual([])
    expect(updates.reconcile(chat).title).toBe('New')
    expect(new ConversationUpdates().reconcile(chat).title).toBe('Old')
    const newer = { ...chat, updatedAt: '2026-12-18T11:01:00Z', title: 'Latest' }
    expect(updates.reconcile(newer)).toBe(newer)
    expect(updates.receive([newer], event)[0]).toBe(newer)
    expect(updates.receive([newer], { ...event, updatedAt: 'bad' })[0]).toBe(newer)
})
