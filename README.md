# Personal Dashboard

予定、体重の推移、所持金をひとつの画面で確認できる、本人専用のダッシュボードを開発しています。データの記録や編集は、引き続きGoogleカレンダーやGoogleスプレッドシートで行います。

**現在は要件定義と技術調査を終え、既存のTodoアプリからの移行を進める段階です。** ローカルで起動すると、パスキーでログインして自分のタスクを管理できるTodoアプリが開きます。

## ダッシュボードで確認できるようにする情報

| 項目 | 表示する内容 | データの取得元 |
| --- | --- | --- |
| 予定 | 週ごとのカレンダーと、今日・明日の予定一覧 | Googleカレンダー |
| 体重 | 最新の記録と、日平均・1週間平均・2週間平均の推移 | Googleスプレッドシート |
| 所持金 | 当月の所持金 | Googleスプレッドシート |

GPTの利用枠についても、5時間枠と週間枠の残量やリセット日時を表示する予定です。初回リリースに含められるかは、Museとの連携を検証して判断します。

移行後はVercelで運用し、本人認証には外部サービスを利用します。アプリ専用のデータベースは設けません。Todo機能は廃止する予定で、既存データの扱いは別途決定します。

## 技術スタック

| 分類 | 使用技術 |
| --- | --- |
| 言語・スタイル | ![TypeScript](https://img.shields.io/badge/-TypeScript-555.svg?logo=typescript&style=flat) ![JavaScript](https://img.shields.io/badge/-JavaScript-276DC3.svg?logo=javascript&style=flat) ![CSS3](https://img.shields.io/badge/-CSS3-1572B6.svg?logo=css3&style=flat) |
| フレームワーク・ライブラリ | ![Next.js](https://img.shields.io/badge/-Next.js-000000?style=flat&logo=next.js) ![React](https://img.shields.io/badge/-React-555.svg?logo=react&style=flat) |
| 実行環境 | ![Node.js](https://img.shields.io/badge/-Node.js-555.svg?logo=nodedotjs&style=flat) |
| ホスティング（移行後） | ![Vercel](https://img.shields.io/badge/-Vercel-000000?style=flat&logo=vercel) |

## 開発資料

- [要件定義書](docs/要件定義書.md) — 初回リリースの範囲、受入基準、未決定事項
- [技術調査結果](docs/research/README.md) — 既存アプリの構成、移行方針、外部サービスとの連携方法
- [開発ルール](AGENTS.md) — Codexを使ったAI駆動開発の目的と進め方

## 現行のTodoアプリをローカルで起動する

現行アプリはNext.js 15、React 19、TypeScriptで実装しています。認証にはパスキー（WebAuthn）を使い、ユーザーごとのタスクをPrisma経由でSQLiteに保存します。

Node.jsとnpmを用意し、リポジトリのルートで次のコマンドを順に実行します。CIではNode.js 20を使用しています。

```sh
npm ci
npx prisma migrate dev
npm run dev
```

`npm ci` で依存パッケージをインストールすると、Prisma Clientも自動生成されます。`npx prisma migrate dev` はローカルのSQLiteデータベース（`prisma/dev.db`）にマイグレーションを適用します。新しいマイグレーションを取り込んだときも実行してください。

起動後は [http://localhost:3000](http://localhost:3000) を開きます。初回はパスキーを登録してください。ログイン後はタスクの作成・編集・削除ができます。

## コードの確認

| コマンド | 内容 |
| --- | --- |
| `npm run lint` | ESLintでコードを検査する |
| `npm run build` | 本番用にビルドする |

`develop`、`staging`、`main` 向けのプルリクエストでは、[GitHub Actions](.github/workflows/ci.yml) が `npm run lint` を実行します。

## ライセンス

[![MITライセンス](https://img.shields.io/badge/license-MIT-blue.svg?style=flat)](LICENSE)
