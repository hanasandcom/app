import * as Notifications from 'expo-notifications'
import * as SecureStore from 'expo-secure-store'
import * as Crypto from 'expo-crypto'
import Constants from 'expo-constants'
import { Platform } from 'react-native'
import { apiFetch } from '../../lib/api'
import type { AppSettings } from '../../types'
import { personal } from './model'

export const pushAvailable = Constants.expoConfig?.extra?.servicePush?.[Platform.OS] === true

type Consent = { account: string; device: string; expires: number }
const key = 'hanasand.service-push.v1'
const scope = (s: AppSettings) => JSON.stringify([s.userId, s.apiBaseUrl])
let writes = Promise.resolve()
function serialize(work: () => Promise<void>) {
    const task = writes.then(work)
    writes = task.catch(() => {})
    return task
}

async function saved(settings: AppSettings): Promise<Consent | null> {
    const stored = await SecureStore.getItemAsync(key)
    if (!stored) return null
    const grant = JSON.parse(stored) as Consent
    return grant.account === scope(settings) && typeof grant.device === 'string' ? grant : null
}

async function send(settings: AppSettings, device: string, token?: string) {
    const base = new URL(settings.apiBaseUrl)
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw Error('Invalid API')
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 10000)
    try {
        const action = token ? 'register' : 'remove'
        const response = await apiFetch(settings, settings.apiBaseUrl.replace(/\/+$/, '') + '/mobile-push/' + action, {
            method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ device, ...(token ? { token, consent: true } : {}) }),
        })
        if (!response.ok || (await response.json())?.ok !== true) throw Error('Registration unavailable')
    } finally { clearTimeout(timeout) }
}

export async function pushEnabled(settings: AppSettings) {
    const grant = await saved(settings)
    return !!grant && grant.expires > Date.now()
}

export function disablePush(settings: AppSettings) {
    return serialize(async () => {
        const grant = await saved(settings)
        if (!grant) return
        await send({ ...settings, impersonationToken:'', impersonatingUserId:'', selectedOrganizationId:'personal' },grant.device)
        await SecureStore.deleteItemAsync(key)
    })
}

export function enablePush(settings: AppSettings) {
    return serialize(async () => {
        if (!pushAvailable || !personal(settings)) throw Error('Use a personal account')
        if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('services', {
            name: 'Service alerts', importance: Notifications.AndroidImportance.DEFAULT,
        })
        if (!(await Notifications.requestPermissionsAsync()).granted) throw Error('Permission denied')
        const projectId = Constants.expoConfig?.extra?.eas?.projectId
        if (!projectId) throw Error('Missing project')
        const token = await Notifications.getExpoPushTokenAsync({ projectId })
        const device = (await saved(settings))?.device || Crypto.randomUUID()
        const grant = { account: scope(settings), device, expires: Date.now() + 30 * 86400000 }
        await send(settings,device,token.data)
        try { await SecureStore.setItemAsync(key, JSON.stringify(grant)) }
        catch (error) { await send(settings,device); throw error }
    })
}

export function listenPush(settings: AppSettings, open: () => void) {
    if (!pushAvailable) return
    let active = true
    let handled = ''
    const receive = (response: Notifications.NotificationResponse | null) => {
        if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return
        const { identifier, content } = response.notification.request
        if (content.data?.kind !== 'service-alert' || identifier === handled) return
        handled = identifier
        Notifications.clearLastNotificationResponse()
        void saved(settings).then(grant => {
            if (active && grant && grant.device === content.data?.device && grant.expires > Date.now()) open()
        }).catch(() => {})
    }
    const listener = Notifications.addNotificationResponseReceivedListener(receive)
    receive(Notifications.getLastNotificationResponse())
    return () => { active=false; listener.remove() }
}
