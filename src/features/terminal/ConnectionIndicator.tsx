import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Power } from 'lucide-react-native'
import Svg, { Circle, Path } from 'react-native-svg'
import { Text } from '../../components/LocalizedText'
import { useAppTheme } from '../../theme/context'
import type { TerminalChannel } from './channel'

const arcs = ['M9 16a4 4 0 0 1 6 0', 'M6.5 13a8 8 0 0 1 11 0', 'M4 10a11 11 0 0 1 16 0']

function Reconnecting() {
    const theme = useAppTheme()
    const [phase, setPhase] = useState(0)
    useEffect(() => {
        const timer = setInterval(() => setPhase(value => (value + 1) % 4), 600)
        return () => clearInterval(timer)
    }, [])
    const bars = (phase + 1) % 4
    return <View accessible accessibilityLabel='Reconnecting to console' accessibilityRole='progressbar'>
        <Svg width={20} height={20} viewBox='0 0 24 24' style={{ transform: [{ translateY: -2 }] }}>
            {arcs.map((d, index) => <Path key={d} d={d} fill='none' stroke={index < bars ? '#e02020' : theme.surfaceBorder} strokeWidth={2} strokeLinecap='round' />)}
            <Circle cx={12} cy={19} r={1.5} fill='#e02020' />
        </Svg>
    </View>
}

function Startup({ estimate }: { estimate: number }) {
    const theme = useAppTheme()
    const [now, setNow] = useState(Date.now)
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [])
    const seconds = Math.ceil((estimate - now) / 1000)
    return <View accessible accessibilityRole='progressbar' accessibilityLabel='Starting VM'
        accessibilityValue={{ text: seconds > 0 ? `About ${seconds} seconds remaining` : 'Still starting' }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.backgroundRaised, borderRadius: 22, padding: 10 }}>
        <View style={{ alignItems: 'center', justifyContent: 'center', width: 30, height: 30 }}>
            <ActivityIndicator size='large' color={theme.success} style={{ position: 'absolute', transform: [{ scale: 0.82 }] }} />
            <Power size={14} color={theme.text} />
        </View>
        {seconds > 0 && <Text style={{ color: theme.text, fontVariant: ['tabular-nums'], paddingRight: 4 }}>≈ {seconds}s</Text>}
    </View>
}

export function ConnectionIndicator({ channel }: { channel: TerminalChannel }) {
    const estimate = channel.startupEstimate
    return <View pointerEvents='none' style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
        {estimate ? <Startup estimate={estimate} /> : channel.reconnecting ? <Reconnecting /> : <ActivityIndicator />}
    </View>
}
