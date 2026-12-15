import type { AppSettings } from '../types'
import { createDeviceProof } from './device-proof'
import type { TerminalChannel, TerminalEvent } from '../features/terminal/channel'

type HostSocket = WebSocket & { send(data: string): void; close(code?: number): void }
let channelSequence = 0

function hostConsoleAddress(settings: AppSettings, host: string) {
    if (!['inspur', 'ovh'].includes(host)) throw new Error('This host does not support a mobile console.')
    let base: URL, site: URL
    try { base = new URL(settings.apiBaseUrl); site = new URL(settings.siteBaseUrl) } catch { throw new Error('A secure API address is required for the host console.') }
    if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || site.protocol !== 'https:') throw new Error('The host console requires secure service addresses.')
    const proof = new URL(`ws/host/${host}/console`, base.href.endsWith('/') ? base : `${base.href}/`)
    const socket = new URL(proof)
    socket.protocol = 'wss:'
    return { proof: proof.toString(), socket: socket.toString(), origin: 'https://hanasand.com' }
}

/** Memory-only terminal channel; the server rechecks host console permission every 30 seconds. */
export function openHostConsole(settings: AppSettings, host: string): TerminalChannel & { close(): void } {
    if (!settings.userId || !settings.authToken || settings.impersonationToken || settings.impersonatingUserId) throw new Error('Return to your own account to open a host console.')
    const address = hostConsoleAddress(settings, host)
    const id = `host-console-${Date.now()}-${++channelSequence}`
    const listeners = new Set<(event: TerminalEvent) => void>()
    let state: TerminalEvent = { type: 'state', state: 'connecting', message: `Connecting to ${host}…` }
    let socket: HostSocket | undefined, closed = false, authenticated = false, receivedUnits = 0, queuedUnits = 0
    const queued: string[] = []
    const emit = (event: TerminalEvent) => {
        if (event.type === 'output' && !listeners.size) {
            if (queuedUnits + event.data.length > 1_048_576) { fail('Console output exceeded the safe display buffer. Reopen the console.'); return }
            queued.push(event.data); queuedUnits += event.data.length
        }
        for (const listener of [...listeners]) listener(event)
    }
    const setState = (next: TerminalEvent & { type: 'state' }) => { state = next; emit(next) }
    const fail = (message: string) => {
        if (closed) return
        closed = true; authenticated = false; clearTimeout(timeout)
        if (socket) { socket.onopen = null; socket.onmessage = null; socket.onclose = null; socket.onerror = null; try { socket.close(1000) } catch { /* The transport is already gone. */ } }
        socket = undefined; queued.length = 0; queuedUnits = 0
        setState({ type: 'state', state: 'closed', message })
    }
    const send = (value: object) => {
        if (closed || !authenticated || socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount > 1_048_576) return false
        try { socket.send(JSON.stringify(value)); return true } catch { fail('Console input could not be delivered. Reopen the console.'); return false }
    }
    const channel: TerminalChannel & { close(): void } = {
        id,
        subscribe(listener) {
            listeners.add(listener); listener(state)
            for (const data of queued.splice(0)) listener({ type: 'output', data })
            queuedUnits = 0
            return () => listeners.delete(listener)
        },
        input(data) { return data.length <= 16_384 && send({ type: 'input', data }) },
        resize(cols, rows) { send({ type: 'resize', cols: Math.min(120, Math.max(20, Math.trunc(cols))), rows: Math.min(48, Math.max(8, Math.trunc(rows))) }) },
        close() { fail('Console closed.') },
    }
    const timeout = setTimeout(() => fail('Host console connection timed out. Try again.'), 15000)
    void (async () => {
        try {
            const { proof } = await createDeviceProof(settings.authToken!, 'GET', address.proof)
            if (closed) return
            const NativeSocket = WebSocket as unknown as new (url: string, protocols: undefined, options: { headers: { origin: string } }) => HostSocket
            const next = new NativeSocket(address.socket, undefined, { headers: { origin: address.origin } })
            socket = next
            next.onopen = () => {
                if (closed || socket !== next) return
                next.send(JSON.stringify({ type: 'auth', id: settings.userId, token: settings.authToken, dpop: proof }))
            }
            next.onmessage = event => {
                if (closed || socket !== next || typeof event.data !== 'string' || event.data.length > 131_072) return fail('Host console returned an invalid message. Reopen it.')
                receivedUnits += event.data.length
                if (receivedUnits > 8 * 1024 * 1024) return fail('Host console reached its display limit. Reopen it.')
                try {
                    const frame = JSON.parse(event.data) as { type?: unknown; data?: unknown; message?: unknown }
                    if (frame.type === 'ready' && !authenticated) { authenticated = true; clearTimeout(timeout); setState({ type: 'state', state: 'ready', message: 'Console connected' }) }
                    else if (frame.type === 'output' && authenticated && typeof frame.data === 'string') emit({ type: 'output', data: frame.data })
                    else if (frame.type === 'status' && typeof frame.message === 'string') setState({ type: 'state', state: 'connecting', message: frame.message.slice(0, 300) })
                    else if (frame.type === 'error') fail(typeof frame.message === 'string' ? frame.message.slice(0, 300) : 'Host console access was denied.')
                    else if (frame.type === 'closed') fail('Host console disconnected. Reopen it to connect again.')
                } catch { fail('Host console returned malformed data. Reopen it.') }
            }
            next.onerror = () => { if (!closed && socket === next) fail('Could not connect to the host console.') }
            next.onclose = event => { if (!closed && socket === next) fail(event.code === 1008 ? 'Host console access was denied.' : 'Host console disconnected. Reopen it to connect again.') }
        } catch (cause) {
            if (!closed) fail(cause instanceof Error ? cause.message : 'Could not authenticate the host console.')
        }
    })()
    return channel
}
