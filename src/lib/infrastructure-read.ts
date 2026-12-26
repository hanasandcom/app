export const gatewayNotice = 'Infrastructure refresh failed. Host and VM data may be out of date. Pull down to retry.'

export function isGatewayFailure(error: unknown) {
    return !!error && typeof error === 'object' && 'status' in error && [502, 503, 504].includes(Number(error.status))
}

// Only wrap read-only calls. Spread retries across a rolling API restart.
export async function infrastructureRead<T>(signal: AbortSignal, read: () => Promise<T>) {
    const delays = [500, 2000, 6000]
    for (let attempt = 0; ; attempt++) {
        if (signal.aborted) throw new Error('Cancelled')
        try { return await read() }
        catch (error) {
            if (!isGatewayFailure(error) || signal.aborted || attempt >= delays.length) throw error
            await new Promise<void>(resolve => {
                const done = () => {
                    clearTimeout(timer)
                    signal.removeEventListener('abort', done)
                    resolve()
                }
                const timer = setTimeout(done, delays[attempt] + Math.random() * 350)
                signal.addEventListener('abort', done, { once: true })
            })
        }
    }
}
