# Next.js 16への移行と依存関係

調査基準日 2026-12-27 ｜ 既存コード `abd60ba` ｜ NF-01、NF-02、NF-06 ｜ [調査一覧](README.md)

## 1. 採用候補

[package.json](../../package.json)と[package-lock.json](../../package-lock.json)の既存構成をnpmの公開依存条件と照合した。下表の候補は調査時点の値。導入時に修正版とサポート状況を再確認し、導入済みバージョンはロックファイルで管理する。依存解決やビルドの成功はまだ確認していない。

| 対象 | 既存 | 候補と判断 |
|---|---|---|
| Node.js | ローカル24.11.1、CI 20系 | [24系LTS](https://nodejs.org/en/about/previous-releases)の修正版にローカル・CI・[Vercel](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)を統一。型定義も20系から24系へ |
| [Next.js](https://www.npmjs.com/package/next/v/16.5.3) | 15.1.11 | 16.5.3。Node.js 20.9以上、TypeScript 5.1以上 |
| [React](https://www.npmjs.com/package/react/v/19.3.1)・React DOM | 19.0.0 | 両方19.3.1。型定義はReact 19.3.4、React DOM 19.3.0が候補 |
| TypeScript | 5.9.3 | 維持。厳格な型検査を継続 |
| [Auth0 SDK](https://www.npmjs.com/package/@auth0/nextjs-auth0/v/4.35.0) | 未導入 | 4.35.0。Next.js ^16.0.10、React・React DOM ^19.2.1の範囲に候補が入る。既存Reactは範囲外 |
| [Sentry SDK](https://www.npmjs.com/package/@sentry/nextjs/v/11.29.0) | 未導入 | 11.29.0。Next.js 16とNode.js 24が対応範囲 |
| [google-auth-library](https://www.npmjs.com/package/google-auth-library/v/11.4.1)・[@vercel/oidc](https://www.npmjs.com/package/@vercel/oidc/v/6.0.8) | 未導入 | 11.4.1・6.0.8。ともにNode.js 22以上が必要。現行CIの20系は対象外 |
| Tailwind CSS・PostCSS・Autoprefixer | 3.4.1・8.5.6・10.4.23 | Next.js移行時はTailwind 3系を維持。ビルドとCSS出力を検証しUI設計前に4系を再評価 |
| [Lucide React](https://www.npmjs.com/package/lucide-react/v/0.562.0) | 0.562.0 | React 19に対応。維持候補 |

## 2. 移行の理由と影響

[公式サポート方針](https://nextjs.org/support-policy)ではNext.js 15のセキュリティ修正提供は2027-01-31まで。既存ReactとAuth0の依存条件も合わないため、本格的な実装前に16系へ移行する。手順の基準は[公式移行ガイド](https://nextjs.org/docs/app/guides/upgrading/version-16)。

- 既存のApp Routerを流用する。調査した認証処理はすでに非同期のcookiesとparamsを使用している。旧認証の撤去は[既存アプリ調査](existing-application.md)に従う。
- 既存のmiddlewareはない。Auth0導入時に[Next.js 16のProxy](https://auth0.com/blog/whats-new-nextjs-16/)を使い、データ取得側の本人確認も残す。
- [Next.js設定](../../next.config.ts)に独自Webpack設定はない。標準化されたTurbopackで開発起動・本番ビルドを検証する。Sentry導入後にも確認する。
- [TypeScript設定](../../tsconfig.json)のJSX変換や生成型の自動変更をレビューする。型エラーを抑制するための設定緩和は行わない。

## 3. ESLintの未解決事項

既存はESLint 9.39.2とeslint-config-next 15.1.11。[9系のサポート終了](https://eslint.org/version-support/)を踏まえて10.17.0を第一候補とする。[現行設定](../../eslint.config.mjs)のFlatCompatは[公式のFlat Config](https://nextjs.org/docs/app/api-reference/config/eslint)への移行を検討する。既存のnpm run lintはESLint CLIを直接呼んでおり、next lint廃止の影響はない。

[eslint-config-next 16.5.3](https://www.npmjs.com/package/eslint-config-next/v/16.5.3)自体はESLint 9以上を許容するが、調査した間接依存には差がある。

| ESLint 10の対応宣言 | 調査したプラグイン |
|---|---|
| あり | eslint-plugin-react-hooks 7.1.1、typescript-eslint 8.77.0 |
| なし | [eslint-plugin-react 7.37.5](https://www.npmjs.com/package/eslint-plugin-react/v/7.37.5)、[eslint-plugin-import 2.32.0](https://www.npmjs.com/package/eslint-plugin-import/v/2.32.0)、[eslint-plugin-jsx-a11y 6.10.2](https://www.npmjs.com/package/eslint-plugin-jsx-a11y/v/6.10.2) |

対応宣言の不足と実行時不具合は区別する。公式Next.jsプラグインの直接利用も候補とし、既存ルールとの差分を検査する。強制インストールやアクセシビリティ検査の黙示的な削除は避ける。互換性と検査範囲を両立できなければ、代替案を本人と再協議する。

## 4. 検証順序と完了条件

1. Node.js 24系で既存構成の動作を確認する。[CI](../../.github/workflows/ci.yml)はdevelop・staging・main向けのPRでLintを実行する。型検査、テスト、ビルドの段階的な追加を提案する。必須チェック名は `Lint` を維持する。
2. Next.js・React・Lint設定を更新し、クリーンな依存解決、開発起動、Lint、型検査、本番ビルドを確認する。CIに本番の秘密情報を要求しない。
3. Auth0、Google認可、Sentryを段階的に導入してビルドと動作を再確認する。更新の影響と新しい連携の問題を切り分ける。
4. 自作認証とTodoへの依存を解消後、SimpleWebAuthn、Prisma、Prisma Client、postinstallのprisma generateを撤去する。既存DBの削除は含めない。
