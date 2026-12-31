'use client'

import { useEffect, useState } from 'react'
import { period, type WeightHistory } from '@/lib/poc-google/weight'

const labels = ['日平均', '1週間平均', '2週間平均']
const colors = ['#0369a1', '#b45309', '#047857']
const format = (value: number | null | 'invalid') =>
    value === null ? '—' : value === 'invalid' ? '要確認' : value.toLocaleString('ja-JP')

export function Trend({ history, days }: { history: WeightHistory; days: number }) {
    const rows = period(history, days)
    const numbers = rows.flatMap(row => row.averages).filter(v => typeof v === 'number')
    if (!numbers.length && rows.every(row => row.averages.every(v => v === null))) {
        return <p>この期間に表示できる平均値はありません。</p>
    }
    const min = Math.floor(Math.min(...numbers)) - 1
    const max = Math.ceil(Math.max(...numbers)) + 1
    const x = (index: number) => 48 + index * 532 / (days - 1)
    const y = (kg: number) => 180 - (kg - min) * 160 / (max - min)
    return <>
        <p>{rows[0].date} 〜 {history.today}（kg）</p>
        <div className="flex gap-4">{labels.map((label, i) =>
            <span key={label} style={{ color: colors[i] }}>● {label}</span>)}</div>
        {numbers.length > 0 && <svg viewBox="0 0 600 210" role="img" aria-label="平均体重の推移。日別の値は下表に記載">
            {[min, (min + max) / 2, max].map(kg => <g key={kg}>
                <text x="0" y={y(kg) + 5}>{kg}</text>
                <line x1="48" x2="580" y1={y(kg)} y2={y(kg)} stroke="#cbd5e1" />
            </g>)}
            {[0, Math.floor(days / 2), days - 1].map(i =>
                <text key={i} x={x(i)} y="205" textAnchor="middle">{rows[i].date.slice(5)}</text>)}
            {colors.map((color, i) => <g key={color} fill={color}>
                {rows.map((row, j) => {
                    const value = row.averages[i]
                    if (typeof value !== 'number') return null
                    const prev = rows[j - 1]?.averages[i]
                    return <g key={row.date}>
                        {typeof prev === 'number' && <line stroke={color} strokeWidth="2"
                            x1={x(j - 1)} y1={y(prev)} x2={x(j)} y2={y(value)} />}
                        <circle cx={x(j)} cy={y(value)} r="3" />
                    </g>
                })}
            </g>)}
        </svg>}
        <p>— は未記録・空欄、要確認は数値として使えない値です。</p>
        <table className="w-full text-sm text-right tabular-nums">
            <thead><tr><th>日付</th>{labels.map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{rows.map(row => <tr className="border-t" key={row.date}>
                <th>{row.date}</th>{row.averages.map((v, i) => <td key={i}>{format(v)}</td>)}
            </tr>)}</tbody>
        </table>
    </>
}

export function Weight() {
    const [history, setHistory] = useState<WeightHistory | null>(null)
    const [days, setDays] = useState(30)
    const [busy, setBusy] = useState(true)
    const [revision, setRevision] = useState(0)

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        async function load() {
            try {
                const response = await fetch('/api/poc/weight', { method: 'POST', cache: 'no-store', signal })
                if (!response.ok) throw new Error('Sheet unavailable')
                const data = await response.json()
                if (!signal.aborted) setHistory(data)
            } catch {
                if (!signal.aborted) setHistory(null)
            } finally {
                if (!signal.aborted) setBusy(false)
            }
        }
        load()
        return () => controller.abort()
    }, [revision])

    const latest = history?.records.at(-1)
    return <section className="mx-auto max-w-2xl space-y-4 bg-white p-4 text-slate-900">
        <div className="flex items-center justify-between">
            <h1 className="text-xl font-bold">体重の推移</h1>
            <button className="rounded border px-4 py-2" disabled={busy}
                onClick={() => { setBusy(true); setRevision(n => n + 1) }}>更新</button>
        </div>
        {busy ? <p>取得中…</p> : !history ? <p role="alert">体重の取得に失敗しました。更新して再試行してください。</p> : <>
            <p>基準日 {history.today}（日本時間）</p>
            {history.invalidMeasurement && <p role="alert">朝・夜に無効な値があります。有効な実測だけを対象にしています。</p>}
            {latest ? <>
                <h2>最新記録日 {latest.date}（kg）</h2>
                <dl className="grid grid-cols-3">{labels.map((label, i) =>
                    <div key={label}><dt>{label}</dt><dd className="font-bold">{format(latest.averages[i])}</dd></div>)}</dl>
                <div className="flex gap-2">{[7, 30, 90].map(n =>
                    <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}
                        className="rounded border px-4 py-2 aria-pressed:bg-slate-900 aria-pressed:text-white">{n}日</button>)}</div>
                <Trend history={history} days={days} />
            </> : <p>基準日までの有効な記録はありません。</p>}
        </>}
    </section>
}
