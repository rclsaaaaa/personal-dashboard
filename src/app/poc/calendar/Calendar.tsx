'use client'

import { useEffect, useState } from 'react'
import { syncAgenda } from '@/lib/poc-google/agenda'
import type { CalendarView } from '@/lib/poc-google/calendar'

type Days = CalendarView['week']

export function Schedule({ days }: { days: Days }) {
    return days.map(({ date, events }, index) => (
        <article key={date} className="rounded border p-3">
            <h3 className="font-semibold">
                {days.length === 7 ? '月火水木金土日'[index] : index ? '明日' : '今日'} {date}
            </h3>
            {events.length === 0 ? <p>予定なし</p> : (
                <ul>{events.map(({ time, title }, i) => (
                    <li key={i} className="break-words"><span>{time}</span> {title}</li>
                ))}</ul>
            )}
        </article>
    ))
}

async function load(monday?: string, signal?: AbortSignal): Promise<CalendarView> {
    const response = await fetch('/api/poc/calendar' + (monday ? '?monday=' + monday : ''), {
        method: 'POST', cache: 'no-store', signal,
    })
    if (!response.ok) throw new Error('Calendar unavailable')
    return response.json()
}

export function Calendar() {
    const [view, setView] = useState<CalendarView | null>(null)
    const [busy, setBusy] = useState(true)
    const [failed, setFailed] = useState<string | null>(null)

    useEffect(() => {
        const controller = new AbortController()
        load(undefined, controller.signal).then(data => {
            if (!controller.signal.aborted) setView(data)
        }).catch(() => {
            if (!controller.signal.aborted) setFailed('予定')
        }).finally(() => {
            if (!controller.signal.aborted) setBusy(false)
        })
        return () => controller.abort()
    }, [])

    async function changeWeek(monday: string) {
        if (!view) return
        setBusy(true)
        setFailed(null)
        try {
            const data = await load(monday)
            setView({ ...data, agenda: syncAgenda(view.agenda, data.week) })
        } catch {
            setFailed(monday + ' の週')
        } finally {
            setBusy(false)
        }
    }

    return (
        <section className="space-y-4 px-4">
            <h1 className="text-xl font-bold">PoC-04-A ダミーカレンダー（日本時間）</h1>
            <button className="rounded border p-2" onClick={() => window.location.reload()}>更新して今週へ</button>
            {view?.agenda && <div className="grid gap-2 sm:grid-cols-2"><Schedule days={view.agenda} /></div>}
            {view && <div className="flex gap-4">
                <button disabled={busy} onClick={() => changeWeek(view.previous)}>← 前週</button>
                <button disabled={busy} onClick={() => changeWeek(view.next)}>翌週 →</button>
            </div>}
            {busy && <p role="status">取得中…</p>}
            {failed && <p role="alert">{failed}の取得に失敗しました。更新して再試行してください。</p>}
            {!busy && !failed && view && <div className="grid gap-2 lg:grid-cols-7"><Schedule days={view.week} /></div>}
            <a className="block underline" href="/auth/logout">ログアウト</a>
        </section>
    )
}
