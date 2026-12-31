'use client'

import { useState, useTransition } from 'react'

const cases = {
    calendar: 'カレンダーの権限不足', sheets: '体重シートの利用制限',
    auth: '共通のGoogle認可失敗', server: 'サーバー例外', browser: 'ブラウザ例外',
    privacy: 'ダミー個人情報を含む例外', offline: 'Sentry送信失敗（外部送信なし）',
}

export function Controls({ run }: { run: (scenario: string) => Promise<string> }) {
    const [message, setMessage] = useState('未実行')
    const [pending, start] = useTransition()
    function check(key: string, label: string) {
        start(async () => {
            try {
                const result = key === 'browser' ? await checkBrowser() : await run(key)
                const text = result === 'accepted' ? 'Sentry受付成功。通知と記録は別途確認してください。'
                    : result === 'unavailable' ? 'Sentry受付未確認。画面は引き続き使用できます。'
                    : '実行できません。設定とログイン状態を確認してください。'
                setMessage(label + ' — ' + text)
            } catch {
                setMessage('通信失敗。再度ログイン状態を確認してください。')
            }
        })
    }
    function checkBrowser() {
        try {
            JSON.parse('DUMMY_BROWSER_SECRET')
            return 'invalid'
        } catch {
            // ブラウザの例外内容はサーバーにも渡さない。
            return run('browser')
        }
    }
    return <>
        <div className="grid gap-2">
            {Object.entries(cases).map(([key, label]) => (
                <button key={key} disabled={pending} onClick={() => check(key, label)}
                    className="rounded-lg bg-indigo-700 p-3 text-white disabled:opacity-50">{label}</button>
            ))}
        </div>
        <p role="status">{pending ? '確認中…' : message}</p>
    </>
}
