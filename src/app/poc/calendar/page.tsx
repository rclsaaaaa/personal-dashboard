import { notFound } from 'next/navigation'
import { readDemo } from '@/lib/poc-auth/server'
import { calendarConfig } from '@/lib/poc-google/calendar'
import { Calendar } from './Calendar'

export const dynamic = 'force-dynamic'

export default async function CalendarPage() {
    if (!calendarConfig(process.env)) notFound()
    const result = await readDemo()
    if (result.status === 401) return <a href="/auth/login?returnTo=/poc/calendar">Auth0でログイン</a>
    if (result.status !== 200) notFound()
    return <Calendar />
}
