import { useEffect, useState } from 'react'

// Filtered pages can advance without changing the layout. Pace those reads
// and cancel the pending check when the filter, screen or cursor changes.
export function usePageReady(key: string | null, filtered: boolean) {
    const [ready, setReady] = useState<string | null>(null)
    useEffect(() => {
        if (!key || !filtered) return
        const timer = setTimeout(() => setReady(key), 450)
        return () => clearTimeout(timer)
    }, [key, filtered])
    return key !== null && (!filtered || ready === key)
}
