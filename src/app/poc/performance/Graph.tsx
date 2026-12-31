'use client'

import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import type { WeightHistory } from '@/lib/poc-google/weight'

import { Marker } from './Measure'

const Trend = dynamic(async () => {
    const { Trend: Chart } = await import('../weight/Weight')
    return function MeasuredTrend({ history }: { history: WeightHistory }) {
        return <><Chart history={history} days={30} /><Marker card="graph" valid /></>
    }
}, { ssr: false })

export function Graph({ history }: { history: WeightHistory }) {
    const [ready, setReady] = useState(false)
    useEffect(() => {
        const timer = setTimeout(() => setReady(true), 0)
        return () => clearTimeout(timer)
    }, [])
    return <div className="min-h-48 text-sm">
        {ready && <Trend history={history} />}
    </div>
}
