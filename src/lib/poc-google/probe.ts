type Env = Record<string, string | undefined>

export function enabled(env: Env) {
    return env.VERCEL_ENV === 'preview' && env.POC_GOOGLE_ENABLED === 'true' &&
        (env.VERCEL_GIT_COMMIT_REF === 'develop' || env.VERCEL_GIT_COMMIT_REF === 'staging')
}

export function probeConfig(env: Env) {
    const {
        POC_WIF_PROVIDER: provider, POC_PREVIEW_SA: preview, POC_CONTROL_SA: control,
        POC_SHARED_CALENDAR: calendar, POC_PRIVATE_CALENDAR: privateCalendar,
        POC_SHARED_SHEET: sheet, POC_PRIVATE_SHEET: privateSheet,
    } = env
    const account = /^[a-z][a-z0-9-]+@[a-z][a-z0-9-]+\.iam\.gserviceaccount\.com$/
    const calendarId = /^[a-zA-Z0-9_-]+@group\.calendar\.google\.com$/
    const sheetId = /^[a-zA-Z0-9_-]+$/
    if (!enabled(env) || !provider ||
        !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(provider) ||
        !preview || !control || !account.test(preview) || !account.test(control) ||
        preview === control || preview.split('@')[1] !== control.split('@')[1] ||
        !calendar || !privateCalendar || !calendarId.test(calendar) || !calendarId.test(privateCalendar) ||
        calendar === privateCalendar || !sheet || !privateSheet ||
        !sheetId.test(sheet) || !sheetId.test(privateSheet) || sheet === privateSheet
    ) return null
    return { provider, preview, control, calendar, privateCalendar, sheet, privateSheet }
}

type Config = NonNullable<ReturnType<typeof probeConfig>>
type Token = { kind: 'issued'; token: string } | { kind: 'iam_denied' | 'exchange_failed' }
type IssueToken = (provider: string, account: string) => Promise<Token>

const events = (id: string) => 'https://www.googleapis.com/calendar/v3/calendars/' +
    encodeURIComponent(id) + '/events'
const spreadsheet = (id: string) => 'https://sheets.googleapis.com/v4/spreadsheets/' + id

// Googleのレスポンスや例外の本文をブラウザにもログにも渡さない。
async function check(request: typeof fetch, token: string, url: string,
    kind: 'calendar' | 'sheet' | 'private' | 'write') {
    const write = kind === 'write'
    try {
        const response = await request(url, {
            method: write ? 'POST' : 'GET',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            // 予定の必須項目もシートの更新命令も送らない。400では拒否の証拠にならない。
            body: write ? '{}' : undefined,
            redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
        })
        if (response.ok && (write || kind === 'private')) return 'unexpected_access'
        if (response.status === 404 && kind === 'private') return 'not_found_verify_id'
        if (response.status === 403) {
            const { error } = await response.json()
            const reasons = error?.details?.map((d: { reason?: string }) => d.reason) ?? []
            if (write && reasons.includes('ACCESS_TOKEN_SCOPE_INSUFFICIENT')) return 'scope_denied'
            if (kind === 'private' && error?.status === 'PERMISSION_DENIED' &&
                reasons.length === 0 && !error.errors?.length) return 'permission_denied'
            return 'other_forbidden'
        }
        if (!response.ok) return 'http_' + response.status
        const data = await response.json()
        if (kind === 'calendar') {
            return data.accessRole === 'reader' && data.items?.[0]?.summary === 'POC-03'
                ? 'reader_ok' : 'check_role_or_marker'
        }
        return data.values?.[0]?.[0] === 'POC-03' ? 'read_ok' : 'check_marker'
    } catch {
        return 'request_failed'
    }
}

export async function runProbe(config: Config, issue: IssueToken, request: typeof fetch) {
    const preview = await issue(config.provider, config.preview)
    if (preview.kind !== 'issued') return { preview: preview.kind }

    // 本番相当のダミーアカウントでは、誤って借用できてもAPIは呼ばない。
    const control = await issue(config.provider, config.control)
    if (control.kind === 'issued') return { preview: 'issued', control: 'unexpected_access' }

    const readCalendar = (id: string) => check(request, preview.token,
        events(id) + '?maxResults=1&fields=accessRole,items(summary)',
        id === config.calendar ? 'calendar' : 'private')
    const readSheet = (id: string) => check(request, preview.token,
        spreadsheet(id) + '/values/A1', id === config.sheet ? 'sheet' : 'private')
    const [calendar, sheet, privateCalendar, privateSheet] = await Promise.all([
        readCalendar(config.calendar), readSheet(config.sheet),
        readCalendar(config.privateCalendar), readSheet(config.privateSheet),
    ])
    const calendarWrite = calendar === 'reader_ok'
        ? await check(request, preview.token, events(config.calendar), 'write') : 'skipped'
    const sheetWrite = sheet === 'read_ok'
        ? await check(request, preview.token, spreadsheet(config.sheet) + ':batchUpdate', 'write') : 'skipped'
    return { preview: 'issued', control: control.kind, calendar, sheet, privateCalendar, privateSheet,
        calendarWrite, sheetWrite }
}
