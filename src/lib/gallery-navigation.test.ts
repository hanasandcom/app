import { expect, test } from 'bun:test'
import { galleryMedia, visibleSelection, galleryJumpButtons, galleryLinks, galleryVisibility, nextPreviewFile } from './gallery-navigation'

test('oldest jump stays hidden at the end even after a long scroll or bounce', () => {
    expect(galleryJumpButtons(3000, 800, 100, 0, true)).toEqual({ top: false, bottom: true })
    expect(galleryJumpButtons(3000, 800, 100, 0, false).top).toBe(true)
    expect(galleryJumpButtons(0, 800, 100, 60, true)).toEqual({ top: false, bottom: true })
})
test('a swipe toward newer photos takes the adjacent item across a page boundary', () => {
    const loaded = [{ id: '2' }, { id: '1' }]
    const newer = [{ id: '4' }, { id: '3' }]
    expect(nextPreviewFile(newer, loaded)?.id).toBe('3')
    expect(nextPreviewFile([...newer, loaded[0]], loaded)?.id).toBe('3')
    expect(nextPreviewFile(loaded, loaded)).toBeUndefined()
    expect(nextPreviewFile([], loaded)).toBeUndefined()
})

test('selected links contain one encoded URL per line and no unselected IDs', () => {
    const files = [{ id: 'a/b' }, { id: 'skip' }, { id: 'c d' }]
    expect(galleryLinks('https://cdn.test/api/', files, new Set(['a/b', 'c d'])))
        .toBe('https://cdn.test/api/files/a%2Fb\nhttps://cdn.test/api/files/c%20d')
    expect(galleryLinks('https://cdn.test', files, new Set())).toBe('')
})

test('grid, slideshow and both preview edges skip hidden files', () => {
    const photo = (id: string) => ({ id, type: 'image/jpeg', name: id + '.jpg' })
    const visible = galleryVisibility(new Set(['2', '4']), 'all', true)
    const loaded = [photo('3')]
    const newer = [photo('5'), photo('4')]
    const older = [photo('2'), photo('1')]
    expect([...newer, ...loaded, ...older].filter(visible).map(file => file.id)).toEqual(['5', '3', '1'])
    expect(nextPreviewFile(newer.filter(visible), loaded)?.id).toBe('5')
    expect(older.find(visible)?.id).toBe('1')
    expect([photo('2'), photo('4')].find(visible)).toBeUndefined()
})

test('hidden favorites and screenshots stay hidden under their own filters', () => {
    const file = { id: '1', name: 'Screenshot.png', type: 'image/png', is_favorite: true }
    for (const category of ['favorites', 'screenshots'] as const) {
        expect(galleryVisibility(new Set(['1']), category, true)(file)).toBe(false)
        expect(galleryVisibility(new Set(), category, false)(file)).toBe(false)
        expect(galleryVisibility(new Set(), category, true)(file)).toBe(true)
    }
})

test('filtering prunes bulk actions and widening the filter never reselects files', () => {
    const files = [
        { id: 'a', name: 'a.jpg', type: 'image/jpeg' },
        { id: 'b', name: 'b.mp4', type: 'video/mp4' },
    ]
    const photos = files.filter(galleryVisibility(new Set(), 'images', true))
    const selected = visibleSelection(new Set(['a', 'b']), photos)
    expect([...selected]).toEqual(['a'])
    expect(galleryLinks('https://cdn.test', files, selected)).toBe('https://cdn.test/files/a')
    expect(visibleSelection(selected, files)).toBe(selected)
    expect(visibleSelection(selected, []).size).toBe(0)
})

test('All items requests both media types after either single-media filter', () => {
    expect((['videos', 'all', 'images', 'all'] as const).map(galleryMedia))
        .toEqual(['videos', 'all', 'images', 'all'])
})

test('unhiding restores visibility without selecting the restored file', () => {
    const file = { id: 'photo', name: 'photo.jpg', type: 'image/jpeg' }
    const hidden = new Set([file.id])
    const selected = visibleSelection(new Set([file.id]), [file].filter(galleryVisibility(hidden, 'all', true)))
    const restored = [file].filter(galleryVisibility(new Set(), 'all', true))
    expect(restored).toEqual([file])
    expect(visibleSelection(selected, restored).size).toBe(0)
})
