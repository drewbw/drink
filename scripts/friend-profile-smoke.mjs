import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) throw new Error('Missing Supabase configuration');
const makeClient = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const stamp = Date.now().toString(36);
const password = `D2!${randomBytes(18).toString('base64url')}`;
const host = makeClient();
const friend = makeClient();
const created = [];
const check = (result, label) => { if (result.error) throw new Error(`${label}: ${result.error.message}`); return result.data; };

try {
  for (const [client, label] of [[host, 'ranked'], [friend, 'viewer']]) {
    const data = check(await client.auth.signUp({
      email: `drink2-friend-card-${label}-${stamp}@example.com`, password,
      options: { data: { display_name: `Friend ${label}`, handle: `qa_${label}_${stamp}` } },
    }), `${label} signup`);
    assert.ok(data.session);
    created.push(data.user.id);
    console.log(`CLEANUP_USER_ID=${data.user.id}`);
  }
  const hostId = created[0];
  const friendId = created[1];
  check(await host.from('profiles').update({ bio: 'Makes one excellent nightcap.' }).eq('id', hostId), 'set description');
  check(await host.rpc('send_friend_request', { target_user_id: friendId }), 'send friend request');
  const pending = check(await friend.rpc('pending_friend_requests'), 'load friend request');
  check(await friend.rpc('respond_friend_request', { target_friendship_id: pending[0].friendship_id, accept_request: true }), 'accept friend request');

  const event = check(await host.from('events').insert({ owner_id: hostId, title: `Friend rank QA ${stamp}`, event_type: 'other', status: 'live', starts_at: new Date().toISOString() }).select().single(), 'create event');
  console.log(`CLEANUP_EVENT_ID=${event.id}`);
  check(await host.from('event_people').insert({ event_id: event.id, user_id: hostId, name: 'Friend ranked', role: 'host', added_by: hostId }), 'host roster');
  check(await friend.rpc('join_event_by_code', { invite_code: event.join_code }), 'friend joins event');
  check(await host.rpc('set_guest_full_menu', { target_event_id: event.id, enabled: true }), 'enable menu');
  for (let index = 0; index < 10; index += 1) {
    const legacyName = index % 2 ? 'Brandy' : 'Scotch';
    const request = check(await friend.rpc('create_drink_request', {
      target_event_id: event.id, target_preset_id: null, requested_name: `${legacyName}, neat`,
      requested_alcohol: legacyName, requested_mixer: '', requested_strength: 'standard',
      requested_notes: '', requested_for: '', requested_unassigned: false,
    }), `create ${legacyName} order`);
    const requestId = (Array.isArray(request) ? request[0] : request).request_id;
    check(await host.rpc('complete_drink_request', { target_request_id: requestId }), 'complete order');
    const ticket = check(await host.from('drink_requests').select('alcohol').eq('id', requestId).single(), 'read normalized order');
    assert.equal(ticket.alcohol, legacyName);
  }
  const cards = check(await friend.rpc('get_friend_profile_cards'), 'load friend cards');
  const card = cards.find((row) => row.profile_id === hostId);
  assert.ok(card);
  assert.equal(card.bio, 'Makes one excellent nightcap.');
  assert.equal(card.rank, 'Shaker');
  assert.equal(Number(card.friend_count), 1);
  const profile = check(await friend.from('profiles').select('bio').eq('id', hostId).single(), 'read full profile description');
  assert.equal(profile.bio, card.bio);
  check(await host.from('profiles').update({ handle: `changed_${stamp}`, location: 'Auckland', favourite_drink: 'Scotch & soda' }).eq('id', hostId), 'change handle and profile fields');
  const updated = check(await friend.from('profiles').select('handle,location,favourite_drink').eq('id', hostId).single(), 'view edited profile');
  assert.equal(updated.handle, `changed_${stamp}`);
  assert.equal(updated.location, 'Auckland');
  const hostStats = check(await friend.rpc('get_public_profile_stats', { target_profile_id: hostId }), 'host profile stats')[0];
  const friendStats = check(await host.rpc('get_public_profile_stats', { target_profile_id: friendId }), 'friend profile stats')[0];
  assert.equal(Number(hostStats.events), 1);
  assert.equal(Number(hostStats.pours), 10);
  assert.equal(Number(hostStats.friends), 1);
  assert.equal(Number(friendStats.drinks), 10);
  let events = check(await friend.rpc('profile_events', { target_profile_id: hostId }), 'private profile events');
  assert.equal(events[0].title, 'Private event');
  assert.equal(events[0].event_id, null);
  assert.equal(events[0].starts_at, null);
  check(await host.from('events').update({ visibility: 'public' }).eq('id', event.id), 'publish event');
  events = check(await friend.rpc('profile_events', { target_profile_id: hostId }), 'public profile events');
  assert.equal(events[0].title, event.title);
  assert.equal(events[0].event_id, event.id);
  console.log('FRIEND_PROFILE_SMOKE_OK stats=nonzero rank=Shaker friends=1 spirits=separate handle=changed fields=visible privacy=redacted');
} finally {
  await Promise.allSettled([host.auth.signOut(), friend.auth.signOut()]);
}
