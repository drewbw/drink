import { createClient } from 'npm:@supabase/supabase-js@2.112.0';
import { AU_HOSTS, extractBigBarrel, extractColesLiquor, extractDanMurphys, extractWineCentral, validateExtraction, validateSource, type Source } from './validation.ts';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  const token = req.headers.get('x-price-worker-token');
  if (!token || token.length !== 72) return new Response('Unauthorized', { status: 401 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data, error } = await db.rpc('claim_price_checks', { worker_token: token });
  if (error) return new Response('Unauthorized or unavailable', { status: error.code === '42501' ? 401 : 503 });
  const sources = data as Source[];
  let key = Deno.env.get('FIRECRAWL_API_KEY');
  if (!key && sources.length) {
    const secret = await db.rpc('price_collector_secret', { worker_token: token });
    if (!secret.error) key = secret.data;
  }
  const scrape = async (source: Source) => {
    const response = await fetch('https://api.firecrawl.dev/v2/scrape', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ url: source.url, maxAge: 0, timeout: 40000, onlyMainContent: true,
        formats: source.allowed_host === 'bigbarrel.co.nz' ? ['markdown'] : ['markdown', 'rawHtml'],
        // Australian stores price by region; read them as an Australian visitor.
        ...(AU_HOSTS.includes(source.allowed_host) ? { location: { country: 'AU' } } : {}),
        // Dan Murphy's adds its product record after the page boots; give it a moment to land.
        ...(source.allowed_host === 'www.danmurphys.com.au' ? { waitFor: 2500 } : {}),
      }),
    });
    if (!response.ok) throw new Error(`collector_http_${response.status}`);
    const result = await response.json();
    if (!result.success || !result.data || typeof result.data.markdown !== 'string') throw new Error('collector_invalid_response');
    const finalUrl = result.data.metadata?.sourceURL ?? result.data.metadata?.url ?? source.url;
    validateSource({ ...source, url: finalUrl });
    const html = result.data.rawHtml ?? '';
    // Dan Murphy's renders its bottle price into the page markup, not the readable text: that is its evidence.
    if (source.allowed_host === 'www.danmurphys.com.au') return validateExtraction(extractDanMurphys(html, source), html, source);
    const extracted = source.allowed_host === 'bigbarrel.co.nz' ? extractBigBarrel(result.data.markdown, source)
      : source.allowed_host === 'www.liquorland.com.au' || source.allowed_host === 'www.firstchoiceliquor.com.au' ? extractColesLiquor(html, result.data.markdown, source)
      : extractWineCentral(html, result.data.markdown, source);
    return validateExtraction(extracted, result.data.markdown, source);
  };
  // Australian pages sometimes arrive before their product record renders: one immediate retry, for the first
  // read and the confirmation read alike.
  const scrapeWithRetry = (source: Source) => scrape(source).catch((e) => {
    if (AU_HOSTS.includes(source.allowed_host) && e instanceof Error && e.message === 'structured_product_missing') return scrape(source);
    throw e;
  });
  const outcomes = await Promise.allSettled(sources.map(async (source) => {
    try {
      validateSource(source);
      if (!key) throw new Error('firecrawl_key_missing');
      const first = await scrapeWithRetry(source);
      const { data: previous, error: readError } = await db.rpc('price_check_current', { check_id: source.offer_id });
      if (readError) throw new Error('baseline_unavailable');
      let confirmed = false;
      if (previous != null && previous !== first.cents) {
        if (Math.abs(first.cents - previous) / previous > .4) throw new Error('large_change_needs_review');
        const second = await scrapeWithRetry(source);
        if (second.cents !== first.cents || second.available !== first.available) throw new Error('price_confirmation_failed');
        confirmed = true;
      }
      const { error: writeError } = await db.rpc('finish_price_check', {
        check_id: source.offer_id, check_token: source.lease_token, observed_cents: first.cents, is_available: first.available,
        evidence: { name: first.name, quote: first.price_quote, url: source.url, fetched_at: new Date().toISOString(), confirmed, reference_cents: first.reference_cents ?? null },
      });
      if (writeError) throw new Error('record_failed');
      return 'verified';
    } catch (e) {
      // Error codes only: never log provider responses, authorization headers or secrets.
      const code = e instanceof Error && /^[a-z_]+(?:\d+)?$/.test(e.message) ? e.message : 'check_failed';
      const { error: failureError } = await db.rpc('finish_price_check', { check_id: source.offer_id, check_token: source.lease_token, failure: code });
      if (failureError) throw new Error('failure_record_failed');
      return code;
    }
  }));
  return Response.json({ checked: sources.length, verified: outcomes.filter((o) => o.status === 'fulfilled' && o.value === 'verified').length, failed: outcomes.filter((o) => o.status !== 'fulfilled' || o.value !== 'verified').length });
});
