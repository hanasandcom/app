import type { AppSettings } from '../types'

export const collections = ['Buildings', 'Characters', 'Villages', 'Structures', 'Minions', 'Decorations', 'Biomes', 'Minerals', 'Plants'] as const
export type Collection = typeof collections[number]
export type Media = { id: string; title: string; subtitle: string; image?: string; model?: string; levels?: { level: number; url: string }[] }
export const buckets = ['drafts', 'music', 'effects'] as const
export type Bucket = typeof buckets[number]
type Transport = (url: string, init: RequestInit) => Promise<Response>
const str = (value: unknown) => typeof value === 'string' ? value : ''
function rows(value: unknown): Record<string, unknown>[] {
    if (!Array.isArray(value)) throw new Error('The catalog response is incomplete.')
    return value.filter(row => row && typeof row === 'object')
}
export function assetUrl(base: string, folder: string, value: unknown) {
    const path = str(value)
    if (!path || !/^\/?[\w./-]+\.(glb|webp|png|jpg|jpeg)$/i.test(path) || path.includes('..') || path.includes('//')) return
    const url = new URL(path.startsWith('/') ? path : '/' + folder + '/' + path, base)
    if (url.protocol === 'https:' && !url.username && !url.password && (url.pathname.startsWith('/' + folder + '/') || url.pathname.startsWith('/api/studio/building-assets/'))) return url.href
}
export function studioMedia(settings: AppSettings, send: Transport) {
    const api = settings.apiBaseUrl.replace(/\/+$/, '') + '/studio'
    const site = new URL(settings.siteBaseUrl).origin
    if (!api.startsWith('https://') || !site.startsWith('https://')) throw new Error('Studio requires HTTPS.')
    async function read(url: string, signal: AbortSignal, body?: object) {
        const response = await send(url, { signal, credentials: 'omit', method: body ? 'POST' : 'GET',
            headers: body ? { Origin: site, 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined })
        if (!response.ok) throw new Error(response.status === 403 ? 'Studio membership required.' : 'Studio request failed (HTTP ' + response.status + ').')
        return response.json()
    }
    return {
        async catalog(name: Collection, signal: AbortSignal): Promise<Media[]> {
            const seeds = name === 'Minerals' ? 'Bauxite,Coal,Copper ore,Gold ore,Hematite,Limestone,Magnetite,Obsidian,Quartz,Salt,Silver ore,Sulfur,Tin ore'
                : name === 'Plants' ? 'Oak tree,Spruce tree,Birch tree,Mangrove,Cloud forest tree,Bamboo,Giant thornwood,Rainforest tree,Tropical tree,Swamp tree,Desert shrub' : ''
            if (seeds) return seeds.split(',').map(title => ({ id: title, title, subtitle: '' }))
            const folder = name === 'Structures' ? 'enemy-structures' : name === 'Minions' ? 'characters' : name === 'Decorations' ? 'buildings' : name === 'Biomes' ? 'villages' : name.toLowerCase()
            const key = folder === 'enemy-structures' ? 'structures' : folder === 'villages' ? 'assets' : folder
            const catalog = read(site + '/' + folder + '/catalog.json', signal).then(data => rows(data[key]))
            let items
            if (folder === 'buildings') {
                const [base, overrides] = await Promise.allSettled([catalog, read(api + '/buildings', signal).then(data => rows(data.buildings))])
                const map = new Map((base.status === 'fulfilled' ? base.value : []).map(item => [str(item.id), item]))
                if (overrides.status === 'fulfilled') for (const row of overrides.value) {
                    const id = str(row.id)
                    if (id && row.data && typeof row.data === 'object') map.set(id, { ...map.get(id), ...row.data, id })
                }
                if (!map.size && base.status === 'rejected') throw base.reason
                items = [...map.values()].filter(row => !['launcher', 'wheat-field'].includes(str(row.id)) && (name !== 'Decorations' || row.buildingType === 'decoration'))
            } else items = await catalog
            if (name === 'Biomes') return [...new Set(items.flatMap(row => Array.isArray(row.biome) ? row.biome.map(str) : []))].sort().map(title => ({ id: title, title, subtitle: '' }))
            if (folder === 'characters' && name === 'Minions') items = items.filter(row => row.encounter_category === 'minion')
            return items.map(row => {
                const id = str(row.id) || str(row.slug)
                const levels = row.levels as { 1?: { artwork?: string } } | undefined
                return { id, title: str(row.name) || str(row.label) || id,
                    subtitle: [str(row.role) || str(row.encounter_role) || str(row.buildingType), Array.isArray(row.biome) ? row.biome.map(str).join(', ') : str(row.biome), str(row.description)].filter(Boolean).join(' · '),
                    image: assetUrl(site, folder, row.thumbnail || row.preview || levels?.[1]?.artwork),
                    model: assetUrl(site, folder, row.mesh),
                    levels: rows(row.variants || []).flatMap(v => {
                        const url = assetUrl(site, folder, v.mesh)
                        return url && typeof v.level === 'number' ? [{ level: v.level, url }] : []
                    }) }
            }).filter(item => item.id)
        },
        async tracks(bucket: Bucket, signal: AbortSignal): Promise<Media[]> {
            const data = await read(api + '/music/items?bucket=' + bucket, signal)
            return rows(data.items).map(row => ({ id: str(row.id), title: str(row.title) || str(row.prompt) || 'Untitled',
                subtitle: [row.duration_seconds && Number(row.duration_seconds).toFixed(0) + 's', str(row.prompt) !== str(row.title) && str(row.prompt)].filter(Boolean).join(' · ') })).filter(item => /^[a-f0-9-]{36}$/i.test(item.id))
        },
        audio(bucket: Bucket, id: string) {
            if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Invalid track.')
            return api + '/music/audio/' + bucket + '/' + id
        },
        async generate(prompt: string, lyrics: string, duration: number, signal: AbortSignal) {
            if (!settings.authToken || settings.impersonatingUserId || settings.impersonationToken || !prompt.trim()) throw new Error('Use your own account and enter a prompt.')
            const data = await read(site + '/api/studio/music/generate', signal, { prompt: prompt.trim(), lyrics, duration })
            if (!/^(?:\d+@)?[a-f0-9-]{20,80}$/i.test(str(data.taskId))) throw new Error('Generation unconfirmed. Check Drafts.')
            return String(data.taskId)
        },
        async poll(id: string, signal: AbortSignal) {
            if (!/^(?:\d+@)?[a-f0-9-]{20,80}$/i.test(id)) throw new Error('Invalid music task.')
            const data = await read(site + '/api/studio/music/generate/' + encodeURIComponent(id), signal)
            if (data.status === 'failed') throw new Error('Music generation failed.')
            return data.status === 'complete'
        },
    }
}
