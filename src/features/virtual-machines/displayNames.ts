import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useState } from 'react'
import type { AppSettings } from '../../types'

const listeners = new Set<() => void>()
export function useVmDisplayNames(settings: AppSettings) {
    const key = 'vm-names:' + JSON.stringify([settings.apiBaseUrl, settings.userId, settings.impersonatingUserId, settings.selectedOrganizationId])
    const [snapshot, setSnapshot] = useState<{ key: string; names: Map<string, string> }>()
    useEffect(() => {
        let generation = 0
        const refresh = () => {
            const token = ++generation
            void AsyncStorage.getItem(key).then(value => {
                const names = new Map<string, string>(JSON.parse(value || '[]'))
                if (token === generation) setSnapshot({ key, names })
            }).catch(() => {})
        }
        listeners.add(refresh)
        refresh()
        return () => { generation++; listeners.delete(refresh) }
    }, [key])
    return {
        label: (name: string) => snapshot?.key === key && snapshot.names.get(name) || name,
        rename: async (name: string, label: string) => {
            const names = new Map<string, string>(JSON.parse(await AsyncStorage.getItem(key) || '[]'))
            if (label === name) names.delete(name)
            else names.set(name, label)
            await AsyncStorage.setItem(key, JSON.stringify([...names]))
            listeners.forEach(refresh => refresh())
        },
    }
}
