import { apiFetch } from '../../lib/api'
import type { AppSettings } from '../../types'
import { overview, personal, reading } from './model'

async function request(settings: AppSettings, path: string, signal: AbortSignal, verify = false) {
    if (!personal(settings) || signal.aborted) throw Error('A personal session is required.')
    const url = new URL(settings.apiBaseUrl.replace(/\/+$/, '') + '/' + path)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw Error('Invalid API address.')
    const controller = new AbortController()
    const cancel = () => controller.abort()
    const timer = setTimeout(cancel, verify ? 90000 : 20000)
    signal.addEventListener('abort', cancel, { once: true })
    try {
        const response = await apiFetch(settings, url.toString(), {
            method: verify ? 'POST' : 'GET', cache: 'no-store', signal: controller.signal,
            headers: { Authorization: 'Bearer ' + settings.authToken, id: settings.userId, Accept: 'application/json' },
            ...(verify ? { body: '{}' } : {}),
        })
        if (!response.ok) throw Error('Service read unavailable.')
        return await response.json()
    } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', cancel)
    }
}

export async function loadOverview(settings: AppSettings, signal: AbortSignal) {
    const paths = ['ai/deployments','service-console','ai/release-controls','ai/git-deployments']
    const results = await Promise.all(paths.map(path => request(settings, path, signal).catch(() => null)))
    return overview(settings.userId, results)
}

export async function verifyService(settings: AppSettings, deployment: string, signal: AbortSignal) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(deployment)) throw Error('Invalid deployment.')
    return reading(await request(settings, 'service-console/' + deployment + '/verify', signal, true))
}
