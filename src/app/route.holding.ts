// 正式公開までの専用ルート。通常のレイアウトや認証処理には依存しない。
export function GET() {
  return new Response(
    `<!doctype html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>準備中 | Personal Dashboard</title>
  <style>
    body { margin: 0; display: grid; min-height: 100svh; place-items: center;
      font-family: system-ui, sans-serif; background: #f5f7fa; color: #182c42; }
    main { text-align: center; padding: 2rem; }
    p { color: #436578; letter-spacing: .08em; }
    h1 { font-size: 1.75rem; }
  </style>
</head>
<body><main><p>Personal Dashboard</p><h1>ただいま準備中です</h1></main></body>
</html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
      },
    },
  );
}
