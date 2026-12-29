import { notFound } from 'next/navigation'
import { readDemo } from '@/lib/poc-auth/server'
import { enabled } from '@/lib/poc-google/probe'

export const dynamic = 'force-dynamic'

export default async function OwnerPage() {
    const result = await readDemo()
    if (result.status === 503) notFound()
    return (
        <section>
            <h1>本人認証の検証</h1>
            {result.status === 401 ? (
                <a href="/auth/login?returnTo=/poc/owner">Auth0でログイン</a>
            ) : (
                <>
                    <p>{result.status === 200 ? result.data.message : 'アクセスできません'}</p>
                    {result.status === 200 && enabled(process.env) && (
                        <form method="post" action="/api/poc/google">
                            <button type="submit">ダミー資料でGoogleの閲覧・書き込み拒否を検証</button>
                        </form>
                    )}
                    <a href="/auth/logout">Auth0からログアウト</a>
                </>
            )}
        </section>
    )
}
