import type { AppLanguage } from '../../lib/localization'

function dateParts(date: Date, language: AppLanguage) {
    const locale = language === 'nb' ? 'nb-NO' : language === 'es' ? 'es-ES' : 'en-GB'
    return {
        day: new Intl.DateTimeFormat(locale, { day: '2-digit' }).format(date),
        month: new Intl.DateTimeFormat(locale, { month: '2-digit' }).format(date),
        year: new Intl.DateTimeFormat(locale, { year: '2-digit' }).format(date),
        time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false }).format(date),
    }
}

export function formatVmTimestamp(value: string | null | undefined, language: AppLanguage, style: 'relative' | 'compact' = 'compact', now = Date.now()) {
    if (!value) return '—'
    const date = new Date(value)
    if (!Number.isFinite(date.getTime())) return '—'
    const { day, month, year, time } = dateParts(date, language)
    const current = new Date(now)
    const currentDay = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime()
    const targetDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
    const dayGap = Math.round((currentDay - targetDay) / 86_400_000)
    if (style === 'relative') {
        const seconds = Math.max(0, Math.floor((now - date.getTime()) / 1000))
        if (seconds < 60) return `${seconds}s ago`
        const minutes = Math.floor(seconds / 60)
        if (minutes < 60) return `${minutes} min ago`
    }
    if (dayGap === 0) return time
    if (dayGap === 1) return `${language === 'nb' ? 'I går' : language === 'es' ? 'Ayer' : 'Yesterday'} ${time}`
    return `${day}.${month}${date.getFullYear() === current.getFullYear() ? '' : `.${year}`}`
}
