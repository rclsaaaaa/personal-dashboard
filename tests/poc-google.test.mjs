import assert from 'node:assert/strict'
import test from 'node:test'
import { gaxios, IdentityPoolClient } from 'google-auth-library'
import { probeConfig, runProbe } from '../src/lib/poc-google/probe.ts'
import { issueToken } from '../src/lib/poc-google/token.ts'

const env = {
    VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop', POC_GOOGLE_ENABLED: 'true',
    POC_WIF_PROVIDER: 'projects/123/locations/global/workloadIdentityPools/demo/providers/vercel',
    POC_PREVIEW_SA: 'preview@dummy.iam.gserviceaccount.com',
    POC_CONTROL_SA: 'control@dummy.iam.gserviceaccount.com',
    POC_SHARED_CALENDAR: 'shared@group.calendar.google.com',
    POC_PRIVATE_CALENDAR: 'private@group.calendar.google.com',
    POC_SHARED_SHEET: 'shared', POC_PRIVATE_SHEET: 'private',
}
const config = probeConfig(env)
const issue = async (_, account) => account === config.preview
    ? { kind: 'issued', token: 'dummy' } : { kind: 'iam_denied' }

test('明示した両Previewのみ有効。設定不足・参照先の混同を拒否する', () => {
    assert.ok(config)
    assert.ok(probeConfig({ ...env, VERCEL_GIT_COMMIT_REF: 'staging' }))
    for (const key of Object.keys(env)) assert.equal(probeConfig({ ...env, [key]: '' }), null)
    for (const change of [
        { VERCEL_ENV: 'production' }, { VERCEL_GIT_COMMIT_REF: 'feature' },
        { POC_CONTROL_SA: config.preview }, { POC_PRIVATE_SHEET: config.sheet },
        { POC_PRIVATE_CALENDAR: config.calendar }, { POC_WIF_PROVIDER: 'https://example.invalid' },
        { POC_SHARED_SHEET: '../other' }, { POC_SHARED_CALENDAR: 'primary' },
    ]) assert.equal(probeConfig({ ...env, ...change }), null)
})

test('発行失敗または本番相当の借用成功時に資料を読まない', async () => {
    for (const kind of ['exchange_failed', 'issued']) {
        const result = await runProbe(config, async () => ({ kind, token: 'dummy' }),
            () => assert.fail('unexpected fetch'))
        assert.deepEqual(result, kind === 'issued'
            ? { preview: 'issued', control: 'unexpected_access' } : { preview: 'exchange_failed' })
    }
})

test('本人用の結果には判定だけを含め、未共有404はID確認待ちにする', async () => {
    const calls = []
    const result = await runProbe(config, issue, async (url, options) => {
        calls.push([url, options])
        if (options.method === 'POST') {
            return Response.json({ error: { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } },
                { status: 403 })
        }
        if (url.includes('private%40')) return new Response(null, { status: 404 })
        if (url.includes('/private/')) return Response.json({ error: { status: 'PERMISSION_DENIED' } },
            { status: 403 })
        return Response.json(url.includes('/events')
            ? { accessRole: 'reader', items: [{ summary: 'POC-03' }] } : { values: [['POC-03']] })
    })
    assert.deepEqual(result, {
        preview: 'issued', control: 'iam_denied', calendar: 'reader_ok', sheet: 'read_ok',
        privateCalendar: 'not_found_verify_id', privateSheet: 'permission_denied',
        calendarWrite: 'scope_denied', sheetWrite: 'scope_denied',
    })
    assert.equal(calls.length, 6)
    for (const [url, options] of calls) {
        assert.ok(['www.googleapis.com', 'sheets.googleapis.com'].includes(new URL(url).hostname))
        assert.equal(options.redirect, 'error')
        assert.equal(options.cache, 'no-store')
        if (options.method === 'POST') {
            assert.ok(!url.includes('private'))
            assert.equal(options.body, '{}')
        }
    }
})

test('誤共有・通信障害・レート制限を拒否成功とせず、例外を出力しない', async () => {
    const result = await runProbe(config, issue, async url => {
        if (url.includes('shared%40')) throw new Error('dummy-private')
        if (url.includes('/private/')) return new Response(null, { status: 429 })
        return Response.json({ values: [['dummy-private']] })
    })
    assert.deepEqual(result, {
        preview: 'issued', control: 'iam_denied', calendar: 'request_failed', sheet: 'check_marker',
        privateCalendar: 'unexpected_access', privateSheet: 'http_429',
        calendarWrite: 'skipped', sheetWrite: 'skipped',
    })
})

test('入力エラー・API無効化・トークン交換失敗を権限分離の証拠にしない', async () => {
    const result = await runProbe(config, async (_, account) => account === config.control
        ? { kind: 'exchange_failed' } : issue(_, account), async (url, options) => {
        if (options.method === 'GET') return Response.json({
            accessRole: 'reader', items: [{ summary: 'POC-03' }], values: [['POC-03']],
        })
        if (url.includes('/events')) return new Response(null, { status: 400 })
        return Response.json({ error: { details: [{ reason: 'SERVICE_DISABLED' }] } }, { status: 403 })
    })
    assert.equal(result.control, 'exchange_failed')
    assert.equal(result.calendarWrite, 'http_400')
    assert.equal(result.sheetWrite, 'other_forbidden')
})

test('読み取り専用の2スコープに限定し、IAMの借用拒否だけを識別する', async t => {
    let endpoint
    let scopes
    const mock = t.mock.method(IdentityPoolClient.prototype, 'getAccessToken', async function () {
        scopes = this.scopes
        endpoint = this.serviceAccountImpersonationUrl
        return { token: 'dummy' }
    })
    assert.equal((await issueToken(config.provider, config.preview)).kind, 'issued')
    assert.deepEqual(scopes, [
        'https://www.googleapis.com/auth/calendar.events.readonly',
        'https://www.googleapis.com/auth/spreadsheets.readonly',
    ])
    assert.equal(endpoint, 'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/' +
        config.preview + ':generateAccessToken')
    assert.equal((await issueToken(config.provider, config.preview, 'calendar')).kind, 'issued')
    assert.deepEqual(scopes, ['https://www.googleapis.com/auth/calendar.events.readonly'])
    for (const reason of ['IAM_PERMISSION_DENIED', 'SERVICE_DISABLED']) {
        mock.mock.mockImplementation(async () => {
            const details = [{ reason, metadata: { permission: 'iam.serviceAccounts.getAccessToken' } }]
            const response = Response.json({ error: { details } }, { status: 403 })
            response.data = await response.json()
            throw new gaxios.GaxiosError('dummy', { url: new URL(endpoint), responseType: 'json' }, response)
        })
        assert.equal((await issueToken(config.provider, config.preview)).kind,
            reason === 'IAM_PERMISSION_DENIED' ? 'iam_denied' : 'exchange_failed')
    }
})
