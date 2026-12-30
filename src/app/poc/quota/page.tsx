import { notFound } from 'next/navigation'
import { readDemo } from '@/lib/poc-auth/server'
import { quotaConfig } from '@/lib/poc-google/quota'
import { Quota } from './Quota'

export const dynamic = 'force-dynamic'

export default async function QuotaPage() {
    if (!quotaConfig(process.env)) notFound()
    const result = await readDemo()
    if (result.status === 401) return <a href="/auth/login?returnTo=/poc/quota">Auth0でログイン</a>
    if (result.status !== 200) notFound()
    return <Quota />
}
