import { expect, test } from 'bun:test'
import { uploadInOrder, updateImageBatches, previewRows, type ImageNotice } from './ai-image-slots'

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

test('only ephemeral JPEGs survive until the durable photo arrives', () => {
    const preview = 'data:image/jpeg;base64,/9j/2Q=='
    const event = { ...ids, type: 'image_preview' as const, index: 1, preview }
    const pending = updateImageBatches([], slots)
    expect(updateImageBatches(pending, { ...event, preview: 'https://example.com' })).toBe(pending)
    const withPhoto = updateImageBatches(pending, event)
    expect(previewRows(withPhoto, 'chat', [])[0].previewImages?.[1]).toBe(preview)
    expect(updateImageBatches(withPhoto, event)).toBe(withPhoto)
    expect(updateImageBatches(withPhoto, { ...slots, count: 0 })).toHaveLength(0)
})

test('four transfers can progress together while the message keeps selection order', async () => {
    const photos = Array.from({ length: 25 }, (_, i) => i)
    let active = 0, peak = 0
    const order: number[] = []
    const result = await uploadInOrder(photos, async i => {
        peak = Math.max(peak, ++active)
        if (!i) await Bun.sleep(10)
        else await Promise.resolve()
        active--
        return i
    }, (_, i) => order.push(i))
    expect(peak).toBe(4)
    expect(order[0]).toBe(1)
    expect(result).toEqual(photos)
})
