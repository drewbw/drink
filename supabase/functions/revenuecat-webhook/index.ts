import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'npm:@supabase/supabase-js@2.112.0';

// RevenueCat -> drink2 Platinum. RevenueCat calls this for every subscription event; we keep
// public.platinum_memberships in step. The app identifies purchasers with their Supabase user id
// (Purchases.configure / logIn), so app_user_id is the profile id.
//
// Auth: RevenueCat sends the Authorization header configured in its dashboard. It must equal
// "Bearer <REVENUECAT_WEBHOOK_SECRET>" (an Edge Function secret). Anything else is rejected.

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
  environment?: string;
};

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const storeName = (store?: string) => store === 'APP_STORE' || store === 'MAC_APP_STORE' ? 'app_store' : store === 'STRIPE' ? 'stripe' : 'play_store';

/** The profile a purchase belongs to: the first Supabase-shaped id RevenueCat knows this customer by. */
const profileOf = (event: RevenueCatEvent) =>
  [event.app_user_id, event.original_app_user_id, ...(event.aliases ?? [])].find((id): id is string => !!id && UUID.test(id)) ?? null;

async function upsert(profileId: string, fields: Record<string, unknown>) {
  const { error } = await admin.from('platinum_memberships').upsert({ profile_id: profileId, ...fields, updated_at: new Date().toISOString() }, { onConflict: 'profile_id' });
  if (error) throw error;
}

async function expire(profileId: string, eventId: string | null) {
  // Never touch a manual grant (staff/testing) from a store event.
  const { error } = await admin.from('platinum_memberships')
    .update({ status: 'expired', expires_at: new Date().toISOString(), last_event_id: eventId, updated_at: new Date().toISOString() })
    .eq('profile_id', profileId).neq('store', 'manual');
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const secret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  const auth = req.headers.get('authorization') ?? '';
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return json(401, { error: 'unauthorized' });

  let event: RevenueCatEvent;
  try { event = ((await req.json()) as { event?: RevenueCatEvent }).event ?? {}; } catch { return json(400, { error: 'bad_json' }); }
  const type = event.type ?? '';
  const eventId = event.id ?? null;

  try {
    if (type === 'TEST') return json(200, { ok: true, test: true });

    if (type === 'TRANSFER') {
      // A restore moved the subscription between accounts: end it for the old ones. The new owner's
      // access arrives with the next purchase/renewal event, or via a restore that re-sends INITIAL_PURCHASE.
      for (const from of event.transferred_from ?? []) if (UUID.test(from)) await expire(from, eventId);
      return json(200, { ok: true });
    }

    const profileId = profileOf(event);
    if (!profileId) return json(200, { ok: true, skipped: 'no_profile' });
    // Only events about the Platinum entitlement matter (ignore other products, if any are ever added).
    if (event.entitlement_ids && !event.entitlement_ids.includes(ENTITLEMENT)) return json(200, { ok: true, skipped: 'other_entitlement' });

    const expiresAt = event.expiration_at_ms ? new Date(event.expiration_at_ms).toISOString() : null;
    const base = { store: storeName(event.store), product_id: event.product_id ?? null, last_event_id: eventId };

    switch (type) {
      case 'INITIAL_PURCHASE':
      case 'RENEWAL':
      case 'UNCANCELLATION':
      case 'PRODUCT_CHANGE':
      case 'SUBSCRIPTION_EXTENDED':
      case 'TEMPORARY_ENTITLEMENT_GRANT':
        await upsert(profileId, { ...base, status: 'active', expires_at: expiresAt });
        break;
      case 'CANCELLATION':
        // Still paid up until expiry; Platinum stays on until then.
        await upsert(profileId, { ...base, status: 'cancelled', expires_at: expiresAt });
        break;
      case 'BILLING_ISSUE':
        // Google's grace period: keep access until the (grace) expiry RevenueCat reports.
        await upsert(profileId, { ...base, status: 'billing_issue', expires_at: expiresAt });
        break;
      case 'EXPIRATION':
        await expire(profileId, eventId);
        break;
      default:
        return json(200, { ok: true, skipped: type || 'unknown' });
    }
    return json(200, { ok: true });
  } catch (error) {
    console.error('revenuecat-webhook', type, error instanceof Error ? error.message : error);
    // 500 makes RevenueCat retry with backoff.
    return json(500, { error: 'store_failed' });
  }
});
