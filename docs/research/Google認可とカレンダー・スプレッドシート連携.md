# Google認可・Calendar・Sheets API

調査基準日 2026-12-27 ｜ F-03〜F-10、NF-01〜NF-03、NF-06 ｜ [調査一覧](README.md)

## 1. 認可方式の比較

[Auth0で本人を確認](本人認証とセッション管理.md)した後、Next.jsのサーバー側でGoogleに接続する。利用者のGoogleアカウントと、プログラムに閲覧権限を与えるサービスアカウントは別の主体である。

| 方式 | 特徴と判断 |
|---|---|
| 本人のGoogle OAuth | 本人として取得できるが、継続利用には同意・トークンの保管、更新、失効への対応が必要 |
| サービスアカウントのJSON秘密鍵 | セットアップが比較的単純だが、長期鍵の保管・交換・漏洩時対応が必要 |
| Workload Identity Federation（WIF） | 採用。VercelのOIDCトークンを使って短期の認証情報を取得する。初期の信頼設定をPoCで検証する |

[VercelのGCP接続手順](https://vercel.com/docs/oidc/gcp)と[GoogleのWIF仕様](https://cloud.google.com/iam/docs/workload-identity-federation)を基に、サービスアカウントの権限借用で読み取る。Google公式認証ライブラリと標準fetchを使う。対象が3種類の読み取り処理に限られるので、APIクライアントの追加を避ける。型付きクライアントを使わない分、レスポンスの型・欠損・エラーはアプリで検査する。

## 2. データの境界

Google Cloudは1プロジェクト、[サービスアカウント](https://cloud.google.com/iam/docs/service-account-overview)はstaging用と本番用の2つ。通常のGoogleアカウントを環境ごとに新規作成する必要はない。

- 検証用にはダミーカレンダーとダミーファイル、本番用には本人のメインカレンダーと対象ファイルだけを個別に閲覧共有する。書き込み権限は不要。
- [OIDCクレーム](https://vercel.com/docs/oidc/reference)で発行元、対象、チーム、プロジェクト、環境を限定する。Productionだけが本番用の権限を借用できることを検証する。[Previewの共有範囲](インフラと環境分離・監視・費用.md)にも注意する。
- スコープは `calendar.events.readonly` と `spreadsheets.readonly`。ファイルIDや範囲はサーバー側で決定し、ブラウザから任意の参照先を指定させない。
- [Sheetsの権限](https://developers.google.com/workspace/sheets/api/scopes)はファイル単位。既存の体重・所持金ファイルを直接共有する方針を採用した。専用ファイルへの転記と比べて反映遅延や管理負担を抑えられるが、取得範囲外のタブにも閲覧権限が及ぶ。権限範囲を縮小する場合はファイル分離を再検討する。

## 3. 予定の取得

[events.list](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)に本人のカレンダーIDを明示する。サービスアカウントの `primary` に依存しない。他人の共有カレンダーは対象外。

- 日本時間の月曜0時から翌月曜0時までと、今日・明日を含む範囲を初回にまとめて取得する。日曜は翌月曜分も含めて火曜0時まで取得する。週切替では切替先の7日分だけを取得し、一覧と日付が重なる日の予定にもその結果を反映する。
- `timeMin` は終了日時の下限、`timeMax` は開始日時の上限で、ともに境界を含まない。日跨ぎの予定は重なる各日に表示する。[終日予定の終了日](https://developers.google.com/workspace/calendar/api/v3/reference/events)も含めない。
- `singleEvents=true` で繰り返し予定を展開し、`orderBy=startTime`、`showDeleted=false` を使う。ページが分かれる場合は `nextPageToken` がなくなるまで取得する。
- 表示用に予定名、開始・終了、識別子、状態、遷移先などに絞る。閲覧権限で詳細が隠れる予定は「予定あり」とする案。予定なしと取得失敗は区別する。

## 4. シートの取得

本人が指定したファイルの構造と数式を確認した。以下は参照時の配置であり、実値・URL・識別子は記録しない。

[values.get](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get) は単一範囲、[values.batchGet](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet) は同一ファイル内の複数範囲に使う。別ファイルは並列に取得する。[UNFORMATTED_VALUE](https://developers.google.com/workspace/sheets/api/reference/rest/v4/ValueRenderOption) で計算結果を取得し、日付シリアル値、途中の空欄、末尾の省略を考慮する。

### 体重

| 行 | 役割 |
|---|---|
| 1 | B列以降の日付。右方向に記録が増える |
| 2・3 | 朝・夜。実測記録の有無を確認する |
| 4 | 日平均。最新体重とグラフに使う |
| 5・6 | 1週間平均・2週間平均。最新値とグラフに使う |

体重管理表の1〜6行を全期間取得する。列位置を保って日付ごとに対応付け、基準日以前で実測のある最新日を特定する。3つの平均値はすべて同じ列から取得し、再計算や別の日の補完はしない。グラフは取得済みデータを日付順に切り替える。未記録日は0で描画しない。

朝か夜だけ記録された日はシートの日平均を採用し、一部の平均が欠けたら該当値だけを欠損表示する案。重複日、計算エラー、全期間未記録時の表示は基本設計で決定する。

### 所持金

基準日の年別タブを選び、1行目の月見出しとB列の「所持金」の交点を使う。確認時は23行目。「合計」「総合計」は別項目。年により最初の月が異なるため列番号を固定しない。取得範囲を必要な見出しと候補セルに限定し、項目が移動した場合は見出しの照合を優先する。

入力状況に応じて代替値を返す数式がある。表示は対象月の計算結果であり、口座のリアルタイム残高を保証しない。0は有効な金額。対象の年月や項目がない場合、空欄、数式エラーの扱いは別々に検証する。

### GPT利用枠

[Muse連携](Muse連携の技術調査.md)の専用ファイルから最新1件を読む。記録時刻と両枠が同じ計測に属することを検証する。

## 5. 制限とPoC

[Calendar Standard Tier](https://developers.google.com/workspace/calendar/api/guides/quota)は毎分プロジェクトあたり10,000件、ユーザーあたり600件。[Sheets読み取り](https://developers.google.com/workspace/sheets/api/limits)はそれぞれ300件、60件。通常の初回表示は予定1回と各ファイル1回の計4回を想定し、認可、ページ分割、再試行は別に見積もる。

PoCでは検証用の共有先だけ読めること、対象外のダミーファイルが拒否されること、日曜・月末・年末・終日・繰り返し・日跨ぎ、欠損・数式・残高0を確認する。権限不足や利用制限時の扱いは[性能・障害分離](表示性能と障害分離.md)に従う。
