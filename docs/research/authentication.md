# 本人認証とセッション管理

調査基準日 2026-12-27 ｜ F-01、NF-01、NF-06 ｜ [調査一覧](README.md)

## 1. 選定理由

本人だけがPCとスマートフォンで利用する。個人で認証処理や認証情報の保管を継続的に保守する負担を抑えるため、先に外部認証を選び、その後にアプリ専用DBの必要性を判断した。

| 選択肢 | 利点 | 判断 |
|---|---|---|
| [既存の自作認証](existing-application.md) | 既存の登録・ログアウト処理を流用できる | 本人限定、復旧、認証情報管理を自力で保守するため不採用 |
| [Auth0 Free](https://auth0.com/pricing) | Universal LoginとNext.js SDKを利用でき、無料枠にパスキーを含む | 採用。本人限定の判定はアプリ側にも必要 |
| [Amazon Cognito](https://aws.amazon.com/cognito/pricing/) | パスキーに対応し、AWSとの統合に適する | 今回はAWS統合の必要性が低く、Auth0での運用を優先 |
| [Supabase Auth](https://supabase.com/docs/guides/auth) | DBと認証をまとめて管理できる | 調査時のパスキー対応の成熟度と無料環境の休止条件を考慮。DB統合の利点も小さい |
| [Clerk](https://clerk.com/pricing)・[Firebase Authentication](https://firebase.google.com/docs/auth) | 認証基盤の外部委託が可能 | 調査時に無料枠とWebパスキーの条件を両立できる根拠が不足し、選外 |

## 2. 初回登録と復旧の方針

1. Auth0のDatabase Connectionで一般の新規登録を禁止し、管理者が本人アカウントを作成する。パスワードで初回認証し、パスキー登録を案内する。
2. 通常はパスキーを選ぶ。パスワードも独立してログインに使えるため、二要素認証にはならない。専用の強いパスワードを管理する。
3. 端末紛失時は代替手段で認証し、新しいパスキーを登録して旧パスキーを削除する。パスワードも失念した場合は管理画面から再設定する。管理者アカウントの多要素認証と復旧手段を別途確保する。

[パスキーの仕様](https://auth0.com/docs/authenticate/database-connections/passkeys)では、パスキーを追加しても既存パスワードは失効しない。[パスワードポリシー](https://auth0.com/docs/authenticate/database-connections/flexible-password-policy)はログイン、登録、本人による変更を別々に制御する。一般登録の禁止は接続の `Disable Sign Ups` で行う。

[同一接続でのパスワード無効化](https://auth0.com/docs/authenticate/database-connections/passwordless-authentication-for-db-connect)にはメールまたは電話OTPが必要。[無料プランに関する回答](https://community.auth0.com/t/passkey-only-authentication-and-email-otp-recovery-on-the-free-plan/205874)を踏まえ、同一接続のOTPやパスワード無効化には依存しない。[標準メールの制約](https://support.auth0.com/center/s/article/Emails-to-Gmail-from-Auth0-never-arrive)から、セルフサービス再設定を無効にし、[管理画面からの復旧](https://auth0.com/docs/authenticate/database-connections/password-change)を検証する。

## 3. 本人限定とセッションの境界

Auth0は認証を担当する。Next.jsは公式SDKが検証したセッションを使い、信頼する発行元（iss）と本人の識別子（sub）の組をサーバー側で照合する。設定不足、未認証、不一致は拒否する。Proxyに加えて各データ取得処理でも確認し、照合前にGoogleへ問い合わせない。ブラウザから指定された本人IDは信用しない。

| 管理方式 | 利点 | 制約 |
|---|---|---|
| 暗号化Cookie（採用） | SDK標準でアプリ専用DBを持たずに運用できる | ログアウト前に複製されたCookieが期限まで利用される可能性 |
| サーバー側SessionStore | 端末別の失効やセッション一覧を実現しやすい | 保存先の権限管理・障害対応・期限切れ処理が増える |

[公式SDKのセッション方式](https://github.com/auth0/nextjs-auth0/blob/main/EXAMPLES.md#database-sessions)に従い、HTTPS、Secure、HttpOnlyを使用する。アイドル期限と絶対期限は基本設計で決める。[アプリとAuth0のセッション](https://auth0.com/docs/authenticate/login/logout)の両方を終了する。個別の即時失効が必要になった場合はSessionStoreの導入を再評価する。

## 4. PoCの判定項目

- 一般登録を禁止した状態で本人の初回登録からPC・スマートフォンでの再ログインまで完了する。
- パスキーを利用できない場合とパスワードも失念した場合の両方で、同じ本人アカウントへ復旧できる。
- 未認証、別の検証ユーザー、旧セッションでは画面とデータ取得先の両方で個人データを取得できない。
- ログアウト後の戻る操作、別タブからの再取得、再読み込みで保護された内容を再表示しない。明示的な再認証が必要になることを確認する。
- 本番と検証のコールバック・ログアウト先を限定する。検証用セッションを本番で受け入れない。
