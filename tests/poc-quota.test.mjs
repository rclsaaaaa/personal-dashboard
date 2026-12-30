import assert from 'node:assert/strict'
import test from 'node:test'
import { japanTime, quotaConfig, quotaSnapshot, readQuota } from '../src/lib/poc-google/quota.ts'

const header = [
    'record_id', 'observed_at', 'checked_at', 'exported_at', 'source',
    'five_hour_used_percent', 'five_hour_reset_at', 'weekly_used_percent', 'weekly_reset_at',
]
const row = [
    'dummy-record-000018', '2026-12-30T18:05:36Z', '2026-12-30T18:06:36Z', '2026-12-30T18:07:36Z',
    'app-server-live', 40, '2026-12-30T21:07:36Z', 20, '2027-01-03T18:07:36Z',
]
const now = Date.parse('2026-12-30T18:08:36Z')
const cutoff = '2026-12-30T16:38:36Z'
const snapshot = (changes = {}, at = now) => quotaSnapshot([header, Object.assign([...row], changes)], at)
const sheet = values => Response.json({ range: "'シート1'!A1:I2", majorDimension: 'ROWS', values })
const read = request => readQuota('dummy', 'demo', request, () => now)

test('固定範囲を1回読み、同じ行の両枠と4日時を日本時間で照合できる', async () => {
    let calls = 0
    const data = await read((url, init) => {
        calls++
        const target = new URL(url)
        assert.equal(decodeURIComponent(target.origin + target.pathname),
            "https://sheets.googleapis.com/v4/spreadsheets/dummy/values/'シート1'!A1:I2")
        assert.equal(target.searchParams.get('majorDimension'), 'ROWS')
        assert.equal(target.searchParams.get('valueRenderOption'), 'UNFORMATTED_VALUE')
        assert.equal(init.method ?? 'GET', 'GET')
        assert.equal(init.headers.Authorization, 'Bearer demo')
        assert.equal(init.cache, 'no-store')
        assert.equal(init.redirect, 'error')
        return sheet([header, row])
    })
    assert.equal(calls, 1)
    assert.deepEqual(data, {
        id: row[0], source: row[4], observedAt: Date.parse(row[1]), checkedAt: Date.parse(row[2]),
        exportedAt: Date.parse(row[3]), updatedAt: now, oldObservation: false, checkDelayed: false, exportDelayed: false,
        fiveHour: { status: 'available', used: 40, remaining: 60, resetAt: Date.parse(row[6]) },
        weekly: { status: 'available', used: 20, remaining: 80, resetAt: Date.parse(row[8]) },
    })
    assert.deepEqual([data.observedAt, data.checkedAt, data.exportedAt, data.updatedAt,
        data.fiveHour.resetAt, data.weekly.resetAt].map(japanTime), [
        '2026-12-31 03:05:36', '2026-12-31 03:06:36', '2026-12-31 03:07:36',
        '2026-12-31 03:08:36', '2026-12-31 06:07:36', '2027-01-04 03:07:36',
    ])
})

for (const [five, week, left, weeklyLeft] of [[0, 0, 100, 100], [100, 100, 0, 0], [35.5, 62.3, 64.5, 37.7]]) {
    test('両枠の使用率と残量率 ' + five + ' / ' + week, () => {
        const data = snapshot({ 5: five, 7: week })
        assert.deepEqual([data.fiveHour.used, data.fiveHour.remaining, data.weekly.used, data.weekly.remaining],
            [five, left, week, weeklyLeft])
    })
}

for (const [name, cells, five, week] of [
    ['5時間', ['', '', ...row.slice(7)], 'missing', 'available'],
    ['週間', row.slice(5, 7), 'available', 'missing'],
    ['両方', [], 'missing', 'missing'],
]) {
    test(name + 'の欠損をゼロ扱いせず、末尾省略でも列を維持する', () => {
        const data = quotaSnapshot([header, [...row.slice(0, 5), ...cells]], now)
        assert.deepEqual([data.fiveHour.status, data.weekly.status], [five, week])
        assert.equal(data.fiveHour.remaining, five === 'missing' ? undefined : 60)
        assert.equal(data.weekly.remaining, week === 'missing' ? undefined : 80)
    })
}

test('session-log は新しい確認でも観測の古さを残す', () => {
    const data = snapshot({ 1: cutoff, 4: 'session-log' })
    assert.equal(data.source, 'session-log')
    assert.equal(data.oldObservation, true)
    assert.equal(data.checkDelayed, false)
})

test('確認から90分ちょうどで警告し、転記が新しくても解除しない', () => {
    const changes = { 1: cutoff, 2: cutoff }
    assert.equal(snapshot(changes, now - 1).checkDelayed, false)
    assert.equal(snapshot(changes).checkDelayed, true)
    assert.equal(snapshot(changes).exportDelayed, false)
})

test('転記から90分経過時は確認も古く、両方を判別できる', () => {
    const changes = { 1: cutoff, 2: cutoff, 3: cutoff }
    assert.equal(snapshot(changes, now - 1).exportDelayed, false)
    assert.equal(snapshot(changes).exportDelayed, true)
    assert.equal(snapshot(changes).checkDelayed, true)
})

for (const [name, expired] of [['5時間', [6]], ['週間', [8]], ['両方', [6, 8]]]) {
    test(name + 'のリセット時刻から率を隠し、日時は残す', () => {
        const changes = Object.fromEntries(expired.map(i => [i, new Date(now).toISOString()]))
        const data = snapshot(changes)
        for (const [index, key] of [[6, 'fiveHour'], [8, 'weekly']]) {
            assert.equal(snapshot(changes, now - 1)[key].status, 'available')
            if (expired.includes(index)) assert.deepEqual(data[key], { status: 'waiting', resetAt: now })
            else assert.deepEqual(data[key], snapshot()[key])
        }
    })
}

for (const recheck of [false, true]) {
    test('同一IDの' + (recheck ? '再確認' : '再転記') + 'で観測日時は進まない', async () => {
        const old = [row[0], cutoff, cutoff, cutoff, ...row.slice(4)]
        const first = await read(() => sheet([header, old]))
        const next = await read(() => sheet([header, [...old.slice(0, 2), recheck ? row[2] : cutoff, ...row.slice(3)]]))
        assert.equal(next.id, first.id)
        assert.equal(next.observedAt, first.observedAt)
        assert.equal(next.oldObservation, true)
        assert.equal(next.checkDelayed, !recheck)
        assert.equal(first.exportDelayed, true)
        assert.equal(next.exportDelayed, false)
    })
}

test('片方のセルだけ空欄でも他の情報を保持し、リセット済みは更新待ちを優先', () => {
    assert.equal(snapshot({ 6: '' }).fiveHour.resetAt, null)
    assert.equal(snapshot({ 5: '' }).fiveHour.resetAt, Date.parse(row[6]))
    assert.equal(snapshot({ 5: '', 6: row[3] }).fiveHour.status, 'waiting')
})

test('列ずれ、行数異常、不明な取得元、不正な日時・率は拒否する', () => {
    for (const values of [null, [], [header], [header, row, row], [header.toReversed(), row],
        [header, [...row, 1]], [header, {}]]) assert.throws(() => quotaSnapshot(values, now))
    for (const changes of [{ 0: ' ' }, { 4: 'unknown' }, { 1: '2026-02-30T00:00:00Z' },
        { 2: row[3], 3: row[2] }, { 1: row[3] }, { 3: row[6] }, { 6: '2026-12-30T19:00:00' },
        { 8: 123 }, { 7: -1 }, { 5: 100.1 }, { 7: NaN }, { 5: '0' }, { 5: null }]) {
        assert.throws(() => snapshot(changes))
    }
})

test('通信・権限・応答の異常では前回値を返さず、再取得で復旧する', async () => {
    await read(() => sheet([header, row]))
    for (const status of [400, 403, 404, 429, 503]) {
        await assert.rejects(read(() => new Response(null, { status })), /Sheet unavailable/)
    }
    await assert.rejects(read(() => { throw new Error('offline') }), /offline/)
    await assert.rejects(read(() => Response.json({ values: [header, row] })), /Invalid sheet/)
    assert.equal((await read(() => sheet([header, row]))).weekly.remaining, 80)
})

test('専用設定を持つdevelop・staging Previewだけを許可', () => {
    const env = {
        POC_QUOTA_ENABLED: 'true', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop',
        POC_QUOTA_SHEET: 'dummy', POC_PREVIEW_SA: 'demo@dummy.iam.gserviceaccount.com',
        POC_WIF_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/test/providers/demo',
    }
    assert.equal(quotaConfig(env).sheet, 'dummy')
    assert.ok(quotaConfig({ ...env, VERCEL_GIT_COMMIT_REF: 'staging' }))
    for (const key of Object.keys(env)) assert.equal(quotaConfig({ ...env, [key]: undefined }), null)
    for (const change of [{ VERCEL_ENV: 'production' }, { VERCEL_GIT_COMMIT_REF: 'other' },
        { POC_QUOTA_ENABLED: 'false' }, { POC_QUOTA_SHEET: '../other' },
        { POC_WIF_PROVIDER: 'invalid' }, { POC_PREVIEW_SA: 'invalid' }]) {
        assert.equal(quotaConfig({ ...env, ...change }), null)
    }
})
