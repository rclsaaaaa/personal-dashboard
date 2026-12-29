# PoC-01 Next.js 16への移行

[PoC一覧](README.md) ｜ **移行済み** ｜ mainまで反映

## 目的と背景

後続の本人認証・Google連携を検証できる実行環境を整える。調査時点のReact 19.0.0は候補のAuth0 SDKの依存条件を満たさず、CIのNode.js 20系もGoogle連携用ライブラリ候補の対象外だった。連携機能を追加する前に、基盤の更新だけで問題が起きないか切り分けた。

## 検証方法・合否基準と結果

Node.js 24.11.1の隔離環境で、実際の環境変数ファイルを使わずに検証した。

| 方法 | 合格条件 | 結果 |
|---|---|---|
| `npm ci` | クリーンな状態から依存関係を復元できる | 成功 |
| `npm run lint` と `tsc --noEmit` | Lint・型検査がエラーなく終了する | 成功。Lint警告は3件 |
| `npm run build` | 本番用ビルドが完了する | 成功 |
| 開発サーバーとローカルの本番用サーバーで `/login` を取得 | 両方で画面を配信できる | ともにHTTP 200 |
| 開発起動前後の `AGENTS.md` を比較 | Next.jsによる自動追記がない | 変更なし |
| PR #44のGitHub Actions | 必須チェック `Lint` が通る | 成功（PR #45・#46に記録） |

## 採否と理由

Next.js 16.5.3、React・React DOM 19.3.1へ移行し、CIとNode.js型定義を24系に合わせた。後続SDKの依存条件に合わせながら、既存のビルドと検査を維持できた。

## 制約・未検証事項

- React・アクセシビリティ関連プラグインがESLint 10対応を宣言していなかったため、移行時はサポート終了済みの9.39.2を暫定維持した。旧認証の画面遷移に関する警告が3件残った。
- PoC-01時点でVercel上の動作と旧認証の実機パスキーは未確認。後続の[PoC-02](poc02-本人認証.md)ではAuth0の専用画面を検証した。

## 基本設計への反映

Node.js 24系とNext.js 16系を基準に、SDK追加時にも依存解決・Lint・型検査・ビルドを確認する。ESLintの更新時は既存の検査範囲を維持できるか再評価する。

## 関連資料

- [移行候補と依存条件](../research/Next.js16への移行と依存関係.md)
- [PR #44](https://github.com/rclsaaaaa/personal-dashboard/pull/44)（develop・検証結果） → [PR #45](https://github.com/rclsaaaaa/personal-dashboard/pull/45)（staging） → [PR #46](https://github.com/rclsaaaaa/personal-dashboard/pull/46)（main）
