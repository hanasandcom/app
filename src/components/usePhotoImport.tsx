import AsyncStorage from '@react-native-async-storage/async-storage'
import { useIsFocused } from '@react-navigation/native'
import * as Photos from 'expo-media-library'
import { useEffect, useRef, useState } from 'react'
import { Alert, AppState, Pressable, Text, View } from 'react-native'
import { X } from 'lucide-react-native'
import { cleanupIds, importPhotos, importScope, verifyCleanup, type ImportProgress } from '../lib/photo-import'
import type { AppSettings } from '../types'
import { useAppTheme } from '../theme/context'

function confirm(title: string, body: string, yes: string, destructive = false) {
    return new Promise<boolean>(resolve => Alert.alert(title, body, [
        { text: 'No thanks', style: 'cancel', onPress: () => resolve(false) },
        { text: yes, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }))
}

export function usePhotoImport(settings: AppSettings, refresh: () => void) {
    const focused = useIsFocused()
    const latest = useRef({ settings, refresh })
    latest.current = { settings, refresh }
    const [progress, setProgress] = useState<ImportProgress>()
    const [enabled, setEnabled] = useState(false)
    const visible = useRef(false)
    const run = useRef<AbortController | null>(null)
    const eligible = focused && !!settings.userId && !!settings.authToken && !settings.impersonatingUserId && !settings.impersonationToken
    function stop() {
        run.current?.abort()
        run.current = null
        setProgress(undefined)
    }
    async function start(access: Photos.PermissionResponse, manual?: () => void, force = false) {
        if (!eligible || !visible.current || AppState.currentState === 'background' || !access.granted || run.current) return
        const controller = new AbortController()
        run.current = controller
        const { signal } = controller
        const account = () => {
            const current = latest.current.settings
            if (signal.aborted || current.userId !== settings.userId || current.cdnBaseUrl !== settings.cdnBaseUrl ||
                current.apiBaseUrl !== settings.apiBaseUrl || current.impersonatingUserId || current.impersonationToken) throw new Error('Account changed')
            return current
        }
        const active = () => !signal.aborted && run.current === controller && AppState.currentState !== 'background'
        const report = (value: ImportProgress) => { if (active()) setProgress(value) }
        let cleaning = false
        try {
            const scope = await importScope(settings)
            const preference = await AsyncStorage.getItem(scope)
            if (!active()) return
            let auto = preference === 'yes'
            if (force || preference === null) {
                auto = await confirm('Automatically import photos?', 'Upload accessible photos privately to your Hanasand account whenever you open Images. This may use mobile data and download photos from iCloud. Live Photos import as stills.', 'Import automatically')
                if (!active()) return
                await AsyncStorage.setItem(scope, auto ? 'yes' : 'no')
            }
            if (!active()) return
            setEnabled(auto)
            if (!auto || (manual && preference === 'yes' && !force)) { manual?.(); return }
            const result = await importPhotos(scope, account, signal, report)
            if (!active()) return
            setProgress(undefined)
            if (result.imported) latest.current.refresh()
            if (result.skipped) {
                Alert.alert('Import incomplete', `${result.imported} imported. ${result.skipped} unavailable or unsupported. No photos were removed.`)
                return
            }
            if (!result.imported || !result.candidates.length || access.accessPrivileges !== 'all') return
            if ((await Photos.getPermissionsAsync(false, ['photo'])).accessPrivileges !== 'all' || !active()) return
            const review = await confirm('Import complete', 'Keep your newest 500 photos and check older imports for removal from Photos? Verification downloads the older copies and may use mobile data. You’ll confirm before anything is deleted.', 'Check older photos')
            if (!review || !active()) return
            cleaning = true
            const verified = await verifyCleanup(result.candidates, account, signal, report)
            const ids = await cleanupIds(verified, signal)
            if (!active()) return
            setProgress(undefined)
            if (!ids.length) { Alert.alert('No photos to remove', 'No older photos could be verified for removal.'); return }
            const remove = await confirm(`Delete ${ids.length} older photo${ids.length === 1 ? '' : 's'}?`, 'These copies match your Hanasand library. Deleting from Photos also removes them from iCloud Photos and synced devices. Your newest 500 will stay.', 'Delete from Photos', true)
            if (!remove || !active()) return
            const allowed = new Set(await cleanupIds(verified, signal))
            if (!active()) return
            if (ids.some(id => !allowed.has(id))) { Alert.alert('Library changed', 'No photos were removed.'); return }
            account()
            if (!await Photos.deleteAssetsAsync(ids)) throw new Error('Removal cancelled')
        } catch {
            if (active()) {
                latest.current.refresh()
                if (cleaning) Alert.alert('Cleanup stopped', 'Your imported copies are still in Hanasand.')
                else Alert.alert('Photo import stopped', 'Your saved uploads are still in Hanasand. Open Images again to check for remaining photos.')
            }
        } finally {
            if (run.current === controller) { run.current = null; setProgress(undefined) }
        }
    }
    useEffect(() => {
        setEnabled(false)
        if (!eligible) return
        visible.current = true
        let current = true
        const open = () => {
            void Photos.getPermissionsAsync(false, ['photo']).then(access => {
                if (current && access.granted && AppState.currentState === 'active') void start(access)
            }).catch(() => {})
        }
        if (AppState.currentState === 'active') open()
        let background = AppState.currentState === 'background'
        const listener = AppState.addEventListener('change', state => {
            if (state === 'background') { background = true; stop() }
            if (state === 'active' && background) { background = false; open() }
        })
        return () => { visible.current = false; current = false; listener.remove(); stop() }
    }, [eligible, settings.userId, settings.apiBaseUrl, settings.cdnBaseUrl])
    async function disable() {
        stop()
        await AsyncStorage.setItem(await importScope(settings), 'no')
        setEnabled(false)
    }
    return { progress, stop, enabled, disable, start }
}

export function ImportBar({ progress, stop }: { progress: ImportProgress, stop: () => void }) {
    const theme = useAppTheme()
    const { phase, done, total } = progress
    return <View style={{ backgroundColor: theme.surface, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, gap: 7 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: theme.text, fontSize: 14, fontVariant: ['tabular-nums'] }}>{total ? `${phase} · ${done} of ${total}` : 'Checking photos…'}</Text>
            <Pressable accessibilityRole='button' accessibilityLabel='Stop photo import' hitSlop={10} onPress={stop}><X size={18} color={theme.text} /></Pressable>
        </View>
        {!!total && <View accessibilityRole='progressbar' accessibilityLabel={phase} accessibilityValue={{ min: 0, now: done, max: total }}
            style={{ height: 4, borderRadius: 2, backgroundColor: theme.surfaceBorder }}>
            <View style={{ width: `${100 * done / total}%`, height: 4, borderRadius: 2, backgroundColor: theme.accentAlt }} />
        </View>}
    </View>
}
