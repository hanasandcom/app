import type { AppSettings } from '../types'

// Compare calendar days so a clock change never shifts yesterday's label.
function calendarDay(date: Date) {
    return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

function pad(value: number) {
    return String(value).padStart(2, '0')
}

function elapsed(minutes: number, language: AppSettings['language']) {
    const hours = Math.floor(minutes / 60)
    const remainder = minutes % 60
    if (minutes < 1) return { en: 'Just now', nb: 'Akkurat nå', es: 'Ahora mismo' }[language]
    if (language !== 'en') {
        const duration = [
            hours && `${hours} ${language === 'nb' ? 't' : 'h'}`,
            remainder && `${remainder} min`,
        ].filter(Boolean).join(' ')
        return language === 'nb' ? `For ${duration} siden` : `Hace ${duration}`
    }
    if (!hours) return `${minutes} min ago`
    return `${hours} hour${hours === 1 ? '' : 's'}${remainder ? ' ' + remainder + ' min' : ''} ago`
}

export function feedDate(value: string, now = new Date(), language: AppSettings['language'] = 'en') {
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
    const date = new Date(dateOnly ? value + 'T00:00:00' : value)
    if (!Number.isFinite(date.getTime())) return ''
    const days = calendarDay(now) - calendarDay(date)
    const time = dateOnly ? '' : ` ${pad(date.getHours())}:${pad(date.getMinutes())}`
    if (days === 0) return dateOnly ? 'Today' : elapsed(Math.floor((now.getTime() - date.getTime()) / 60000), language)
    if (days === 1) return { en: 'Yesterday', nb: 'I går', es: 'Ayer' }[language] + time
    if (days === 2) return { en: 'Two days ago', nb: 'For to dager siden', es: 'Hace dos días' }[language] + time
    return pad(date.getDate()) + '.' + pad(date.getMonth() + 1) + (date.getFullYear() === now.getFullYear() ? '' : '.' + date.getFullYear()) + time
}
