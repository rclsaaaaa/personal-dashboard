import { withPocOwner } from '@/lib/poc-auth/server'
import { probeConfig, runProbe } from '@/lib/poc-google/probe'
import { issueToken } from '@/lib/poc-google/token'

export const runtime = 'nodejs'

function failure(status: number) {
    return Response.json({ error: '検証を実行できません' }, {
        status, headers: { 'Cache-Control': 'private, no-store' },
    })
}

export async function POST(request: Request) {
    const config = probeConfig(process.env)
    if (!config) return failure(404)
    try {
        const base = process.env.APP_BASE_URL
        if (!base || request.headers.get('origin') !== new URL(base).origin) return failure(403)
        const result = await withPocOwner(() => runProbe(config, issueToken, fetch))
        if (result.status !== 200) return failure(result.status)
        return Response.json(result.data, { headers: { 'Cache-Control': 'private, no-store' } })
    } catch {
        return failure(503)
    }
}
