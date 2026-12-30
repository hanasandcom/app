import { useEffect, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { Text } from '../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton, Screen } from '../components/ui'
import { useScreenRefresh } from '../components/useScreenRefresh'
import { useVisibleSignal } from '../hooks/useVisibleRequests'
import { useAppTheme } from '../theme/context'
import { loadInventory } from '../features/virtual-machines/api'
import { accountEvents, workspaceOperations, type Operation } from '../lib/mobile-operations'
import type { AppSettings } from '../types'

const labels = { timeline:'Timeline', deployments:'Deployments', infrastructure:'Infrastructure' }
type Props = {
    settings: AppSettings
    tool: keyof typeof labels
    onOpenVms: () => void
    onViewAiLogs: (service?: string) => void
    onResume?: (id: string) => void
    onApplications?: () => void
    onWebsite?: (path: string) => void
}
const row = { flexDirection:'row' as const, flexWrap:'wrap' as const, gap:8 }
export function OperationsScreen({settings,tool,onOpenVms,onViewAiLogs,onResume,onApplications,onWebsite}: Props) {
    const theme = useAppTheme()
    const muted = {color:theme.textMuted,fontSize:13}
    const text = {color:theme.text,fontWeight:'600' as const}
    const signal = useVisibleSignal()
    const [revision,setRevision] = useState(0)
    const [records,setRecords] = useState<Operation[]>([])
    const [hosts,setHosts] = useState<Awaited<ReturnType<typeof loadInventory>>['value']>([])
    const [error,setError] = useState('')
    const [loading,setLoading] = useState(true)
    const [filter,setFilter] = useState('All')
    const [limit,setLimit] = useState(12)
    const reload = ()=>setRevision(value=>value+1)
    const refresh = useScreenRefresh(loading,false,reload)
    useEffect(()=>{
        if (!signal || signal.aborted) return
        const controller = new AbortController()
        const cancel = ()=>controller.abort()
        signal.addEventListener('abort',cancel)
        setLoading(true)
        setError('')
        async function load() {
            if (tool==='infrastructure') {
                const result = await loadInventory(settings,controller.signal)
                if (!controller.signal.aborted) setHosts(result.value.filter(vm=>!vm.deleted_at))
                return
            }
            const [workspace,account] = await Promise.allSettled([workspaceOperations(settings,controller.signal),
                tool==='timeline'?accountEvents(settings,controller.signal):Promise.resolve([])])
            if (controller.signal.aborted) return
            const missing = []
            if (workspace.status==='rejected') missing.push('AI workspace')
            else if (!workspace.value.hasDeployments) missing.push('Deployments')
            if (account.status==='rejected') missing.push('Account activity')
            if (missing.length) setError('Unavailable · '+missing.join(', '))
            const items = [...(workspace.status==='fulfilled'?workspace.value.items:[]),...(account.status==='fulfilled'?account.value:[])]
            setRecords(items.filter(r=>Number.isFinite(Date.parse(r.time)) && (tool==='timeline'||r.kind==='Deploy'))
                .sort((a,b)=>Date.parse(b.time)-Date.parse(a.time)))
        }
        void load().catch(()=>{if (!controller.signal.aborted) {setHosts([]);setRecords([]);setError('Could not load this workspace. Pull to retry.')}})
            .finally(()=>{if (!controller.signal.aborted) setLoading(false)})
        return ()=>{signal.removeEventListener('abort',cancel);cancel()}
    },[signal,revision,tool])
    const filtered = records.filter(r=>filter==='All'||filter===r.kind)
    const names = [...new Set(hosts.map(vm=>vm.primary_host || 'Unassigned'))].sort()
    return <Screen title={labels[tool]} {...refresh}>
        {tool==='deployments' && onApplications && <PillButton label='Application health and alerts' onPress={onApplications}/>}
        {tool==='timeline' && <View style={row}>{['All','Chat','Deploy','Event'].map(item=>
            <PillButton key={item} label={item} small tone={filter===item?'accent':'default'} onPress={()=>{setFilter(item); setLimit(12)}}/>)}</View>}
        {loading && <ActivityIndicator accessibilityLabel='Loading activity' color={theme.accent}/>}
        {!!error && <InlineNotice message={error}/>}
        {tool==='infrastructure' && <>
            <PillButton label='Manage VMs and terminals' onPress={onOpenVms}/>
            {names.map(name=><GlassCard key={name} style={{gap:12}}>
                <Text style={text}>{name}</Text>
                {hosts.filter(vm=>(vm.primary_host || 'Unassigned')===name).map(vm=><View key={vm.name} style={{gap:4}}>
                    <Text style={text}>{vm.name} · {vm.status||'Unknown'}</Text>
                    <Text style={muted}>{[vm.type,vm.limits_cpu,vm.limits_memory,vm.failover_enabled && vm.failover_host && 'Standby · '+vm.failover_host].filter(Boolean).join(' · ')}</Text>
                </View>)}
            </GlassCard>)}
        </>}
        {tool!=='infrastructure' && filtered.slice(0,limit).map((r,i)=><GlassCard key={r.kind+r.time+i} style={{gap:8}}>
            <Text style={muted}>{r.kind} · {new Date(r.time).toLocaleString()}</Text>
            <Text style={text}>{r.title}</Text>
            {!!r.detail && <Text style={muted}>{r.detail}</Text>}
            {r.chat && onResume && <PillButton small label='Resume chat' onPress={()=>onResume(r.chat!)}/>}
            {r.service && <View style={row}>
                <PillButton small label='Logs' onPress={()=>onViewAiLogs(r.service)}/>
                <PillButton small label='Infrastructure' onPress={onOpenVms}/>
            </View>}
        </GlassCard>)}
        {filtered.length>limit && <PillButton label='Show more' onPress={()=>setLimit(limit+12)}/>}
        {!loading && !error && !filtered.length && !hosts.length && <Text style={muted}>No matching records.</Text>}
        {!!onWebsite && <PillButton small label={tool==='deployments'?'Open deployment controls on web':'Open on web'} onPress={()=>onWebsite('/'+tool)}/>}
    </Screen>
}
