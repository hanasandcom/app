import { beforeEach, expect, mock, test } from 'bun:test'
import type { AppSettings } from '../types'

const asset = (n: number) => ({ id: String(n), creationTime: n, modificationTime: n, mediaType: 'photo', mediaSubtypes: [] as import('expo-media-library').MediaSubtype[] })
const library = (n: number) => Array.from({ length: n }, (_, i) => asset(i + 1))
let photos = library(1)
let access = 'all'
let corrupted = false
const saved = new Map<string, string>()
const uploads: string[] = []
mock.module('@react-native-async-storage/async-storage', () => ({ default: {
    multiGet: async (keys: string[]) => keys.map(key => [key, saved.get(key)]),
    setItem: async (key: string, value: string) => saved.set(key, value),
} }))
mock.module('expo-crypto', () => ({
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    digest: (algorithm: string, value: Uint8Array<ArrayBuffer>) => crypto.subtle.digest(algorithm, value),
    digestStringAsync: async (_: string, value: string) => new Bun.CryptoHasher('sha256').update(value).digest('hex'),
}))
mock.module('expo-file-system', () => ({ File: class {
    exists = true
    size = 2
    bytes() { return new Uint8Array([4, 2]) }
} }))
mock.module('expo-media-library', () => ({
    getPermissionsAsync: async () => ({ granted: true, accessPrivileges: access }),
    getAssetInfoAsync: async (id: string) => ({ ...photos.find(p => p.id === id), filename: 'test.jpg' }),
    getAssetsAsync: async ({ after, first }: { after?: string, first: number }) => {
        const start = Number(after || 0)
        return { assets: photos.slice(start, start + first), totalCount: photos.length, endCursor: String(start + first), hasNextPage: start + first < photos.length }
    },
}))
mock.module('./gallery-albums', () => ({ readImportedPhoto: async () => new Uint8Array([4, corrupted ? 3 : 2]).buffer }))
mock.module('./workspace-data', () => ({
    galleryMaxPhotoBytes: 50000, galleryPhotoType: () => 'image/jpeg', WorkspaceRequestError: Error,
    uploadGalleryPhoto: async (_: unknown, __: unknown, options: { uploadKey: string }) => {
        uploads.push(options.uploadKey)
        return { id: 'cdn-id' }
    },
}))
const { olderPhotos, importPhotos, importScope, verifyCleanup, cleanupIds } = await import('./photo-import')
const account = () => ({ userId: 'owner', cdnBaseUrl: 'https://cdn.example.test', apiBaseUrl: 'https://api.example.test' } as AppSettings)
const signal = new AbortController().signal
const progress = () => {}
beforeEach(() => { photos = library(1); saved.clear(); uploads.length = 0; access = 'all'; corrupted = false })

test('keeps newest 500 including ties, Live Photos and spatial assets', () => {
    expect(olderPhotos(library(500))).toEqual([])
    const full = library(504)
    expect(olderPhotos(full).map(p => p.id)).toEqual(['4', '3', '2', '1'])
    full[3].creationTime = 5
    full[2].mediaSubtypes = ['livePhoto']
    full[1].mediaSubtypes = ['spatialMedia']
    expect(olderPhotos(full).map(p => p.id)).toEqual(['1'])
})
test('persists successful uploads, scopes consent and reuses keys after lost receipts', async () => {
    const key = await importScope(account())
    expect(key).not.toBe(await importScope({ ...account(), userId: 'another' }))
    const events: unknown[] = []
    expect((await importPhotos(key, account, signal, event => events.push(event))).imported).toBe(1)
    expect(events.at(-1)).toEqual({ phase: 'Importing', done: 1, total: 1 })
    expect((await importPhotos(key, account, signal, progress)).imported).toBe(0)
    saved.clear()
    await importPhotos(key, account, signal, progress)
    expect(uploads).toHaveLength(2)
    expect(uploads[0]).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/)
    expect(uploads[1]).toBe(uploads[0])
})
test('cleanup requires a byte match, full access and unchanged photos still outside the newest 500', async () => {
    await importPhotos('scope', account, signal, progress)
    const receipt = JSON.parse([...saved.values()][0])
    photos = library(501)
    const candidates = [{ asset: photos[0], receipt }]
    corrupted = true
    expect((await verifyCleanup(candidates, account, signal, progress)).size).toBe(0)
    corrupted = false
    const verified = await verifyCleanup(candidates, account, signal, progress)
    expect(await cleanupIds(verified, signal)).toEqual(['1'])
    access = 'limited'
    expect(await cleanupIds(verified, signal)).toEqual([])
    access = 'all'
    photos[0].modificationTime++
    expect(await cleanupIds(verified, signal)).toEqual([])
    photos = library(500)
    expect(await cleanupIds(verified, signal)).toEqual([])
})
test('stop prevents uploads and cleanup', async () => {
    const controller = new AbortController()
    controller.abort()
    await expect(importPhotos('scope', account, controller.signal, progress)).rejects.toThrow()
    await expect(cleanupIds(new Set(), controller.signal)).rejects.toThrow()
    expect(uploads).toHaveLength(0)
})

test('imports only a new photo on the next visit and includes previously imported older photos', async () => {
    const receipt = { id: 'saved', size: 2, digest: 'placeholder' }
    photos = library(501)
    for (const photo of photos.slice(0, 500)) {
        saved.set('scope/' + JSON.stringify([photo.id, photo.creationTime, photo.modificationTime]), JSON.stringify(receipt))
    }
    const result = await importPhotos('scope', account, signal, progress)
    expect(result.imported).toBe(1)
    expect(uploads).toHaveLength(1)
    expect(result.candidates.map(row => row.asset.id)).toEqual(['1'])
})
