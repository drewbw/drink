// Disposable identities only. Session material stays in an ignored local fixture.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const env = fs.readFileSync('.env', 'utf8');
const read = (name) => env.match(new RegExp('^' + name + '=(.*)$', 'm'))?.[1].trim().replace(/^['"]|['"]$/g, '');
const url = read('EXPO_PUBLIC_SUPABASE_URL'), key = read('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
const fixturePath = '.codex-audit/moments-fixture.json';
const checked = async (promise) => { const { data, error } = await promise; if (error) throw Error(error.message); return data; };
const clients = [];
let fixture;
const save = () => fs.writeFileSync(fixturePath, JSON.stringify(fixture));
if (process.argv.includes('--prepare')) {
  fixture = { users: [], posts: [], run: randomUUID() }; save();
  for (const name of ['Moment QA Author', 'Moment QA Friend', 'Moment QA Other', 'Moment QA Outsider']) {
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const auth = await checked(client.auth.signInAnonymously({ options: { data: { display_name: name, moment_qa: fixture.run } } }));
    fixture.users.push({ id: auth.user.id, name, session: { access_token: auth.session.access_token, refresh_token: auth.session.refresh_token } }); save(); clients.push(client);
  }
  for (const index of [1, 2]) {
    const response = await checked(clients[0].rpc('send_friend_request', { target_user_id: fixture.users[index].id }));
    const relationship = Array.isArray(response) ? response[0] : response;
    await checked(clients[index].rpc('respond_friend_request', { target_friendship_id: relationship.friendship_id, accept_request: true }));
  }
} else {
  fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  for (const user of fixture.users.slice(0, 4)) {
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    await checked(client.auth.setSession(user.session)); clients.push(client);
  }
}
const call = (i, operation, payload = {}) => checked(clients[i].rpc('moments_api', { operation, payload }));
let passed = 0;
const test = async (name, run) => { await run(); passed++; console.log('PASS', name); };
const rejected = async (promise, message) => { await assert.rejects(promise, message); };
// A tiny valid JPEG; it is deliberately real media so Storage and signed reads are tested.
const photo = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAf/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=', 'base64');
async function stage(owner = 0) {
  const id = randomUUID(); fixture.posts.push(id); save();
  return call(owner, 'prepare', { id, kind: 'photo', mime: 'image/jpeg', bytes: photo.length, duration: 0 });
}
async function upload(post, owner = 0) {
  for (const path of [post.media_path, post.thumbnail_path]) await checked(clients[owner].storage.from('moments').upload(path, photo, { contentType: 'image/jpeg', upsert: true }));
}
const publish = (post, recipients = [fixture.users[1].id, fixture.users[2].id]) => call(0, 'publish', { id: post.id, recipients, preset: 'morning', caption: 'Good morning' });
if (process.argv.includes('--expired')) {
  const id = fixture.main;
  await test('48-hour expiry removes recipient feed and denies new signed media', async () => {
    assert.equal((await call(1, 'feed')).posts.some((post) => post.id === id), false);
    await rejected(call(1, 'seen', { id }), /expired|unavailable/);
    const signed = await clients[1].storage.from('moments').createSignedUrl(fixture.media_path, 60);
    assert.ok(signed.error);
  });
  await test('expired posts remain in the author-only archive', async () => {
    assert.equal((await call(0, 'feed', { mode: 'archive' })).posts.some((post) => post.id === id), true);
    assert.equal((await call(1, 'feed', { mode: 'archive' })).posts.length, 0);
  });
} else {
  let post;
  await test('prepare and publish require authentication and complete media', async () => {
    const anon = createClient(url, key, { auth: { persistSession: false } });
    const result = await anon.rpc('moments_api', { operation: 'settings' }); assert.ok(result.error);
    post = await stage(); fixture.main = post.id; fixture.media_path = post.media_path; save();
    await rejected(publish(post), /incomplete/);
    await upload(post);
  });
  await test('concurrent publish retries create one post and one daily credit', async () => {
    const [a, b] = await Promise.all([publish(post), publish(post)]); assert.equal(a.id, b.id);
    const feed = await call(0, 'feed', { mode: 'mine' }); assert.equal(feed.posts.filter((row) => row.id === post.id).length, 1);
    const summary = await call(0, 'summary'); assert.equal(summary.streak, 1); assert.equal(summary.posted_today, true);
    assert.equal(Date.parse(a.expires_at) - Date.parse(a.published_at), 48 * 3600_000);
  });
  await test('recipient projections reveal no other recipients or private activity', async () => {
    const feed = await call(1, 'feed'); const row = feed.posts.find((item) => item.id === post.id); assert.ok(row);
    assert.equal(row.view_count, null); assert.equal(row.reaction_count, null); assert.equal(row.recipients, undefined);
    await rejected(call(1, 'details', { id: post.id }), /Only the author/);
    await rejected(call(3, 'details', { id: post.id }), /unavailable|expired/);
    assert.equal((await call(3, 'feed')).posts.length, 0);
    const download = await clients[3].storage.from('moments').createSignedUrl(post.media_path, 60); assert.ok(download.error);
  });
  await test('seen receipts and arbitrary emoji are author-only; duplicate hearts notify once', async () => {
    await Promise.all([call(1, 'seen', { id: post.id }), call(1, 'seen', { id: post.id })]);
    await call(1, 'react', { id: post.id, emoji: '🫶🏽' });
    await call(1, 'react', { id: post.id, emoji: '❤️' });
    await call(1, 'react', { id: post.id, emoji: '❤️' });
    await rejected(call(1, 'react', { id: post.id, emoji: 'hello' }), /emoji/);
    const details = await call(0, 'details', { id: post.id }); assert.equal(details.people.length, 2);
    const friend = details.people.find((row) => row.id === fixture.users[1].id); assert.ok(friend.seen_at); assert.equal(friend.reaction, '❤️');
    assert.equal((await call(2, 'feed')).posts[0].my_reaction, null);
    const activity = await checked(clients[0].from('activity_notifications').select('id').eq('kind', 'moment-reaction').eq('data->>postId', post.id)); assert.equal(activity.length, 1);
  });
  await test('published objects cannot be overwritten by anyone', async () => {
    const owner = await clients[0].storage.from('moments').upload(post.media_path, photo, { contentType: 'image/jpeg', upsert: true }); assert.ok(owner.error);
    const outsider = await clients[3].storage.from('moments').upload(post.media_path, photo, { contentType: 'image/jpeg', upsert: true }); assert.ok(outsider.error);
  });
  await test('audiences reject nonfriends; saved circles remain private', async () => {
    const draft = await stage(); await upload(draft);
    await rejected(publish(draft, [fixture.users[3].id]), /audience|friends/);
    const settings = await call(0, 'circle', { name: 'Inner circle', members: [fixture.users[1].id] }); assert.equal(settings.circles[0].name, 'Inner circle');
    assert.equal((await call(1, 'settings')).circles.length, 0);
    await call(0, 'delete', { id: draft.id });
  });
  await test('widget capability yields only the latest circle thumbnail and never a receipt', async () => {
    const friendPost = await stage(1); await upload(friendPost, 1);
    await call(1, 'publish', { id: friendPost.id, recipients: [fixture.users[0].id], caption: 'Right here', preset: 'here' }); fixture.friendPost = friendPost.id; save();
    const token = await call(0, 'widget-token', { device_id: randomUUID() }); fixture.widgetToken = token.token; save();
    const response = await fetch(`${url}/functions/v1/moments-widget`, { method: 'POST', headers: { Authorization: `Bearer ${token.token}`, 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(response.status, 200); const widget = await response.json(); assert.equal(widget.post.id, friendPost.id); assert.ok(widget.post.image_url);
    assert.equal(widget.post.media_path, undefined); assert.equal(widget.post.thumbnail_path, undefined); assert.equal(widget.post.recipients, undefined);
    const details = await call(1, 'details', { id: friendPost.id }); assert.equal(details.people[0].seen_at, null);
    const invalid = await fetch(`${url}/functions/v1/moments-widget`, { method: 'POST', headers: { Authorization: 'Bearer ' + '0'.repeat(64) } }); assert.equal(invalid.status, 401);
    await call(0, 'relation', { target: fixture.users[1].id, muted: true });
    const muted = await fetch(`${url}/functions/v1/moments-widget`, { method: 'POST', headers: { Authorization: `Bearer ${token.token}` } }); assert.equal((await muted.json()).post, null);
    await call(0, 'relation', { target: fixture.users[1].id, muted: false });
  });
  await test('block preserves old access but prevents future publishing and interactions', async () => {
    await call(1, 'relation', { target: fixture.users[0].id, blocked: true });
    assert.equal((await call(1, 'feed')).posts[0], undefined, 'blocked people are hidden from the normal feed');
    const signed = await checked(clients[1].storage.from('moments').createSignedUrl(post.media_path, 60)); assert.ok(signed.signedUrl);
    await rejected(call(1, 'react', { id: post.id, emoji: '🔥' }), /blocked/);
    const draft = await stage(); await upload(draft);
    await rejected(publish(draft, [fixture.users[1].id]), /audience|available/);
    await call(0, 'delete', { id: draft.id });
    await call(1, 'relation', { target: fixture.users[0].id, blocked: false });
  });
  await test('deletion denies recipients immediately and removes queued activity', async () => {
    const disposable = await stage(); await upload(disposable); await publish(disposable, [fixture.users[1].id]);
    await rejected(call(1, 'delete', { id: disposable.id }), /unavailable/);
    const result = await call(0, 'delete', { id: disposable.id }); assert.equal(result.paths.length, 2);
    await checked(clients[0].storage.from('moments').remove(result.paths));
    const removed = await clients[1].storage.from('moments').createSignedUrl(disposable.media_path, 60); assert.ok(removed.error);
    assert.equal((await call(1, 'feed')).posts.some((row) => row.id === disposable.id), false);
  });
}
console.log(`MOMENTS_LIVE_OK ${passed} scenarios`);
