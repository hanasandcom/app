// A new first page can push older items down. Only replace the range it covers.
export function refreshPages<T extends { id: string }>(loaded: T[], first: T[], more: boolean) {
    if (!more || !loaded.length) return first
    const ids = new Set(first.map(item => item.id))
    const boundary = loaded.findIndex(item => item.id === first.at(-1)?.id)
    // A disjoint page would create a gap. Keep the current window until a full refresh.
    if (boundary < 0) return loaded
    return [...first, ...loaded.slice(boundary + 1).filter(item => !ids.has(item.id))]
}
