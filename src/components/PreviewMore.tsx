import { useRef } from 'react'
import { ScrollMore } from './ScrollMore'
import { PillButton } from './ui'

// A preview scans a window of logs. An advancing cursor may add no rows,
// leaving the marker in exactly the same place with no way to scroll.
export function PreviewMore({ cursor, count, disabled, load }: {
    cursor: { time: string; id: string }; count: number; disabled: boolean; load: () => void
}) {
    const last = useRef<{ cursor: typeof cursor; count: number } | null>(null)
    function advance() {
        last.current = { cursor, count }
        load()
    }
    if (last.current && last.current.count === count && last.current.cursor !== cursor) {
        return <PillButton small label='Continue search' disabled={disabled} onPress={load} />
    }
    return <ScrollMore remote disabled={disabled} load={advance} />
}
