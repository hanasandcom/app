import { expect, test } from 'bun:test'
import { linkedDriveImages, removeDriveImageAnchors } from './mail-drive'

const chips = Array.from({ length: 5 }, (_, i) => `<div style="background:white"><a href="https://drive.google.com/file/d/photo_0000${i}/view?usp=sharing&amp;resourcekey=abc${i}"><span>IMG_${i}.png</span></a></div>`).join('<br>')

test('five chips have distinct thumbnail and full preview URLs with their own resource keys', () => {
    const images = linkedDriveImages({ htmlBody: chips + chips })
    expect(images).toHaveLength(5)
    images.forEach((image, i) => {
        expect(image.name).toBe(`IMG_${i}.png`)
        expect(image.thumbnails[0]).toEndWith(`photo_0000${i}&sz=w320&resourcekey=abc${i}`)
        expect(image.uri).toEndWith(`photo_0000${i}&sz=w1200&resourcekey=abc${i}`)
    })
})

test('only image links moved to the tray are marked for wrapper removal', () => {
    const other = '<a href="https://drive.google.com/open?id=other_123456">Notes.pdf</a><a href="https://example.org/">image.jpg</a>'
    const body = removeDriveImageAnchors(chips + other)
    expect(body.match(/data-mail-drive-placeholder/g)).toHaveLength(5)
    expect(body).toEndWith(other)
})
