export function cashConfig(env: Record<string, string | undefined>) {
    const { POC_WIF_PROVIDER: provider, POC_PREVIEW_SA: account, POC_CASH_SHEET: sheet } = env
    if (env.VERCEL_ENV !== 'preview' || env.POC_CASH_ENABLED !== 'true' ||
        !['develop', 'staging'].includes(env.VERCEL_GIT_COMMIT_REF ?? '') ||
        !provider || !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider) ||
        !account || !/^[a-z][a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(account) ||
        !sheet || !/^[a-zA-Z0-9_-]+$/.test(sheet)) return null
    return { provider, account, sheet }
}

type Rows = unknown[][]

function singleIndex(values: unknown[], target: string) {
    const index = values.indexOf(target)
    return index === values.lastIndexOf(target) ? index : -1
}

function address(months: Rows, labels: Rows, month: number) {
    const col = singleIndex(months[0] ?? [], month + '月')
    const row = singleIndex(labels.map(line => line[0]), '所持金')
    if (col < 2 || row < 1) return null
    let letters = ''
    for (let n = col + 1; n > 0; n = Math.floor((n - 1) / 26)) {
        letters = String.fromCharCode(65 + (n - 1) % 26) + letters
    }
    return letters + (row + 1)
}

export type CashResult = { today: string } & (
    { kind: 'amount'; amount: number } | { kind: 'blank' | 'invalid' | 'unresolved' }
)

export async function readCash(sheet: string, token: string, request: typeof fetch, now: number): Promise<CashResult> {
    const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10)
    const [year, month] = today.split('-').map(Number)
    const signal = AbortSignal.timeout(5000)
    async function batch(ranges: string[]): Promise<Rows[]> {
        const url = new URL('https://sheets.googleapis.com/v4/spreadsheets/' + sheet + '/values:batchGet')
        url.searchParams.set('valueRenderOption', 'UNFORMATTED_VALUE')
        url.searchParams.set('majorDimension', 'ROWS')
        for (const range of ranges) url.searchParams.append('ranges', "'" + year + "年'!" + range)
        const response = await request(url, {
            headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error', signal,
        })
        if (!response.ok) throw new Error('Sheet unavailable')
        const { valueRanges } = await response.json()
        if (!Array.isArray(valueRanges) || valueRanges.length !== ranges.length) throw new Error('Invalid ranges')
        return valueRanges.map(part => {
            const { values = [] } = part
            if (!part.range || part.majorDimension !== 'ROWS' || !Array.isArray(values) ||
                !values.every(Array.isArray)) throw new Error('Invalid rows')
            return values
        })
    }

    const headers = ['1:1', 'B:B']
    const [months, labels] = await batch(headers)
    const cell = address(months, labels, month)
    if (!cell) return { today, kind: 'unresolved' }

    // 取得の間に見出しが移動したら、以前の交点にある別の金額を使わない。
    const [currentMonths, currentLabels, rows] = await batch([...headers, cell])
    if (address(currentMonths, currentLabels, month) !== cell) return { today, kind: 'unresolved' }
    if (rows.length > 1 || rows[0]?.length > 1) throw new Error('Invalid cell')
    const amount = rows[0]?.[0]
    if (amount === undefined || amount === '') return { today, kind: 'blank' }
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return { today, kind: 'invalid' }
    return { today, kind: 'amount', amount }
}
