import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

// 起動中のローカルサーバーだけを対象にする。
const base = 'http://127.0.0.1:3187'
const request = (path, options) => fetch(base + path, { redirect: 'manual', ...options })

if (process.env.VERCEL_ENV === 'preview') {
  test('Previewでは通常の未ログイン導線が残る', async () => {
    const home = await request('/')
    assert.equal(home.status, 307)
    assert.equal(new URL(home.headers.get('location'), base).pathname, '/login')
    assert.equal((await request('/login')).status, 200)
  })
} else {
  test('トップは準備中画面だけを返す', async () => {
    const home = await request('/')
    assert.equal(home.status, 200)
    assert.match(home.headers.get('content-type'), /text\/html/)
    const html = await home.text()
    assert.match(html, /ただいま準備中です/)
    assert.doesNotMatch(html, /<script|<form|\/login|My Tasks/i)
  })

  test('旧認証・PoC・Todoを配信しない', async () => {
    for (const path of ['/login', '/register', '/todos', '/api/todos',
      '/auth/login', '/auth/callback', '/poc/owner', '/api/poc/owner', '/api/poc/google',
      '/api/auth/passkey/register/options', '/api/auth/passkey/register/verify',
      '/api/auth/passkey/authenticate/options', '/api/auth/passkey/authenticate/verify',
      '/api/auth/logout']) {
      for (const method of ['GET', 'POST']) {
        const response = await request(path, { method })
        assert.ok([404, 405].includes(response.status), `${method} ${path}: ${response.status}`)
      }
    }
  })

  test('Server Actionsが登録されずトップへのPOSTも拒否される', async () => {
    const manifest = JSON.parse(await readFile('.next/server/server-reference-manifest.json', 'utf8'))
    assert.deepEqual(manifest.node, {})
    assert.deepEqual(manifest.edge, {})
    const response = await request('/', { method: 'POST', headers: { 'Next-Action': 'dummy' } })
    assert.equal(response.status, 405)
  })
}
