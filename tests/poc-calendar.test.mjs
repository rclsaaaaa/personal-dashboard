import assert from 'node:assert/strict'
import test from 'node:test'
import { syncAgenda } from '../src/lib/poc-google/agenda.ts'
import { calendarConfig, calendarRange, readCalendar } from '../src/lib/poc-google/calendar.ts'

const sunday = Date.parse('2027-01-03T14:59:59Z')
const range = calendarRange(sunday)
const timed = (summary, start, end) => ({ summary, start: { dateTime: start }, end: { dateTime: end } })
const full = (summary, start, end) => ({ summary, start: { date: start }, end: { date: end } })
const read = (r, request) => readCalendar(r, 'demo@group.calendar.google.com', 'dummy', request)
const empty = () => Response.json({ items: [] })

test('翌週では一覧を保持し、今週に戻ると名称変更・追加・削除を両日に反映する', async () => {
    const now = Date.parse('2026-12-30T09:00:00+09:00')
    const initial = await read(calendarRange(now), () => Response.json({ items: [
        full('変更前', '2026-12-30', '2026-12-31'), full('削除予定', '2026-12-31', '2027-01-01'),
    ] }))
    const next = await read(calendarRange(now, initial.next), empty)
    const retained = syncAgenda(initial.agenda, next.week)
    assert.deepEqual(retained, initial.agenda)
    const back = await read(calendarRange(now, next.previous), () => Response.json({ items: [
        full('変更後', '2026-12-30', '2026-12-31'), full('追加', '2026-12-30', '2026-12-31'),
    ] }))
    const updated = syncAgenda(retained, back.week)
    assert.deepEqual(updated, back.week.slice(2, 4))
    assert.deepEqual(updated[0].events.map(e => e.title), ['変更後', '追加'])
    assert.deepEqual(updated[1].events, [])
})

test('日曜から月曜に日付を跨いでも、週切替で重なる片方だけを更新する', async () => {
    const initial = await read(range, () => Response.json({ items: [
        full('元の予定', '2027-01-03', '2027-01-05'),
    ] }))
    const monday = sunday + 1000
    const next = await read(calendarRange(monday, initial.next), () => Response.json({
        items: [full('月曜の変更', '2027-01-04', '2027-01-05')],
    }))
    const moved = syncAgenda(initial.agenda, next.week)
    assert.deepEqual(moved, [initial.agenda[0], next.week[0]])
    assert.equal(moved[1].events[0].title, '月曜の変更')
    const back = await read(calendarRange(monday, next.previous), empty)
    assert.deepEqual(syncAgenda(moved, back.week), [{ date: '2027-01-03', events: [] }, next.week[0]])
})

test('専用フラグ付きのdevelop・staging Previewでのみ有効', () => {
    const env = {
        VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop', POC_CALENDAR_ENABLED: 'true',
        POC_WIF_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/demo/providers/vercel',
        POC_PREVIEW_SA: 'preview@dummy.iam.gserviceaccount.com',
        POC_SHARED_CALENDAR: 'demo@group.calendar.google.com',
    }
    assert.ok(calendarConfig(env))
    assert.ok(calendarConfig({ ...env, VERCEL_GIT_COMMIT_REF: 'staging' }))
    for (const change of [{ VERCEL_ENV: 'production' }, { VERCEL_GIT_COMMIT_REF: 'other' },
        { POC_CALENDAR_ENABLED: undefined }, { POC_SHARED_CALENDAR: 'primary' },
        { POC_WIF_PROVIDER: 'invalid' }, { POC_PREVIEW_SA: 'invalid' }]) {
        assert.equal(calendarConfig({ ...env, ...change }), null)
    }
})

test('年跨ぎの日曜は8日取得し、翌月曜の予定は一覧だけに入る', async () => {
    const view = await read(range, (url, options) => {
        const params = new URL(url).searchParams
        assert.equal(params.get('timeMin'), '2026-12-28T00:00:00+09:00')
        assert.equal(params.get('timeMax'), '2027-01-05T00:00:00+09:00')
        assert.equal(params.get('timeZone'), 'Asia/Tokyo')
        assert.equal(params.get('showDeleted'), 'false')
        assert.equal(params.get('singleEvents'), 'true')
        assert.equal(params.get('orderBy'), 'startTime')
        assert.equal(options.cache, 'no-store')
        return Response.json({ items: [
            timed('夜間', '2027-01-03T14:30:00Z', '2027-01-03T15:30:00Z'),
            full('休日', '2027-01-02', '2027-01-04'),
            full('翌週', '2027-01-04', '2027-01-05'),
            timed('境界', '2027-01-02T23:00:00+09:00', '2027-01-03T00:00:00+09:00'),
        ] })
    })
    assert.equal(view.week.length, 7)
    assert.equal(view.week[0].date, '2026-12-28')
    assert.deepEqual(view.week[5].events[1], { title: '境界', time: '23:00〜24:00' })
    assert.deepEqual(view.agenda, [
        { date: '2027-01-03', events: [{ title: '休日', time: '終日' }, { title: '夜間', time: '23:30〜翌日へ' }] },
        { date: '2027-01-04', events: [{ title: '翌週', time: '終日' }, { title: '夜間', time: '前日から〜00:30' }] },
    ])
    assert.deepEqual(view.week[6], view.agenda[0])
})

test('日付変更後も前週・翌週の取得では一覧を返さず、再読み込みで月火に更新', async () => {
    const before = await read(range, empty)
    const now = sunday + 1000
    for (const monday of [before.previous, before.next]) {
        const moved = await read(calendarRange(now, monday), empty)
        assert.equal(moved.week[0].date, monday)
        assert.equal(moved.agenda, null)
    }
    assert.equal(before.agenda[0].date, '2027-01-03')
    const after = await read(calendarRange(now), empty)
    assert.deepEqual(after.agenda.map(d => d.date), ['2027-01-04', '2027-01-05'])
    assert.equal(after.week[6].date, '2027-01-10')
    assert.deepEqual(after.week[0].events, [])
    for (const invalid of ['2027-01-05', '2027-02-29', '', 'bad']) {
        assert.throws(() => calendarRange(now, invalid))
    }
})

test('複数ページの展開済み繰り返し予定を残し、取消を除き、非公開名を補う', async () => {
    const view = await read(range, url => {
        const page = new URL(url).searchParams.get('pageToken')
        if (!page) return Response.json({ items: [full('定例', '2026-12-28', '2026-12-29')], nextPageToken: 'a+b' })
        assert.equal(page, 'a+b')
        return Response.json({ items: [
            { status: 'cancelled' }, full('定例', '2026-12-29', '2026-12-30'),
            full(undefined, '2026-12-30', '2026-12-31'),
        ] })
    })
    assert.deepEqual(view.week.flatMap(d => d.events.map(e => e.title)), ['定例', '定例', '予定あり'])
})

test('途中の失敗・不正応答・ページ循環を空予定や部分成功にしない', async () => {
    for (const response of [() => new Response(null, { status: 403 }), () => Response.json({}),
        () => Response.json({ items: [{}] }), () => Response.json({ items: [], nextPageToken: 'again' })]) {
        let calls = 0
        await assert.rejects(read(range, () => calls++ ? response() : Response.json({
            items: [full('定例', '2026-12-28', '2026-12-29')], nextPageToken: 'again',
        })))
        assert.equal(calls, 2)
    }
})
