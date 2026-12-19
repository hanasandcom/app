import type { AiConversation } from './ai-workspace'

type Header = Pick<AiConversation, 'title' | 'updatedAt' | 'archivedAt'> & { sidebarPinnedAt: string | null }

function timestamp(value: unknown): value is string {
    return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function apply(chat: AiConversation, header: Header) {
    if (chat.title === header.title && (chat.archivedAt ?? null) === header.archivedAt
        && (chat.workspaceMeta?.sidebarPinnedAt ?? null) === header.sidebarPinnedAt && chat.updatedAt === header.updatedAt) return chat
    return {
        ...chat, title: header.title, updatedAt: header.updatedAt, archivedAt: header.archivedAt,
        workspaceMeta: { ...chat.workspaceMeta, sidebarPinnedAt: header.sidebarPinnedAt },
    }
}

// Only compare server timestamps. Local message edits can put chat.updatedAt ahead of the server.
export class ConversationUpdates {
    private headers = new Map<string, Header>()

    receive(chats: AiConversation[], event: Record<string, unknown>) {
        const { conversationId, title, updatedAt, pinned, archived, sidebarPinnedAt, archivedAt } = event
        if (event.type !== 'conversation_updated' || typeof conversationId !== 'string' || !conversationId
            || typeof title !== 'string' || !title.trim() || !timestamp(updatedAt)
            || typeof pinned !== 'boolean' || typeof archived !== 'boolean') return chats
        const previous = this.headers.get(conversationId)
        if (previous && Date.parse(previous.updatedAt) > Date.parse(updatedAt)) return chats
        const header = {
            title, updatedAt,
            sidebarPinnedAt: pinned ? timestamp(sidebarPinnedAt) ? sidebarPinnedAt : updatedAt : null,
            archivedAt: archived ? timestamp(archivedAt) ? archivedAt : updatedAt : null,
        }
        this.headers.set(conversationId, header)
        if (this.headers.size > 2048) this.headers.delete(this.headers.keys().next().value!)
        const index = chats.findIndex(chat => chat.id === conversationId)
        if (index < 0) return chats
        const next = apply(chats[index], header)
        if (next === chats[index]) return chats
        const result = chats.slice()
        result[index] = next
        return result
    }

    // An event can arrive while the initial history or a reconnect snapshot is in flight.
    reconcile(chat: AiConversation) {
        const previous = this.headers.get(chat.id)
        if (previous && Date.parse(previous.updatedAt) >= Date.parse(chat.updatedAt)) return apply(chat, previous)
        if (timestamp(chat.updatedAt)) {
            const pin = chat.workspaceMeta?.sidebarPinnedAt
            this.headers.set(chat.id, { title: chat.title, updatedAt: chat.updatedAt, archivedAt: chat.archivedAt ?? null, sidebarPinnedAt: timestamp(pin) ? pin : null })
        }
        return chat
    }
}
