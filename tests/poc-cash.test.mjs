import assert from 'node:assert/strict'
import test from 'node:test'
import { cashConfig, readCash } from '../src/lib/poc-google/cash.ts'

const now = Date.parse('2026-12-31T14:59:59.999Z')
const months = [['', '項目', '11月', '12月']]
const labels = [[], ['合計'], [], ['所持金'], ['総合計']]

function mockSheet(cell, header = months, items = labels, target = "'2026年'!D4", moved = items) {
    let calls = 0
    return (input, init) => {
        const url = new URL(input)
        assert.equal(url.origin + url.pathname, 'https://sheets.googleapis.com/v4/spreadsheets/dummy/values:batchGet')
        assert.equal(url.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE')
        assert.equal(url.searchParams.get('majorDimension'), 'ROWS')
        assert.equal(init.cache, 'no-store')
        assert.equal(init.redirect, 'error')
        assert.equal(init.headers.Authorization, 'Bearer demo')
        const tab = target.split('!')[0]
        const ranges = [tab + '!1:1', tab + '!B:B']
        const values = [header, calls ? moved : items]
        if (calls++) {
            ranges.push(target)
            values.push(cell)
        }
        assert.deepEqual(url.searchParams.getAll('ranges'), ranges)
        return Response.json({ valueRanges: ranges.map((range, i) => ({
            range, majorDimension: 'ROWS', values: values[i],
        })) })
    }
}
const read = (request, at = now) => readCash('dummy', 'demo', request, at)

test('日本時間の月末・年越し・同月別年で対象タブと交点を切り替える', async () => {
    for (const [at, today, header, target, amount] of [
        [now, '2026-12-31', months, "'2026年'!D4", 0],
        [now + 1, '2027-01-01', [['', '', '1月', '2月']], "'2027年'!C4", 200],
        [Date.parse('2027-01-31T15:00Z'), '2027-02-01', [['', '', '1月', '2月']], "'2027年'!D4", 300],
        [Date.parse('2027-12-01T00:00Z'), '2027-12-01', [['', '', '12月']], "'2027年'!C4", 400],
    ]) {
        assert.deepEqual(await read(mockSheet([[amount]], header, labels, target), at),
            { today, kind: 'amount', amount })
    }
})

test('0・負数・代替値を再計算せず返し、空欄・数式エラー・文字をゼロにしない', async () => {
    for (const amount of [0, -150, 12345.5]) {
        assert.deepEqual(await read(mockSheet([[amount]])), { today: '2026-12-31', kind: 'amount', amount })
    }
    for (const cell of [undefined, [], [[]], [['']]]) {
        assert.equal((await read(mockSheet(cell))).kind, 'blank')
    }
    for (const value of ['#DIV/0!', '#N/A', '0', false, null]) {
        assert.deepEqual(await read(mockSheet([[value]])), { today: '2026-12-31', kind: 'invalid' })
    }
})

test('月・項目の欠落や重複、取得途中の移動では別の値を採用しない', async () => {
    for (const request of [
        mockSheet([[999]], [['', '', '1月']]),
        mockSheet([[999]], [['', '', '12月', '12月']]),
        mockSheet([[999]], months, [[], ['総合計']]),
        mockSheet([[999]], months, [...labels, ['所持金']]),
        mockSheet([[999]], months, labels, undefined, [[], ...labels]),
    ]) assert.deepEqual(await read(request), { today: '2026-12-31', kind: 'unresolved' })
})

test('通信断、権限不足、年タブの範囲エラー、応答不正では金額を返さず、再試行で復旧', async () => {
    for (const status of [400, 403, 429, 503]) {
        await assert.rejects(read(() => new Response(null, { status })), /Sheet unavailable/)
    }
    const first = mockSheet([[42]])
    await assert.rejects(read((url, init) => {
        if (url.searchParams.getAll('ranges').length === 3) throw new Error('offline')
        return first(url, init)
    }), /offline/)
    await assert.rejects(read(() => Response.json({ valueRanges: [] })), /Invalid ranges/)
    assert.equal((await read(mockSheet([[42]]))).amount, 42)
})

test('専用の設定が揃ったdevelop・staging Previewのみ有効', () => {
    const env = {
        POC_CASH_ENABLED: 'true', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop',
        POC_CASH_SHEET: 'dummy', POC_PREVIEW_SA: 'demo@dummy.iam.gserviceaccount.com',
        POC_WIF_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/test/providers/demo',
    }
    assert.equal(cashConfig(env).sheet, 'dummy')
    assert.ok(cashConfig({ ...env, VERCEL_GIT_COMMIT_REF: 'staging' }))
    for (const key of Object.keys(env)) assert.equal(cashConfig({ ...env, [key]: undefined }), null)
    for (const change of [{ VERCEL_ENV: 'production' }, { VERCEL_GIT_COMMIT_REF: 'other' },
        { POC_CASH_ENABLED: 'false' }, { POC_CASH_SHEET: '../other' }]) {
        assert.equal(cashConfig({ ...env, ...change }), null)
    }
})

test('23行目と移動後の行を見出しで特定し、空き列とAA列も維持する', async () => {
    const header = [[...Array(26).fill(''), '12月']]
    for (const row of [23, 24]) {
        const items = [...Array(row - 1).fill([]), ['所持金']]
        assert.equal((await read(mockSheet([[500]], header, items, "'2026年'!AA" + row))).amount, 500)
    }
})
