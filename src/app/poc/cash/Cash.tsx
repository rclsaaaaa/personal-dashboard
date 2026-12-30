'use client'

import { useEffect, useState } from 'react'
import type { CashResult } from '@/lib/poc-google/cash'

const labels = {
    blank: '未入力',
    invalid: '要確認（数式エラーまたは数値以外）',
    unresolved: '対象を特定できません。月と所持金の見出しを確認してください。',
}

export function Cash() {
    const [result, setResult] = useState<CashResult | null>(null)
    const [busy, setBusy] = useState(true)
    const [revision, setRevision] = useState(0)

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        async function load() {
            try {
                const response = await fetch('/api/poc/cash', { method: 'POST', cache: 'no-store', signal })
                if (!response.ok) throw new Error('Sheet unavailable')
                const data = await response.json()
                if (!signal.aborted) setResult(data)
            } catch {
                if (!signal.aborted) setResult(null)
            } finally {
                if (!signal.aborted) setBusy(false)
            }
        }
        load()
        return () => controller.abort()
    }, [revision])

    return <section className="mx-auto max-w-md space-y-4 rounded-xl border bg-white p-5 text-slate-900">
        <div className="flex items-center justify-between">
            <h1 className="text-xl font-bold">今月の所持金</h1>
            <button className="rounded border px-4 py-2 disabled:opacity-50" disabled={busy}
                onClick={() => { setBusy(true); setRevision(n => n + 1) }}>更新</button>
        </div>
        <div aria-live="polite">
            {busy ? <p>取得中…</p> : !result ? <p role="alert">所持金の取得に失敗しました。更新して再試行してください。</p> : <>
                <p className="text-sm text-slate-600">基準日 {result.today}（日本時間）</p>
                {result.kind === 'amount'
                    ? <p className="my-2 break-all text-3xl font-bold">{result.amount.toLocaleString('ja-JP', { maximumSignificantDigits: 17 })} 円</p>
                    : <p className="my-2 font-bold">{labels[result.kind]}</p>}
            </>}
        </div>
        <p className="text-sm text-slate-600">対象月のシートの計算結果です。口座の現在残高とは異なる場合があります。</p>
    </section>
}
