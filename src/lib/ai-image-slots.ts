import type { WorkspaceMessage } from './ai-workspace'

type FileRef = { id: string; name: string; type: string }
export type ImageNotice = { conversationId: string; messageId: string } & (
    { type: 'image_slots'; count: number } | { type: 'image_preview'; index: number; preview: string } | { type: 'image_ready'; index: number; file: FileRef }
)
export type ImageBatch = {
    conversationId: string
    messageId: string
    createdAt: number
    files: Array<FileRef | null>
    previews?: string[]
}

// Pending previews must never become model context or durable chat messages.
export function updateImageBatches(batches: ImageBatch[], event: ImageNotice, now = Date.now()) {
    const { conversationId, messageId } = event
    if (!conversationId || !messageId) return batches
    const existing = batches.find(batch => batch.conversationId === conversationId && batch.messageId === messageId)
    if (event.type === 'image_slots') {
        if (event.count === 0) return existing ? batches.filter(batch => batch !== existing) : batches
        if (existing || !Number.isInteger(event.count) || event.count < 1 || event.count > 25) return batches
        return [...batches.slice(-49), { conversationId, messageId, createdAt: now, files: Array(event.count).fill(null) }]
    }
    if (event.type === 'image_preview') {
        const { index, preview } = event
        if (!existing || !Number.isInteger(index) || index < 0 || index >= existing.files.length || existing.files[index]
            || existing.previews?.[index] || typeof preview !== 'string' || preview.length > 12288
            || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(preview)) return batches
        const previews = existing.previews?.slice() || []
        previews[index] = preview
        return batches.map(batch => batch === existing ? { ...batch, previews } : batch)
    }
    const { index, file } = event
    if (!existing || !Number.isInteger(index) || index < 0 || index >= existing.files.length || existing.files[index]
        || typeof file?.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(file.id)
        || typeof file.name !== 'string' || !/^image\//i.test(file.type)) return batches
    const files = existing.files.slice()
    files[index] = { id: file.id, name: file.name, type: file.type }
    return batches.map(batch => batch === existing ? { ...batch, files } : batch)
}

export function previewRows(batches: ImageBatch[], conversationId: string, messages: WorkspaceMessage[]): WorkspaceMessage[] {
    return batches.filter(batch => batch.conversationId === conversationId && !messages.some(message => message.id === batch.messageId))
        .map(batch => ({ id: batch.messageId, role: 'user', content: '', createdAt: batch.createdAt, previewSlots: batch.files, previewImages: batch.previews }))
}

export async function uploadInOrder<T, R>(images: T[], upload: (image: T, index: number) => Promise<R>, ready: (file: R, index: number) => void) {
    const files = new Array<R>(images.length)
    let next = 0
    let failed = false
    async function worker() {
        while (!failed && next < images.length) {
            const index = next++
            try {
                files[index] = await upload(images[index], index)
                if (!failed) ready(files[index], index)
            } catch (error) {
                failed = true
                throw error
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(4, images.length) }, worker))
    return files
}
