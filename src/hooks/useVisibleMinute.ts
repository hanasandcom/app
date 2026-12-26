import { useEffect, useState } from 'react'

export function useVisibleMinute(visible: AbortSignal | null) {
    const [now, setNow] = useState(() => new Date())
    useEffect(() => {
        if (!visible || visible.aborted) return
        setNow(new Date())
        const timer = setInterval(() => setNow(new Date()), 60000)
        return () => clearInterval(timer)
    }, [visible])
    return now
}
