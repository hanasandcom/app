import { Cpu, MemoryStick } from 'lucide-react-native'
import { View } from 'react-native'
import { Text } from '../../components/LocalizedText'

function tierColor(amount: number, resource: 'cpu' | 'memory') {
    const tiers = resource === 'cpu'
        ? ['#42ae62', '#4594e8', '#c5a927', '#dc7d2c', '#cf4b54', '#975acb']
        : ['#78d28e', '#77b8f3', '#ead66b', '#f3ae6c', '#e88389', '#bf98e9']
    if (amount <= 3) return tiers[0]
    if (amount <= 7) return tiers[1]
    if (amount <= 15) return tiers[2]
    if (amount <= 32) return tiers[3]
    if (amount <= 63) return tiers[4]
    return tiers[5]
}

function memoryGiB(value: string | null | undefined) {
    const amount = Number.parseFloat(value || '')
    if (!Number.isFinite(amount)) return 0
    const unit = (value || '').replace(/[\d.\s]/g, '').toLowerCase()
    if (unit.startsWith('t')) return amount * 1024
    if (unit.startsWith('m')) return amount / 1024
    if (unit.startsWith('k')) return amount / (1024 * 1024)
    if (unit.startsWith('b') && !unit.startsWith('g')) return amount / (1024 ** 3)
    return amount
}

export function VmResourcePills({ cpu, memory }: { cpu: string | null | undefined; memory: string | null | undefined }) {
    const cpuColor = tierColor(Number.parseFloat(cpu || ''), 'cpu')
    const memoryColor = tierColor(memoryGiB(memory), 'memory')
    const memoryLabel = (() => {
        const raw = memory?.trim() || ''
        const match = raw.match(/^([\d.]+)\s*([a-z]*)$/i)
        if (!match) return raw || '—'
        const amount = Number(match[1]), unit = match[2].toLowerCase()
        if (!Number.isFinite(amount)) return raw
        if (unit.startsWith('t')) return `${amount * 1024}GB`
        if (unit.startsWith('m')) return `${amount / 1024}GB`
        if (unit.startsWith('k')) return `${amount / (1024 * 1024)}GB`
        return `${amount}GB`
    })()
    const pill = (color: string) => ({ flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8, backgroundColor: `${color}20`, borderWidth: 1, borderColor: `${color}55` })
    return <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
        <View accessibilityLabel={`${cpu || 'Unknown'} CPU`} style={pill(cpuColor)}><Cpu size={12} color={cpuColor} /><Text style={{ color: cpuColor, fontSize: 11 }}>{cpu || '?'} CPU</Text></View>
        <View accessibilityLabel={`${memory || 'Unknown'} memory`} style={pill(memoryColor)}><MemoryStick size={12} color={memoryColor} /><Text style={{ color: memoryColor, fontSize: 11 }}>{memoryLabel}</Text></View>
    </View>
}
