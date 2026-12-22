// Compare calendar days so a clock change never shifts yesterday's label.
function calendarDay(date: Date) {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

export function feedDate(value: string, now = new Date()) {
    const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00' : value)
    if (!Number.isFinite(date.getTime())) return ''
    const days = calendarDay(now) - calendarDay(date)
    if (days === 0) return 'Today'
    if (days === 1) return 'Yesterday'
    if (days === 2) return 'Two days ago'
    const day = String(date.getDate()).padStart(2, '0')
    const month = String(date.getMonth() + 1).padStart(2, '0')
    return day + '.' + month + (date.getFullYear() === now.getFullYear() ? '' : '.' + date.getFullYear())
}
