import AsyncStorage from '@react-native-async-storage/async-storage'
import type { AppSettings } from '../../types'
import { parseVm, scoped, type Vm } from './model'
import { vmScope } from './transport'

function cacheKey(settings: AppSettings) {
    return `hanasand-mobile/vm-inventory/v1/${encodeURIComponent(JSON.stringify([
        settings.apiBaseUrl,
        settings.userId,
        settings.selectedOrganizationId || 'personal',
        settings.impersonatingUserId || '',
    ]))}`
}

export async function loadVmInventoryCache(settings: AppSettings) {
    const key = cacheKey(settings)
    try {
        const stored = await AsyncStorage.getItem(key)
        if (!stored) return null
        const value: unknown = JSON.parse(stored)
        if (!Array.isArray(value) || value.length > 10000) throw new Error('Invalid cached VM inventory.')
        const rows = value.map(parseVm), names = new Set<string>()
        for (const vm of rows) {
            const identity = vm.name.toLowerCase()
            if (names.has(identity)) throw new Error('Duplicate cached VM.')
            names.add(identity)
        }
        return scoped(settings, rows)
    } catch {
        await AsyncStorage.removeItem(key).catch(() => {})
        return null
    }
}

export async function saveVmInventoryCache(settings: AppSettings, rows: Vm[]) {
    try { await AsyncStorage.setItem(cacheKey(settings), JSON.stringify(rows)) } catch { /* Cache failure must not block a fresh inventory. */ }
}

export async function clearVmInventoryCache(settings: AppSettings) {
    await AsyncStorage.removeItem(cacheKey(settings)).catch(() => {})
}

export function vmInventoryCacheScope(settings: AppSettings) {
    return JSON.stringify([vmScope(settings), settings.impersonatingUserId || ''])
}
