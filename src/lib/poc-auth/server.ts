import { Auth0Client } from '@auth0/nextjs-auth0/server'
import { readForOwner } from './owner'

export function createPocAuth() {
    const domain = process.env.AUTH0_DOMAIN
    const subject = process.env.POC_OWNER_SUB
    const appBaseUrl = process.env.APP_BASE_URL
    if (
        process.env.VERCEL_ENV === 'production' ||
        process.env.POC_AUTH_ENABLED !== 'true' ||
        !domain || !/^[a-z0-9.-]+$/.test(domain) ||
        !subject?.trim() || !appBaseUrl?.startsWith('https://') ||
        !process.env.AUTH0_CLIENT_ID?.trim() || !process.env.AUTH0_CLIENT_SECRET?.trim() ||
        !process.env.AUTH0_SECRET?.trim()
    ) return null

    const client = new Auth0Client({
        domain,
        appBaseUrl,
        enableAccessTokenEndpoint: false,
        session: { cookie: { name: 'poc_auth_session', secure: true } },
        // SDKの既定のユーザー情報にはissが残らないため、検証済みの2項目だけを保存する。
        beforeSessionSaved: async session => ({
            ...session,
            user: { sub: session.user.sub, iss: session.user.iss },
        }),
    })
    return { client, owner: { issuer: `https://${domain}/`, subject } }
}

export async function withPocOwner<T>(read: () => Promise<T>) {
    const auth = createPocAuth()
    return readForOwner(
        auth?.owner ?? null,
        async () => (await auth?.client.getSession())?.user ?? null,
        read,
    )
}

export function readDemo() {
    return withPocOwner(async () => ({ message: '本人確認済みのダミーデータ' }))
}
