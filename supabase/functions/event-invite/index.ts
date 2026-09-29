Deno.serve((request) => {
  const url = new URL(request.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const pathToken = parts.at(-1) === 'event-invite' ? '' : parts.at(-1) ?? '';
  const token = (url.searchParams.get('token') ?? pathToken).toLowerCase();
  if (!/^[a-f0-9]{32}$/.test(token)) {
    return new Response('Invalid invitation', { status: 400 });
  }

  const requestedRedirect = url.searchParams.get('redirect');
  let legacyRole: string | null = null;
  if (requestedRedirect) {
    try {
      legacyRole = new URL(requestedRedirect).searchParams.get('role');
    } catch { /* Ignore malformed legacy redirect values. */ }
  }
  const requestedRole = (url.searchParams.get('role') ?? legacyRole)?.toLowerCase();
  const role = requestedRole && ['host', 'bartender', 'guest'].includes(requestedRole)
    ? requestedRole
    : null;

  const destination = new URL('https://drink2.co/');
  destination.searchParams.set('invite', token);
  if (role) destination.searchParams.set('role', role);

  return new Response(null, {
    status: 302,
    headers: {
      'Cache-Control': 'no-store',
      Location: destination.toString(),
    },
  });
});
