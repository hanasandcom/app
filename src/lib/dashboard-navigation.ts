import type { AppSettings } from '../types'
import { apiFetch } from './api'
import type { NavigationItem } from '../data/site-navigation'

function isNavigationItem(value: unknown): value is NavigationItem {
    if (!value || typeof value !== 'object') return false
    const item = value as Record<string, unknown>
    if (typeof item.label !== 'string') return false
    if (item.href !== undefined && typeof item.href !== 'string') return false
    return item.items === undefined || (Array.isArray(item.items) && item.items.every(isNavigationItem))
}

export async function loadDashboardNavigation(settings: AppSettings): Promise<NavigationItem[]> {
    if (!settings.authToken || !settings.userId || !settings.siteBaseUrl) throw new Error('Sign in to refresh navigation.')
    const base = settings.siteBaseUrl.replace(/\/+$/, '')
    const url = new URL(`${base}/api/dashboard-navigation`)
    if (url.protocol !== 'https:') throw new Error('A secure HTTPS connection is required.')
    const headers: Record<string, string> = { Accept: 'application/json' }
    const organizationId = settings.selectedOrganizationId
    if (organizationId && organizationId !== 'personal') {
        // The website reads its selected workspace from this cookie. Native apps
        // have no shared browser jar, so send the app's already-selected workspace.
        headers.Cookie = `hanasand_workspace=${encodeURIComponent(JSON.stringify({ userId: settings.userId, organizationId, name: 'Selected workspace' }))}`
    }
    const response = await apiFetch(settings, url.toString(), { headers, cache: 'no-store' })
    const payload = await response.json().catch(() => null) as { sections?: unknown, error?: unknown } | null
    if (!response.ok) throw new Error(typeof payload?.error === 'string' ? payload.error : `Navigation refresh failed (${response.status}).`)
    if (!Array.isArray(payload?.sections) || !payload.sections.every(isNavigationItem)) {
        throw new Error('The website returned an unexpected navigation menu.')
    }
    return payload.sections
}
