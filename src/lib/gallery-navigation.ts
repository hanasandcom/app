// The inverted grid measures distance from the newest end of its loaded window.
export function galleryJumpButtons(y: number, height: number, rowHeight: number, start: number, nearOldestEnd: boolean) {
    const rowsPastViewport = (y - height) / rowHeight
    return {
        bottom: start > 0 || rowsPastViewport >= 5,
        top: !nearOldestEnd && rowsPastViewport >= 10,
    }
}

// Pages are newest first. Uploads can shift the boundary during a swipe.
export function nextPreviewFile<T extends { id: string }>(newer: T[], loaded: T[]) {
    const ids = new Set(loaded.map(file => file.id))
    for (let i = newer.length - 1; i >= 0; i--) {
        if (!ids.has(newer[i].id)) return newer[i]
    }
}

export type GalleryCategory = 'all' | 'favorites' | 'images' | 'videos' | 'screenshots'

export function galleryMedia(category: GalleryCategory) {
    return category === 'videos' || category === 'all' ? category : 'images'
}

// Keep the same Set when possible, but never carry a filtered-out ID into an action.
export function visibleSelection(selected: Set<string>, visible: readonly { id: string }[]) {
    if (!selected.size) return selected
    const next = new Set(visible.filter(file => selected.has(file.id)).map(file => file.id))
    return next.size === selected.size ? selected : next
}

export function galleryVisibility(hidden: ReadonlySet<string>, category: GalleryCategory, showScreenshots: boolean) {
    return (file: { id: string, name: string, type: string, is_favorite?: boolean }) => {
        if (hidden.has(file.id)) return false
        const screenshot = /screenshot|screen.?shot|capture/i.test(file.name) || file.type === 'image/png'
        if (!showScreenshots && screenshot) return false
        if (category === 'favorites') return Boolean(file.is_favorite)
        if (category === 'screenshots') return screenshot
        if (category === 'videos') return file.type.startsWith('video/')
        if (category === 'images') return file.type.startsWith('image/')
        return true
    }
}

export function galleryLinks(base: string, files: { id: string }[], selected: ReadonlySet<string>) {
    const root = base.replace(/\/+$/, '')
    return files.filter(file => selected.has(file.id)).map(file => root + '/files/' + encodeURIComponent(file.id)).join('\n')
}
