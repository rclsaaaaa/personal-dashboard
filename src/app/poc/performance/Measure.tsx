'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { completion, names, summarize, type Card, type Times } from '@/lib/poc-google/performance'

const Report = createContext<(card: keyof Times, time: number | null) => void>(() => {})
const storageKeys = { normal: 'poc05-normal-v1', initial: 'poc05-initial-v1' }
type Group = keyof typeof storageKeys
type Trials = (number | null)[]

function readTrials(group: Group): Trials {
    const previous = JSON.parse(sessionStorage.getItem(storageKeys[group]) ?? '[]')
    if (!Array.isArray(previous) || !previous.every(v => v === null || (Number.isFinite(v) && v >= 0))) {
        throw new Error('Invalid series')
    }
    return previous
}

export function Marker({ card, valid }: { card: keyof Times; valid: boolean }) {
    const report = useContext(Report)
    useEffect(() => {
        // ストリームの反映後、描画の機会を1回挟む。実際の画面表示より遅くなり得る。
        let frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
                const ms = Math.ceil(performance.mark('poc05-' + card).startTime)
                report(card, valid ? ms : null)
            })
        })
        return () => cancelAnimationFrame(frame)
    }, [card, valid, report])
    return null
}

export function Pending() {
    const [slow, setSlow] = useState(false)
    useEffect(() => {
        const timer = setTimeout(() => setSlow(true), 5000)
        return () => clearTimeout(timer)
    }, [])
    return <p role="status">{slow ? '取得に時間がかかっています…' : '取得中…'}</p>
}

function display(ms: number | null | undefined) {
    return ms === undefined ? '計測中' : ms === null ? '不成立' : ms + ' ms'
}

function Series({ result }: { result: number | null | undefined }) {
    const [groups, setGroups] = useState<Record<Group, Trials> | null>(null)
    const [group, setGroup] = useState<Group>('normal')
    const [saved, setSaved] = useState<Group | null>(null)
    const [unavailable, setUnavailable] = useState(false)
    useEffect(() => {
        queueMicrotask(() => {
            try {
                setGroups({ normal: readTrials('normal'), initial: readTrials('initial') })
            } catch {
                setUnavailable(true)
            }
        })
    }, [])
    function save(next: Trials, recorded = saved) {
        if (!groups) return
        try {
            sessionStorage.setItem(storageKeys[group], JSON.stringify(next))
            setGroups({ ...groups, [group]: next })
            setSaved(recorded)
        } catch {
            setUnavailable(true)
        }
    }
    if (unavailable) return <p>一時保存できません。手元で全試行を記録してください。</p>
    if (!groups) return null
    const trials = groups[group]
    const limit = group === 'normal' ? 3000 : 5000
    const { successes, total, rate } = summarize(trials, limit)
    return <div className="space-y-2 border-t pt-3 text-sm">
        <label>集計先 <select value={group} className="rounded border p-2"
            onChange={e => setGroup(e.target.value === 'initial' ? 'initial' : 'normal')}>
            <option value="normal">通常時</option>
            <option value="initial">初期起動候補（参考）</option>
        </select></label>
        <p>{limit / 1000}秒以内 {successes} / {total} 回 {rate !== null && '（' + (rate * 100).toFixed(1) + '%）'}</p>
        <div className="flex flex-wrap gap-3">
            <button className="rounded bg-teal-800 px-3 py-2 text-white disabled:opacity-50"
                disabled={saved !== null || result === undefined}
                onClick={() => result !== undefined && save([...trials, result], group)}>
                {saved ? (saved === 'normal' ? '通常時に記録済み' : '初期起動候補に記録済み') : '今回を記録'}
            </button>
            <button onClick={() => save([...trials, null])}>画面未到達の失敗を1件追加</button>
            <button onClick={() => { if (confirm('選択中の集計だけリセットしますか？')) save([], saved === group ? null : saved) }}>集計をリセット</button>
        </div>
        <p>端末・回線ごとにタブを分け、失敗も毎回記録。更新後は通常時が選択されます。モジュール初回だけでは初期起動を確定できません。</p>
        <details><summary>記録順（ms）</summary>{trials.map(ms => ms ?? '失敗').join(' / ')}</details>
    </div>
}

export function Measure({ children, normal }: { children: ReactNode; normal: boolean }) {
    const [times, setTimes] = useState<Times>({})
    const report = useCallback((card: keyof Times, ms: number | null) => {
        setTimes(prev => ({ ...prev, [card]: ms }))
    }, [])
    const result = completion(times)
    return <Report.Provider value={report}>
        <section className="space-y-3 rounded-xl border bg-white p-4 tabular-nums">
            <h2 className="font-bold">主要3カード · {display(result)}</h2>
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {(Object.keys(names) as Card[]).map(key =>
                    <span key={key}>{names[key]} {display(times[key])}</span>)}
                <span>グラフ {display(times.weight === null ? null : times.graph)}</span>
            </div>
            {normal && <Series result={result} />}
        </section>
        {children}
    </Report.Provider>
}
