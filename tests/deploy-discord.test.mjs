import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { load } from 'js-yaml'

const workflow = load(readFileSync(new URL('../.github/workflows/discord-deploy.yml', import.meta.url), 'utf8'))
const job = workflow.jobs.notify
const step = job.steps[0]
const user = '123456789012345678'
const webhook = 'https://example.invalid/mock-secret'
const deployment = {
    environment: 'preview', project: { name: 'personal-dashboard' },
    git: { ref: 'feature/demo', sha: 'abcdef1234'.repeat(4) },
    url: 'https://personal-dashboard-demo.vercel.app',
}

async function simulate(type, payload = {}, options = {}) {
    const event = {
        action: 'vercel.deployment.' + type,
        sender: { login: options.sender ?? 'vercel[bot]' },
        client_payload: { ...deployment, state: { type }, ...payload },
    }
    const requests = []
    const logs = []
    const process = { env: {
        WEBHOOK: webhook, USER_ID: user, GITHUB_EVENT_PATH: 'event.json',
        GITHUB_REPOSITORY: 'example/app', ...options.env,
    } }
    if (workflow.on.repository_dispatch.types.includes(event.action)
        && runInNewContext(job.if, { github: { event } })) {
        await runInNewContext(step.run, {
            process, URL, AbortSignal,
            require: () => ({ readFileSync: () => JSON.stringify(event) }),
            console: { log: message => logs.push(message) },
            fetch: async (url, init) => {
                requests.push({ url: String(url), redirect: init.redirect, body: JSON.parse(init.body) })
                if (options.error) throw options.error
                return { ok: options.ok ?? true }
            },
        })
    }
    return { requests, logs, exitCode: process.exitCode }
}

function fields(body) {
    return Object.fromEntries(body.embeds[0].fields.map(field => [field.name, field.value]))
}

test('既定ブランチで受けるVercelの結果だけを対象とし、checkoutもGitHub権限も使わない', async () => {
    assert.deepEqual(Object.keys(workflow.on), ['repository_dispatch'])
    assert.deepEqual(workflow.permissions, {})
    assert.equal(job.steps.length, 1)
    assert.equal(step.shell, 'node {0}')
    assert.equal(step.env.WEBHOOK, '${{ secrets.DISCORD_DEPLOY_WEBHOOK_URL }}')
    assert.equal(step.env.USER_ID, '${{ secrets.DISCORD_CI_USER_ID }}')
    for (const type of ['ready', 'promoted', 'pending', 'canceled', 'skipped', 'ignored']) {
        assert.equal((await simulate(type)).requests.length, 0)
    }
    for (const payload of [{ project: { name: 'other' } }, { environment: 'custom' },
        { state: { detail: 'deployment_deleted' } }]) {
        assert.equal((await simulate('error', payload)).requests.length, 0)
    }
    assert.equal((await simulate('success', {}, { sender: 'other' })).requests.length, 0)
})

for (const environment of ['preview', 'production']) {
    test(environment + 'の成功はデプロイ対象の情報を1件送り、メンションしない', async () => {
        const { requests, exitCode } = await simulate('success', { environment })
        assert.equal(exitCode, undefined)
        assert.equal(requests.length, 1)
        const [{ url, body, redirect }] = requests
        assert.equal(url, webhook + '?wait=true')
        assert.equal(redirect, 'error')
        assert.equal(body.content, undefined)
        assert.deepEqual(body.allowed_mentions, { parse: [], users: [] })
        assert.match(body.embeds[0].title, /Succeeded/)
        assert.deepEqual(fields(body), {
            Repository: 'example/app', Environment: environment === 'preview' ? 'Preview' : 'Production',
            Branch: '`feature/demo`', Commit: 'abcdef1', 'Deployment URL': deployment.url,
        })
    })

    test(environment + 'のビルドエラーとデプロイ失敗は本人だけに通知する', async () => {
        for (const type of ['error', 'failed']) {
            const { requests } = await simulate(type, {
                environment, git: { ref: '`@everyone\n<@999999999999999999>' },
            })
            assert.equal(requests.length, 1)
            const [{ body }] = requests
            assert.equal(body.content, '<@' + user + '>')
            assert.deepEqual(body.allowed_mentions, { parse: [], users: [user] })
            assert.match(body.embeds[0].title, /Failed/)
            assert.equal(fields(body).Branch, '`＿@everyone＿<@999999999999999999>`')
        }
    })
}

test('欠落情報をmainで補わず、不正なURLやIDを使わない', async () => {
    for (const url of [undefined, 'https://a.vercel.app/?token=dummy', 'https://a.vercel.app.example.org']) {
        const { requests, logs } = await simulate('failed', { url, git: null }, { env: { USER_ID: 'invalid' } })
        const [{ body }] = requests
        assert.equal(fields(body).Branch, '不明')
        assert.equal(fields(body).Commit, '不明')
        assert.equal(fields(body)['Deployment URL'], '取得不可')
        assert.equal(body.content, undefined)
        assert.match(logs[0], /warning/)
    }
})

test('Webhook未設定なら送信せず、HTTP・通信エラーは秘密値を出さずに失敗する', async () => {
    const skipped = await simulate('success', {}, { env: { WEBHOOK: '' } })
    assert.equal(skipped.requests.length, 0)
    assert.match(skipped.logs[0], /warning/)
    for (const options of [{ ok: false }, { error: new Error(webhook) }]) {
        const result = await simulate('success', {}, options)
        assert.equal(result.exitCode, 1)
        assert.deepEqual(result.logs, ['::error::Could not send deployment notification.'])
    }
})
