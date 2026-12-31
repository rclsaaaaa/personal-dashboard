# PoC-06 障害監視と無料枠

2026-12-31 ｜ [検証結果一覧](README.md) ｜ [Issue #57](https://github.com/rclsaaaaa/personal-dashboard/issues/57) ｜ [検証実装 PR #76](https://github.com/rclsaaaaa/personal-dashboard/pull/76)

## 目的と背景

本人が障害に気づき、個人データや認証情報を記録せずに失敗箇所と原因の種類を追えること（NF-05）、既存サービスに加えて発生する月額費用を0円に抑えられる条件と超過対策を説明できること（NF-06）を合否基準とした。

## 検証方法・合否基準と結果

### 障害の記録と通知（NF-05）

本人が develop Preview（`f6fd4e9`）の本人限定画面でダミー障害を発生させ、Vercel Runtime Logsのアプリ出力、Sentryのイベント、受信メールを照合した。ブラウザ例外も捕捉後に種類だけをサーバーへ渡し、サーバーから明示的に送信した。

Sentryの対象はこのアプリのプロジェクトのみ、環境は All Environments。WHEN は新規または解決済みの障害の再発、IF は Any event、Notify Member で本人のプライベートメールにトリガーごとに通知する設定とした。

| 条件・期待値 | 本人の確認結果 |
|---|---|
| 同じ障害は新規と解決後の再発だけ通知する | 予定の権限不足 `CALENDAR_DENIED`（403）は初回に到達。続く3回は追加通知なし。Resolve後の5回目に再発通知が到達 |
| 依存先と例外の発生箇所を識別し、新規通知が届く | 体重の `SHEETS_RATE_LIMIT`（429）、共通認可の `GOOGLE_AUTH_DENIED`（403）、サーバーの `UNEXPECTED`、ブラウザの `CLIENT_EXCEPTION` をログと照合。後から新規4件が1通にまとまって到達。遅延時間は未測定 |
| 例外に含めたダミー機微情報を残さない | `PRIVACY_PROBE` でアプリ出力・イベント・メールの3か所に混入なし |
| 監視先への送信に失敗しても操作できる | `DELIVERY_FAILURE` の模擬時に `SENTRY_UNAVAILABLE` を記録。イベント・メールはなく、操作を継続して再度Sheets障害を捕捉できた |

Sentry連携の直近30日集計は accepted 12件、dropped 0件。このうちPreviewのPoC-06は11件（予定5、体重2、共通認可・サーバー・ブラウザ・機微情報検査各1）。メールの通数とイベント件数は一致しない。

Codexがローカルでモックテスト4件の成功を確認した。対象環境と有効化条件、未定義入力の拒否、送信直前の項目制限と1操作1件の送信、同種障害のグループ化と通信失敗・429・500時の扱いを検証した。

### 無料枠と超過対策（NF-06）

本人が確認した契約・利用量と、公式資料上の通常枠を比較した。超過時の挙動は資料調査による。実際に枠を使い切る試験は行っていない。

| 対象 | 本人の画面で確認した値 | 通常枠・超過時の挙動と対策 |
|---|---|---|
| [Sentry Developer](https://sentry.io/pricing/) | 月額 $0。Business試用は2027-01-14まで。支払手段なし、Seer自動補充オフ。Errors 11件、追加 $0。試用中の100万件のうち99.5万件は付与分 | 通常は月5,000件、メール通知あり。[枠を超えたイベントは受理されず](https://docs.sentry.io/pricing/quotas/)、通知も欠ける。送信前に重複を抑え、残量とアプリログを確認する |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby) | 直近30日でFast Data Transfer 14.32 MB、Fast Origin Transfer 3.53 MB、CDN 1.3千件、Functions 524回、メモリ 0.10 GB時間、Active CPU 235秒 | 同順に100 GB、10 GB、100万件、100万回、360 GB時間、4時間。超過した機能は多くの場合30日経過まで制限される。全体の消費を監視し、更新頻度と呼び出し回数を抑える |
| [Auth0 Free](https://auth0.com/pricing) | 月額 $0。Users 25,000、M2M 1,000。利用者は本人1人 | 月間アクティブユーザー25,000人を超える場合は有料プランの選択が必要。本人限定を維持し、機械間認証（M2M）の枠は別管理とする |
| [Googleの保存容量](https://support.google.com/drive/answer/6374270?hl=en) | 既存のSheetsを使用。アプリ用DBは未作成。保存容量の残量は未確認 | 個人向け無料容量はDrive・Gmail・フォトで計15 GB。満杯になるとファイル作成やメール受信が制限されるため、残量を確認する |

Sentryの料金画面と連携集計では確認時点・集計範囲が異なるため、件数の差から送信漏れを推定しない。

#### 月間使用量の試算

1日100表示を30日続けると月3,000表示になる。以下は本番実測値ではない。

- Sentryは毎表示で1件送ると月3,000件。共通認可の失敗を4カードが別々に送ると月12,000件で通常枠を超える。通知をまとめても送信件数は減らない。
- Vercelは技術調査の仮定（1表示6呼び出し、転送500 KB）で月18,000回、約1.5 GB。1回50 msのCPU時間なら月15分。直近集計の平均（235秒 ÷ 524回）を当てはめると約135分になる。処理の内訳が異なるため、実装後に表示当たりの消費を再測定する。

#### Google Cloudの課金条件と接続確認

本人の画面では請求先をリンク済みで、無料トライアル中の費用は0円、クレジットは全額残っていた。終了は2027-03-31予定、またはクレジット消尽時の早い方。[自動で有料移行せず、未移行ならリソースが停止し、30日の猶予後に試用リソースが削除される](https://docs.cloud.google.com/free/docs/free-cloud-features)。本人が期限前に手動で従量課金へ移行する方針で、移行は未実施。固定月額はなくても有料利用分は課金され、[予算通知は支出の上限にならない](https://docs.cloud.google.com/billing/docs/how-to/budgets)。

- [Workspace APIのStandard](https://developers.google.com/workspace/guides/quota-pricing)を維持する。請求先のリンクと有料利用があり得るScaledへの変更は別。REST APIの公表値は毎分、プロジェクト全体／同一ユーザーで[Calendar](https://developers.google.com/workspace/calendar/api/guides/quota)が10,000／600件、[Sheets](https://developers.google.com/workspace/sheets/api/limits)の読み取りが300／60件。集中時は制限されるため、更新を抑え、一時的な制限には間隔を延ばして回数を限り再試行する。
- [IAM API](https://cloud.google.com/iam/pricing)は無料。[Cloud Logging](https://cloud.google.com/stackdriver/pricing)は通常ログの保存が月50 GiBまでプロジェクトごとに無料で、超過分や30日を超える保持に課金され得る。本人が `_Default` シンクの無効化を確認した（以前は204.89 KiB、保持30日、有料延長0 B）。無料の `_Required` は維持する。[APIの無効化後も保存費用が残り得る](https://docs.cloud.google.com/service-usage/docs/enable-disable)ため、リソースと請求も確認する。

本人が有効なAPIを29件から次の9件に絞ったことを確認した。Sheets、Calendar、Security Token Service、IAM Service Account Credentials、Cloud Logging、Cloud Resource Manager、IAM、Service Management、Service Usageを維持する。

削減後にWIFの一時権限とダミーデータの閲覧共有を付与し、本人がPreviewから実際のGoogle APIに接続した。Calendarの初回・翌週・更新と体重Sheetsの初回・更新は5/5回成功。直後も9 APIで、本人が対象時間帯に問題がないことを確認した。広い期間のIAM Credentials集計にはエラー率4%が残り、今回の操作による増減は特定できない。

### 検証後の停止確認

本人が両方の共有とWIFの一時権限を解除した。17:20（JST）に再デプロイした develop Preview の対象コミット・READY・エイリアスを照合し、本人が `/poc/calendar`、`/poc/weight`、`/poc/monitoring` の404を確認した。旧デプロイ固有URLは停止しておらず、応答も未確認。

## 採否と理由

本人はVercel Runtime LogsとSentry Developerを正式採用した。ダミー障害では機微情報を出さずに原因の種類を追え、新規・解決後の再発通知が届いた。本人利用で追加月額0円を目指せる条件と超過時の制約も確認できた。費用ゼロを保証するものではない。

## 制約・未検証事項

検証実装はdevelopまで反映し、staging・mainには未反映。本番、実障害、起動不能時の検知、例外の自動捕捉、全ログでの機微情報の除外は未検証。Sentryの試用終了後に通常枠での通知条件と到達を再確認する。Museの追加LLM消費量も未測定。

## 基本設計への反映

- 環境、機能、定義済みコード、該当するHTTPステータス、所要時間に記録内容を絞る。例外原文、URL、入力値、個人データ、認証情報は渡さない。監視先の障害で画面操作を止めない。
- 新規・解決後の再発を本人に通知する。共通認可の失敗は共通処理で1回だけ報告し、カードごとの再送や自動捕捉との二重送信を防ぐ。
- 現在の9 APIと既存のデータ保存先を維持する。今後、課金リスクのある機能・サービスは必ず導入前に料金、無料枠、超過時の影響と対策を調査し、本人に報告する。

## 関連資料

- [要件定義書](../要件定義書.md)（NF-05・06）・[インフラと環境分離・監視・費用](../research/インフラと環境分離・監視・費用.md)
- [Google認可と環境分離](poc03-Google認可と環境分離.md)・[GPT利用枠](poc04-d-GPT利用枠.md)・[表示性能と障害分離](poc05-表示性能と障害分離.md)
- [本人確認と送信操作](../../src/app/poc/monitoring/page.tsx)・[ブラウザ例外の捕捉](../../src/app/poc/monitoring/Controls.tsx)・[記録と送信](../../src/lib/poc-monitoring.ts)・[モックテスト](../../tests/poc-monitoring.test.mjs)
