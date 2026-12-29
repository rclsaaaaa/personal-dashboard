import assert from 'node:assert/strict'
import test from 'node:test'
import { period, readWeight, weightConfig, weightHistory } from '../src/lib/poc-google/weight.ts'

const now = Date.parse('2026-12-30T23:59:59.999+09:00')
const today = 46386
const rows = [
    ['日付', 46380, 46379, 46386, 46387, 46384, 46385],
    ['朝', 70, 71, '', 99, 69],
    ['夜', 72, '', '', '', '', 68],
    ['日平均', 71, 71, 0, 99, 69, 68],
    ['1週間', 72, 73, 70, 98, 71, '#DIV/0!'],
    ['2週間', 73, 74, 71, 97, 72],
]
const expected = [
    { date: '2026-12-23', averages: [71, 73, 74] },
    { date: '2026-12-24', averages: [71, 72, 73] },
    { date: '2026-12-28', averages: [69, 71, 72] },
    { date: '2026-12-29', averages: [68, 'invalid', null] },
]
const payload = { majorDimension: 'ROWS', range: '体重!A1:G6', values: rows }

test('取得範囲と計算結果を指定し、当日の平均だけの列と未来日を除外。実測やエラー文字列を返さない', async () => {
    const result = await readWeight('dummy', 'demo', (input, init) => {
        const url = new URL(input)
        assert.equal(decodeURIComponent(url.pathname), "/v4/spreadsheets/dummy/values/'体重'!1:6")
        assert.equal(url.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE')
        assert.equal(url.searchParams.get('dateTimeRenderOption'), 'SERIAL_NUMBER')
        assert.equal(init.cache, 'no-store')
        assert.equal(init.headers.Authorization, 'Bearer demo')
        return Response.json(payload)
    }, now)
    assert.deepEqual(result, { today: '2026-12-30', records: expected, invalidMeasurement: false })
})

test('期間の両端、途中の未記録日、取得済みの基準日と更新後の日本時間を照合', () => {
    const history = weightHistory(rows, now)
    for (const [days, start, records] of [
        [7, '2026-12-24', expected.slice(1)], [30, '2026-12-01', expected], [90, '2026-10-02', expected],
    ]) {
        const graph = period(history, days)
        assert.equal(graph.length, days)
        assert.equal(graph[0].date, start)
        assert.equal(graph.at(-1).date, '2026-12-30')
        assert.deepEqual(graph.filter(r => r.averages.some(v => v !== null)), records)
        assert.deepEqual(graph.at(-1).averages, [null, null, null])
        assert.deepEqual(graph.at(-4).averages, [null, null, null])
    }
    assert.deepEqual(weightHistory(rows, now + 1).records.at(-1),
        { date: '2026-12-31', averages: [99, 98, 97] })
})

test('日平均がエラーでも実測のある最新日を維持。平均を再計算しない', () => {
    const data = structuredClone(rows)
    data[3][6] = '#N/A'
    data[4][6] = 67.125
    assert.deepEqual(weightHistory(data, now).records.at(-1),
        { date: '2026-12-29', averages: ['invalid', 67.125, null] })
})

test('全期間未記録、実測異常、期間外だけの実測を区別する', () => {
    assert.deepEqual(weightHistory([], now).records, [])
    const result = weightHistory([['', today, today - 1, today - 2], ['', 0, '68', '#N/A']], now)
    assert.equal(result.invalidMeasurement, true)
    assert.deepEqual(result.records, [])
    const old = weightHistory([['', today - 90], ['', 68], [], ['', 68]], now)
    assert.equal(old.records.length, 1)
    assert.ok(period(old, 90).every(row => row.averages.every(v => v === null)))
})

test('重複・日付欠損・不正な行や取得失敗を未記録にしない', async () => {
    for (const data of [[['', today, today]], [[], ['', 68]], [['', 'bad']], [1]]) {
        assert.throws(() => weightHistory(data, now))
    }
    for (const response of [new Response(null, { status: 403 }), Response.json({}), Response.json({ ...payload, values: null })]) {
        await assert.rejects(readWeight('dummy', 'demo', () => response, now))
    }
})

test('専用フラグを有効化したdevelop・staging Previewだけで取得可能', () => {
    const env = {
        VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop', POC_WEIGHT_ENABLED: 'true',
        POC_WEIGHT_SHEET: 'dummy', POC_PREVIEW_SA: 'dummy@dummy.iam.gserviceaccount.com',
        POC_WIF_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/demo/providers/demo',
    }
    assert.ok(weightConfig(env))
    assert.ok(weightConfig({ ...env, VERCEL_GIT_COMMIT_REF: 'staging' }))
    for (const change of [{ VERCEL_ENV: 'production' }, { VERCEL_GIT_COMMIT_REF: 'other' },
        { POC_WEIGHT_SHEET: '../other' }, { POC_WEIGHT_ENABLED: undefined }]) {
        assert.equal(weightConfig({ ...env, ...change }), null)
    }
})
