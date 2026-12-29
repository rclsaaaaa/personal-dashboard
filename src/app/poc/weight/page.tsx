import { notFound } from 'next/navigation'
import { readDemo } from '@/lib/poc-auth/server'
import { weightConfig } from '@/lib/poc-google/weight'
import { Weight } from './Weight'

export const dynamic = 'force-dynamic'

export default async function WeightPage() {
    if (!weightConfig(process.env)) notFound()
    const result = await readDemo()
    if (result.status === 401) return <a href="/auth/login?returnTo=/poc/weight">Auth0でログイン</a>
    if (result.status !== 200) notFound()
    return <Weight />
}
