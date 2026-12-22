const kinds = ['metrics', 'bars', 'line', 'steps', 'table'] as const
const tones = ['neutral', 'positive', 'warning', 'negative'] as const
type Item = { label: string; value?: number; detail?: string; tone?: typeof tones[number] }
export type ChartSection = { type: typeof kinds[number]; title?: string; unit?: string; items: Item[] }
export type Visualization = { type: 'visualization'; title: string; data: { version: 1; subtitle?: string; sections: ChartSection[] } }

function plain(value: unknown, limit: number) {
    return typeof value === 'string' && value.length <= limit && !!value.trim()
        && !/[<>\x60\p{Cc}\p{Cf}]|(?:[a-z][\w+.-]*:\/\/|javascript:|data:|mailto:|www\.|\b[\w-]+\.[a-z]{2,}\b|\]\s*\()/iu.test(value) ? value : undefined
}

export function visualization(titleValue: unknown, data: Record<string, unknown>): Visualization | undefined {
    const title = plain(titleValue, 120)
    if (!title || data.version !== 1 || !Array.isArray(data.sections) || !data.sections.length || data.sections.length > 6) return
    const sections: ChartSection[] = []
    let count = 0
    for (const section of data.sections) {
        if (!section || !kinds.includes(section.type) || !Array.isArray(section.items) || !section.items.length || section.items.length > 24) return
        count += section.items.length
        if (count > 64) return
        const items: Item[] = []
        for (const item of section.items) {
            const label = plain(item?.label, 96)
            if (!label) return
            const value = item.value
            if (value !== undefined || ['metrics', 'bars', 'line'].includes(section.type)) {
                if (!Number.isFinite(value) || Math.abs(value) > 1e12) return
            }
            items.push({ label, value, detail: plain(item.detail, 240), tone: tones.includes(item.tone) ? item.tone : undefined })
        }
        sections.push({ type: section.type, title: plain(section.title, 96), unit: plain(section.unit, 16), items })
    }
    return { type: 'visualization', title, data: { version: 1, subtitle: plain(data.subtitle, 240), sections } }
}
