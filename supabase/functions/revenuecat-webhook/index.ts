import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.112.0';

// RevenueCat <-> drink2 Platinum. Keeps public.platinum_memberships in step with what members have paid for.
//
// Two callers:
//  1. RevenueCat's webhook, for every subscription event. Authorization must equal "Bearer <webhook password>"
//     (the REVENUECAT_WEBHOOK_SECRET secret, or Vault's drink2_revenuecat_webhook_secret).
//  2. The app, right after a purchase or restore (and when the Platinum page opens), with the member's own
//     Supabase session, so Platinum unlocks in seconds even if a webhook is late, lost or out of order.
//
// With the RevenueCat secret key available (a v2 key: the REVENUECAT_SECRET_KEY secret, or Vault), both paths re-read the member's current state from
// RevenueCat itself and store that, so the order events arrive in never matters. Without it, webhook events are
// applied directly, newest first wins (older, retried or reordered events are ignored).
//
// The app identifies purchasers by their Supabase user id (Purchases.configure / logIn), so app_user_id is the
// profile id. Manual grants (staff, testing) are never changed from here.

const ENTITLEMENT = 'platinum';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

type RevenueCatEvent = {
  id?: string;
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  aliases?: string[];
  transferred_from?: string[];
  transferred_to?: string[];
  entitlement_ids?: string[] | null;
  product_id?: string;
  store?: string;
  expiration_at_ms?: number | null;
  event_timestamp_ms?: number | null;
  environment?: string;
};

type Membership = { status: string; store: string; product_id: string | null; expires_at: string | null };

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const storeName = (store?: string | null) => {
  switch ((store ?? '').toUpperCase()) {
    case 'APP_STORE': case 'MAC_APP_STORE': return 'app_store';
    case 'STRIPE': return 'stripe';
    case 'PROMOTIONAL': return 'promotional';
    default: return 'play_store';
  }
};

/** The profile a purchase belongs to: the first Supabase-shaped id RevenueCat knows this customer by. */
const profileOf = (event: RevenueCatEvent) =>
  [event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])].find((id): id is string => !!id && UUID.test(id)) ?? null;

/**
 * Writes a membership unless the row is a manual grant, or (for webhook events applied directly) this event is
 * older than the last one stored. Atomic in the database, so concurrent deliveries can't interleave.
 */
async function store(profileId: string, membership: Membership | null, eventId: string | null, eventAt: string | null) {
  const { error } = await admin.rpc('record_platinum_membership', {
    target: profileId,
    membership: membership ?? { status: 'expired', store: null, product_id: null, expires_at: new Date().toISOString() },
    event_id: eventId,
    event_at: eventAt,
  });
  if (error) throw new Error(`record_failed:${error.message}`);
}

// --------------------------------------------------------------------------------------------
// The member's current state, straight from RevenueCat
// --------------------------------------------------------------------------------------------

// RevenueCat API v2. The project id isn't secret; the env var only exists to point at another project.
const PROJECT = Deno.env.get('REVENUECAT_PROJECT_ID') || 'projb638dadb';
const API = `https://api.revenuecat.com/v2/projects/${PROJECT}`;

type List<T> = { items?: T[]; next_page?: string | null };
type Customer = { active_entitlements?: List<{ entitlement_id?: string; expires_at?: number | null }> };
type Subscription = {
  product_id?: string; store?: string; status?: string; auto_renewal_status?: string; gives_access?: boolean;
  current_period_ends_at?: number | null; entitlements?: List<{ id?: string }>;
};

async function api<T>(path: string, key: string): Promise<T | null> {
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`revenuecat_http_${response.status}`);
  return await response.json() as T;
}

// Entitlement and product ids are fixed per project: looked up once per instance.
let entitlementId: string | null = null;
const productIds = new Map<string, string>();
async function platinumEntitlement(key: string) {
  if (entitlementId) return entitlementId;
  const list = await api<List<{ id: string; lookup_key: string }>>('/entitlements?limit=100', key);
  entitlementId = list?.items?.find((item) => item.lookup_key === ENTITLEMENT)?.id ?? null;
  if (!entitlementId) throw new Error('entitlement_missing');
  return entitlementId;
}
async function storeProductId(id: string | undefined, key: string) {
  if (!id) return null;
  if (!productIds.has(id)) {
    const list = await api<List<{ id: string; store_identifier: string }>>('/products?limit=100', key);
    for (const item of list?.items ?? []) productIds.set(item.id, item.store_identifier);
  }
  return productIds.get(id) ?? id;
}

async function fetchMembership(profileId: string, key: string): Promise<Membership | null> {
  const entitlement = await platinumEntitlement(key);
  const customer = await api<Customer>(`/customers/${encodeURIComponent(profileId)}`, key);
  const active = customer?.active_entitlements?.items?.find((item) => item.entitlement_id === entitlement);
  if (!active) return null;
  if (active.expires_at && active.expires_at <= Date.now()) return null;
  const expires = active.expires_at ? new Date(active.expires_at).toISOString() : null; // none = lifetime
  // The subscription behind the access, for its store, renewal and billing state (none for a promotional grant).
  const subscriptions = await api<List<Subscription>>(`/customers/${encodeURIComponent(profileId)}/subscriptions?limit=50`, key);
  const giving = (subscriptions?.items ?? []).filter((item) => item.gives_access !== false);
  // Prefer the subscription tied to Platinum; if the entitlement list isn't included, any giving access will do.
  const tied = giving.filter((item) => item.entitlements?.items?.some((e) => e.id === entitlement));
  const subscription = (tied.length ? tied : giving).sort((a, b) => (b.current_period_ends_at ?? 0) - (a.current_period_ends_at ?? 0))[0];
  if (!subscription) return { status: 'active', store: 'promotional', product_id: null, expires_at: expires };
  const status = subscription.status === 'in_grace_period' || subscription.status === 'in_billing_retry' ? 'billing_issue'
    : subscription.auto_renewal_status === 'will_not_renew' ? 'cancelled' : 'active';
  return { status, store: storeName(subscription.store), product_id: await storeProductId(subscription.product_id, key), expires_at: expires };
}

async function sync(profileId: string, key: string, eventId: string | null) {
  await store(profileId, await fetchMembership(profileId, key), eventId, null);
}

// --------------------------------------------------------------------------------------------
// Fallback: apply a webhook event directly (no secret key configured)
// --------------------------------------------------------------------------------------------

function membershipFromEvent(event: RevenueCatEvent): Membership | null | undefined {
  const expiresAt = event.expiration_at_ms ? new Date(event.expiration_at_ms).toISOString() : null;
  const base = { store: storeName(event.store), product_id: event.product_id ?? null, expires_at: expiresAt };
  switch (event.type) {
    case 'INITIAL_PURCHASE': case 'RENEWAL': case 'UNCANCELLATION': case 'PRODUCT_CHANGE':
    case 'SUBSCRIPTION_EXTENDED': case 'TEMPORARY_ENTITLEMENT_GRANT': case 'NON_RENEWING_PURCHASE':
      return { ...base, status: 'active' };
    case 'CANCELLATION': return { ...base, status: 'cancelled' }; // paid up until expiry
    case 'BILLING_ISSUE': return { ...base, status: 'billing_issue' }; // grace period: access until the reported expiry
    case 'EXPIRATION': return null;
    default: return undefined; // not about access
  }
}

// --------------------------------------------------------------------------------------------

async function handleWebhook(req: Request, key: string | undefined) {
  let event: RevenueCatEvent;
  try { event = ((await req.json()) as { event?: RevenueCatEvent }).event ?? {}; } catch { return json(400, { error: 'bad_json' }); }
  const type = event.type ?? '';
  const eventId = event.id ?? null;
  if (type === 'TEST') return json(200, { ok: true, test: true });
  if (event.entitlement_ids && !event.entitlement_ids.includes(ENTITLEMENT)) return json(200, { ok: true, skipped: 'other_entitlement' });

  // Everyone this event touches: the purchaser, and both sides of a transfer (a restore on another account).
  const people = new Set<string>();
  const owner = profileOf(event);
  if (owner) people.add(owner);
  for (const id of [...(event.transferred_from ?? []), ...(event.transferred_to ?? [])]) if (UUID.test(id)) people.add(id);
  if (!people.size) return json(200, { ok: true, skipped: 'no_profile' });

  if (key) {
    try {
      for (const person of people) await sync(person, key, eventId);
      return json(200, { ok: true, synced: people.size });
    } catch (error) {
      // RevenueCat isn't fully set up yet (no 'platinum' entitlement): apply the event itself instead.
      if (!(error instanceof Error && error.message === 'entitlement_missing')) throw error;
    }
  }

  const eventAt = event.event_timestamp_ms ? new Date(event.event_timestamp_ms).toISOString() : new Date().toISOString();
  if (type === 'TRANSFER') {
    // Without the secret key we can only end it for the old accounts; the new owner's next event brings access.
    for (const from of event.transferred_from ?? []) if (UUID.test(from)) await store(from, null, eventId, eventAt);
    return json(200, { ok: true });
  }
  const membership = membershipFromEvent(event);
  if (membership === undefined || !owner) return json(200, { ok: true, skipped: type || 'unknown' });
  await store(owner, membership, eventId, eventAt);
  return json(200, { ok: true });
}

/** App syncs per member, at most one every 10 s per server instance, so reopening a page can't burn the API limit. */
const lastSync = new Map<string, number>();
async function handleAppSync(token: string, key: string | undefined) {
  const { data, error } = await admin.auth.getUser(token);
  const user = data?.user;
  if (error || !user || user.is_anonymous) return json(401, { error: 'unauthorized' });
  const now = Date.now();
  if (now - (lastSync.get(user.id) ?? 0) < 10000) return json(200, { ok: true, synced: false, throttled: true });
  lastSync.set(user.id, now);
  if (lastSync.size > 5000) for (const [id, at] of lastSync) if (now - at > 60000) lastSync.delete(id);
  // Without the secret key the app can't confirm anything itself; the webhook remains the only writer.
  if (!key) return json(200, { ok: true, synced: false });
  try { await sync(user.id, key, null); } catch (error) {
    if (error instanceof Error && error.message === 'entitlement_missing') return json(200, { ok: true, synced: false });
    throw error;
  }
  return json(200, { ok: true, synced: true });
}

/**
 * The RevenueCat secret key and the webhook password: Edge Function secrets if set, otherwise from Vault
 * (readable by the service role only). Cached per instance once found.
 */
let cachedKey: string | undefined;
let vaultWebhookSecret: string | undefined;
async function secretKey() {
  if (cachedKey) return cachedKey;
  const fromEnv = Deno.env.get('REVENUECAT_SECRET_KEY');
  if (fromEnv) return (cachedKey = fromEnv);
  const { data } = await admin.rpc('revenuecat_secret');
  return (cachedKey = typeof data === 'string' && data.startsWith('sk_') ? data : undefined);
}
async function webhookSecrets() {
  if (!vaultWebhookSecret) {
    const { data } = await admin.rpc('revenuecat_webhook_secret');
    if (typeof data === 'string' && data.length >= 32) vaultWebhookSecret = data;
  }
  return [Deno.env.get('REVENUECAT_WEBHOOK_SECRET'), vaultWebhookSecret].filter((value): value is string => !!value && value.length >= 16);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const auth = req.headers.get('authorization') ?? '';
  try {
    const token = /^Bearer (eyJ[\w-]+\.[\w-]+\.[\w-]+)$/.exec(auth)?.[1];
    if (token) return await handleAppSync(token, await secretKey());
    const secrets = auth.startsWith('Bearer ') ? await webhookSecrets() : [];
    if (secrets.some((secret) => safeEqual(auth, `Bearer ${secret}`))) return await handleWebhook(req, await secretKey());
    return json(401, { error: 'unauthorized' });
  } catch (error) {
    console.error('revenuecat-webhook', error instanceof Error ? error.message : 'failed');
    // 500 makes RevenueCat retry with backoff; the app retries on its next refresh.
    return json(500, { error: 'store_failed' });
  }
});
