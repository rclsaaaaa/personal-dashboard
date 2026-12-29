import { withPocOwner } from '@/lib/poc-auth/server'
import { issueToken } from '@/lib/poc-google/token'
import { readWeight, weightConfig } from '@/lib/poc-google/weight'

const headers = { 'Cache-Control': 'private, no-store' }
const failure = (status: number) => new Response(null, { status, headers })

export async function POST(request: Request) {
    const config = weightConfig(process.env)
    if (!config) return failure(404)
    try {
        const base = process.env.APP_BASE_URL
        if (!base || request.headers.get('origin') !== new URL(base).origin) return failure(403)
        const now = Date.now()
        const result = await withPocOwner(async () => {
            const issued = await issueToken(config.provider, config.account, 'sheets')
            if (issued.kind !== 'issued') throw new Error('Sheet unavailable')
            return readWeight(config.sheet, issued.token, fetch, now)
        })
        if (result.status !== 200) return failure(result.status)
        return Response.json(result.data, { headers })
    } catch {
        return failure(503)
    }
}
