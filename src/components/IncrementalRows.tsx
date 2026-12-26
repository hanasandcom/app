import { useState, type ReactNode } from 'react'
import { ScrollMore } from './ScrollMore'

// For already-loaded rows inside a Screen. Key by query or tab to reset the window.
export function IncrementalRows<T>({ rows, batch = 20, render }: {
    rows: readonly T[]; batch?: number; render: (row: T, index: number) => ReactNode
}) {
    const [limit, setLimit] = useState(batch)
    return <>
        {rows.slice(0, limit).map(render)}
        {limit < rows.length && <ScrollMore load={() => setLimit(limit + batch)} />}
    </>
}
