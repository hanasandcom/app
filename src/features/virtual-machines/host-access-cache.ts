import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import type { AppSettings } from '../../types'
import type { loadHostAccess } from '../../lib/account-system-tools'

export type HostAccessSnapshot = Awaited<ReturnType<typeof loadHostAccess>>

const cachePrefix = 'hanasand-mobile/host-access/v1/'

async function cacheKey(settings: AppSettings) {
    const scope = JSON.stringify([settings.apiBaseUrl, settings.userId, settings.selectedOrganizationId || 'personal'])
    const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, scope)
    return `${cachePrefix}${digest}`
}

function isHostAccessSnapshot(value: unknown): value is HostAccessSnapshot {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const snapshot = value as Record<string, unknown>
    if (!Array.isArray(snapshot.hosts) || snapshot.hosts.length > 100 || !Array.isArray(snapshot.users) || snapshot.users.length > 500) return false
    const hostsValid = snapshot.hosts.every(host => {
        if (!host || typeof host !== 'object' || Array.isArray(host)) return false
        const row = host as Record<string, unknown>
        return ['id', 'name', 'address', 'username', 'hostname', 'operatingSystem'].every(key => typeof row[key] === 'string') && ['online', 'offline', 'unknown'].includes(String(row.status))
    })
    const usersValid = snapshot.users.every(user => {
        if (!user || typeof user !== 'object' || Array.isArray(user)) return false
        const row = user as Record<string, unknown>
        return ['id', 'name', 'username'].every(key => typeof row[key] === 'string') && (row.keyCount === null || typeof row.keyCount === 'number' && Number.isFinite(row.keyCount) && row.keyCount >= 0)
    })
    return hostsValid && usersValid
}

function canCache(settings: AppSettings) {
    return Boolean(settings.authToken && settings.userId && !settings.impersonationToken && !settings.impersonatingUserId)
}

export async function loadHostAccessCache(settings: AppSettings): Promise<HostAccessSnapshot | null> {
    if (!canCache(settings)) return null
    try {
        const key = await cacheKey(settings)
        const stored = await SecureStore.getItemAsync(key)
        if (!stored) return null
        const value: unknown = JSON.parse(stored)
        return isHostAccessSnapshot(value) ? value : null
    } catch { return null }
}

export async function saveHostAccessCache(settings: AppSettings, value: HostAccessSnapshot) {
    if (!canCache(settings)) return
    try {
        const key = await cacheKey(settings)
        await SecureStore.setItemAsync(key, JSON.stringify(value), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
    } catch { /* Cache failures must not block current host data. */ }
}
