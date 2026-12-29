# Google認可と環境分離のPoC

[Issue #51](https://github.com/rclsaaaaa/personal-dashboard/issues/51) の実接続手順。
[Google連携の方針](Google認可とカレンダー・スプレッドシート連携.md)に沿って、
本人が作成した専用ダミーだけを使う。実際の予定・家計簿・体重記録は共有しない。

## 1. 信頼する範囲

- Vercel Hobbyの同一プロジェクトでOIDCの有効化と発行元を確認する。チーム固有の発行元を想定。
  トークンの表示やダウンロードは不要。標準の環境名では両ブランチとも `preview` になる。
  このPoCに限り develop と staging の両Previewで実接続を有効にする。
  アプリのブランチ判定は誤操作対策であり、他のPreviewのコードから検証用権限を隔離する保証はない。
- Google Cloudは1プロジェクト。本人が課金設定の状況と、IAM、Resource Manager、
  Service Account Credentials、Security Token Service、Calendar、Sheetsの各APIを確認する。
  新たな課金設定が必要なら先に費用と方針を確認する。
- 専用のWorkload Identity PoolにOIDCプロバイダを1つ作成する。
  発行元はVercelの設定と一致させる。対象はGoogleのデフォルトのAudienceとする。
  例のプレースホルダーは設定先で置き換える。Googleのプロジェクト番号は数字の値を使う。

| 項目 | 設定例 |
|---|---|
| 発行元（チーム固有の場合） | `https://oidc.vercel.com/<TEAM_SLUG>` |
| google.subject のマッピング | `assertion.owner_id + ':' + assertion.project_id + ':' + assertion.environment` |
| 属性条件 | `assertion.owner_id == '<TEAM_ID>' && assertion.project_id == '<VERCEL_PROJECT_ID>' && assertion.environment in ['preview', 'production']` |
| Vercelが発行するトークンのaud | `https://iam.googleapis.com/<POC_WIF_PROVIDER>` |
| Google STSへの交換要求のaudience | `//iam.googleapis.com/<POC_WIF_PROVIDER>` |

鍵を発行せず、プロジェクト全体のロールも持たないサービスアカウントを2つ用意する。
それぞれのアカウント上で `roles/iam.workloadIdentityUser` を以下の主体に個別付与する。
プール全体には付与しない。末尾の環境名まで照合する。

```text
検証用
principal://iam.googleapis.com/projects/<NUMBER>/locations/global/workloadIdentityPools/<POOL>/subject/<TEAM_ID>:<VERCEL_PROJECT_ID>:preview
本番相当のダミー用
principal://iam.googleapis.com/projects/<NUMBER>/locations/global/workloadIdentityPools/<POOL>/subject/<TEAM_ID>:<VERCEL_PROJECT_ID>:production
```

本番相当は拒否確認専用。実際の本番アカウントや本番データには接続しない。
両アカウントの存在とIAM設定を本人が確認してから実行する。存在しない借用先でも403になり得る。

## 2. ダミーとPreviewの準備

専用の非公開サブカレンダー2個と非公開スプレッドシート2個を作る。
各カレンダーに件名 `POC-03` の予定を1件だけ置き、各シートは先頭タブのA1を `POC-03` にする。
共有側の1組だけを検証用アカウントに予定詳細の閲覧可・シート閲覧者として共有する。
他方は未共有で開始する。一般公開・リンク共有やグループ経由の閲覧権限も確認する。

PoC-02の本人認証を両ブランチで設定し、各ブランチの安定URLと `APP_BASE_URL`、
Auth0の許可URLが一致することを確認する。次の変数は対象のPreviewにだけ設定し、再デプロイする。
ローカルの.env、Production、ブラウザには設定しない。

| 変数名 | 値 |
|---|---|
| POC_WIF_PROVIDER | `projects/<NUMBER>/locations/global/workloadIdentityPools/<POOL>/providers/<PROVIDER>` |
| POC_PREVIEW_SA / POC_CONTROL_SA | 検証用 / 本番相当ダミー用のサービスアカウントのメールアドレス |
| POC_SHARED_CALENDAR / POC_PRIVATE_CALENDAR | 共有 / 未共有のサブカレンダーID（末尾が `@group.calendar.google.com`） |
| POC_SHARED_SHEET / POC_PRIVATE_SHEET | 共有 / 未共有のスプレッドシートID |
| POC_GOOGLE_ENABLED | `true`（検証中のみ） |

## 3. 両Previewで個別に実行

本人が `/poc/owner` でログインし検証ボタンを押す。結果には判定名だけを返す。
Issueにはブランチ、検証条件、判定名、未達と制約のみ記録し、ID・画面全体・トークンを貼らない。

| 項目 | 期待値と確認点 |
|---|---|
| preview | `issued`。固定鍵なしで検証用アカウントを借用 |
| control | `iam_denied`。本番相当の借用がIAMで拒否される |
| calendar / sheet | `reader_ok` / `read_ok`。シートは共有設定も本人が照合 |
| privateCalendar / privateSheet | `permission_denied` や `not_found_verify_id`。下記の対照確認を行う |
| calendarWrite / sheetWrite | 両方 `scope_denied`。読み取り専用のスコープで書き込みAPIに空のJSONを送り、権限不足の理由を確認 |

未共有側のID誤りを除外するため、一時的に未共有側も検証用に閲覧共有し、
同じIDのまま両方が `unexpected_access` になることを確認する。直後にその共有を解除し、両方が再び拒否されることを確認する。
この対照確認中以外の `unexpected_access` は不合格。検証を止め、権限を見直す。
通信障害、API無効化、400、単独の404、汎用の403、未実行はいずれも合格に数えない。
空のJSONには予定の開始・終了やシートの更新命令を含めない。スコープによる拒否と資料の共有権限は別に評価する。

検証後は両Previewでフラグを無効化して再デプロイし、検証APIが404になることを確認する。
過去のデプロイには設定が残り得るため、不要な共有と検証用の借用権限も解除対象として確認する。
Productionからの接続成功・別プロジェクトからの拒否は、この2つのPreview試験だけでは実証できない。

## 公式資料

- [VercelのGoogle Cloud連携](https://vercel.com/docs/oidc/gcp)・[OIDCのクレーム](https://vercel.com/docs/oidc/reference)
- [Google CloudのWIF設定](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-other-providers)・[信頼条件の推奨事項](https://docs.cloud.google.com/iam/docs/best-practices-for-using-workload-identity-federation)・[STSのトークン交換](https://docs.cloud.google.com/iam/docs/reference/sts/rest/v1/TopLevel/token)
- [Calendarの読み取り](https://developers.google.com/workspace/calendar/api/v3/reference/events/list)・[予定追加](https://developers.google.com/workspace/calendar/api/v3/reference/events/insert)
- [Sheetsの読み取り](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/get)・[一括更新](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/batchUpdate)
