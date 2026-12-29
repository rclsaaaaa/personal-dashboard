import { withPocOwner } from '@/lib/poc-auth/server'
import { calendarConfig, calendarRange, readCalendar } from '@/lib/poc-google/calendar'
import { issueToken } from '@/lib/poc-google/token'

const headers = { 'Cache-Control': 'private, no-store' }
const failure = (status: number) => new Response(null, { status, headers })

export async function POST(request: Request) {
    const config = calendarConfig(process.env)
    if (!config) return failure(404)
    try {
        const base = process.env.APP_BASE_URL
        if (!base || request.headers.get('origin') !== new URL(base).origin) return failure(403)
        const monday = new URL(request.url).searchParams.get('monday')
        let range
        try {
            range = calendarRange(Date.now(), monday ?? undefined)
        } catch {
            return failure(400)
        }
        const result = await withPocOwner(async () => {
            const issued = await issueToken(config.provider, config.account, 'calendar')
            if (issued.kind !== 'issued') throw new Error('Calendar unavailable')
            return readCalendar(range, config.calendar, issued.token, fetch)
        })
        if (result.status !== 200) return failure(result.status)
        return Response.json(result.data, { headers })
    } catch {
        return failure(503)
    }
}
