export const names = { calendar: '予定', weight: '体重', cash: '所持金', quota: 'GPT利用枠' }
export type Card = keyof typeof names
export type Scenario = 'normal' | 'auth-failure' | 'sheets-failure' | `delay-${Card}` | `fail-${Card}`

export function scenario(value: unknown): Scenario {
    if (value === 'auth-failure' || value === 'sheets-failure') return value
    for (const key of Object.keys(names) as Card[]) {
        if (value === 'delay-' + key) return `delay-${key}`
        if (value === 'fail-' + key) return `fail-${key}`
    }
    return 'normal'
}

export type Times = Partial<Record<Card | 'graph', number | null>>

export function completion(times: Times) {
    const { calendar, weight, cash } = times
    if (calendar === null || weight === null || cash === null) return null
    if (calendar === undefined || weight === undefined || cash === undefined) return undefined
    return Math.max(calendar, weight, cash)
}

export function summarize(trials: (number | null)[], limit: number) {
    const successes = trials.filter(ms => ms !== null && ms <= limit).length
    return { successes, total: trials.length, rate: trials.length ? successes / trials.length : null }
}
