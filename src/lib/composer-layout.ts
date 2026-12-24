// Both measurements use window coordinates. The tab bar and Android resize
// may already have taken part or all of the keyboard out of the viewport.
export function keyboardOverlap(bottom: number, keyboardTop: number | null, gap = 10) {
    return keyboardTop === null ? 0 : Math.max(0, Math.ceil(bottom + gap - keyboardTop))
}

export function hasChatInput(text: string, attachmentCount: number) {
    return text.trim().length > 0 || attachmentCount > 0
}

export function chatHistoryState(loading: boolean, failed: boolean, contextReady: boolean) {
    if (loading) return 'loading'
    if (failed) return 'failed'
    return contextReady ? 'ready' : 'loading'
}
