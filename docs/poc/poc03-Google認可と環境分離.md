# PoC-03 Google認可と環境分離

[PoC一覧](README.md) ｜ **Vercel OIDCとGoogle Cloud WIFを正式採用** ｜ stagingまで反映

## 目的と背景

Vercel Hobbyの1プロジェクトで、固定秘密鍵を保管せずにCalendarとSheetsの共有対象だけを読めるかを検証した。Previewから本番相当の権限を取得できないことも確認した。

## 検証方法・合否基準と結果

ローカルではGoogleの応答を模擬し、本人認証を含む15件のテストが成功した。Preview相当の検証APIはGETに405、別OriginのPOSTに403、未認証の同一OriginのPOSTに401を返した。Production相当のローカルビルドでは検証APIが配信されないことを確認した。

本人がdevelop（`2635421`）とstaging（`321009c`）の各Previewで[本人認証](poc02-本人認証.md)後に専用ダミーを使用した。各環境で未共有時、一時共有中、共有解除後に1回ずつ、計3回検証した。両環境とも次の8項目が期待値と一致した。

| 検証対象 | 合格条件 | 両Previewの結果 |
|---|---|---|
| 検証用サービスアカウント | 固定鍵なしで権限を借用できる | `issued` |
| 本番相当のダミーアカウント | IAMで借用を拒否する | `iam_denied` |
| 共有Calendar・Sheets | 両方を読み取れる | `reader_ok`・`read_ok` |
| 未共有Calendar・Sheets | 一時共有中だけ読み取れる | `not_found_verify_id`・`permission_denied` → 両方 `unexpected_access` → 元の拒否結果 |
| Calendar・Sheetsの書き込みAPIに空のJSONを送信 | 読み取り専用スコープで拒否する | 両方 `scope_denied` |

未共有側は同じIDのまま共有だけを切り替えた。一時共有中の `unexpected_access` は、IDの誤りによる取得失敗を除外するための期待値。共有解除後にも取得できれば不合格となる。

検証後、本人がダミーの共有と検証用のWIF権限付与を解除した。両Previewで検証機能を無効化して再デプロイし、画面の検証機能停止と `POST /api/poc/google` の404を確認した。

## 採否と理由

本人承認により、VercelのOIDCトークンをGoogle CloudのWorkload Identity Federation（WIF）で交換し、環境別サービスアカウントの権限を短時間だけ借用する方式を採用した。長期鍵を持たずに閲覧範囲を共有先に限定でき、書き込みと本番相当の権限取得も拒否された。

## 制約・未検証事項

今回のIAM設定では同一プロジェクトのPreviewはすべて同じ主体になる。ブランチ別環境変数だけではdevelopとstagingを相互に隔離できない。実際のProductionからのトークン発行・接続成功と、別プロジェクトからの借用拒否は未検証。

## 基本設計への反映

PreviewとProductionでサービスアカウントを分ける。Previewはダミー限定とし、実データはProduction専用アカウントだけに閲覧共有する。サーバーが本人確認後に読み取り専用スコープでAPIを呼び出す。

## 関連資料

- [実接続手順と判定方法](../research/Google認可と環境分離のPoC.md)・[Issue #51](https://github.com/rclsaaaaa/personal-dashboard/issues/51)（採用判断）
- [developの結果](https://github.com/rclsaaaaa/personal-dashboard/issues/51#issuecomment-8192217459)・[stagingの結果と停止確認](https://github.com/rclsaaaaa/personal-dashboard/issues/51#issuecomment-8192932075)
- [PR #61](https://github.com/rclsaaaaa/personal-dashboard/pull/61)（develop） → [PR #62](https://github.com/rclsaaaaa/personal-dashboard/pull/62)（staging）
