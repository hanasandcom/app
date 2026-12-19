type Attachment = { name: string; type: string }

function fileKind({ name, type }: Attachment) {
    const mime = type.toLowerCase().split(';')[0]
    const ext = name.toLowerCase().split('.').pop()
    if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|heic|svg|tiff?)$/i.test(name)) return 'image'
    if (mime === 'application/pdf' || ext === 'pdf') return 'pdf'
    if (/zip|compressed|archive|x-tar/.test(mime) || /\.(zip|7z|rar|tar|gz|bz2)$/i.test(name)) return 'archive'
    if (mime.startsWith('audio/') || /\.(mp3|wav|flac|m4a)$/i.test(name)) return 'audio'
    if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/i.test(name)) return 'video'
    if (/spreadsheet|excel/.test(mime) || /\.(csv|xlsx?|ods)$/i.test(name)) return 'sheet'
    if (/word|text\//.test(mime) || /\.(docx?|txt|odt|rtf)$/i.test(name)) return 'document'
    return 'file'
}

export function attachmentKind(files: Attachment[], hasLinkedImages: boolean) {
    const kinds = new Set(files.map(fileKind))
    if (hasLinkedImages) kinds.add('image')
    return kinds.size > 1 ? 'mixed' : kinds.values().next().value
}
