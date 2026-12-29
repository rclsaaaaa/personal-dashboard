const day = 86400000
const jst = 9 * 3600000
const date = (ms: number) => new Date(ms + jst).toISOString().slice(0, 10)
const midnight = (key: string) => key + 'T00:00:00+09:00'

export function calendarConfig(env: Record<string, string | undefined>) {
    const { POC_WIF_PROVIDER: provider, POC_PREVIEW_SA: account, POC_SHARED_CALENDAR: calendar } = env
    if (env.VERCEL_ENV !== 'preview' || env.POC_CALENDAR_ENABLED !== 'true' ||
        !['develop', 'staging'].includes(env.VERCEL_GIT_COMMIT_REF ?? '') ||
        !provider || !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider) ||
        !account || !/^[a-z][a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(account) ||
        !calendar || !/^[a-zA-Z0-9_-]+@group\.calendar\.google\.com$/.test(calendar)) return null
    return { provider, account, calendar }
}

export function calendarRange(now: number, monday?: string) {
    const today = Date.parse(midnight(date(now)))
    const weekday = (new Date(today + jst).getUTCDay() + 6) % 7
    const start = monday === undefined ? today - weekday * day : Date.parse(midnight(monday))
    if (monday !== undefined && (!/^[1-9]\d{3}-\d\d-\d\d$/.test(monday) ||
        !Number.isFinite(start) || date(start) !== monday || new Date(start + jst).getUTCDay() !== 1)) {
        throw new Error('Invalid Monday')
    }
    // 初回の日曜だけ、明日の月曜まで含める。週切替時は一覧を取り直さない。
    const count = monday === undefined && weekday === 6 ? 8 : 7
    return { start, count, todayIndex: monday === undefined ? weekday : null }
}

type Span = { start: number; end: number; title: string; allDay: boolean }
type Point = { date?: string; dateTime?: string }
type Entry = { start: Point; end: Point; summary?: string; status?: string }

function instant(point: Point) {
    if (point.date && !point.dateTime && /^\d{4}-\d\d-\d\d$/.test(point.date)) {
        const ms = Date.parse(midnight(point.date))
        if (date(ms) === point.date) return ms
    }
    if (!point.date && point.dateTime && /T.*(Z|[+-]\d\d:\d\d)$/.test(point.dateTime)) {
        return Date.parse(point.dateTime)
    }
    throw new Error('Invalid event time')
}

function span(item: Entry): Span {
    const start = instant(item.start)
    const end = instant(item.end)
    if (!(start < end) || Boolean(item.start.date) !== Boolean(item.end.date)) {
        throw new Error('Invalid interval')
    }
    return { start, end, allDay: Boolean(item.start.date), title: item.summary?.trim() || '予定あり' }
}

const clock = (ms: number) => new Date(ms + jst).toISOString().slice(11, 16)

export async function readCalendar(range: ReturnType<typeof calendarRange>, calendar: string,
    token: string, request: typeof fetch) {
    const url = new URL('https://www.googleapis.com/calendar/v3/calendars/' +
        encodeURIComponent(calendar) + '/events')
    url.search = new URLSearchParams({
        timeMin: midnight(date(range.start)), timeMax: midnight(date(range.start + range.count * day)),
        timeZone: 'Asia/Tokyo', singleEvents: 'true', orderBy: 'startTime', showDeleted: 'false',
        fields: 'nextPageToken,items(status,summary,start,end)',
    }).toString()
    const events: Span[] = []
    const seen = new Set<string>()
    const signal = AbortSignal.timeout(8000)
    while (true) {
        const response = await request(url.toString(), {
            headers: { Authorization: 'Bearer ' + token }, redirect: 'error', cache: 'no-store', signal,
        })
        if (!response.ok) throw new Error('Calendar unavailable')
        const { items, nextPageToken } = await response.json()
        if (!Array.isArray(items)) throw new Error('Invalid calendar')
        for (const item of items) {
            if (item.status !== 'cancelled') events.push(span(item))
        }
        if (nextPageToken === undefined) break
        if (typeof nextPageToken !== 'string' || !nextPageToken || seen.has(nextPageToken)) {
            throw new Error('Invalid pagination')
        }
        seen.add(nextPageToken)
        url.searchParams.set('pageToken', nextPageToken)
    }
    events.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start - b.start)
    const days = Array.from({ length: range.count }, (_, i) => {
        const from = range.start + i * day
        const until = from + day
        return {
            date: date(from),
            events: events.filter(e => e.start < until && e.end > from).map(e => ({
                title: e.title,
                time: e.allDay ? '終日' : (e.start < from ? '前日から' : clock(e.start)) + '〜' +
                    (e.end > until ? '翌日へ' : e.end === until ? '24:00' : clock(e.end)),
            })),
        }
    })
    return {
        previous: date(range.start - 7 * day), next: date(range.start + 7 * day),
        week: days.slice(0, 7),
        agenda: range.todayIndex === null ? null : days.slice(range.todayIndex, range.todayIndex + 2),
    }
}

export type CalendarView = Awaited<ReturnType<typeof readCalendar>>
