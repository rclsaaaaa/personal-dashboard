const day = 86400000
const epoch = Date.UTC(1899, 11, 30)
const date = (serial: number) => new Date(epoch + serial * day).toISOString().slice(0, 10)

export function weightConfig(env: Record<string, string | undefined>) {
    const { POC_WIF_PROVIDER: provider, POC_PREVIEW_SA: account, POC_WEIGHT_SHEET: sheet } = env
    if (env.VERCEL_ENV !== 'preview' || env.POC_WEIGHT_ENABLED !== 'true' ||
        !['develop', 'staging'].includes(env.VERCEL_GIT_COMMIT_REF ?? '') ||
        !provider || !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider) ||
        !account || !/^[a-z][a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(account) ||
        !sheet || !/^[a-zA-Z0-9_-]+$/.test(sheet)) return null
    return { provider, account, sheet }
}

type Reading = number | null | 'invalid'
type RecordDay = { date: string; averages: Reading[] }

function reading(value: unknown): Reading {
    if (value == null || value === '') return null
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 'invalid'
}

export function weightHistory(values: unknown, now: number) {
    if (!Array.isArray(values) || values.length > 6 || !values.every(Array.isArray)) {
        throw new Error('Invalid rows')
    }
    const rows: unknown[][] = values
    const today = Math.floor((now + 9 * 3600000 - epoch) / day)
    const seen = new Set<number>()
    const records: RecordDay[] = []
    let invalidMeasurement = false
    const width = Math.max(0, ...rows.map(row => row.length))
    // A列は見出し。末尾の空欄は行ごとに省略されるので、列を詰めない。
    for (let col = 1; col < width; col++) {
        const serial = rows[0][col]
        if (rows.every(row => reading(row[col]) === null)) continue
        if (typeof serial !== 'number' || !Number.isInteger(serial) || serial < 1 || serial > 2958465) {
            throw new Error('Invalid date')
        }
        if (serial > today) continue
        if (seen.has(serial)) throw new Error('Duplicate date')
        seen.add(serial)
        const measurements = [reading(rows[1]?.[col]), reading(rows[2]?.[col])]
        if (measurements.includes('invalid')) invalidMeasurement = true
        if (!measurements.some(value => typeof value === 'number')) continue
        records.push({ date: date(serial), averages: [3, 4, 5].map(i => reading(rows[i]?.[col])) })
    }
    records.sort((a, b) => a.date.localeCompare(b.date))
    return { today: date(today), records, invalidMeasurement }
}

export type WeightHistory = ReturnType<typeof weightHistory>

export function period(history: WeightHistory, days: number) {
    const start = Date.parse(history.today) - (days - 1) * day
    const records = new Map(history.records.map(r => [r.date, r]))
    return Array.from({ length: days }, (_, i) => {
        const key = new Date(start + i * day).toISOString().slice(0, 10)
        return records.get(key) ?? { date: key, averages: [null, null, null] }
    })
}

export async function readWeight(sheet: string, token: string, request: typeof fetch, now: number) {
    const range = encodeURIComponent("'体重'!1:6")
    const url = 'https://sheets.googleapis.com/v4/spreadsheets/' + sheet + '/values/' + range +
        '?majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER'
    const response = await request(url, {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
        signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error('Sheet unavailable')
    const data = await response.json()
    if (data.majorDimension !== 'ROWS' || !data.range) throw new Error('Invalid sheet')
    return weightHistory(data.values === undefined ? [] : data.values, now)
}
