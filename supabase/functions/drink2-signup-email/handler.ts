type RpcResult = { data: any; error: unknown };
type Dependencies = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<RpcResult>; apiKey: () => string | undefined; fetch: typeof fetch; sleep: (ms: number) => Promise<void> };
type Job = { id: string; kind: string; display_name: string; email: string | null; handle: string | null; total_users: number; occurred_at: string; payload: Record<string, unknown> | null };
const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));

export function signupEmailPayload(job: Job, from: string, to: string) {
  const name = job.display_name.replace(/[\x00-\x1f\x7f]/g, ' ').trim() || 'New user';
  const test = job.kind === 'test';
  const subject = test ? '[TEST] DRINK2 — new signup alert' : `DRINK2 — new signup: ${name}`;
  const lines = [test ? 'DRINK2 signup notification — TEST' : 'Someone just signed up to DRINK2.', '',
    `Name: ${name}`, `Email: ${job.email || 'Not provided'}`, ...(job.handle ? [`Handle: @${job.handle}`] : []),
    `Total registered users: ${job.total_users}`, `Time: ${new Intl.DateTimeFormat('en-NZ', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Pacific/Auckland' }).format(new Date(job.occurred_at))} (New Zealand time)`, '',
    'Anonymous guest sessions are excluded from this count.',
    ...(test ? ['This is a test notification. No real account was created and the user count has not changed.'] : [])];
  return { from, to: [to], subject, text: lines.join('\n'), html: `<div style="font-family:Arial,sans-serif;color:#171915;max-width:520px;margin:32px auto;line-height:1.6"><p style="font-weight:700">drink2</p><h1 style="font-size:26px;font-weight:500">${test ? 'Test signup alert.' : 'A new signup.'}</h1>${lines.slice(2).filter(Boolean).map(line => `<p style="margin:8px 0">${escapeHtml(line)}</p>`).join('')}</div>` };
}

export function createSignupEmailHandler(deps: Dependencies) {
  const rpc = async (name: string, args: Record<string, unknown>) => { const result = await deps.rpc(name, args); if (result.error) throw new Error('Database operation failed'); return result.data; };
  return async (request: Request) => {
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    const token = request.headers.get('authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
    if (!token) return json({ error: 'Authentication required' }, 401);
    let run: string | null = null;
    try {
      const config = await rpc('drink2_signup_email_auth', { worker_token: token });
      if (!config) return json({ error: 'Authentication required' }, 401);
      const body = await request.json().catch(() => null);
      if (!body || !['health','drain','test'].includes(body.action)) return json({ error: 'Invalid action' }, 400);
      const apiKey = deps.apiKey();
      if (body.action === 'health') return json({ enabled: config.enabled, senderConfigured: Boolean(config.from), providerConfigured: Boolean(apiKey), totalRegisteredUsers: config.total_users });
      if (!apiKey || !config.from) return json({ error: 'Server email sender is not configured' }, 503);
      if (body.action === 'test' && !/^[0-9a-f-]{36}$/i.test(body.job_id || '')) return json({ error: 'Invalid test job' }, 400);
      if (body.action === 'drain' && !config.enabled) return json({ enabled: false, sent: 0 });
      const batch = await rpc('drink2_signup_email_claim', { only_test: body.action === 'test' ? body.job_id : null });
      if (!batch) return json({ sent: 0 });
      run = batch.run_id;
      let sent = 0, retried = 0;
      for (const job of batch.jobs as Job[]) {
        const payload = await rpc('drink2_signup_email_payload', { job_id: job.id, lease: run, email_payload: job.payload || signupEmailPayload(job, batch.from, batch.to) });
        // Space requests; each retry reuses the stored body/key and respects Retry-After.
        await deps.sleep(650);
        let messageId: string | null = null, errorCode: string | null = null, retryable = true, retryAfter = 0;
        try {
          const response = await deps.fetch('https://api.resend.com/emails', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}`, 'idempotency-key': `drink2-signup/${job.id}` }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
          const result = await response.json().catch(() => null);
          if (response.ok && typeof result?.id === 'string' && result.id.length > 0) messageId = result.id;
          else { errorCode = `provider_${response.status}`; retryable = ![400,409,422].includes(response.status); retryAfter = Math.min(3600, Math.max(0, Number(response.headers.get('retry-after')) || 0)); }
        } catch { errorCode = 'transport_error'; }
        const saved = await rpc('drink2_signup_email_finish', { job_id: job.id, lease: run, message_id: messageId, error_code: errorCode, retryable, retry_after: retryAfter });
        if (!saved) throw new Error('Mail lease expired');
        if (messageId) sent++; else retried++;
      }
      await rpc('drink2_signup_email_release', { lease: run }); run = null;
      return json({ sent, retried });
    } catch {
      // If a post-send database acknowledgement fails, the stored key makes the next attempt safe.
      if (run) { try { await rpc('drink2_signup_email_release', { lease: run }); } catch { /* The lease expires automatically. */ } }
      return json({ error: 'Signup mail worker failed; queued jobs will retry' }, 500);
    }
  };
}
