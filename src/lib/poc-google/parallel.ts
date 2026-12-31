import type { Card, Scenario } from './performance'

type Token = { kind: 'issued'; token: string } | { kind: 'exchange_failed' | 'iam_denied' }
type Reader<T> = (token: string, request: typeof fetch) => Promise<T>
export type Result<T> = {
    authMs: number | null
    calls: number[]
    elapsed: number
    data: T | null
}

// ページ単位で生成する。認可だけを共有し、期限や再試行はカードごとに管理する。
export function startCards(issue: () => Promise<Token>, mode: Scenario, request = fetch) {
    const start = performance.now()
    const elapsed = () => Math.ceil(performance.now() - start)
    const issued = mode === 'auth-failure' ? Promise.resolve(null) : issue()
    const auth = issued.then(value => ({ value, ms: elapsed() }), () => ({ value: null, ms: elapsed() }))

    return async function run<T>(key: Card, read: Reader<T>): Promise<Result<T>> {
        const calls: number[] = []
        const controller = new AbortController()
        const { signal } = controller
        const timer = setTimeout(() => controller.abort(), key === 'quota' ? 10000 : 8000)
        let retry = true
        let authMs: number | null = null

        const measured: typeof fetch = async (input, init) => {
            const combined = init?.signal ? AbortSignal.any([signal, init.signal]) : signal
            for (;;) {
                combined.throwIfAborted()
                const before = performance.now()
                try {
                    const response = await request(input, { ...init, signal: combined })
                    if (!retry || response.status < 500 || response.headers.has('Retry-After')) return response
                    await response.body?.cancel()
                } catch (error) {
                    if (!retry || combined.aborted || !(error instanceof TypeError)) throw error
                } finally {
                    calls.push(Math.ceil(performance.now() - before))
                }
                retry = false
            }
        }

        async function load() {
            const { value, ms } = await auth
            authMs = ms
            if (value?.kind !== 'issued' || mode === 'fail-' + key) return null
            if (mode === 'sheets-failure' && key !== 'calendar') return null
            if (mode === 'delay-' + key) await new Promise(resolve => setTimeout(resolve, 5000))
            signal.throwIfAborted()
            return read(value.token, measured)
        }

        // 共通認可が応答しないときも各カードの待ち時間を制限する。
        const timeout = new Promise<null>(resolve => signal.addEventListener('abort', () => resolve(null)))
        try {
            const data = await Promise.race([load(), timeout])
            return { data, authMs, calls, elapsed: elapsed() }
        } catch {
            return { data: null, authMs, calls, elapsed: elapsed() }
        } finally {
            clearTimeout(timer)
        }
    }
}
