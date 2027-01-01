import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { load } from 'js-yaml'

const workflow = load(readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'))
const job = workflow.jobs.notify
const userId = '123456789012345678'
const webhook = 'https://example.invalid/dummy'

// 実際の通知ステップをダミー環境で実行し、送信内容と警告だけを検査する。
async function simulate(overrides, response = { ok: true }) {
    const env = {
        WEBHOOK: webhook, USER_ID: userId, RESULT: 'success', SECONDS_ELAPSED: '32',
        GITHUB_REPOSITORY: 'example/app', GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_RUN_ID: '123', GITHUB_RUN_ATTEMPT: '2', GITHUB_REF_NAME: 'develop',
        COMMIT: '1234567890', ...overrides,
    }
    const requests = []
    const logs = []
    await runInNewContext(job.steps[0].run, {
        process: { env }, URL, AbortSignal,
        console: { log: (...args) => logs.push(args.join(' ')) },
        fetch: async (url, options) => {
            requests.push({ url, body: JSON.parse(options.body) })
            if (response instanceof Error) throw response
            return response
        },
    })
    return { requests, logs }
}

test('手動実行の成功はメンションなしで1件、該当回のログにリンクする', async () => {
    const { requests, logs } = await simulate({})
    assert.equal(requests.length, 1)
    assert.deepEqual(logs, [])
    const [{ url, body }] = requests
    assert.equal(url.searchParams.get('wait'), 'true')
    assert.equal(body.content, undefined)
    assert.deepEqual(body.allowed_mentions, { parse: [], users: [] })
    const [embed] = body.embeds
    assert.match(embed.title, /Passed/)
    assert.equal(embed.url, 'https://github.com/example/app/actions/runs/123/attempts/2')
    assert.deepEqual(embed.fields.map(field => field.value), ['example/app', '`develop`', '1234567', '32秒'])
})

test('PR失敗は本人だけにメンションし、タイトルは本文に展開しない', async () => {
    const { requests } = await simulate({
        RESULT: 'failure', PR_NUMBER: '42', PR_TITLE: '` @everyone <@987654321012345678>\n',
        GITHUB_HEAD_REF: 'feature', GITHUB_BASE_REF: 'develop',
    })
    assert.equal(requests.length, 1)
    const { body } = requests[0]
    assert.equal(body.content, '<@' + userId + '>')
    assert.deepEqual(body.allowed_mentions, { parse: [], users: [userId] })
    const [embed] = body.embeds
    assert.match(embed.title, /Failed/)
    const fields = Object.fromEntries(embed.fields.map(({ name, value }) => [name, value]))
    assert.equal(fields.Branch, '`feature → develop`')
    assert.ok(fields.PR.includes('https://github.com/example/app/pull/42'))
    assert.equal(fields['Failed Job'], 'Lint')
})

test('本人IDが不正ならメンションなしで失敗を通知する', async () => {
    const { requests, logs } = await simulate({ RESULT: 'failure', USER_ID: '@everyone' })
    assert.equal(requests[0].body.content, undefined)
    assert.deepEqual(requests[0].body.allowed_mentions.users, [])
    assert.match(logs[0], /DISCORD_CI_USER_ID/)
})

test('未設定時は送信せず、送信エラーではURLを出力しない', async () => {
    assert.equal(job['continue-on-error'], true)
    assert.deepEqual(job.permissions, {})
    assert.match(job.if, /!cancelled\(\)/)
    assert.equal((await simulate({ WEBHOOK: '' })).requests.length, 0)
    for (const response of [{ ok: false, status: 429 }, new Error(webhook)]) {
        const { requests, logs } = await simulate({}, response)
        assert.equal(requests.length, 1)
        assert.match(logs[0], /^::warning::/)
        assert.ok(!logs.join('').includes(webhook))
    }
})
