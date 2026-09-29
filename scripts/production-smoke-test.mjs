// Uses isolated, disposable accounts. Prints cleanup IDs, never credentials or tokens.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Missing public Supabase configuration');
const exports = {};
vm.runInNewContext(ts.transpileModule(readFileSync('src/lib/network.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports, fetch, URL, Request, Response, AbortController, setTimeout, clearTimeout, console });
const makeClient = () => createClient(url, key, { db: { retry: false }, global: { fetch: exports.reliableFetch }, auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
let passed = 0;
const timings = [];
async function ok(label, request) {
  const start = performance.now();
  const result = await request;
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  timings.push(Math.round(performance.now() - start));
  console.log(`PASS ${++passed} ${label}`);
  return result.data;
}
async function denied(label, request) {
  const result = await request;
  assert.ok(result.error, `${label}: expected rejection`);
  console.log(`PASS ${++passed} ${label}`);
}
const first = (rows) => Array.isArray(rows) ? rows[0] : rows;
const clients = [];
try {
  const stamp = Date.now().toString(36);
  const people = [];
  for (const role of ['host', 'guest', 'outsider']) {
    const client = makeClient(); clients.push(client);
    const handle = `qa_${role}_${stamp}`;
    const password = `D2!${randomBytes(18).toString('base64url')}`;
    const email = `drink2-production-${role}-${stamp}@example.com`;
    const data = await ok(`${role} signup`, client.auth.signUp({ email, password, options: { data: { display_name: `QA ${role}`, handle } } }));
    assert.ok(data.session);
    console.log(`CLEANUP_USER_ID=${data.user.id}`);
    await ok(`${role} logout`, client.auth.signOut());
    await ok(`${role} password login`, client.auth.signInWithPassword({ email, password }));
    await ok(`${role} refresh`, client.auth.refreshSession());
    people.push({ client, id: data.user.id, handle });
  }
  const [host, guest, outsider] = people;
  const profile = await ok('another user can read the full public profile', guest.client.from('profiles').select('*').eq('id', host.id).single());
  assert.equal(profile.handle, host.handle);
  const matches = await ok('autocomplete returns real handle and profile', guest.client.rpc('search_profiles', { search_term: host.handle }));
  assert.equal(matches[0].profile_id, host.id);
  assert.equal(matches[0].handle, host.handle);
  await ok('save notification preferences', host.client.from('notification_preferences').upsert({ user_id: host.id, notification_sound: false, new_orders: false }));
  const hiddenPrefs = await ok('other accounts cannot read preferences', guest.client.from('notification_preferences').select('*').eq('user_id', host.id));
  assert.deepEqual(hiddenPrefs, []);
  await denied('other accounts cannot overwrite preferences', guest.client.from('notification_preferences').upsert({ user_id: host.id, push_enabled: false }));
  const preferences = await ok('saved preferences persist', host.client.from('notification_preferences').select('*').eq('user_id', host.id).single());
  assert.equal(preferences.notification_sound, false);
  const event = await ok('create event', host.client.from('events').insert({ owner_id: host.id, title: `Production QA ${stamp}`, event_type: 'other', status: 'upcoming', starts_at: new Date().toISOString() }).select().single());
  console.log(`CLEANUP_EVENT_ID=${event.id}`);
  await ok('create host roster', host.client.from('event_people').insert({ event_id: event.id, user_id: host.id, name: 'QA host', role: 'host', added_by: host.id }));
  const hiddenEvent = await ok('public profiles do not reveal private events', outsider.client.from('events').select('id,join_code').eq('id', event.id));
  assert.deepEqual(hiddenEvent, []);
  await ok('join guest by code', guest.client.rpc('join_event_by_code', { invite_code: event.join_code }));
  await denied('guest cannot enable unrestricted ordering', guest.client.rpc('set_guest_full_menu', { target_event_id: event.id, enabled: true }));
  const args = { target_event_id: event.id, target_preset_id: null, requested_name: 'Gin & tonic', requested_alcohol: 'Gin', requested_mixer: 'Tonic water, lime', requested_strength: 'standard', requested_notes: '', requested_for: '', requested_unassigned: false };
  await denied('empty stocked bar rejects unavailable drink', guest.client.rpc('create_drink_request', args));
  await ok('host enables full menu', host.client.rpc('set_guest_full_menu', { target_event_id: event.id, enabled: true }));
  await denied('guest cannot spoof a walk-up order', guest.client.rpc('create_drink_request', { ...args, requested_unassigned: true, requested_for: 'Someone else' }));
  const request = first(await ok('full menu creates order with no stock', guest.client.rpc('create_drink_request', args)));
  assert.ok(request.request_id);
  const hiddenQueue = await ok('outsider cannot see queue', outsider.client.rpc('get_event_drink_requests', { target_event_id: event.id }));
  assert.deepEqual(hiddenQueue, []);
  await ok('guest can remind the bar', guest.client.rpc('nudge_drink_request', { target_request_id: request.request_id }));
  await denied('reminder rate limit enforced', guest.client.rpc('nudge_drink_request', { target_request_id: request.request_id }));
  const override = { event_id: event.id, kind: 'cocktail', item_key: 'gin-tonic', name: 'Gin & tonic', available: false, guest_disabled: true, custom: false, created_by: host.id };
  await ok('host disables individual cocktail', host.client.from('event_bar_items').upsert(override, { onConflict: 'event_id,kind,item_key' }));
  await denied('disabled drink cannot bypass menu via API', guest.client.rpc('create_drink_request', args));
  await ok('host re-enables cocktail', host.client.from('event_bar_items').update({ guest_disabled: false }).eq('event_id', event.id).eq('item_key', 'gin-tonic'));
  await denied('guest cannot mark drink served', guest.client.rpc('complete_drink_request', { target_request_id: request.request_id }));
  await ok('host completes order', host.client.rpc('complete_drink_request', { target_request_id: request.request_id }));
  await ok('repeated completion is idempotent', host.client.rpc('complete_drink_request', { target_request_id: request.request_id }));
  await denied('outsider cannot complete an already-completed order', outsider.client.rpc('complete_drink_request', { target_request_id: request.request_id }));
  const pours = await ok('completion counted exactly once', host.client.from('event_drinks').select('id').eq('request_id', request.request_id));
  assert.equal(pours.length, 1);
  await ok('friend request', guest.client.rpc('send_friend_request', { target_user_id: host.id }));
  const pending = await ok('recipient receives friend request', host.client.rpc('pending_friend_requests'));
  assert.equal(pending.length, 1);
  await ok('accept friend request', host.client.rpc('respond_friend_request', { target_friendship_id: pending[0].friendship_id, accept_request: true }));
  const stats = first(await ok('stranger sees public friend and event totals', outsider.client.rpc('get_public_profile_stats', { target_profile_id: host.id })));
  assert.equal(stats.events, 1); assert.equal(stats.friends, 1);
  await ok('end event', host.client.rpc('end_event', { target_event_id: event.id }));
  await denied('closed event cannot accept orders', guest.client.rpc('create_drink_request', args));
  await ok('guest loads evening wrapped', guest.client.rpc('get_event_wrapped', { target_event_id: event.id }));
  for (let i = 0; i < 10; i++) {
    await ok(`repeat profile and stats ${i + 1}`, Promise.all([
      guest.client.from('profiles').select('*').eq('id', host.id).single(),
      guest.client.rpc('get_public_profile_stats', { target_profile_id: host.id }),
      guest.client.rpc('get_profile_division', { target_profile_id: host.id }),
    ]).then((results) => ({ data: results.map((r) => r.data), error: results.find((r) => r.error)?.error })));
  }
  timings.sort((a, b) => a - b);
  console.log(`PRODUCTION_LIVE_SMOKE_OK ${passed} checks; median=${timings[Math.floor(timings.length / 2)]}ms max=${Math.max(...timings)}ms`);
} finally {
  await Promise.allSettled(clients.map((client) => client.auth.signOut()));
}
