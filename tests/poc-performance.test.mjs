import assert from 'node:assert/strict'
import test from 'node:test'
import { startCards } from '../src/lib/poc-google/parallel.ts'
import { scenario, completion, summarize } from '../src/lib/poc-google/performance.ts'
import { readWeight } from '../src/lib/poc-google/weight.ts'
import { readCash } from '../src/lib/poc-google/cash.ts'
import { calendarRange, readCalendar } from '../src/lib/poc-google/calendar.ts'

const issue = async () => ({ kind: 'issued', token: 'dummy' })
const cards = ['calendar', 'weight', 'cash', 'quota']

test('最後の主要カードで判定。失敗・未完了・境界値・GPTを区別する', () => {
    const times = { calendar: 2000, cash: 3000 }
    assert.equal(completion(times), undefined)
    assert.equal(completion({ ...times, weight: null }), null)
    assert.equal(completion({ ...times, weight: 1000, quota: null }), 3000)
    assert.equal(completion({ ...times, weight: 1000, graph: 9000, quota: 6000 }), 3000)
    assert.equal(completion({ ...times, weight: 3001, quota: 6000 }), 3001)
    const trials = [...Array(27).fill(3000), 3001, null, null]
    assert.deepEqual(summarize(trials, 3000), { successes: 27, total: 30, rate: 0.9 })
    assert.equal(summarize([...trials, null], 3000).rate < 0.9, true)
    assert.equal(summarize([5000, 5001, null], 5000).successes, 1)
    assert.equal(summarize([], 3000).rate, null)
    assert.equal(scenario(['fail-weight']), 'normal')
    assert.equal(scenario('fail-unknown'), 'normal')
})

test('共通認可は1回。体重とGPTの5秒遅延中も他の取得を待たせない', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    for (const slow of cards) {
        let count = 0
        const run = startCards(() => { count++; return issue() }, scenario('delay-' + slow))
        const order = []
        const tasks = cards.map(key => run(key, async () => order.push(key)))
        await Promise.all(tasks.filter((_, i) => cards[i] !== slow))
        assert.deepEqual(order, cards.filter(key => key !== slow))
        t.mock.timers.tick(5000)
        await Promise.all(tasks)
        assert.equal(order.at(-1), slow)
        assert.equal(count, 1)
    }
})

test('Sheets全体の失敗では予定だけ表示。認可失敗の模擬では発行も行わない', async () => {
    for (const mode of ['sheets-failure', 'auth-failure']) {
        let issued = 0
        const run = startCards(() => { issued++; return issue() }, scenario(mode))
        const results = await Promise.all(cards.map(key => run(key, async () => key)))
        assert.equal(issued, mode === 'auth-failure' ? 0 : 1)
        assert.deepEqual(results.map(r => r.data), [mode === 'auth-failure' ? null : 'calendar', null, null, null])
    }
})

test('再試行中でも最初の取得開始から主要8秒・GPT10秒で打ち切る', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    for (const key of cards) {
        const limit = key === 'quota' ? 10000 : 8000
        const retry = Promise.withResolvers()
        let count = 0
        const run = startCards(issue, 'normal', async (_, { signal }) => {
            if (++count === 1) {
                t.mock.timers.tick(1500)
                return new Response(null, { status: 503 })
            }
            retry.resolve(signal)
            return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
        })
        const task = run(key, (_, get) => get('https://dummy.invalid'))
        const signal = await retry.promise
        t.mock.timers.tick(limit - 1501)
        assert.equal(signal.aborted, false)
        t.mock.timers.tick(1)
        assert.equal(signal.aborted, true)
        assert.equal((await task).data, null)
        assert.equal(count, 2)
    }
})

test('個別失敗の前後で古い値を再利用せず、更新で新しい値を取得する', async () => {
    for (const target of cards) {
        for (const mode of ['normal', 'fail-' + target, 'normal']) {
            const run = startCards(issue, scenario(mode))
            const fresh = {}
            const results = await Promise.all(cards.map(key => run(key, async () => fresh)))
            results.forEach(({ data }, i) => {
                assert.equal(data, mode === 'fail-' + cards[i] ? null : fresh)
            })
        }
    }
})

test('共通認可失敗なら全カードで読み出さない', async () => {
    for (const token of [async () => ({ kind: 'iam_denied' }), async () => { throw Error('dummy') }]) {
        let reads = 0
        const run = startCards(token, 'normal')
        const results = await Promise.all(cards.map(key => run(key, async () => ++reads)))
        assert.ok(results.every(r => r.data === null))
        assert.equal(reads, 0)
    }
})

test('共通認可待ちも8秒に含め、10秒枠のGPTは中断しない', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const token = Promise.withResolvers()
    const run = startCards(() => token.promise, 'normal')
    const reads = []
    const tasks = cards.map(key => run(key, async () => reads.push(key)))
    t.mock.timers.tick(8000)
    assert.ok((await Promise.all(tasks.slice(0, 3))).every(r => r.data === null))
    token.resolve(await issue())
    await tasks[3]
    assert.deepEqual(reads, ['quota'])
})

test('5xxと通信失敗の再試行は1回。403・429・待機指示付きは繰り返さない', async () => {
    for (const status of [0, 503, 403, 429, 504]) {
        const run = startCards(issue, 'normal', async () => {
            if (!status) throw new TypeError('offline')
            return new Response(null, { status, headers: status === 504 ? { 'Retry-After': '5' } : {} })
        })
        const result = await run('cash', (token, get) => readCash('demo', token, get, Date.now()))
        assert.equal(result.data, null)
        assert.equal(result.calls.length, status === 503 || !status ? 2 : 1)
    }
})

test('予定なし・10年相当の体重・所持金0円を既存リーダーで並列取得する', async () => {
    const now = Date.parse('2026-12-27T05:00:00Z')
    const days = Array.from({ length: 3653 }, (_, i) => 42000 + i)
    const values = [['日付', ...days], ...Array.from({ length: 5 }, () => ['', ...days.map(() => 65)])]
    const rows = values => ({ range: 'demo', majorDimension: 'ROWS', values })
    const run = startCards(issue, 'normal', async input => {
        const url = new URL(input)
        if (url.pathname.includes('/calendar/')) return Response.json({ items: [] })
        if (url.pathname.includes('/weight/')) return Response.json(rows(values))
        const valueRanges = [rows([['', '', '12月']]), rows([[], ['所持金']])]
        if (url.searchParams.getAll('ranges').length === 3) valueRanges.push(rows([[0]]))
        return Response.json({ valueRanges })
    })
    const [calendar, weight, cash] = await Promise.all([
        run('calendar', (token, get) => readCalendar(calendarRange(now), 'demo', token, get)),
        run('weight', (token, get) => readWeight('weight', token, get, now)),
        run('cash', (token, get) => readCash('cash', token, get, now)),
    ])
    assert.equal(calendar.data.week.length, 7)
    assert.equal(calendar.data.agenda.length, 2)
    assert.equal(weight.data.records.length, days.length)
    assert.deepEqual(weight.data.records.at(-1).averages, [65, 65, 65])
    assert.equal(cash.data.amount, 0)
    assert.deepEqual([calendar, weight, cash].map(r => r.calls.length), [1, 1, 2])
})
