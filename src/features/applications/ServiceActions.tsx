import { useEffect, useRef, useState } from 'react'
import { TextInput, View } from 'react-native'
import { Text } from '../../components/LocalizedText'
import { PillButton } from '../../components/ui'
import { useAppTheme } from '../../theme/context'
import type { AppSettings } from '../../types'
import { applyRelease, delivery, sample, checkDomain, checkRoute, domains, investigate, routes, type Domain, type Route } from './api'
import type { Plan, Service } from './model'

type Props = {
    service: Service
    settings: AppSettings
    onStart: () => void
    onResult: (message: string) => void
}

export function ServiceActions({ service:s, settings, onStart, onResult }: Props) {
    const theme = useAppTheme()
    const [busy, setBusy] = useState(false)
    const [message, show] = useState('')
    const [report, setReport] = useState('')
    const [sites, setSites] = useState<Route[]>()
    const [selected, select] = useState<{ route: Route; domains: Domain[] }>()
    const [plan, review] = useState<Plan>()
    const [phrase, type] = useState('')
    const [verify, setVerify] = useState('')
    const pending = useRef<AbortController | null>(null)
    useEffect(()=>()=>pending.current?.abort(),[])

    async function run(task: (signal: AbortSignal) => Promise<string>, release = false) {
        if (pending.current) return
        const controller = new AbortController()
        pending.current = controller
        setBusy(true)
        show('')
        try {
            const message = await task(controller.signal)
            if (!controller.signal.aborted) {
                if (release) onResult(message)
                else show(message)
            }
        } catch {
            if (!controller.signal.aborted) {
                if (release) onResult('Change unconfirmed. Check launch history and health before trying again.')
                else show('Result unavailable. Refresh before retrying. Incident reports are limited to one per 20 seconds.')
            }
        } finally {
            pending.current = null
            if (!controller.signal.aborted) setBusy(false)
        }
    }
    const body = { color:theme.text, lineHeight:21 }
    const stack = { gap:10 }
    const row = { ...stack, flexDirection:'row' as const, flexWrap:'wrap' as const }
    const expected = plan && plan.action+' '+s.vm
    return <View style={stack}>
        <View style={row}>
            <PillButton small disabled={busy} label='Investigate · 6h' onPress={()=>void run(async signal=>{
                setReport('')
                setReport(await investigate(settings,s.id,signal))
                return ''
            })} />
            {s.canVerify && <PillButton small disabled={busy} label='Sample container'
                onPress={()=>void run(signal=>sample(settings,s.id,signal))} />}
            <PillButton small disabled={busy} label='Launch history'
                onPress={()=>void run(signal=>delivery(settings,s.id,signal))} />
            <PillButton small disabled={busy} label='VM domains' onPress={()=>void run(async signal=>{
                setSites(undefined)
                select(undefined)
                setVerify('')
                setSites(await routes(settings,s.vm,signal))
                return ''
            })} />
            {s.plans.map(p=><PillButton small key={p.action} disabled={busy}
                label={p.action==='rollback'?'Review rollback':'Review production update'}
                onPress={()=>{ review(p); type('') }} />)}
        </View>
        {busy && <Text style={body}>Waiting for the server…</Text>}
        {!!message && <Text selectable accessibilityLiveRegion='polite' style={body}>{message}</Text>}
        {plan && <View style={stack}>
            <Text selectable style={body}>{s.key} · {s.environment}{'\n'}{s.repo} · {s.branch}{'\n'}
                Current {plan.from}{'\n'}Target {plan.revision}{'\n'}
                {plan.action==='rollback'?'Restart with retained image '+plan.image+'. Data, volumes and Git checkout stay unchanged.':
                    'Rebuild and replace the running production service at this exact revision.'}</Text>
            <Text style={body}>Type {expected} to confirm</Text>
            <TextInput accessibilityLabel='Release confirmation' autoCorrect={false} autoCapitalize='none'
                style={{ ...body,borderColor:theme.textMuted,borderWidth:1,padding:10,borderRadius:10 }}
                value={phrase} onChangeText={type} editable={!busy} />
            <View style={row}>
                <PillButton small disabled={busy || phrase!==expected} label={plan.action==='rollback'?'Roll back now':'Deploy now'}
                    onPress={()=>void run(async signal=>{
                        review(undefined)
                        type('')
                        onStart()
                        const receipt = await applyRelease(settings,plan,phrase,signal)
                        return s.key+' · Deployment '+receipt+' passed health checks.'
                    },true)} />
                <PillButton small label='Cancel' disabled={busy} onPress={()=>{review(undefined); type('')}} />
            </View>
        </View>}
        {!!report && <Text selectable style={body}>{report}</Text>}
        {sites && <Text style={body}>{sites.length?'All HTTP routes on '+s.vm+' · Check the guest port before verifying.':'No supported HTTP routes on this VM.'}</Text>}
        {sites?.map(route=><View style={stack} key={route.routeId}>
            <Text selectable style={body}>{route.hostname} · Port {route.port}</Text>
            {route.manage && <View style={row}>
                <PillButton small disabled={busy} label='Check HTTPS' onPress={()=>void run(signal=>checkRoute(settings,route,signal))} />
                {!s.vm.startsWith('preview-') && <PillButton small disabled={busy} label='Custom domains' onPress={()=>void run(async signal=>{
                    setVerify('')
                    select(undefined)
                    select({route,domains:await domains(settings,route,signal)})
                    return ''
                })} />}
            </View>}
            {selected?.route===route && !selected.domains.length && <Text style={body}>No custom domains.</Text>}
            {selected?.route===route && selected.domains.map(d=><View key={d.hostname} style={stack}>
                <Text selectable style={body}>{d.hostname} · {d.active?'Verified':'Pending'}{'\n'}{d.reason}{'\n'}
                    TXT _hanasand.{d.hostname}{'\n'}{d.token}{'\n'}CNAME target {route.hostname}</Text>
                {d.active && <PillButton small disabled={busy} label='Check custom HTTPS'
                    onPress={()=>void run(signal=>checkDomain(settings,route,d,'https',signal))} />}
                {verify===d.hostname ? <>
                    <Text style={body}>Checking DNS can activate public traffic for {d.hostname} or suspend it if records fail.</Text>
                    <PillButton small disabled={busy} label='Confirm DNS check' onPress={()=>void run(async signal=>{
                        setVerify('')
                        select(undefined)
                        const result = await checkDomain(settings,route,d,'verify',signal)
                        select({route,domains:await domains(settings,route,signal)})
                        return result
                    })} />
                    <PillButton small disabled={busy} label='Cancel' onPress={()=>setVerify('')} />
                </> : <PillButton small disabled={busy} label='Verify DNS' onPress={()=>setVerify(d.hostname)} />}
            </View>)}
        </View>)}
    </View>
}
