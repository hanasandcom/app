export type DriveImage = { key: string; name: string; uri: string; viewUrl: string; thumbnails: string[] }

function driveFile(value: string) {
    try {
        const url = new URL(value.replace(/&amp;/gi, '&').replace(/[)>.,;]+$/, ''))
        if (url.protocol !== 'https:' || url.hostname !== 'drive.google.com') return
        const id = url.pathname.match(/^\/file\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/)?.[1] || url.searchParams.get('id')
        if (!id || !/^[A-Za-z0-9_-]{10,}$/.test(id)) return
        const resource = url.searchParams.get('resourcekey')
        const suffix = resource ? '&resourcekey=' + encodeURIComponent(resource) : ''
        const image = (size: number) => 'https://drive.google.com/thumbnail?id=' + id + '&sz=w' + size + suffix
        return { key: 'drive:' + id, uri: image(1200), viewUrl: 'https://drive.google.com/file/d/' + id + '/view?usp=sharing' + suffix, thumbnails: [image(320), image(640), image(1200)] }
    } catch { return }
}

function imageFilename(value: string) {
    const text = value.replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ').trim()
    return text.match(/[\w .()-]+\.(?:png|jpe?g|gif|webp|heic|avif)\b/i)?.[0]?.trim()
}

const anchors = /<a\b[^>]*?\shref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi
export function linkedDriveImages(message: { htmlBody?: string | null; textBody?: string | null }) {
    const found = new Map<string, DriveImage>()
    const add = (url: string, hint: string) => {
        const file = driveFile(url)
        const name = imageFilename(hint)
        if (file && name && !found.has(file.key)) found.set(file.key, { ...file, name })
    }
    for (const match of (message.htmlBody || '').matchAll(anchors)) add(match[2], match[3])
    const text = message.textBody || ''
    for (const match of text.matchAll(/https?:\/\/drive\.google\.com\/[^\s<>"']+/gi)) {
        add(match[0], text.slice(Math.max(0, match.index - 180), match.index).split(/https?:\/\/\S+/).at(-1) || '')
    }
    return [...found.values()]
}

export function removeDriveImageAnchors(value: string) {
    return value.replace(anchors, (anchor, _quote, href, contents) =>
        driveFile(href) && imageFilename(contents) ? '<span data-mail-drive-placeholder hidden></span>' : anchor)
}

// Remove only ancestors emptied by moving a linked image to the attachment tray.
export const pruneDriveContainers = String.raw`
(() => {
    const markers = document.querySelectorAll('[data-mail-drive-placeholder]')
    const empty = node => !node.textContent.replace(/[\s\u200B-\u200D\uFEFF]/g, '') &&
        !node.querySelector('hr,svg,[data-mail-drive-placeholder]')
    for (const marker of markers) {
        let node = marker
        let container
        while (node && node !== document.body && node !== document.documentElement) {
            const parent = node.parentElement
            container = parent
            node.remove()
            if (!parent || !empty(parent)) break
            node = parent
        }
        if (container && !container.querySelector('[data-mail-drive-placeholder]')) {
            const parent = container
            while (parent.lastElementChild?.matches('br,div,p,span') && empty(parent.lastElementChild) &&
                !parent.lastElementChild.matches('[data-mail-drive-placeholder]')) parent.lastElementChild.remove()
        }
    }
})();`
