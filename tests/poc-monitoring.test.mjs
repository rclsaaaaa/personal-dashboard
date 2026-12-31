import test from 'node:test'
import assert from 'node:assert/strict'
import { monitoringEnabled, probe } from '../src/lib/poc-monitoring.ts'

const dsn = 'https://dummy@example.invalid/1'

test('develop・stagingのPreviewで明示的な有効化と送信先が必要', () => {
    const env = {
        VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'develop',
        POC_MONITORING_ENABLED: 'true', POC_SENTRY_DSN: dsn,
    }
    assert.equal(monitoringEnabled(env), true)
    assert.equal(monitoringEnabled({ ...env, VERCEL_GIT_COMMIT_REF: 'staging' }), true)
    assert.equal(monitoringEnabled({ ...env, VERCEL_GIT_COMMIT_REF: 'feature' }), false)
    for (const key of Object.keys(env)) assert.equal(monitoringEnabled({ ...env, [key]: '' }), false)
    assert.equal(monitoringEnabled({ ...env, VERCEL_ENV: 'production' }), false)
})

async function simulate(key, status = 200) {
    const envelopes = []
    const logs = []
    const result = await probe(key, dsn, () => ({
        async send(envelope) {
            envelopes.push(envelope)
            if (!status) throw new Error('DUMMY_TRANSPORT_SECRET')
            return { statusCode: status }
        },
        async flush() { return true },
    }), line => logs.push(JSON.parse(line)))
    assert.doesNotMatch(JSON.stringify({ logs, envelopes }), /dummy|65\.43|Cookie|example\.invalid/i)
    return { result, envelopes, logs }
}

test('シナリオ以外の値はログにも通信にも渡さない', async () => {
    for (const key of ['__proto__', 'constructor', 'unknown', ['server'], null]) {
        assert.deepEqual(await simulate(key), { result: 'invalid', envelopes: [], logs: [] })
    }
})

test('SDKの送信直前で個人情報と自動収集項目を除外し、1操作につき1件に集約する', async () => {
    for (const [key, code] of Object.entries({
        calendar: 'CALENDAR_DENIED', sheets: 'SHEETS_RATE_LIMIT', auth: 'GOOGLE_AUTH_DENIED',
        server: 'UNEXPECTED', browser: 'CLIENT_EXCEPTION', privacy: 'PRIVACY_PROBE',
    })) {
        const { result, envelopes, logs } = await simulate(key)
        assert.equal(result, 'accepted')
        assert.equal(logs.length, 1)
        assert.equal(envelopes.length, 1)
        const [, items] = envelopes[0]
        assert.equal(items.length, 1)
        const [, event] = items[0]
        assert.deepEqual(event.fingerprint, ['poc06', code])
        assert.equal(event.tags.code, code)
        assert.deepEqual(logs[0], { environment: 'preview', ...event.tags })
        for (const field of ['request', 'user', 'breadcrumbs', 'contexts', 'extra', 'exception', 'server_name']) {
            assert.equal(event[field], undefined)
        }
    }
})

test('同種の再発は同じグループ。通信失敗・制限超過を成功と表示しない', async () => {
    const fingerprint = async () => (await simulate('server')).envelopes[0][1][0][1].fingerprint
    assert.deepEqual(await fingerprint(), await fingerprint())
    for (const status of [0, 429, 500]) {
        const { result, logs } = await simulate('calendar', status)
        assert.equal(result, 'unavailable')
        assert.equal(logs[1].code, 'SENTRY_UNAVAILABLE')
    }
    const offline = await simulate('offline')
    assert.equal(offline.envelopes.length, 0)
    assert.equal(offline.result, 'unavailable')
})
