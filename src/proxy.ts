import type { NextRequest } from 'next/server'
import { createPocAuth } from '@/lib/poc-auth/server'

export async function proxy(request: NextRequest) {
    const auth = createPocAuth()
    if (!auth) return new Response(null, { status: 404 })
    return auth.client.middleware(request)
}

// 既存の /api/auth 以下には介入しない。データの認可は取得直前に行う。
export const config = {
    matcher: ['/auth/login', '/auth/callback', '/auth/logout'],
}
