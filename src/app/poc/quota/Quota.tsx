'use client'

import { useEffect, useState } from 'react'
import { japanTime, type QuotaSnapshot } from '@/lib/poc-google/quota'

function WindowCard({ title, data }: { title: string; data: QuotaSnapshot['fiveHour'] }) {
    return <section className="space-y-2 rounded-lg border p-4">
        <h2 className="font-bold">{title}</h2>
        {data.status === 'available' ? <>
            <p className="text-2xl font-bold">残り {data.remaining}%</p>
            <p>使用率 {data.used}%</p>
        </> : <p className="text-xl font-bold">{data.status === 'waiting' ? '更新待ち' : '使用率未取得'}</p>}
        <p className="text-sm text-slate-600">リセット {data.resetAt === null ? '未取得' : japanTime(data.resetAt)}</p>
    </section>
}

export function Snapshot({ data }: { data: QuotaSnapshot }) {
    return <div className="space-y-4">
        <p className="text-sm">画面更新 {japanTime(data.updatedAt)} 時点（すべて日本時間）</p>
        <div className="space-y-1 text-sm font-medium text-amber-900">
            {data.source === 'session-log' && <p>過去のセッションログに基づく参考値です。</p>}
            {data.oldObservation && <p>元の観測から90分以上経過しています。</p>}
            {data.checkDelayed && <p>Museの最終確認から90分以上経過しています。</p>}
            {data.exportDelayed && <p>シートへの最終転記から90分以上経過しています。</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
            <WindowCard title="5時間枠" data={data.fiveHour} />
            <WindowCard title="週間枠" data={data.weekly} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm tabular-nums">
            <dt>元の観測</dt><dd>{japanTime(data.observedAt)}</dd>
            <dt>Museの確認</dt><dd>{japanTime(data.checkedAt)}</dd>
            <dt>シート転記</dt><dd>{japanTime(data.exportedAt)}</dd>
            <dt>取得元</dt><dd>{data.source}</dd>
            <dt>記録ID</dt><dd className="break-all">{data.id}</dd>
        </dl>
    </div>
}

export function Quota() {
    const [data, setData] = useState<QuotaSnapshot | null>(null)
    const [busy, setBusy] = useState(true)
    const [revision, setRevision] = useState(0)

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        async function load() {
            try {
                const response = await fetch('/api/poc/quota', { method: 'POST', cache: 'no-store', signal })
                if (!response.ok) throw new Error('Sheet unavailable')
                const snapshot = await response.json()
                if (!signal.aborted) setData(snapshot)
            } catch {
                if (!signal.aborted) setData(null)
            } finally {
                if (!signal.aborted) setBusy(false)
            }
        }
        load()
        return () => controller.abort()
    }, [revision])

    return <section className="mx-auto max-w-2xl space-y-4 rounded-xl border bg-white p-5 text-slate-900">
        <div className="flex items-center justify-between">
            <h1 className="text-xl font-bold">GPT利用枠</h1>
            <button className="rounded border px-4 py-2 disabled:opacity-50" disabled={busy}
                onClick={() => { setBusy(true); setData(null); setRevision(n => n + 1) }}>更新</button>
        </div>
        <div aria-live="polite">
            {busy ? <p>取得中…</p> : data ? <Snapshot data={data} /> :
                <p role="alert">利用枠の取得に失敗しました。更新して再試行してください。</p>}
        </div>
        <p className="text-sm text-slate-600">検証用データです。更新するとシートの最新記録を読み直します。再計測は行いません。</p>
    </section>
}
