import { ServiceActions } from '../features/applications/ServiceActions'
import { PushConsent } from '../features/applications/PushConsent'
import { useEffect, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import { useIsFocused } from '@react-navigation/native'
import { Text } from '../components/LocalizedText'
import { GlassCard, InlineNotice, PillButton, Screen, SectionTitle } from '../components/ui'
import { loadOverview, verifyService } from '../features/applications/api'
import { personal, releasePath } from '../features/applications/model'
import { useAppTheme } from '../theme/context'
import type { AppSettings } from '../types'

type Props = {
    settings: AppSettings; alerts: boolean; deployment?: string
    openWebsite?: (path: string) => void; onOpenVms: () => void
}

const stamp = (time: string) => Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString() : 'Time unavailable'

export function ApplicationsScreen(props: Props) {
    const s = props.settings
    if (!personal(s)) return <Screen title='Applications'>
        <InlineNotice tone='info' message='Switch to your own personal workspace to monitor applications.' />
        {props.alerts && props.openWebsite && <PillButton label='All notifications on web' onPress={() => props.openWebsite?.('/notifications')} />}
    </Screen>
    return <Applications key={JSON.stringify([s.userId,s.authToken,s.apiBaseUrl,s.selectedOrganizationId,props.deployment])} {...props} />
}

function Applications({ settings, alerts, deployment, openWebsite, onOpenVms }: Props) {
    const theme = useAppTheme()
    const focused = useIsFocused()
    const [foreground,setForeground] = useState(AppState.currentState === 'active')
    const [data,setData] = useState<Awaited<ReturnType<typeof loadOverview>>>()
    const [refresh,setRefresh] = useState(0)
    const [busy,setBusy] = useState(false)
    const [checking,setChecking] = useState('')
    const [checked,setChecked] = useState<{ id: string; message: string }>()
    const [receipt,setReceipt] = useState('')
    const [pinned,setPinned] = useState(deployment)
    const [opened,setOpened] = useState('')
    const [onlyAlerts,filter] = useState(alerts)
    const probe = useRef<AbortController | null>(null)
    useEffect(() => {
        const listener = AppState.addEventListener('change',state => setForeground(state === 'active'))
        return () => listener.remove()
    },[])
    useEffect(() => {
        if (!focused || !foreground) return
        setChecking('')
        return () => { probe.current?.abort(); probe.current = null }
    },[focused,foreground])
    useEffect(() => {
        if (!focused || !foreground) return
        const controller = new AbortController()
        let timer: ReturnType<typeof setTimeout>
        async function update() {
            setBusy(true)
            const page = await loadOverview(settings,controller.signal)
            if (controller.signal.aborted) return
            setData(page)
            setBusy(false)
            timer = setTimeout(() => void update(),60000)
        }
        void update()
        return () => { controller.abort(); clearTimeout(timer) }
    },[settings,focused,foreground,refresh])

    async function verify(id: string) {
        if (probe.current || !focused || !foreground) return
        const controller = new AbortController()
        probe.current = controller
        setChecking(id)
        setChecked(undefined)
        try {
            const result = await verifyService(settings,id,controller.signal)
            if (!controller.signal.aborted) setChecked({ id, message: [
                'Docker ' + result.state, stamp(result.checked), result.streak + ' consecutive failures', result.restarts + ' restarts',
            ].join(' · ') })
        } catch {
            if (!controller.signal.aborted) setChecked({ id, message: 'Health unavailable. Check the Docker health check or retry in 20 seconds.' })
        } finally {
            if (probe.current === controller) { probe.current = null; setChecking('') }
        }
    }

    const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8 }
    const meta = { color: theme.textMuted, fontSize: 13, lineHeight: 20 }
    const list = [...(data?.services || [])].sort((a,b) => Number(b.id === pinned) - Number(a.id === pinned))
    const issues = data?.alerts || []
    return <Screen title={onlyAlerts ? 'Service alerts' : 'Applications'} subtitle='Personal workspace · Updates every minute'
        refreshing={busy} onRefresh={() => setRefresh(n=>n+1)}>
        <View style={row}>
            <PillButton small label={'Services · '+list.length} tone={onlyAlerts?'default':'accent'} onPress={()=>filter(false)} />
            <PillButton small label={'Alerts · '+issues.length} tone={onlyAlerts?'accent':'default'} onPress={()=>filter(true)} />
            <PillButton small label='Machines' onPress={onOpenVms} />
        </View>
        {!!receipt && <InlineNotice tone='info' message={receipt} />}
        {!!data?.missing.length && <InlineNotice message={'Unavailable · '+data.missing.join(', ') + '. Pull down to retry.'} />}
        {!data && <InlineNotice tone='info' message='Checking deployments and recovery…' />}
        {onlyAlerts ? <>
            <PushConsent settings={settings} />
            {data && !issues.length && !data.missing.length && <InlineNotice tone='success' message='No service alerts.' />}
            {issues.map((item,index)=><GlassCard key={item.vm+index}>
                <SectionTitle title={item.vm} body={item.message} />
                {item.deployment && list.some(s=>s.id===item.deployment) && <PillButton small label='Open service controls'
                    onPress={()=>{setPinned(item.deployment); setOpened(item.deployment || ''); filter(false)}} />}
                <PillButton small label={item.path==='/vms'?'View machines':'Review on web'}
                    onPress={()=>item.path==='/vms'?onOpenVms():openWebsite?.(item.path)} />
            </GlassCard>)}
            <PillButton label='All notifications on web' onPress={()=>openWebsite?.('/notifications')} />
        </> : <>
            {data && !list.length && !data.missing.includes('Launches') &&
                <InlineNotice tone='info' message='No recent launches. Deploy a repository from the dashboard to get started.' />}
            {data && deployment && !list.some(s=>s.id===deployment) &&
                <InlineNotice tone='info' message='This deployment is no longer in the recent list.' />}
            {list.map(s=><GlassCard key={s.key}>
                <SectionTitle eyebrow={s.vm} title={s.service} body={s.revision ? [s.repo,s.branch,s.environment,s.revision].join(' · ') : undefined} />
                <Text style={{ color:s.failed?theme.danger:theme.text }}>Last launch · {s.status} · {stamp(s.launched)}</Text>
                <Text style={meta}>{s.policy ? ['Recovery '+(s.policy.enabled?'on':'off'),s.policy.outcome,
                    stamp(s.policy.checked),s.policy.failures+' failures',s.policy.restarts+' restarts'].join(' · ') :
                    data?.missing.includes('Monitoring')?'Recovery unavailable':'No recovery policy reported'}</Text>
                {checked?.id===s.id && <Text accessibilityLiveRegion='polite' style={meta}>{checked.message}</Text>}
                <View style={row}>
                    {s.canVerify && <PillButton small disabled={!!checking} label={checking===s.id?'Checking…':'Check health'} onPress={()=>void verify(s.id)} />}
                    <PillButton small label='Activity' onPress={()=>openWebsite?.('/agent-activity?service='+s.id)} />
                    <PillButton small label={opened===s.id?'Close controls':'Manage service'} onPress={()=>setOpened(opened===s.id?'':s.id)} />
                    {!!s.prior && !s.plans.length && <PillButton small label='Review rollback on web' onPress={()=>openWebsite?.(releasePath(s.prior,s.vm,s.service))} />}
                </View>
                {opened===s.id && focused && foreground && <ServiceActions key={JSON.stringify([s.id,s.plans])}
                    service={s} settings={settings} onStart={()=>setReceipt(s.key+' · Change requested. Check deployment history if interrupted.')}
                    onResult={message=>{setReceipt(message); setOpened(''); setRefresh(n=>n+1)}} />}
            </GlassCard>)}
            <PillButton label='Review releases on web' onPress={()=>openWebsite?.(releasePath())} />
            <Text style={meta}>The browser may ask you to sign in. Check the account and machine before confirming any release change.</Text>
        </>}
    </Screen>
}
