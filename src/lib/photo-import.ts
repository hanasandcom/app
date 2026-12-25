import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Crypto from 'expo-crypto'
import { File } from 'expo-file-system'
import * as Photos from 'expo-media-library'
import type { AppSettings } from '../types'
import { readImportedPhoto } from './gallery-albums'
import { galleryMaxPhotoBytes, galleryPhotoType, uploadGalleryPhoto, WorkspaceRequestError } from './workspace-data'

export type ImportProgress = { phase: 'Scanning' | 'Importing' | 'Verifying', done: number, total: number }
type Asset = Pick<Photos.Asset, 'id' | 'creationTime' | 'modificationTime' | 'mediaSubtypes'>
type Receipt = { id: string, size: number, digest: string }
type Candidate = { asset: Asset, receipt: Receipt }
const version = (asset: Asset) => JSON.stringify([asset.id, asset.creationTime, asset.modificationTime])
const hash = (value: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value)
export function importScope(settings: AppSettings) {
    return hash(JSON.stringify([settings.apiBaseUrl, settings.cdnBaseUrl, settings.userId])).then(id => 'hanasand-mobile/photo-import/v1/' + id)
}
async function digest(bytes: Uint8Array<ArrayBuffer>) {
    return Array.from(new Uint8Array(await Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, bytes)), byte => byte.toString(16).padStart(2, '0')).join('')
}
function check(signal: AbortSignal) {
    if (signal.aborted) throw new Error('Import stopped.')
}
async function inventory(signal: AbortSignal) {
    const rows = new Map<string, Asset>()
    let after: string | undefined
    for (;;) {
        check(signal)
        const page = await Photos.getAssetsAsync({ first: 250, after, mediaType: 'photo', sortBy: [['creationTime', false]] })
        const before = rows.size
        for (const asset of page.assets) if (asset.mediaType === 'photo') rows.set(asset.id, asset)
        if (!page.hasNextPage) {
            if (rows.size !== page.totalCount) throw new Error('Photo library changed.')
            return [...rows.values()].sort((a, b) => b.creationTime - a.creationTime)
        }
        if (!page.endCursor || rows.size === before) throw new Error('Cannot read more photos.')
        after = page.endCursor
    }
}
export function olderPhotos(assets: Asset[]) {
    if (assets.length <= 500 || assets.some(a => !Number.isFinite(a.creationTime) || a.creationTime <= 0)) return []
    const ordered = [...assets].sort((a, b) => b.creationTime - a.creationTime)
    // Keep ties at the boundary. A still image alone cannot restore a Live Photo.
    return ordered.slice(500).filter(a => a.creationTime < ordered[499].creationTime &&
        !a.mediaSubtypes?.includes('livePhoto') && !a.mediaSubtypes?.includes('spatialMedia'))
}
async function localPhoto(asset: Asset, signal: AbortSignal) {
    check(signal)
    const info = await Photos.getAssetInfoAsync(asset.id, { shouldDownloadFromNetwork: true })
    check(signal)
    if (!info || version(info) !== version(asset) || info.mediaType !== 'photo' || ('isHidden' in info && info.isHidden)) return
    const file = new File(info.localUri || info.uri)
    if (!file.exists || !file.size || file.size > galleryMaxPhotoBytes || !galleryPhotoType(info.filename, file.type)) return
    return { info, file, digest: await digest(await file.bytes()) }
}

export async function importPhotos(scope: string, account: () => AppSettings, signal: AbortSignal, progress: (value: ImportProgress) => void) {
    progress({ phase: 'Scanning', done: 0, total: 0 })
    const assets = await inventory(signal)
    const receipts = new Map<string, Receipt>()
    const pending: { asset: Asset, key: string }[] = []
    for (let i = 0; i < assets.length; i += 250) {
        check(signal)
        const chunk = assets.slice(i, i + 250)
        const keys = chunk.map(asset => scope + '/' + version(asset))
        const saved = new Map(await AsyncStorage.multiGet(keys))
        chunk.forEach((asset, index) => {
            const key = keys[index]
            const receipt = JSON.parse(saved.get(key) || 'null') as Receipt | null
            if (receipt?.id && receipt.size > 0 && receipt.digest) receipts.set(asset.id, receipt)
            else pending.push({ asset, key })
        })
    }
    let imported = 0, skipped = 0
    for (const [index, { asset, key }] of pending.entries()) {
        check(signal)
        progress({ phase: 'Importing', done: index, total: pending.length })
        const photo = await localPhoto(asset, signal).catch(() => undefined)
        check(signal)
        if (!photo) { skipped++; continue }
        const { info, file } = photo
        // Stable per-account content key lets the CDN deduplicate interrupted uploads.
        const hex = await hash(scope + photo.digest)
        const uploadKey = [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16), 'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-')
        const upload = () => uploadGalleryPhoto(account(), { uri: file.uri, name: info.filename, type: file.type, size: file.size }, { uploadKey, signal })
        check(signal)
        if (imported) await new Promise(resolve => setTimeout(resolve, 1100))
        check(signal)
        const result = await upload().catch(async cause => {
            if (!(cause instanceof WorkspaceRequestError) || cause.status !== 429) throw cause
            await new Promise(resolve => setTimeout(resolve, 1500))
            check(signal)
            return upload()
        })
        const receipt = { id: result.id, size: file.size, digest: photo.digest }
        await AsyncStorage.setItem(key, JSON.stringify(receipt))
        receipts.set(asset.id, receipt)
        imported++
        progress({ phase: 'Importing', done: index + 1, total: pending.length })
    }
    const candidates: Candidate[] = []
    for (const asset of olderPhotos(assets)) {
        const receipt = receipts.get(asset.id)
        if (receipt) candidates.push({ asset, receipt })
    }
    return { imported, skipped, candidates }
}

export async function verifyCleanup(candidates: Candidate[], account: () => AppSettings, signal: AbortSignal, progress: (value: ImportProgress) => void) {
    const verified = new Set<string>()
    for (const [index, { asset, receipt }] of candidates.entries()) {
        check(signal)
        progress({ phase: 'Verifying', done: index, total: candidates.length })
        const local = await localPhoto(asset, signal)
        if (!local || local.info.pairedVideoAsset || local.digest !== receipt.digest || local.file.size !== receipt.size) continue
        check(signal)
        const copy = await readImportedPhoto(account(), receipt.id, receipt.size, signal)
        if (await digest(new Uint8Array(copy)) === receipt.digest) verified.add(version(asset))
    }
    progress({ phase: 'Verifying', done: candidates.length, total: candidates.length })
    return verified
}

export async function cleanupIds(verified: Set<string>, signal: AbortSignal) {
    const access = await Photos.getPermissionsAsync(false, ['photo'])
    if (!access.granted || access.accessPrivileges !== 'all') return []
    const current = await inventory(signal)
    check(signal)
    return olderPhotos(current).filter(asset => verified.has(version(asset))).map(asset => asset.id)
}
