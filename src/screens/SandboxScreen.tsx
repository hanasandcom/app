import { ReadRetry } from '../components/ReadRetry'
import { ScrollMore } from '../components/ScrollMore'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, AppState, Image, Keyboard, Modal, Pressable, View } from 'react-native'
import { useFocusEffect } from '@react-navigation/native'
import { randomUUID } from 'expo-crypto'
import { Activity, Globe, History, Play, Square, VenetianMask } from 'lucide-react-native'
import { Text } from '../components/LocalizedText'
import { VoiceTextInput } from '../components/VoiceTextInput'
import { LiveBrowser, type BrowserView } from '../components/LiveBrowser'
import type { AppSettings } from '../types'
import { GlassCard, InlineNotice, PillButton, Screen, SectionTitle } from '../components/ui'
import { useAppTheme } from '../theme/context'
import { appendSandboxHistory, refreshSandboxHistory, sandboxHistory, SandboxAccessError, sandboxBroker, sandboxCommands, sandboxFrame, sandboxOverview, sandboxReport, sandboxTarget, triageTools } from '../lib/native-sandbox'

type Overview = Awaited<ReturnType<typeof sandboxOverview>>
type Capture = { name: string; title: string; image?: string }
const NativeSocket = WebSocket as unknown as new (url: string, protocols: undefined, options: { headers: Record<string, string> }) => WebSocket

export function SandboxScreen({ settings }: { settings: AppSettings }) {
    if (!settings.userId || !settings.authToken || settings.impersonationToken || settings.impersonatingUserId) {
        return <Screen title='Sandbox'><InlineNotice tone='info' message='Sign in with your own account to use Sandbox.' /></Screen>
    }
    return <SandboxViewport key={JSON.stringify([settings.userId, settings.authToken])} settings={settings} />
}

function SandboxViewport({ settings }: { settings: AppSettings }) {
    const theme = useAppTheme()
    const [data, setData] = useState<Overview | null>(null)
    const [loading, setLoading] = useState(false)
    const [paging, setPaging] = useState(false)
    const [pageError, setPageError] = useState(false)
    const [pulling, setPulling] = useState(false), [error, setError] = useState('')
    const [target, setTarget] = useState(''), [triage, setTriage] = useState(false)
    const [running, setRunning] = useState(false), [problem, setProblem] = useState('')
    const [preview, setPreview] = useState<BrowserView | null>(null)
    const [captures, setCaptures] = useState<Record<string, Capture>>({})
    const socket = useRef<WebSocket | null>(null), read = useRef<AbortController | null>(null)
    const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const heartbeat = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
    const [focus, setFocus] = useState<{ id: number; editable: boolean }>()
    const [report, setReport] = useState<Record<string, any> | null>(null)
    const [reportOpen, setReportOpen] = useState(false)
    const [reportError, setReportError] = useState('')
    const reportRead = useRef<AbortController | null>(null)
    const sessionId = useRef('')
    useEffect(() => () => { reportRead.current?.abort() }, [])
    async function openReport(id: string) {
        reportRead.current?.abort()
        const controller = new AbortController()
        reportRead.current = controller
        sessionId.current = id
        setReportOpen(true); setReport(null); setReportError('')
        const timer = setTimeout(() => controller.abort(), 15000)
        try {
            const result = await sandboxReport(settings, id, controller.signal)
            if (reportRead.current === controller) setReport(result)
        } catch {
            if (reportRead.current === controller) setReportError('Could not load this session summary. Open the run again to retry.')
        } finally { clearTimeout(timer) }
    }
    const attempt = useRef(0)
    const stop = useCallback(() => {
        attempt.current++
        const current = socket.current
        socket.current = null
        clearInterval(heartbeat.current); clearTimeout(timeout.current)
        if (current?.readyState === WebSocket.OPEN) current.send(JSON.stringify({ type: 'end' }))
        current?.close()
        setRunning(false); setPreview(null)
    }, [])
    const refresh = useCallback(async (manual = false, offset?: number) => {
        if (read.current && !manual) return
        read.current?.abort()
        const controller = new AbortController()
        read.current = controller
        setPulling(manual)
        setLoading(true)
        setPaging(offset !== undefined)
        const timer = setTimeout(() => controller.abort(), 15000)
        try {
            if (offset !== undefined) {
                const page = await sandboxHistory(settings, offset, controller.signal)
                if (read.current !== controller) return
                setData(current => current?.nextOffset === offset ? { ...current, ...appendSandboxHistory(current, page) } : current)
                setPageError(false)
            } else {
                const overview = await sandboxOverview(settings, controller.signal)
                if (read.current !== controller) return
                setData(current => current && !manual ? { ...overview, ...refreshSandboxHistory(current, overview) } : overview)
                if (manual) setPageError(false)
                setError('')
            }
        } catch (cause) {
            if (read.current !== controller) return
            if (cause instanceof SandboxAccessError) { stop(); setData(null); setCaptures({}); setPageError(false) }
            else if (offset !== undefined) { setPageError(true); return }
            setError(cause instanceof SandboxAccessError ? cause.message : 'Could not refresh Sandbox. Pull down to retry.')
        } finally {
            clearTimeout(timer)
            if (read.current === controller) { read.current = null; setPulling(false); setLoading(false); setPaging(false) }
        }
    }, [settings, stop])

    useFocusEffect(useCallback(() => {
        const update = () => { if (AppState.currentState === 'active') void refresh() }
        update()
        const listener = AppState.addEventListener('change', update)
        const timer = setInterval(update, 30_000)
        return () => { clearInterval(timer); listener.remove(); read.current?.abort(); read.current = null }
    }, [refresh]))
    useFocusEffect(useCallback(() => () => { stop(); setCaptures({}) }, [stop]))

    async function start() {
        if (socket.current) return
        Keyboard.dismiss()
        const address = sandboxTarget(target)
        if (!address) { setProblem('Enter a valid domain or HTTP(S) URL.'); return }
        setFocus(undefined)
        let latestFrame = 0
        const id = 'regular-' + randomUUID()
        sessionId.current = id
        const current = ++attempt.current
        const url = sandboxBroker + id
        let channel: WebSocket
        try {
            const { createDeviceProof } = await import('../lib/device-proof')
            const { proof } = await createDeviceProof(settings.authToken, 'GET', url.replace('wss:', 'https:'))
            if (current !== attempt.current || AppState.currentState !== 'active') return
            channel = new NativeSocket(url, undefined, {
                headers: { Authorization: 'Bearer ' + settings.authToken, id: settings.userId, origin: 'https://hanasand.com', dpop: proof },
            })
        } catch {
            if (current === attempt.current) setProblem('Could not connect to Sandbox. Try again.')
            return
        }
        socket.current = channel
        setRunning(true); setProblem(''); setCaptures({})
        function finish(reason = '') {
            if (socket.current !== channel) return
            stop(); setProblem(reason); void refresh(); void openReport(id)
        }
        timeout.current = setTimeout(() => finish('The browser took too long to start.'), 60_000)
        channel.onopen = () => {
            if (socket.current !== channel) return
            channel.send(JSON.stringify({ type: 'start', transport: 'frames', sessionId: id, ...address, width: 1024, height: 720,
                resumeToken: randomUUID(), profileTools: triage ? triageTools : [] }))
            heartbeat.current = setInterval(() => {
                if (channel.readyState === WebSocket.OPEN) channel.send(JSON.stringify({ type: 'ping' }))
            }, 10_000)
        }
        channel.onmessage = event => {
            if (socket.current !== channel || typeof event.data !== 'string') return
            let packet
            try { packet = JSON.parse(event.data) } catch { return }
            if (!packet || (packet.sessionId && packet.sessionId !== id)) return
            if (packet.type === 'error' || packet.type === 'navigation_error') {
                finish(String(packet.message || 'Unable to open this address.').slice(0, 240)); return
            }
            if (packet.type === 'ended') {
                finish(['quota_exhausted', 'concurrency_limit', 'launch_failed'].includes(packet.reason)
                    ? String(packet.reason).replaceAll('_', ' ') : '')
                return
            }
            if (packet.type === 'tool_capture') {
                const tool = triageTools.find(item => item.id === packet.id)
                if (!tool) return
                const image = typeof packet.image === 'string' && packet.image.startsWith('/9j/') && packet.image.length < 4_000_000 ? packet.image : undefined
                const capture = { name: tool.name, title: String(packet.error || packet.title || '').slice(0, 180), image }
                setCaptures(previous => ({ ...previous, [tool.id]: capture }))
                return
            }
            if (packet.type === 'input_focus' && Number.isSafeInteger(packet.inputId)) {
                setFocus({ id: packet.inputId, editable: packet.editable === true })
                return
            }
            const frame = sandboxFrame(id, packet)
            if (frame && Number.isSafeInteger(packet.frameSequence)) {
                if (packet.frameSequence <= latestFrame) return
                latestFrame = packet.frameSequence
            }
            if (frame) { clearTimeout(timeout.current); setPreview(frame) }
        }
        channel.onerror = () => finish('Could not connect to the isolated browser.')
        channel.onclose = () => finish('The browser connection closed.')
    }

    function send(event: object) {
        const channel = socket.current
        if (channel?.readyState === WebSocket.OPEN) {
            for (const command of sandboxCommands(event)) channel.send(JSON.stringify(command))
        }
    }

    const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10 }
    const muted = { color: theme.textMuted, fontSize: 13, lineHeight: 19 }
    return <Screen title='Sandbox' refreshing={pulling} onRefresh={() => void refresh(true)}>
        <GlassCard style={{ gap: 14 }}>
            {running ? <>
                {preview ? <LiveBrowser focus={focus} row={preview} theme={theme} send={send} norwegian={settings.language === 'nb'} />
                    : <View style={row}><ActivityIndicator color={theme.accent} /><Text style={muted}>Opening isolated browser…</Text></View>}
                <Pressable accessibilityRole='button' onPress={() => { const id = sessionId.current; stop(); void refresh(); if (id) void openReport(id) }}
                    style={{ ...row, minHeight: 44, justifyContent: 'center', backgroundColor: theme.surfaceStrong, borderRadius: 22 }}>
                    <Square size={16} color={theme.danger} /><Text style={{ color: theme.danger, fontWeight: '600' }}>End session</Text>
                </Pressable>
            </> : <>
                <View style={row}><Globe color={theme.text} size={20} /><Text style={{ color: theme.text, fontSize: 18, fontWeight: '700' }}>Investigate</Text></View>
                <VoiceTextInput accessibilityLabel='URL to investigate' placeholder='Domain or URL' placeholderTextColor={theme.textSoft}
                    autoCorrect={false} autoCapitalize='none' keyboardType='url' returnKeyType='go' maxLength={2048}
                    value={target} onChangeText={setTarget} onSubmitEditing={start}
                    style={{ minHeight: 48, paddingHorizontal: 12, color: theme.text, borderRadius: 16, backgroundColor: theme.backgroundRaised, borderWidth: 1, borderColor: theme.surfaceBorder }} />
                <View style={{ ...row, gap: 4, backgroundColor: theme.backgroundRaised, borderRadius: 24, padding: 4 }}>
                    {['Browser only', 'SOC triage'].map((label, index) => <Pressable key={label} accessibilityRole='tab'
                        accessibilityState={{ selected: triage === !!index }} onPress={() => setTriage(!!index)}
                        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, borderRadius: 20, backgroundColor: triage === !!index ? theme.surfaceStrong : 'transparent' }}>
                        <Text style={{ color: triage === !!index ? theme.text : theme.textMuted, fontWeight: '600' }}>{label}</Text>
                    </Pressable>)}
                </View>
                {triage && <Text style={muted}>Uses VirusTotal, urlquery and WebCrack. The URL may be shared with external services.</Text>}
                <Pressable accessibilityRole='button' disabled={!target.trim()} onPress={start}
                    style={{ ...row, justifyContent: 'center', minHeight: 46, borderRadius: 23, backgroundColor: theme.text, opacity: target.trim() ? 1 : 0.45 }}>
                    <Play size={17} color={theme.background} /><Text style={{ color: theme.background, fontWeight: '700' }}>Start</Text>
                </Pressable>
            </>}
            {!!problem && <InlineNotice message={problem} />}
        </GlassCard>
        {Object.values(captures).map(item => <GlassCard key={item.name} style={{ gap: 8 }}>
            <SectionTitle title={item.name} body={item.title} />
            {item.image && <Image resizeMode='contain' style={{ width: '100%', aspectRatio: 1.6 }} source={{ uri: 'data:image/jpeg;base64,' + item.image }} />}
        </GlassCard>)}
        {!!error && <InlineNotice message={error} />}
        {data && <>
            <View style={{ ...row, flexWrap: 'wrap' }}>
                <Text style={{ flexGrow: 1, fontSize: 17, fontWeight: '700', color: theme.text }}>History</Text>
                {[
                    { icon: Activity, label: 'Active runs', value: data.active },
                    { icon: History, label: 'Runs in the last 24 hours', value: data.total },
                    { icon: VenetianMask, label: 'Onion runs in the last 24 hours', value: data.dark },
                ].map(({ icon: Icon, label, value }) => <View key={label} accessible accessibilityLabel={`${label}: ${value ?? 'Unavailable'}`}
                    style={{ ...row, gap: 4 }}>
                    <Icon size={16} color={theme.textMuted} />
                    <Text style={muted}>{value ?? '—'}</Text>
                </View>)}
            </View>
            {!data.runs.length && data.nextOffset === null && <Text style={muted}>No runs yet</Text>}
            {data.runs.map(run => <Pressable key={run.id} accessibilityRole="button" accessibilityLabel={"Open summary for " + (run.title || run.target)} onPress={() => void openReport(run.id)}><GlassCard style={{ gap: 6 }}>
                <Text numberOfLines={2} style={{ color: theme.text, fontWeight: '600' }}>{run.title || new URL(run.target).hostname}</Text>
                <Text numberOfLines={2} style={muted}>{run.target}</Text>
                <View style={{ ...row, justifyContent: 'space-between' }}>
                    <Text style={{ ...muted, flex: 1 }}>{[run.status, Number.isFinite(Date.parse(run.started)) && new Date(run.started).toLocaleDateString()].filter(Boolean).join(' · ')}</Text>
                    <PillButton small label='Use URL' disabled={running} onPress={() => setTarget(run.target)} />
                </View>
            </GlassCard></Pressable>)}
            {data.nextOffset !== null && (pageError
                ? <ReadRetry disabled={loading} read={() => void refresh(false, data.nextOffset!)} />
                : <ScrollMore remote disabled={loading} load={() => void refresh(false, data.nextOffset!)} />)}
            {paging && <ActivityIndicator accessibilityLabel='Loading older runs' color={theme.accent} />}
        </>}
        <Modal visible={reportOpen} animationType='slide' onRequestClose={() => { reportRead.current?.abort(); setReportOpen(false) }}>
            <Screen title='Session summary' right={<PillButton small label='Close' onPress={() => { reportRead.current?.abort(); setReportOpen(false) }} />}>
                {!!reportError && <><InlineNotice message={reportError} /><PillButton label='Retry' small onPress={() => void openReport(sessionId.current)} /></>}
                {!report && !reportError && <ActivityIndicator color={theme.accent} />}
                {report && <GlassCard style={{ gap: 10 }}>
                    <SectionTitle title={typeof report.title === 'string' ? report.title : 'Browser session'} />
                    {['target', 'finalUrl', 'exportedAt'].map(key => typeof report[key] === 'string' ? <Text key={key} selectable style={muted}>{report[key]}</Text> : null)}
                    {typeof report.status?.run === 'string' && <Text style={muted}>{report.status.run}</Text>}
                    {typeof report.summary === 'string' && <Text selectable style={{ color: theme.text }}>{report.summary}</Text>}
                </GlassCard>}
                {Array.isArray(report?.captures) && report.captures.map((capture: any, index: number) => <GlassCard key={index} style={{ gap: 8 }}>
                    <Text style={{ color: theme.text }}>{typeof capture.title === 'string' ? capture.title : capture.kind === 'tool' ? 'Tool capture' : 'Page capture'}</Text>
                    {typeof capture.image === 'string' && capture.image.startsWith('/9j/') && capture.image.length < 4000000 && <Image resizeMode='contain' style={{ width: '100%', aspectRatio: 1.6 }} source={{ uri: 'data:image/jpeg;base64,' + capture.image }} />}
                </GlassCard>)}
            </Screen>
        </Modal>
    </Screen>
}
