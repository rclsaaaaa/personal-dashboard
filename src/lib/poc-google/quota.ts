export function quotaConfig(env: Record<string, string | undefined>) {
    const { POC_WIF_PROVIDER: provider, POC_PREVIEW_SA: account, POC_QUOTA_SHEET: sheet } = env
    if (env.VERCEL_ENV !== 'preview' || env.POC_QUOTA_ENABLED !== 'true' ||
        !['develop', 'staging'].includes(env.VERCEL_GIT_COMMIT_REF ?? '') ||
        !provider || !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider) ||
        !account || !/^[a-z][a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(account) ||
        !sheet || !/^[a-zA-Z0-9_-]+$/.test(sheet)) return null
    return { provider, account, sheet }
}

const columns = [
    'record_id', 'observed_at', 'checked_at', 'exported_at', 'source',
    'five_hour_used_percent', 'five_hour_reset_at', 'weekly_used_percent', 'weekly_reset_at',
]

function timestamp(value: unknown) {
    if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) {
        throw new Error('Invalid UTC timestamp')
    }
    const time = Date.parse(value)
    // Date.parse は存在しない日付を翌月に繰り上げることがある。
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 19) !== value.slice(0, 19)) {
        throw new Error('Invalid date')
    }
    return time
}

export function japanTime(time: number) {
    return new Date(time + 9 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
}

function quotaWindow(used: unknown, reset: unknown, now: number) {
    const resetAt = reset === '' || reset === undefined ? null : timestamp(reset)
    if (resetAt !== null && resetAt <= now) return { status: 'waiting', resetAt } as const
    if (used === '' || used === undefined) return { status: 'missing', resetAt } as const
    if (typeof used !== 'number' || !Number.isFinite(used) || used < 0 || used > 100) {
        throw new Error('Invalid percent')
    }
    return { status: 'available', used, remaining: Number((100 - used).toPrecision(15)), resetAt } as const
}

export function quotaSnapshot(values: unknown, updatedAt: number) {
    if (!Array.isArray(values) || values.length !== 2 || !values.every(Array.isArray)) {
        throw new Error('Invalid rows')
    }
    const [header, row]: unknown[][] = values
    if (header.length !== columns.length || !columns.every((name, i) => header[i] === name) ||
        row.length > columns.length) throw new Error('Invalid columns')
    const [id, observed, checked, exported, source, fiveUsed, fiveReset, weeklyUsed, weeklyReset] = row
    if (typeof id !== 'string' || !id.trim() || (source !== 'app-server-live' && source !== 'session-log')) {
        throw new Error('Invalid record')
    }
    const observedAt = timestamp(observed)
    const checkedAt = timestamp(checked)
    const exportedAt = timestamp(exported)
    if (observedAt > checkedAt || checkedAt > exportedAt || exportedAt > updatedAt) {
        throw new Error('Invalid time order')
    }
    const cutoff = updatedAt - 90 * 60000
    return {
        id, source, observedAt, checkedAt, exportedAt, updatedAt,
        oldObservation: observedAt <= cutoff,
        checkDelayed: checkedAt <= cutoff,
        exportDelayed: exportedAt <= cutoff,
        fiveHour: quotaWindow(fiveUsed, fiveReset, updatedAt),
        weekly: quotaWindow(weeklyUsed, weeklyReset, updatedAt),
    }
}

export type QuotaSnapshot = ReturnType<typeof quotaSnapshot>

export async function readQuota(sheet: string, token: string, request: typeof fetch, clock = Date.now) {
    const range = encodeURIComponent("'シート1'!A1:I2")
    const url = 'https://sheets.googleapis.com/v4/spreadsheets/' + sheet + '/values/' + range +
        '?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE'
    const response = await request(url, {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error('Sheet unavailable')
    const data = await response.json()
    if (data.majorDimension !== 'ROWS' || !data.range) throw new Error('Invalid sheet')
    return quotaSnapshot(data.values, clock())
}
