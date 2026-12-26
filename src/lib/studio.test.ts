import { expect, test } from 'bun:test'
import type { AppSettings } from '../types'
import { studioApi, validDocument } from './studio'

const settings = { apiBaseUrl: 'https://api.example.test/api/', userId: 'test', authToken: 'token' } as AppSettings
const page = { id: 2, title: 'Design', revision: 1, body: '# Hello' }
const signal = new AbortController().signal

test('Studio uses the page index, document and versioned write endpoints', async () => {
    const calls: string[] = []
    const api = studioApi(settings, async (url, init) => {
        calls.push(init.method + ' ' + new URL(url).pathname + new URL(url).search)
        if (init.method === 'PUT') expect(JSON.parse(String(init.body))).toEqual(page)
        return Response.json(init.method === 'GET' && url.endsWith('pages') ? [page] : page)
    })
    expect((await api.list(signal))[0].title).toBe('Design')
    expect(await api.open(2, signal)).toEqual(page)
    await api.create(signal)
    await api.save(page, signal)
    expect(calls).toEqual(['GET /api/studio/pages', 'GET /api/studio?page=2', 'POST /api/studio/pages', 'PUT /api/studio'])
})

test('Studio rejects mismatched pages and conflicts without retrying a write', async () => {
    let writes = 0
    const api = studioApi(settings, async (_, init) => {
        if (init.method === 'GET') return Response.json(page)
        writes++
        return Response.json(page, { status: 409 })
    })
    await expect(api.open(3, signal)).rejects.toThrow('Invalid Studio page')
    await expect(api.save(page, signal)).rejects.toThrow('changed')
    expect(writes).toBe(1)
    expect(validDocument({ ...page, title: ' ' })).toBe(false)
    expect(validDocument({ ...page, revision: -1 })).toBe(false)
    await expect(studioApi({ ...settings, impersonatingUserId: 'other' }, async () => Response.json(page)).create(signal)).rejects.toThrow('own account')
})

import { studioMedia, assetUrl } from './studio-media'

test('Studio merges building levels and limits previews to asset paths', async () => {
    const client = studioMedia({ ...settings, siteBaseUrl: 'https://example.test' }, async url => Response.json({
        buildings: url.endsWith('.json') ? [{ id: 'keep', name: 'Keep', mesh: 'keep.glb' }] : [{ id: 'keep', data: { name: 'Castle' } }],
    }))
    expect(await client.catalog('Buildings', signal)).toMatchObject([{ title: 'Castle', model: 'https://example.test/buildings/keep.glb' }])
    expect(assetUrl('https://example.test', 'characters', '//outside.test/file.glb')).toBeUndefined()
    expect(assetUrl('https://example.test', 'characters', '../bad.glb')).toBeUndefined()
})

test('Studio submits once and polls the routed music task, then reads the signed library', async () => {
    const calls: string[] = []
    const id = '12345678-1234-1234-1234-123456789abc'
    const client = studioMedia({ ...settings, siteBaseUrl: 'https://example.test' }, async (url, init) => {
        calls.push(init.method + ' ' + url)
        return Response.json({ taskId: '1@' + id, status: 'complete', items: [{ id, title: 'Track' }] })
    })
    const task = await client.generate('Piano', '', 30, signal)
    expect(await client.poll(task, signal)).toBe(true)
    expect((await client.tracks('drafts', signal))[0].title).toBe('Track')
    expect(client.audio('drafts', id)).toEndWith('/studio/music/audio/drafts/' + id)
    expect(calls).toEqual(['POST https://example.test/api/studio/music/generate', 'GET https://example.test/api/studio/music/generate/1%40' + id, 'GET https://api.example.test/api/studio/music/items?bucket=drafts'])
})
