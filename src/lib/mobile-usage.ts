export type Group = 'model' | 'platform' | 'member' | 'project'
export type Period = '24h' | '7d' | '30d'
export type UsageRun = Record<Group, string> & { day: string; hour: string; tokens: number | null; cost: number | null }
export const thresholds = [0, 50, 75, 80, 90, 95, 100]
export function usageBuckets(runs: UsageRun[], group: Group, period: Period, now: number) {
    const hourly = period === '24h'
    const length = hourly ? 24 : period === '7d' ? 7 : 30
    const size = hourly ? 3600000 : 86400000
    const start = Math.floor(now / size) - length + 1
    const bars = Array.from({ length }, (_, i) => ({ at: (start + i) * size, tokens: 0 }))
    const totals = new Map<string, { tokens: number; cost: number; costKnown: boolean }>()
    let partial = false
    for (const row of runs) {
        const index = Math.floor(Date.parse(hourly ? row.hour : row.day) / size) - start
        if (!bars[index]) continue
        if (row.tokens === null) { partial = true; continue }
        const key = row[group] || 'Unknown'
        const item = totals.get(key) ?? { tokens: 0, cost: 0, costKnown: true }
        item.tokens += row.tokens
        item.cost += row.cost ?? 0
        item.costKnown = item.costKnown && row.cost !== null
        totals.set(key, item)
        bars[index].tokens += row.tokens
    }
    return { bars, partial, total: bars.reduce((n, bar) => n + bar.tokens, 0), groups: [...totals].sort((a,b) => b[1].tokens - a[1].tokens) }
}
