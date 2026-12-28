# Personal Dashboard

予定、体重の推移、所持金をひとつの画面で確認できる、本人専用のダッシュボードを開発しています。データの記録や編集は、引き続きGoogleカレンダーやGoogleスプレッドシートで行います。

**現在は要件定義と技術調査を終え、既存のTodoアプリからの移行を進める段階です。** ローカルで起動すると、パスキーでログインして自分のタスクを管理できるTodoアプリが開きます。

## 正式公開までの配信制限

Vercelの初回作成は、この変更が `main` に入った後に行います。Production Branch を `main` にし、システム環境変数の自動公開を有効にします。

- `npm run dev` と `VERCEL_ENV=preview` のビルドでは通常のアプリを使えます。develop・staging のPreviewはアクセスを制限し、ダミーデータだけを使います。
- Productionと環境未指定のビルドでは、`next.config.ts` の `pageExtensions` で `src/app/route.holding.ts` だけをアプリの入口にします。通常のページ、認証API、Proxy、TodoのServer Actionsは配信しません。公開用の静的ファイルは別扱いなので、`public/` 等には非公開情報を置きません。
- 判定はビルド時です。Preview成果物の本番への流用や本番ドメインの直接割り当ては避け、mainから再ビルドします。

### ローカルでの確認

PowerShellで `$env:VERCEL_ENV='production'` を設定し、`npm run build` の成功後に `npm run start -- -H 127.0.0.1 -p 3187` を実行します。別の端末でも同じ値を設定し、`node scripts/check-holding.mjs` で準備中画面、旧経路の拒否、Server Actionsの登録が空であることを確認します。サーバーを停止し、両端末で値を `preview` に変えてビルドから繰り返すと、通常のログイン導線を確認できます。確認後は両端末を閉じます。

### 解除と復旧

旧Todo・旧認証・検証専用経路を取り除き、stagingで本人限定アクセスと未認証時の拒否を確認してから解除します。専用PRで `next.config.ts` の分岐を外し、準備中ルートと確認スクリプトを削除して正式版のテストに切り替えます。Production相当で再検証し、承認後にdevelop → staging → mainの順に反映します。問題があれば承認のうえ、準備中画面を確認済みのProductionデプロイに戻します。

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

現行アプリはNext.js 16、React 19、TypeScriptで実装しています。認証にはパスキー（WebAuthn）を使い、ユーザーごとのタスクをPrisma経由でSQLiteに保存します。

CIと同じNode.js 24系とnpmを用意し、リポジトリのルートで次のコマンドを順に実行します。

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
