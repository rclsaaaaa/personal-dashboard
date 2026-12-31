import { notFound } from 'next/navigation'
import { withPocOwner } from '@/lib/poc-auth/server'
import { monitoringEnabled, probe } from '@/lib/poc-monitoring'
import { Controls } from './Controls'

export const dynamic = 'force-dynamic'

async function run(scenario: string) {
    'use server'
    if (!monitoringEnabled(process.env)) return 'disabled'
    const result = await withPocOwner(() => probe(scenario, process.env.POC_SENTRY_DSN!))
    return result.status === 200 ? result.data : 'denied'
}

export default async function MonitoringPage() {
    if (!monitoringEnabled(process.env)) notFound()
    const result = await withPocOwner(async () => true)
    if (result.status === 401) return <a href="/auth/login?returnTo=/poc/monitoring">Auth0でログイン</a>
    if (result.status !== 200) notFound()
    return (
        <section className="mx-auto max-w-xl space-y-5 p-4">
            <h1 className="text-2xl font-bold">PoC-06 障害通知の検証</h1>
            <p>各ボタンでダミー障害を1件記録します。送信失敗のテスト以外はSentryに送ります。</p>
            <Controls run={run} />
            <a href="/auth/logout">ログアウト</a>
        </section>
    )
}
