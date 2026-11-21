// Runs only against the disposable QA event supplied by the caller; never prints sessions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createClient } from '@supabase/supabase-js';
const eventId = process.env.DRINK2_QA_EVENT_ID;
const token = process.env.DRINK2_QA_INVITE;
if (!eventId || !token) throw new Error('Supply the disposable QA event and invite');
const url = 'https://aanlrvuwtmunkbmejoeg.supabase.co';
const key = 'sb_publishable_peC3YWZqVIEWev77cuN4xw_EcfjLn23';
const make = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const guest = make(), host = make(), outsider = make();
const exports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('website/app/web-orders.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
const dataFor = client => { const dataExports = {}; vm.runInNewContext(ts.transpileModule(fs.readFileSync('website/app/web-event-data.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: dataExports, require: () => ({ supabase: client }), AbortSignal, Map, Set }); return dataExports; };
const ok = async result => { const value = await result; if (value.error) throw value.error; return value.data; };
const args = name => exports.orderArguments(eventId, { name, alcohol: null, mixer: 'Tonic water', strength: 'none' }, { ice: true, fulfilment: 'pickup', notes: 'QA disposable test' }, crypto.randomUUID());
try {
  const auth = await ok(guest.auth.signInAnonymously({ options: { data: { display_name: 'QA Web Guest' } } }));
  console.log(`CLEANUP_GUEST_ID=${auth.user.id}`);
  assert.equal(auth.user.is_anonymous, true);
  const preview = await ok(guest.rpc('resolve_event_invite', { invite_token: token }));
  assert.equal(preview.event_id, eventId);
  await ok(guest.rpc('join_event_with_role', { invite_token: token, selected_role: 'guest' }));
  const access = await ok(guest.rpc('get_my_event_access', { target_event_id: eventId })); assert.equal(access.role, 'guest');
  const event = await ok(guest.from('events').select('title,status,guests_can_order_anything').eq('id', eventId).single());
  assert.match(event.title, /^QA WEB ORDERING/);
  await ok(guest.from('event_bar_items').select('id,quantity,available,guest_disabled').eq('event_id', eventId));
  const orderArgs = args('QA Tonic pickup');
  const [first] = await ok(guest.rpc('create_drink_request', orderArgs));
  const [retry] = await ok(guest.rpc('create_drink_request', orderArgs)); assert.equal(first.request_id, retry.request_id);
  await ok(host.auth.signInWithPassword({ email: process.env.DRINK2_QA_EMAIL, password: process.env.DRINK2_QA_PASSWORD }));
  const queue = await ok(host.rpc('get_event_drink_requests', { target_event_id: eventId }).eq('request_id', first.request_id));
  assert.equal(queue.length, 1); assert.equal(queue[0].requester_name, 'QA Web Guest'); assert.equal(queue[0].fulfilment_mode, 'pickup');
  await ok(host.rpc('complete_drink_request', { target_request_id: first.request_id }));
  const [completed] = await ok(guest.rpc('get_event_drink_requests', { target_event_id: eventId }).eq('request_id', first.request_id));
  assert.equal(exports.ticketStatus(completed), 'Ready to collect');
  const [second] = await ok(guest.rpc('create_drink_request', args('QA Tonic cancel')));
  await ok(guest.rpc('cancel_drink_request', { target_request_id: second.request_id }));
  const [cancelled] = await ok(guest.rpc('get_event_drink_requests', { target_event_id: eventId }).eq('request_id', second.request_id)); assert.equal(cancelled.request_status, 'cancelled');
  const ranked = await dataFor(guest).loadTopBar(eventId); assert.ok(ranked.some(person => person.serves > 0));
  const photoPath = `${eventId}/${auth.user.id}/${crypto.randomUUID()}.png`;
  await ok(guest.storage.from('event-photos').upload(photoPath, fs.readFileSync('website/public/icon.png'), { contentType: 'image/png' }));
  try {
    await ok(guest.from('event_photos').insert({ event_id: eventId, uploader_id: auth.user.id, storage_path: photoPath, taken_at: new Date().toISOString() }));
    const photos = await dataFor(guest).loadPhotos(eventId); assert.ok(photos.some(photo => photo.storage_path === photoPath && photo.signed_url.includes('/object/sign/')));
    const signed = photos.find(photo => photo.storage_path === photoPath); const image = await fetch(signed.signed_url); assert.equal(image.status, 200);
  } finally {
    await ok(guest.from('event_photos').delete().eq('event_id', eventId).eq('storage_path', photoPath));
    await ok(guest.storage.from('event-photos').remove([photoPath]));
  }
  const other = await ok(outsider.auth.signInAnonymously({ options: { data: { display_name: 'QA Web Outsider' } } })); console.log(`CLEANUP_GUEST_ID=${other.user.id}`);
  const outsidersOrders = await ok(outsider.rpc('get_event_drink_requests', { target_event_id: eventId })); assert.equal(outsidersOrders.length, 0);
  assert.ok((await outsider.rpc('create_drink_request', args('QA rejected'))).error);
  assert.equal((await dataFor(outsider).loadPhotos(eventId)).length, 0);
  console.log('WEB_ORDER_LIVE_OK anonymous join, menu, native queue, idempotency, pickup readiness, cancel, Top bar, gallery upload/read, and outsider isolation');
} finally { await Promise.all([guest, host, outsider].map(client => client.auth.signOut())); }
