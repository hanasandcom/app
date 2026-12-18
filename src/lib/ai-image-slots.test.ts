import { expect, test } from 'bun:test'
import { updateImageBatches, previewRows, type ImageNotice } from './ai-image-slots'

const ids = { conversationId: 'chat', messageId: 'one' }
const slots: ImageNotice = { ...ids, type: 'image_slots', count: 25 }
const file = { id: '12345678-abcd-1234-1234-123456789012', name: 'a.jpg', type: 'image/jpeg' }

test('previews reserve 25 positions immediately and fill by index, only within the originating chat', () => {
    const batches = updateImageBatches([], slots, 42)
    expect(previewRows(batches, 'other', [])).toHaveLength(0)
    const rows = previewRows(batches, 'chat', [])
    expect(rows[0].previewSlots).toEqual(Array(25).fill(null))
    const updated = updateImageBatches(batches, { ...ids, type: 'image_ready', index: 24, file })
    expect(updated[0].files[24]).toEqual(file)
    expect(updated[0].files[0]).toBeNull()
    expect(previewRows(updated, 'chat', [{ ...rows[0], content: 'persisted turn' }])).toHaveLength(0)
    expect(updateImageBatches(updated, { ...slots, count: 0 })).toHaveLength(0)
})

test('invalid, duplicated, and late notices never create additional previews', () => {
    expect(updateImageBatches([], { ...slots, count: 26 })).toHaveLength(0)
    const batches = updateImageBatches([], slots)
    expect(updateImageBatches(batches, slots)).toBe(batches)
    expect(updateImageBatches(batches, { ...ids, type: 'image_ready', index: 25, file })).toBe(batches)
    expect(updateImageBatches([], { ...ids, type: 'image_ready', index: 0, file })).toHaveLength(0)
})
