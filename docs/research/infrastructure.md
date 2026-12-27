# インフラ、環境分離、監視と費用

調査基準日 2026-12-27 ｜ F-01、NF-01〜NF-06 ｜ [調査一覧](README.md)

## 1. 運用基盤

本人専用の非商用アプリとして[Vercel Hobby](https://vercel.com/pricing)を採用する。Git連携、Next.js実行環境、HTTPS付きの提供ドメインを利用できる。独自ドメインは購入しない。Functionsは日本からの通信時間を考慮して[東京（hnd1）](https://vercel.com/docs/regions)を第一候補とし、外部APIを含む時間は別途測る。

## 2. ブランチとデータの境界

作業ブランチ → develop → staging → main の順でレビューとマージを行う案。ローカルはマージ前の作業用。devとstagingは各ブランチへのマージ後に確認する。

| 利用場面 | 対象 | Vercel | データ・用途 |
|---|---|---|---|
| ローカル | 作業ブランチ | Development相当 | モックで実装・テスト |
| PR確認 | feature等 | Preview | モックで個別確認。正式なdevとは別 |
| dev | develop | Preview | モックで統合確認 |
| staging | staging | Preview | 検証用Auth0・Google APIとダミーデータでリリース判定 |
| prod | main | Production | 本人認証後に本番データを閲覧 |

管理負担を抑えるためVercelは1プロジェクト。[標準環境](https://vercel.com/docs/deployments/environments)と[ブランチ別環境変数](https://vercel.com/docs/environment-variables)を使い、有料のCustom Environmentsや独立した検証プロジェクトは使用しない。

- devとstagingは同じPreviewに属する。[標準OIDCのsub](https://vercel.com/docs/oidc/reference)ではブランチを区別できない。環境変数による接続先の切り替えだけで権限分離を保証しない。Preview全体から本番データを隔離する。
- [Google連携](google-integration.md)は1プロジェクト内で検証用・本番用の権限を分ける。Auth0の許可URL、セッション用秘密情報も検証・本番で分離する。stagingの安定した戻り先URLとPreview保護の共存をPoCで確認する。
- 実際の秘密情報は本人が管理画面に直接設定する。公開用変数に含めずローカルにも保存しない。Productionで設定が欠けた場合やモックが指定された場合はアクセスを拒否する。
- [Vercelの標準保護](https://vercel.com/docs/deployment-protection)だけでは本番ドメインを本人限定にできない。[アプリ側の認証・認可](authentication.md)を必須とする。

## 3. 記録・検知・通知

| 役割 | 採用方針 | 制約 |
|---|---|---|
| リクエスト・調査用ログ | [Vercel Runtime Logs](https://vercel.com/docs/logs/runtime)で正常なFunctions呼び出しと障害を確認 | Hobbyは1時間保持。全静的アクセスやブラウザ内の例外を網羅しない |
| 例外の検知・履歴 | [Sentry Developer](https://sentry.io/pricing/)で新規・再発エラーを追跡 | 処理済みのカード別エラーは明示的な報告が必要 |
| 本人への通知 | Sentryのメール通知 | 通知条件・頻度は基本設計で決める。アプリが起動しない障害は検知できない場合がある |

[Vercel Alerts](https://vercel.com/docs/alerts)はPro以上。本人専用で一時停止を許容するため、初回はアクセス急増の統計的監視や外形監視を導入しない。

共通エラー処理で機能名、定義済みのエラーコード、HTTPステータス、所要時間など許可した項目だけを記録する。サーバー出力はVercelが収集する。Sentryへの明示送信と未処理例外の自動収集で二重に報告しない。通知処理の失敗で画面を止めない。

[Sentryの標準収集項目](https://docs.sentry.io/platforms/javascript/guides/nextjs/data-management/data-collected/)にはURLのクエリやリクエスト本文が含まれ得る。外部例外の丸ごとの出力を避け、URL、ヘッダー、Cookie、本文、操作履歴、ユーザー情報を制限する。リプレイは使わない。Auth0コールバックやGoogleのURLに含まれる識別情報も検査対象とする。

## 4. 追加運用費の見込み

| 対象 | 調査時の条件 | 上限・留意点 |
|---|---|---|
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | 転送100GB、Functions 100万回、Active CPU 4時間、メモリ360GB時間 | 超過時は利用制限。多くの場合30日経過まで待つ。他プロジェクトを含む消費も確認 |
| [Auth0 Free](https://auth0.com/pricing) | 月間アクティブユーザー25,000人まで。利用者は本人のみ | 制限到達時の挙動は導入時に確認。復旧は管理画面を使い、外部メール配信を前提にしない |
| [Google IAM](https://cloud.google.com/iam/pricing)・[Google API](google-integration.md) | IAM API無料、Calendar StandardとSheetsの無償範囲を利用 | 割当超過時はリクエスト制限。有料枠を前提にしない |
| [Sentry Developer](https://sentry.io/pricing/) | 1人、エラー5,000件、メール通知 | 無料枠を超える追加利用は不可。記録・通知の欠落に注意 |
| GitHub・Muse | 既存契約内の利用を想定 | CIの実消費とMuseの追加LLM消費は未測定 |

1日100表示、30日、1表示につきFunctions 6回・転送500KB、1呼び出しのCPU時間50msと仮定すると、月18,000回・約1.5GB・CPU約15分。これは規模の試算であり、実使用量や将来の月額0円を保証しない。専用DB、独自ドメイン、外部メール配信の費用は想定しない。

## 5. PoCの判定項目

環境ごとにデータの参照範囲を確認する。ダミーの権限エラーとブラウザ例外を発生させ、原因を追える記録とメールの到達、機密情報の非送信を確認する。無料プランで実現できる通知条件、使用量と制限到達時の動作を本人が確認する。
