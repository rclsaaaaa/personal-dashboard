import assert from 'node:assert/strict'
import test from 'node:test'
import { readForOwner } from '../src/lib/poc-auth/owner.ts'

const owner = { issuer: 'https://tenant.invalid/', subject: 'owner' }
const identity = { iss: owner.issuer, sub: owner.subject }

for (const [name, config, user, status] of [
    ['設定なし', null, identity, 503],
    ['発行元が空', { ...owner, issuer: '' }, identity, 503],
    ['本人IDが空白', { ...owner, subject: ' ' }, identity, 503],
    ['未認証', owner, null, 401],
    ['発行元が異なる', owner, { ...identity, iss: 'https://other.invalid/' }, 403],
    ['本人IDが異なる', owner, { ...identity, sub: 'other' }, 403],
    ['発行元なし', owner, { sub: owner.subject }, 403],
    ['本人IDなし', owner, { iss: owner.issuer }, 403],
]) {
    test(name + 'ではデータ取得前に拒否する', async () => {
        const result = await readForOwner(config, async () => user, () => assert.fail('データ取得'))
        assert.deepEqual(result, { status })
    })
}

test('本人の確認後に一度だけデータを読む', async () => {
    const calls = []
    const result = await readForOwner(owner, async () => {
        calls.push('session')
        return identity
    }, async () => {
        calls.push('data')
        return 'dummy'
    })
    assert.deepEqual(calls, ['session', 'data'])
    assert.deepEqual(result, { status: 200, data: 'dummy' })
})
