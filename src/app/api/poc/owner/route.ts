import { readDemo } from '@/lib/poc-auth/server'

export const dynamic = 'force-dynamic'

export async function GET() {
    const result = await readDemo()
    return Response.json(result.status === 200 ? result.data : { error: 'アクセスできません' }, {
        status: result.status,
        headers: { 'Cache-Control': 'private, no-store' },
    })
}
