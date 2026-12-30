import { useState } from 'react'
import { View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { PillButton, InlineNotice } from '../components/ui'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'
import { saveUsageThreshold, type loadAccountSubscription } from '../lib/account-system-tools'
import { thresholds, usageBuckets, type Group, type Period } from '../lib/mobile-usage'

type Props = {
    mode: string
    setMode: (mode: string) => void
    data: Awaited<ReturnType<typeof loadAccountSubscription>>
    settings: AppSettings
    visible?: AbortSignal | null
    reload: () => void
    quotaNames: Record<string,string>
}
const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 6, alignItems: 'center' as const }
const groupNames: Group[] = ['platform','model','member','project']
const periods: Period[] = ['24h','7d','30d']
export function MobileUsage({ mode, setMode, data, settings, visible, reload, quotaNames }: Props) {
    const theme = useAppTheme()
    const [period, setPeriod] = useState<Period>('24h')
    const [group, setGroup] = useState<Group>('platform')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [expanded, setExpanded] = useState(false)
    const muted = { color:theme.textMuted, fontSize:13 }
    const text = { color:theme.text, fontWeight:'600' as const }
    const summary = usageBuckets(data.runs ?? [],group,period,Date.now())
    const peak = Math.max(1,...summary.bars.map(item=>item.tokens))
    function date(at: number) {return new Date(at).toISOString().slice(period==='24h'?11:5,period==='24h'?16:10)}
    async function update(value: number) {
        if (!visible || visible.aborted || busy) return
        setBusy(true); setError('')
        try {
            await saveUsageThreshold(settings,value,visible)
            if (!visible.aborted) reload()
        } catch {
            if (!visible.aborted) setError('Could not save the alert. Refresh to try again.')
        } finally {setBusy(false)}
    }
    return <>
        <View style={row}>{['Overview','Analytics','Alerts'].map(item=>
            <PillButton key={item} small tone={mode===item?'accent':'default'} label={item} onPress={()=>setMode(item)}/>)}</View>
        {mode==='Analytics' && (data.runs===null ? <InlineNotice message='Usage history unavailable.'/> : <>
            <View style={row}>{periods.map(item=><PillButton key={item} small label={item} tone={period===item?'accent':'default'} onPress={()=>setPeriod(item)}/>)}</View>
            <Text style={text}>{summary.total.toLocaleString()} AI tokens</Text>
            {!!summary.groups.length && <>
                <View style={{height:98,flexDirection:'row',gap:3,alignItems:'flex-end',borderBottomWidth:1,borderColor:theme.surfaceBorder}}>
                    {summary.bars.map(bar=><View key={bar.at} accessible accessibilityLabel={date(bar.at)+' UTC · '+bar.tokens+' tokens'}
                        style={{ flex:1,height:bar.tokens ? Math.max(2,96*bar.tokens/peak) : 0,borderTopLeftRadius:4,borderTopRightRadius:4,backgroundColor:theme.accent }}/>)}
                </View>
                <View style={[row,{justifyContent:'space-between'}]}><Text style={muted}>{date(summary.bars[0].at)}</Text><Text style={muted}>UTC</Text><Text style={muted}>{date(summary.bars[summary.bars.length-1].at)}</Text></View>
                <View style={row}>{groupNames.map(item=><PillButton key={item} small label={item[0].toUpperCase()+item.slice(1)}
                    tone={group===item?'accent':'default'} onPress={()=>{setGroup(item); setExpanded(false)}}/>)}</View>
                {summary.groups.slice(0,expanded?undefined:5).map(([name,item])=><View key={name} style={[row,{justifyContent:'space-between'}]}>
                    <Text style={text}>{name}</Text><Text style={muted}>{item.tokens.toLocaleString()}{item.costKnown?' · ≈ '+item.cost.toFixed(2)+' kr':''}</Text>
                </View>)}
                {summary.groups.length>5 && <PillButton label={expanded?'Show less':'Show all'} onPress={()=>setExpanded(!expanded)} small/>}
            </>}
            {!summary.groups.length && <Text style={muted}>No token readings in this period.</Text>}
            {summary.partial && <Text style={muted}>Some runs have incomplete token counts.</Text>}
        </>)}
        {mode==='Alerts' && <>
            <Text style={text}>Notify me at {data.alertThreshold===null?'—':data.alertThreshold?data.alertThreshold+'%':'Off'}</Text>
            {data.alertThreshold!==null && !settings.impersonationToken && !settings.impersonatingUserId &&
                <View style={row}>{thresholds.map(value=><PillButton key={value} small label={value?value+'%':'Off'}
                    tone={data.alertThreshold===value?'accent':'default'} disabled={busy} onPress={()=>void update(value)}/>)}</View>}
            {!!error && <InlineNotice message={error}/>}
            {data.alerts.slice(0,5).map(item=><View key={item.id}>
                <Text style={text}>{item.key==='monthlyNok'?'Monthly spending':quotaNames[item.key]||item.key} · {item.used} / {item.limit}</Text>
                <Text style={muted}>{new Date(item.time).toLocaleString()}</Text>
            </View>)}
            {!data.alerts.length && <Text style={muted}>{data.alertThreshold===null?'Alerts unavailable.':'No recent alerts.'}</Text>}
        </>}
    </>
}
