import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.112.0';

// Voice to drink (drink2 Platinum). The app sends what the speech recognizer heard (plus its other
// guesses) and this event's live menu. A language model maps the words onto the exact menu keys; every
// key it returns is checked against that menu here, so it can never invent a drink the bar doesn't have.
// Nothing is written except the usage claim, and the words are not stored.
//
// Secrets: DASHSCOPE_API_KEY (shared with the AI bar scan). Optional: AI_VOICE_MODEL (default
// qwen3.7-flash) and AI_SCAN_BASE_URL.

const MODEL = Deno.env.get('AI_VOICE_MODEL') || 'qwen3.7-flash';
const BASE_URL = (Deno.env.get('AI_SCAN_BASE_URL') || 'https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1').replace(/\/+$/, '');
const KEY = /^[a-z0-9][a-z0-9-]{0,47}$/;

type Entry = { k: string; n: string };
type Cocktail = Entry & { spirit: string | null; mix: string | null };
type Menu = { pours: Entry[]; mixers: Entry[]; cocktails: Cocktail[] };
type Parsed = {
  kind: 'cocktail' | 'built' | 'none';
  cocktail: string | null;
  alcohol: string | null;
  mixers: string[];
  strength: 'light' | 'standard' | 'strong';
  ice: boolean | null;
  forName: string | null;
  notes: string | null;
  confidence: number;
  heard: string;
  reason: string | null;
};

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const text = (value: unknown, max: number) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

function entries(value: unknown, max: number): Entry[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, max).flatMap((item) => {
    const entry = item as Partial<Entry>;
    const k = text(entry.k, 48), n = text(entry.n, 60);
    return KEY.test(k) && n ? [{ k, n }] : [];
  });
}

function parseMenu(value: unknown): Menu {
  const menu = (value ?? {}) as Record<string, unknown>;
  const cocktails = Array.isArray(menu.cocktails) ? menu.cocktails.slice(0, 120).flatMap((item) => {
    const entry = item as Partial<Cocktail>;
    const k = text(entry.k, 48), n = text(entry.n, 60);
    return KEY.test(k) && n ? [{ k, n, spirit: text(entry.spirit, 60) || null, mix: text(entry.mix, 80) || null }] : [];
  }) : [];
  return { pours: entries(menu.pours, 80), mixers: entries(menu.mixers, 80), cocktails };
}

function prompt(heard: string[], menu: Menu, people: string[], bar: boolean) {
  const list = (items: Entry[]) => items.map((item) => `${item.k}=${item.n}`).join('; ') || '(none)';
  const cocktails = menu.cocktails.map((item) => `${item.k}=${item.n}${item.spirit || item.mix ? ` (${[item.spirit, item.mix].filter(Boolean).join(' + ')})` : ''}`).join('; ') || '(none)';
  return `You take drink orders at a New Zealand party bar. Turn what the guest SAID into one order from THIS bar's menu.

What the speech recognizer heard (best guess first; later lines are alternatives, use them to fix mishearings):
${heard.map((line, index) => `${index + 1}. "${line}"`).join('\n')}

Menu (key=name). Use ONLY these keys.
Pours: ${list(menu.pours)}
Mixers: ${list(menu.mixers)}
Cocktails: ${cocktails}
${bar ? `People at the event: ${people.join('; ') || '(none)'}\nThe speaker is the bartender logging a drink for someone. "for Sam", "Sam wants", "one for Sam" set "for". Match a person above when the name sounds alike (Jon/John, Kate/Cate); otherwise use the name as spoken. No name means null.` : 'The speaker is ordering for themselves; "for" is always null.'}

How to read it:
- Ignore filler: "can I get", "could I please have", "um", "yeah", "mate", "cheers", "thanks".
- Brands mean their spirit: Jack Daniel's/Jim Beam/Maker's Mark/Wild Turkey/Woodford = bourbon (or whiskey if no bourbon); Jameson/Jamie/Johnnie Walker/Canadian Club/Fireball = whiskey (Johnnie Walker/Glenfiddich/Chivas = scotch if listed); Smirnoff/Absolut/Grey Goose/42 Below = vodka; Bombay/Tanqueray/Gordon's/Hendrick's/Beefeater = gin; Bacardi = white-rum; Captain Morgan/Sailor Jerry/Kraken = spiced-rum (else dark-rum); Coruba/Mount Gay/Appleton/Lamb's = dark-rum; Jose Cuervo/Patron = tequila; Baileys = irish-cream; Kahlua = coffee-liqueur; Cointreau = triple-sec; Hennessy/St Remy = brandy.
- Drink words: coke/cola/Coca-Cola/Pepsi = coke; Coke Zero/Pepsi Max/diet = diet-coke; Sprite/7Up/lemonade = lemonade (NZ lemonade is the clear fizzy one); soda/soda water/club soda = soda-water; tonic = tonic-water; ginger = ginger-beer unless they say ale; OJ = orange-juice; cranberry/cran = cranberry-juice; pineapple = pineapple-juice; Red Bull = red-bull; water = still-water; sparkling/fizzy water = sparkling-water.
- A beer/pint/lager/stubbie/cold one/brew = beer. Glass of red/a red = red-wine; white/sauv/sav/chardy = white-wine; rosé = rose-wine; bubbles/fizz/prosecco/champers = prosecco, or champagne if prosecco is missing.
- "G and T"/"G&T"/"gin tonic" = the gin & tonic cocktail. "Rum and coke" = built: rum (prefer spiced-rum, then dark-rum, then white-rum) + coke, unless a Cuba libre cocktail exists for exactly that. "Vodka Red Bull"/"VRB" = vodka + red-bull. "Bourbon and coke"/"Jack and coke"/"JD and coke" = bourbon + coke.
- Choose a cocktail key when they name a cocktail on the menu, or when the spirit + ONE mixer they said is exactly a listed cocktail. If they add another mixer to a cocktail ("gin, tonic and soda"), build it instead.
- Otherwise build it: "alcohol" one pour key or null, "mixers" up to 2 mixer keys in the order spoken. Two mixers are normal: "vodka with soda and cranberry" = vodka + ["soda-water","cranberry-juice"]; "bourbon, coke and ginger beer" = bourbon + ["coke","ginger-beer"].
- Alcohol-free orders are just mixers with "alcohol": null: "just a coke" = null + ["coke"]; "coke and lemonade" = null + ["coke","lemonade"]; "OJ and pineapple" = null + ["orange-juice","pineapple-juice"]; "a water" = null + ["still-water"].
- Garnishes are NOT mixers, they go in "notes": "with a lime wedge", "slice of lemon", "with lemon", "twist of orange" -> notes like "Lime wedge". Only "lime cordial", "lime juice" or "and lime" as an ingredient means the lime-cordial mixer.
- Lemon, lime & bitters (LLB): the cocktail if listed, otherwise built: null + ["lemonade","lime-cordial"] with notes "Dash of bitters".
- Close stand-ins when the asked-for mixer is missing: ginger ale <-> ginger beer, soda water <-> sparkling water, lemonade <-> lemon-lime soda. Any other missing ingredient: kind "none" with a reason like "No iced tea behind the bar". Never drop part of what they asked for.
- Strength: double/strong/stiff/heavy/big pour/make it a double = "strong"; light/weak/easy/go easy/single/small = "light"; otherwise "standard". Alcohol-free orders are "standard".
- Ice: "no ice"/"hold the ice"/"skip the ice"/"without ice"/"neat"/"straight up" = false; "on the rocks"/"with ice"/"over ice"/"extra ice" = true (and "extra ice" also goes in notes); not mentioned = null.
- "notes": only real serving extras they asked for (e.g. "lime wedge", "extra ice", "in a tall glass", "lemon"), else null. Never put the drink itself in notes.
- If they asked for several different drinks, take the FIRST and set "notes" to null.
- If a spirit they asked for isn't on the menu, use a very close stand-in only (bourbon/whiskey/scotch can stand in for each other, any rum for rum); otherwise kind "none" with a short reason like "No tequila behind the bar".
- If the words aren't a drink order at all, kind "none" with reason "Didn't catch a drink".
- "heard": the order as a bartender would call it, short and clean (e.g. "Bourbon and coke, strong, no ice").
- "confidence": 0.0-1.0 that this is exactly what they meant.

Reply with JSON only, exactly this shape:
{"kind":"built","cocktail":null,"alcohol":"bourbon","mixers":["coke"],"strength":"strong","ice":false,"for":null,"notes":null,"confidence":0.95,"heard":"Bourbon and coke, strong, no ice","reason":null}`;
}

function extractJson(content: string): Record<string, unknown> {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : content).trim();
  const start = body.indexOf('{'), end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no_json');
  return JSON.parse(body.slice(start, end + 1));
}

/** Everything the model said is re-checked against the menu the app sent. */
function clean(raw: Record<string, unknown>, menu: Menu, people: string[], bar: boolean): Parsed {
  const pours = new Set(menu.pours.map((item) => item.k));
  const mixers = new Set(menu.mixers.map((item) => item.k));
  const cocktails = new Set(menu.cocktails.map((item) => item.k));
  const strength = raw.strength === 'light' || raw.strength === 'strong' ? raw.strength : 'standard';
  const ice = raw.ice === true ? true : raw.ice === false ? false : null;
  const confidence = Math.max(0, Math.min(1, Number(raw.confidence) || 0));
  const heard = text(raw.heard, 80);
  const notes = text(raw.notes, 80) || null;
  const reason = text(raw.reason, 80) || null;
  let forName: string | null = null;
  if (bar) {
    const spoken = text(raw.for, 40);
    if (spoken) forName = people.find((person) => person.toLowerCase() === spoken.toLowerCase()) ?? spoken;
  }
  const base = { strength, ice, forName, notes, confidence, heard, reason } as const;
  const cocktail = text(raw.cocktail, 48);
  if (raw.kind === 'cocktail' && cocktails.has(cocktail)) return { kind: 'cocktail', cocktail, alcohol: null, mixers: [], ...base };
  const alcohol = text(raw.alcohol, 48);
  const picked = Array.isArray(raw.mixers) ? [...new Set(raw.mixers.map((item) => text(item, 48)).filter((key) => mixers.has(key)))].slice(0, 2) : [];
  const validAlcohol = pours.has(alcohol) ? alcohol : null;
  if (raw.kind !== 'none' && (validAlcohol || picked.length)) return { kind: 'built', cocktail: null, alcohol: validAlcohol, mixers: picked, ...base };
  return { kind: 'none', cocktail: null, alcohol: null, mixers: [], ...base, reason: reason ?? 'Didn’t catch a drink' };
}

// ---------------------------------------------------------------------------------------------
// Voice to stock: the bar team says what's on the bar; we return count changes against the catalogue.
// ---------------------------------------------------------------------------------------------

type StockEntry = { k: string; n: string; kind: string; count: number | null };
type StockChange = { k: string; op: 'set' | 'add' | 'remove'; n: number };

function parseStock(value: unknown): StockEntry[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 220).flatMap((item) => {
    const entry = item as Partial<StockEntry>;
    const k = text(entry.k, 48), n = text(entry.n, 60), kind = text(entry.kind, 12);
    const count = typeof entry.count === 'number' && Number.isFinite(entry.count) ? Math.max(0, Math.round(entry.count)) : null;
    return KEY.test(k) && n && ['alcohol', 'mixer', 'water'].includes(kind) ? [{ k, n, kind, count }] : [];
  });
}

function stockPrompt(heard: string[], catalogue: StockEntry[]) {
  const lines = catalogue.map((item) => `${item.k}=${item.n} (${item.kind}${item.count === null ? '' : `, now ${item.count}`})`).join('; ');
  return `You keep stock for a New Zealand party bar. The bartender just SAID what is on the bar. Turn it into stock count changes.

What the speech recognizer heard (best guess first; later lines are alternatives):
${heard.map((line, index) => `${index + 1}. "${line}"`).join('\n')}

Stock lines (key=name (kind, current count)). Use ONLY these keys:
${lines}

Rules:
- Counts are bottles, cans or cartons. "a dozen" = 12, "half a dozen" = 6, "a couple" = 2, "a few" = 3, "a slab"/"a box" of beer = 24, "a crate" = 12, "a bottle"/"one" = 1.
- "we have/we've got/there's N X" or a bare "N X" sets the count: op "set".
- "add/another/plus/N more/brought N more" adds: op "add". "used/took/minus/N less/drank N" removes: op "remove".
- "out of X"/"no more X"/"X is gone/finished/empty/run out" = op "set" with n 0.
- Brands mean their line (Smirnoff = vodka, Coke Zero = diet-coke, Sprite = lemonade, Jack = bourbon, Bundaberg = ginger-beer, Speight's/Heineken/Corona = beer, a sav = white-wine).
- Several items in one sentence are several changes, in the order spoken. Ignore filler.
- If nothing they said is a stock line, return no changes and a short reason.

Reply with JSON only, exactly this shape:
{"changes":[{"k":"vodka","op":"set","n":3},{"k":"coke","op":"add","n":12},{"k":"tonic-water","op":"set","n":0}],"reason":null}`;
}

function cleanStock(raw: Record<string, unknown>, catalogue: StockEntry[]) {
  const keys = new Set(catalogue.map((item) => item.k));
  const changes: StockChange[] = [];
  for (const value of Array.isArray(raw.changes) ? raw.changes.slice(0, 30) : []) {
    const change = value as Partial<StockChange>;
    const k = text(change.k, 48);
    const op = change.op === 'add' || change.op === 'remove' ? change.op : 'set';
    const n = Math.max(0, Math.min(999, Math.round(Number(change.n))));
    if (!keys.has(k) || !Number.isFinite(n)) continue;
    const existing = changes.findIndex((item) => item.k === k);
    if (existing >= 0) changes.splice(existing, 1);
    changes.push({ k, op, n });
  }
  return { changes, reason: changes.length ? null : text(raw.reason, 80) || 'Didn’t catch any stock' };
}

async function askModel(apiKey: string, system: string, user: string) {
  const response = await fetch(`${BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ model: MODEL, temperature: 0, max_tokens: 600, enable_thinking: false, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  const payload = await response.json().catch(() => null) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } } | null;
  if (!response.ok) throw new Error(`model_${response.status}: ${payload?.error?.message ?? ''}`);
  return payload?.choices?.[0]?.message?.content ?? '';
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const apiKey = Deno.env.get('DASHSCOPE_API_KEY');
  if (!apiKey) return json(503, { error: 'not_configured' });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: 'bad_json' }); }
  const eventId = text(body.eventId, 36);
  const heard = [text(body.transcript, 300), ...(Array.isArray(body.alternatives) ? body.alternatives.map((item) => text(item, 300)) : [])]
    .filter((line, index, all) => line && all.indexOf(line) === index).slice(0, 4);
  const stockTask = body.task === 'stock';
  const stock = stockTask ? parseStock(body.stock) : [];
  const menu = parseMenu(body.menu);
  const bar = body.mode === 'bar';
  const people = bar && Array.isArray(body.people) ? body.people.slice(0, 200).map((item) => text(item, 40)).filter(Boolean) : [];
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !heard.length || (stockTask ? !stock.length : (!menu.pours.length && !menu.mixers.length && !menu.cocktails.length))) return json(400, { error: 'bad_request' });

  // Platinum, membership, a live event and the daily cap are checked (and the use recorded) as the member.
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: claimError } = await supabase.rpc('claim_voice_order', { target_event_id: eventId });
  if (claimError) {
    const hint = (claimError as { hint?: string }).hint;
    const status = hint === 'platinum_required' ? 402 : hint === 'rate_limited' ? 429 : hint === 'event_closed' ? 409 : claimError.code === '42501' ? 403 : 401;
    return json(status, { error: hint || 'not_allowed', message: claimError.message });
  }

  const started = Date.now();
  if (stockTask) {
    // The writes themselves happen in the app with the member's own permissions (bar team only, by RLS).
    try {
      const reply = await askModel(apiKey, 'You are an expert bar stock keeper who turns spoken stock counts into strict JSON using only the given keys.', stockPrompt(heard, stock));
      return json(200, { ...cleanStock(extractJson(reply), stock), model: MODEL, ms: Date.now() - started });
    } catch (error) {
      console.error('voice-stock', error instanceof Error ? error.message : error);
      return json(502, { error: 'model_failed' });
    }
  }
  let content = '';
  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 300,
        enable_thinking: false,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'You are an expert bartender who turns spoken drink orders into strict JSON using only the given menu keys.' },
          { role: 'user', content: prompt(heard, menu, people, bar) },
        ],
      }),
    });
    const payload = await response.json().catch(() => null) as { choices?: Array<{ message?: { content?: string } }>; error?: { message?: string } } | null;
    if (!response.ok) {
      console.error('voice-order model error', response.status, payload?.error?.message);
      return json(502, { error: 'model_failed' });
    }
    content = payload?.choices?.[0]?.message?.content ?? '';
  } catch (error) {
    console.error('voice-order model call', error instanceof Error ? error.message : error);
    return json(504, { error: 'model_timeout' });
  }

  try {
    return json(200, { order: clean(extractJson(content), menu, people, bar), model: MODEL, ms: Date.now() - started });
  } catch {
    console.error('voice-order unparseable', content.slice(0, 200));
    return json(502, { error: 'model_unreadable' });
  }
});
