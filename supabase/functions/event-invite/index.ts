Deno.serve((request) => {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const pathToken = parts.at(-1) === 'event-invite' ? '' : parts.at(-1) ?? '';
  const token = (url.searchParams.get('token') ?? pathToken).toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(token)) {
    return new Response('Invalid invitation', { status: 400 });
  }

  const fallback = `drink://invite/${token}`;
  const requestedRedirect = url.searchParams.get('redirect');
  let destination = fallback;
  if (requestedRedirect) {
    try {
      const parsed = new URL(requestedRedirect);
      if (['drink:', 'exp:', 'exps:'].includes(parsed.protocol)) destination = parsed.toString();
    } catch {
      destination = fallback;
    }
  }

  const encodedDestination = JSON.stringify(destination);
  const safeHref = destination
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="light">
  <title>Open DRINK invitation</title>
  <style>
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f7f4;color:#111;font-family:system-ui,-apple-system,sans-serif;padding:24px}.card{width:min(100%,420px);text-align:center}.mark{font-size:12px;letter-spacing:.35em;font-weight:700;margin-bottom:36px}h1{font-size:36px;line-height:1.05;letter-spacing:-.04em;margin:0 0 14px}p{color:#666;line-height:1.55;margin:0 0 26px}a{display:flex;align-items:center;justify-content:center;height:58px;border-radius:20px;background:#111;color:#fff;text-decoration:none;font-weight:700}
  </style>
</head>
<body>
  <main class="card">
    <div class="mark">DRINK</div>
    <h1>Opening your invitation.</h1>
    <p>If DRINK does not open automatically, tap below.</p>
    <a href="${safeHref}">Open in DRINK</a>
  </main>
  <script>window.location.replace(${encodedDestination});</script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; navigate-to drink: exp: exps:",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });
});
