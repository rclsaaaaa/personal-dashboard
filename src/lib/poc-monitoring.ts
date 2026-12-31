import { NodeClient, makeNodeTransport } from '@sentry/nextjs'

export function monitoringEnabled(env: NodeJS.ProcessEnv) {
    return env.VERCEL_ENV === 'preview' &&
        ['develop', 'staging'].includes(env.VERCEL_GIT_COMMIT_REF ?? '') &&
        env.POC_MONITORING_ENABLED === 'true' &&
        !!env.POC_SENTRY_DSN?.trim()
}

const failures = {
    calendar: { feature: 'calendar', code: 'CALENDAR_DENIED', status: 403 },
    sheets: { feature: 'weight', code: 'SHEETS_RATE_LIMIT', status: 429 },
    auth: { feature: 'shared', code: 'GOOGLE_AUTH_DENIED', status: 403 },
    server: { feature: 'server', code: 'UNEXPECTED' },
    browser: { feature: 'browser', code: 'CLIENT_EXCEPTION' },
    privacy: { feature: 'server', code: 'PRIVACY_PROBE' },
    offline: { feature: 'monitor', code: 'DELIVERY_FAILURE' },
} as const

// 任意の例外、URL、ユーザー入力をログやSDKに渡さない。
export async function probe(
    scenario: unknown, dsn: string, transport = makeNodeTransport, log = console.error,
) {
    if (typeof scenario !== 'string' || !Object.hasOwn(failures, scenario)) return 'invalid'
    const failure = failures[scenario as keyof typeof failures]
    const start = performance.now()
    try {
        if ('status' in failure) {
            const response = new Response(null, { status: failure.status })
            if (!response.ok) throw response
        } else if (scenario === 'privacy') {
            throw new Error('dummy@example.invalid?token=DUMMY_TOKEN Cookie=DUMMY_SESSION 65.43kg')
        } else if (scenario === 'server') {
            throw new Error('Dummy server failure')
        } else {
            // ブラウザ側で捕捉した例外の報告、または送信経路の障害試験。
            return report()
        }
    } catch (error) {
        if ('status' in failure && (!(error instanceof Response) || error.status !== failure.status)) {
            return 'invalid'
        }
        return report()
    }
    return 'invalid'

    function report() {
        return send(failure, Math.ceil(performance.now() - start), dsn, transport, log)
    }
}

async function send(
    failure: typeof failures[keyof typeof failures], elapsedMs: number,
    dsn: string, transport: typeof makeNodeTransport, log: typeof console.error,
) {
    const tags = { ...failure, elapsedMs }
    const message = 'PoC06 ' + failure.code
    log(JSON.stringify({ environment: 'preview', ...tags }))
    try {
        // リクエスト間で状態を共有せず、他画面の例外や操作履歴を収集しない。
        let accepted = false
        const client = new NodeClient({
            dsn, integrations: [], stackParser: () => [], sendClientReports: false,
            transport(options) {
                const target = transport(options)
                return {
                    flush: timeout => target.flush(timeout),
                    async send(envelope) {
                        if (failure.code === 'DELIVERY_FAILURE') throw new Error('Simulated transport failure')
                        const response = await target.send(envelope)
                        const status = response.statusCode ?? 0
                        accepted = status >= 200 && status < 300
                        return response
                    },
                }
            },
            beforeSend(event) {
                return {
                    type: event.type, event_id: event.event_id, level: 'error', environment: 'preview',
                    message, fingerprint: ['poc06', failure.code], tags,
                }
            },
        })
        client.captureEvent({ message, level: 'error' })
        if (await client.close(2000) && accepted) return 'accepted'
    } catch {
        // SDKの例外にも送信先などが含まれ得る。
    }
    log(JSON.stringify({ environment: 'preview', code: 'SENTRY_UNAVAILABLE' }))
    return 'unavailable'
}
