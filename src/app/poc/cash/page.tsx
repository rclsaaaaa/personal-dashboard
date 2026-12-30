import { notFound } from 'next/navigation'
import { readDemo } from '@/lib/poc-auth/server'
import { cashConfig } from '@/lib/poc-google/cash'
import { Cash } from './Cash'

export const dynamic = 'force-dynamic'

export default async function CashPage() {
    if (!cashConfig(process.env)) notFound()
    const result = await readDemo()
    if (result.status === 401) return <a href="/auth/login?returnTo=/poc/cash">Auth0でログイン</a>
    if (result.status !== 200) notFound()
    return <Cash />
}
