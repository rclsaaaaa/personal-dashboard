import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { load } from 'js-yaml'

const ci = load(readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'))
const workflow = load(readFileSync(new URL('../.github/workflows/discord-notify.yml', import.meta.url), 'utf8'))
const job = workflow.jobs.notify
const userId = '123456789012345678'
const webhook = 'https://example.invalid/dummy'

const run = {
    event: 'workflow_dispatch', conclusion: 'success', path: '.github/workflows/ci.yml',
    head_repository: { full_name: 'example/app' }, head_branch: 'develop', head_sha: '1234567890',
    id: 123, run_attempt: 2, html_url: 'https://github.com/example/app/actions/runs/123',
    run_started_at: '2027-01-01T00:00:00Z', updated_at: '2027-01-01T00:00:32Z',
}

// GitHubのイベントファイルと両APIをダミーに置き換えて実際の通知ステップを実行する。
async function simulate(event = {}, { secrets, response = { ok: true }, jobs = [] } = {}) {
    const env = {
        WEBHOOK: webhook, USER_ID: userId, ACTIONS_TOKEN: 'dummy', ...secrets,
        GITHUB_REPOSITORY: 'example/app', GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_API_URL: 'https://api.github.com', GITHUB_EVENT_PATH: 'event.json',
    }
    const process = { env }
    const requests = []
    const lookups = []
    const logs = []
    await runInNewContext(job.steps[0].run, {
        process, URL, AbortSignal,
        require: () => ({ readFileSync: () => JSON.stringify({ workflow_run: { ...run, ...event } }) }),
        console: { log: (...args) => logs.push(args.join(' ')) },
        fetch: async (url, options) => {
            if (String(url).startsWith(env.GITHUB_API_URL)) {
                lookups.push(url)
                return { ok: jobs !== null, json: async () => ({ jobs }) }
            }
            assert.equal(options.headers.Authorization, undefined)
            requests.push({ url, body: JSON.parse(options.body) })
            if (response instanceof Error) throw response
            return response
        },
    })
    return { requests, logs, lookups, exitCode: process.exitCode }
}

test('CIから通知を分離し、同じリポジトリのCI成功・失敗だけを対象にする', () => {
    assert.equal(ci.jobs.notify, undefined)
    assert.equal(ci.jobs.lint.name, 'Lint')
    assert.deepEqual(workflow.on, { workflow_run: { workflows: [ci.name], types: ['completed'] } })
    assert.deepEqual(workflow.permissions, { actions: 'read' })
    // 条件式はJSと共通の比較・論理演算のみ。GitHub上での起動はmain反映後に確認する。
    const matches = overrides => runInNewContext(job.if, {
        github: { repository: 'example/app', event: { workflow_run: { ...run, ...overrides } } },
    })
    assert.equal(matches({}), true)
    assert.equal(matches({ event: 'pull_request', conclusion: 'failure' }), true)
    for (const event of [{ conclusion: 'cancelled' }, { event: 'push' },
        { path: 'other.yml' }, { head_repository: { full_name: 'fork/app' } }]) {
        assert.equal(matches(event), false)
    }
})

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
    const { requests, lookups } = await simulate({
        event: 'pull_request', conclusion: 'failure', display_title: '` @everyone <@987654321012345678>\n',
        head_branch: 'feature', pull_requests: [{ number: 42, base: { ref: 'develop' } }],
    }, { jobs: [{ name: 'Lint', conclusion: 'failure' }, { name: 'Test', conclusion: 'success' }] })
    assert.deepEqual(lookups, ['https://api.github.com/repos/example/app/actions/runs/123/attempts/2/jobs?per_page=100'])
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
    const { requests, logs } = await simulate({ conclusion: 'failure' }, { secrets: { USER_ID: '@everyone' } })
    assert.equal(requests[0].body.content, undefined)
    assert.deepEqual(requests[0].body.allowed_mentions.users, [])
    assert.match(logs[0], /DISCORD_CI_USER_ID/)
})

test('ジョブ取得失敗・PR番号欠落でも元のCIの情報を送る', async () => {
    const { requests, logs } = await simulate({
        event: 'pull_request', display_title: '修正', pull_requests: [], conclusion: 'failure',
    }, { jobs: null })
    assert.match(logs[0], /Could not load/)
    assert.equal(requests[0].body.embeds[0].fields[2].value, '`修正`')
    assert.equal(requests[0].body.embeds[0].fields[3].value, '実行ログを確認')
})

test('未設定時は送信せず、送信エラーはURLを出力せずに通知側だけ失敗させる', async () => {
    assert.equal((await simulate({}, { secrets: { WEBHOOK: '' } })).requests.length, 0)
    for (const response of [{ ok: false, status: 429 }, new Error(webhook)]) {
        const { requests, logs, exitCode } = await simulate({}, { response })
        assert.equal(requests.length, 1)
        assert.equal(exitCode, 1)
        assert.match(logs[0], /^::error::/)
        assert.ok(!logs.join('').includes(webhook))
    }
})
