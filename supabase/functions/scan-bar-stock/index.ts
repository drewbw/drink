import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.112.0';

// AI bar scan (drink2 Platinum). The app sends one photo of the bar plus the stock lines it knows;
// a vision model finds every bottle/can, matches it to a line, reads the label and, for see-through
// bottles, estimates how full it is. Nothing is written here: the app shows the results and saves
// them with the member's own permissions.
//
// Secrets: DASHSCOPE_API_KEY (required). Optional: AI_SCAN_MODEL (default qwen3.7-flash) and
// AI_SCAN_BASE_URL (default the Qwen Cloud ap-southeast-1 OpenAI-compatible endpoint).

const MODEL = Deno.env.get('AI_SCAN_MODEL') || 'qwen3.7-flash';
const BASE_URL = (Deno.env.get('AI_SCAN_BASE_URL') || 'https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1').replace(/\/+$/, '');
const MAX_IMAGE_CHARS = 4_000_000; // ~3 MB of JPEG as base64; the app sends ~1920px at q0.75 (~500-700 KB).
const MAX_ITEMS = 120;

type CatalogEntry = { key: string; name: string; kind: 'alcohol' | 'mixer' | 'water' };
type Detection = {
  key: string;
  kind: CatalogEntry['kind'];
  name: string;
  brand: string | null;
  container: 'bottle' | 'can' | 'carton' | 'other';
  seeThrough: boolean;
  fill: number | null;
  box: [number, number, number, number] | null;
  confidence: number;
};

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const KEY = /^[a-z0-9][a-z0-9-]{0,47}$/;
const NOT_STOCK = /\b(glass|glasses|glassware|tumbler|chalice|goblet|flute|mug|cup|shaker|jigger|strainer|jug|pitcher|carafe|vase|ice bucket|bucket|ornament|decanter)\b/i;

function parseCatalog(value: unknown): CatalogEntry[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 160).flatMap((entry) => {
    const item = entry as Partial<CatalogEntry>;
    if (typeof item.key !== 'string' || !KEY.test(item.key) || typeof item.name !== 'string') return [];
    if (item.kind !== 'alcohol' && item.kind !== 'mixer' && item.kind !== 'water') return [];
    return [{ key: item.key, name: item.name.slice(0, 48), kind: item.kind }];
  });
}

function prompt(catalog: CatalogEntry[]) {
  const lines = catalog.map((entry) => `${entry.key}=${entry.name}`).join('; ');
  return `You are the stock scanner for a home bar app. Find EVERY drink container in the photo: spirit and liqueur bottles, wine, champagne, beer/cider/seltzer cans or bottles, and mixers (tonic, soda, cola, juice cartons, energy drinks, water). Bars are often packed: scan the whole image systematically, left to right, front row then back rows, top shelf to bottom, including small, partly hidden, tilted, miniature and background containers. It is normal to find 30-100 items. Do not stop early and do not summarise.

Stock keys: ${lines}
If none fits, use key "other" and give a short generic name (e.g. "Sloe gin", "Midori").

One object per physical container (two identical bottles = two objects). Use these short fields:
"k": stock key or "other"
"n": short generic name, ONLY when k is "other" (omit otherwise)
"b": brand read from the label, or null. Never guess a brand you cannot read.
"c": "bottle", "can" or "carton"
"t": 1 only if it is clear/lightly tinted AND the liquid level is visible, else 0
"f": when t is 1, fill from 0.0 (empty) to 1.0 (full) to the nearest 0.1, judged from the liquid line against the body (ignore the neck); otherwise omit
"x": [x1,y1,x2,y2] tight box, integers 0-1000 relative to image width/height (0,0 = top-left)
"p": confidence 0.0-1.0 that k is right
Only sealed or opened drink containers that hold a drink count: bottles, cans and cartons. A brand you can read decides the key (Evan Williams = bourbon, Yamazaki = whiskey, Bombay = gin, Kahlua = coffee-liqueur).

Reply with compact JSON only, no spaces or line breaks, exactly this shape:
{"items":[{"k":"vodka","b":"Absolut","c":"bottle","t":1,"f":0.6,"x":[120,80,260,900],"p":0.92},{"k":"other","n":"Midori","b":null,"c":"bottle","t":0,"x":[300,90,380,880],"p":0.7}]}
If you see no drinks, reply {"items":[]}.`;
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no_json');
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    // A very long reply can be cut off mid-item: keep every complete item object (they have no nested braces).
    const items = (body.match(/\{[^{}]*\}/g) ?? []).flatMap((chunk) => { try { return [JSON.parse(chunk)]; } catch { return []; } });
    if (!items.length) throw new Error('no_json');
    return { items };
  }
}

function clean(raw: unknown, catalog: CatalogEntry[]): Detection[] {
  const byKey = new Map(catalog.map((entry) => [entry.key, entry]));
  const items = Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: unknown[] }).items : [];
  const out: Detection[] = [];
  for (const value of items.slice(0, MAX_ITEMS * 2)) {
    const item = value as Record<string, unknown>;
    // Compact fields (k/n/b/c/t/f/x/p) with the long names as a fallback.
    const confidence = clamp(Number(item.p ?? item.confidence ?? 0.5) || 0, 0, 1);
    if (confidence < 0.35) continue;
    const keyValue = item.k ?? item.key;
    const rawKey = typeof keyValue === 'string' ? keyValue.trim().toLowerCase() : '';
    const known = byKey.get(rawKey);
    const nameValue = item.n ?? item.name;
    const name = typeof nameValue === 'string' ? nameValue.trim().slice(0, 40) : '';
    if (!known && !name) continue;
    // Safety net: never stock glassware or bar tools, whatever the model says.
    if (!known && NOT_STOCK.test(name)) continue;
    const containerValue = item.c ?? item.container;
    const container = containerValue === 'can' || containerValue === 'carton' || containerValue === 'other' ? containerValue : 'bottle';
    const clearValue = item.t ?? item.see_through;
    const seeThrough = (clearValue === true || clearValue === 1) && container === 'bottle';
    const fillValue = item.f ?? item.fill;
    const fillNumber = Number(fillValue);
    const fill = seeThrough && fillValue !== null && fillValue !== undefined && Number.isFinite(fillNumber) ? Math.round(clamp(fillNumber, 0, 1) * 20) / 20 : null;
    let box: Detection['box'] = null;
    const boxValue = item.x ?? item.box;
    if (Array.isArray(boxValue) && boxValue.length === 4 && boxValue.every((n) => Number.isFinite(Number(n)))) {
      const [a, b, c, d] = boxValue.map((n) => clamp(Number(n), 0, 1000) / 1000);
      const x1 = Math.min(a, c), x2 = Math.max(a, c), y1 = Math.min(b, d), y2 = Math.max(b, d);
      if (x2 - x1 > 0.01 && y2 - y1 > 0.01) box = [x1, y1, x2, y2];
    }
    const brandValue = item.b ?? item.brand;
    const brand = typeof brandValue === 'string' && brandValue.trim() ? brandValue.trim().slice(0, 40) : null;
    out.push({
      key: known ? known.key : 'other',
      kind: known ? known.kind : 'alcohol',
      name: known ? known.name : name,
      brand,
      container,
      seeThrough,
      fill,
      box,
      confidence,
    });
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const apiKey = Deno.env.get('DASHSCOPE_API_KEY');
  if (!apiKey) return json(503, { error: 'not_configured', message: 'AI scanning is being set up. Try again soon.' });

  let body: { eventId?: unknown; image?: unknown; catalog?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'bad_json' }); }
  const eventId = typeof body.eventId === 'string' ? body.eventId : '';
  const image = typeof body.image === 'string' ? body.image.replace(/^data:image\/\w+;base64,/, '') : '';
  const catalog = parseCatalog(body.catalog);
  // No event: a scan of the member's own bar at home (Mix), with the same Platinum check and daily allowance.
  if ((eventId && !/^[0-9a-f-]{36}$/i.test(eventId)) || !image || !catalog.length) return json(400, { error: 'bad_request' });
  if (image.length > MAX_IMAGE_CHARS) return json(413, { error: 'too_large', message: 'That photo is too large. Try again.' });

  // Platinum, bar team and the daily cap are checked (and the scan recorded) as the member, before any model cost.
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: remaining, error: claimError } = eventId
    ? await supabase.rpc('claim_ai_bar_scan', { target_event_id: eventId })
    : await supabase.rpc('claim_personal_bar_scan');
  if (claimError) {
    const hint = (claimError as { hint?: string }).hint;
    const status = hint === 'platinum_required' ? 402 : hint === 'rate_limited' ? 429 : claimError.code === '42501' ? 403 : 401;
    return json(status, { error: hint || 'not_allowed', message: claimError.message });
  }

  const started = Date.now();
  let content = '';
  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      // A packed shelf can mean a long reply; edge functions allow ~150 s of wall time.
      signal: AbortSignal.timeout(110_000),
      body: JSON.stringify({
        model: MODEL,
        temperature: 0.1,
        max_tokens: 12_000,
        // Reasoning adds seconds and cost without helping a read-the-label task.
        enable_thinking: false,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You identify drink bottles and cans in photos and reply with strict JSON only.' },
          { role: 'user', content: [
            { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${image}` } },
            { type: 'text', text: prompt(catalog) },
          ] },
        ],
      }),
    });
    const payload = await response.json().catch(() => null) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } } | null;
    if (!response.ok) {
      console.error('scan-bar-stock model error', response.status, payload?.error?.message);
      return json(502, { error: 'model_failed', message: 'The AI could not read that photo. Try again.' });
    }
    content = payload?.choices?.[0]?.message?.content ?? '';
  } catch (error) {
    console.error('scan-bar-stock model call', error instanceof Error ? error.message : error);
    return json(504, { error: 'model_timeout', message: 'The AI took too long. Try again with a closer photo.' });
  }

  let items: Detection[];
  try { items = clean(extractJson(content), catalog); } catch {
    console.error('scan-bar-stock unparseable', content.slice(0, 300));
    return json(502, { error: 'model_unreadable', message: 'The AI could not read that photo. Try again.' });
  }
  return json(200, { items, model: MODEL, remaining: typeof remaining === 'number' ? remaining : null, ms: Date.now() - started });
});
