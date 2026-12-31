import { cache, Suspense, type ReactNode } from 'react'
import { notFound } from 'next/navigation'
import { withPocOwner } from '@/lib/poc-auth/server'
import { calendarConfig, calendarRange, readCalendar } from '@/lib/poc-google/calendar'
import { cashConfig, readCash } from '@/lib/poc-google/cash'
import { quotaConfig, readQuota } from '@/lib/poc-google/quota'
import { readWeight, weightConfig } from '@/lib/poc-google/weight'
import { issueToken } from '@/lib/poc-google/token'
import { startCards, type Result } from '@/lib/poc-google/parallel'
import { names, scenario, type Scenario, type Card } from '@/lib/poc-google/performance'
import { Schedule } from '../calendar/Calendar'
import { Snapshot } from '../quota/Quota'
import { Marker, Measure, Pending } from './Measure'
import { Graph } from './Graph'

export const dynamic = 'force-dynamic'
let first = true

const loadCards = cache(async (mode: Scenario) => {
    const calendar = calendarConfig(process.env)
    const weight = weightConfig(process.env)
    const cash = cashConfig(process.env)
    const quota = quotaConfig(process.env)
    if (!calendar || !weight || !cash || !quota) notFound()

    return withPocOwner(async () => {
        const initial = first
        first = false
        const now = Date.now()
        const run = startCards(() => issueToken(calendar.provider, calendar.account, 'both'), mode)
        return {
            initial,
            calendar: run('calendar', (token, get) => readCalendar(calendarRange(now), calendar.calendar, token, get)),
            weight: run('weight', (token, get) => readWeight(weight.sheet, token, get, now)),
            cash: run('cash', (token, get) => readCash(cash.sheet, token, get, now)),
            quota: run('quota', (token, get) => readQuota(quota.sheet, token, get)),
        }
    })
})

async function Content<T>({ card, task, render }: {
    card: Card
    task: Promise<Result<T>>
    render: (data: T) => ReactNode
}) {
    const { data, authMs, calls, elapsed } = await task
    const body = data === null ? null : render(data)
    return <>
        {body ?? <p role="alert">{data === null
            ? names[card] + 'を取得できません。通常条件で更新してください。'
            : names[card] + 'の計測に必要な値が不足しています。ダミーデータを確認してください。'}</p>}
        <Marker card={card} valid={body != null} />
        <p className="text-xs tabular-nums text-slate-600">
            サーバー計 {elapsed} ms ／ 共通認可 {authMs ?? '—'} ms ／ APIヘッダー受信まで {calls.join(' + ') || '—'} ms
        </p>
    </>
}

function panel<T>(card: Card, task: Promise<Result<T>>, render: (data: T) => ReactNode) {
    return <section className="min-w-0 space-y-3 rounded-xl border bg-white p-4">
        <h2 className="font-bold">{names[card]}</h2>
        <Suspense fallback={<Pending />}>
            <Content card={card} task={task} render={render} />
        </Suspense>
    </section>
}

export default async function PerformancePage({ searchParams }: {
    searchParams: Promise<{ test?: string | string[] }>
}) {
    const mode = scenario((await searchParams).test)
    const owner = await loadCards(mode)
    if (owner.status === 401) return <a href="/auth/login?returnTo=/poc/performance">Auth0でログイン</a>
    if (owner.status !== 200) notFound()
    const tasks = owner.data
    return <div className="mx-auto max-w-6xl space-y-4 px-3 text-slate-900">
        <header className="flex flex-wrap items-center justify-between gap-3">
            <h1 className="text-xl font-bold">PoC-05 表示時間と障害の分離</h1>
            <a href="/auth/logout" className="underline">ログアウト</a>
        </header>
        <form action="/poc/performance" className="flex flex-wrap items-center gap-3">
            <select aria-label="検証条件" name="test" defaultValue={mode} className="rounded border p-2">
                <option value="normal">通常条件</option>
                {Object.entries(names).map(([key, title]) => <optgroup key={key} label={title}>
                    <option value={'delay-' + key}>{title}を5秒遅延</option>
                    <option value={'fail-' + key}>{title}のみ失敗</option>
                </optgroup>)}
                <option value="auth-failure">Google認可失敗（模擬）</option>
                <option value="sheets-failure">Sheets全体の失敗（模擬）</option>
            </select>
            <button className="rounded border bg-white px-4 py-2">更新</button>
            <span className="text-sm">{tasks.initial ? 'モジュール初回（参考）' : 'モジュール再利用'} · 実行中 {mode}</span>
        </form>
        <Measure normal={mode === 'normal'}>
            <div className="grid gap-4 lg:grid-cols-2">
                {panel('calendar', tasks.calendar, view => view.agenda && <>
                    <div className="grid gap-2 sm:grid-cols-2"><Schedule days={view.agenda} /></div>
                    <div className="grid gap-2 sm:grid-cols-2"><Schedule days={view.week} /></div>
                </>)}
                <div className="space-y-4">
                    {panel('weight', tasks.weight, history => {
                        const latest = history.records.at(-1)
                        if (!latest || latest.averages.some(v => typeof v !== 'number')) return null
                        return <>
                            <p>最新記録日 {latest.date}（kg）</p>
                            <dl className="grid grid-cols-3">{['日平均', '1週間平均', '2週間平均'].map((label, i) =>
                                <div key={label}><dt>{label}</dt><dd className="font-bold">{latest.averages[i]}</dd></div>)}</dl>
                            <Graph history={{ ...history, records: history.records.slice(-90) }} />
                        </>
                    })}
                    {panel('cash', tasks.cash, data => data.kind === 'amount' ?
                        <p>{data.today.slice(0, 7)} ／ {data.amount.toLocaleString('ja-JP', { maximumSignificantDigits: 17 })} 円</p> : null)}
                    {panel('quota', tasks.quota, data => <Snapshot data={data} />)}
                </div>
            </div>
        </Measure>
    </div>
}
