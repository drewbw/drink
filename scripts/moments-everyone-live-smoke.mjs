// Disposable identities and private staged objects only. Publishing is tested in
// a rolled-back SQL transaction, so no test post enters the app's public feed.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const env = fs.readFileSync('.env', 'utf8');
const read = (name) => env.match(new RegExp('^' + name + '=(.*)$', 'm'))?.[1].trim().replace(/^['"]|['"]$/g, '');
const fixturePath = '.codex-audit/moments-everyone-fixture.json';
const checked = async (work) => { const { data, error } = await work; if (error) throw Error(error.message); return data; };
const fixture = process.argv.includes('--prepare') ? { run: randomUUID(), users: [], posts: [] } : JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const save = () => fs.writeFileSync(fixturePath, JSON.stringify(fixture));
const clients = [];
if (process.argv.includes('--prepare')) {
  save();
  for (const name of ['Moment QA Author', 'Moment QA Friend', 'Moment QA Viewer']) {
    const client = createClient(read('EXPO_PUBLIC_SUPABASE_URL'), read('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
    const auth = await checked(client.auth.signInAnonymously({ options: { data: { display_name: name, moment_everyone_qa: fixture.run } } }));
    fixture.users.push({ id: auth.user.id, session: { access_token: auth.session.access_token, refresh_token: auth.session.refresh_token } }); save(); clients.push(client);
  }
  const friendship = await checked(clients[0].rpc('send_friend_request', { target_user_id: fixture.users[1].id }));
  await checked(clients[1].rpc('respond_friend_request', { target_friendship_id: (Array.isArray(friendship) ? friendship[0] : friendship).friendship_id, accept_request: true }));
  const existing = fs.readFileSync('scripts/moments-live-smoke.mjs', 'utf8').match(/const photo = Buffer.from\('([^']+)'/);
  const photo = Buffer.from(existing[1], 'base64');
  for (let i = 0; i < 2; i++) {
    const id = randomUUID(); fixture.posts.push({ id }); save();
    const prepared = await checked(clients[0].rpc('moments_api', { operation: 'prepare', payload: { id, kind: 'photo', mime: 'image/jpeg', bytes: photo.length, duration: 0 } }));
    fixture.posts[i] = { id, media_path: prepared.media_path, thumbnail_path: prepared.thumbnail_path }; save();
    for (const path of [prepared.media_path, prepared.thumbnail_path]) await checked(clients[0].storage.from('moments').upload(path, photo, { contentType: 'image/jpeg', upsert: true }));
  }
  console.log('EVERYONE_LIVE_STAGED', JSON.stringify({ run: fixture.run, users: fixture.users.map(({ id }) => id), posts: fixture.posts.map(({ id }) => id) }));
} else if (process.argv.includes('--cleanup')) {
  const client = createClient(read('EXPO_PUBLIC_SUPABASE_URL'), read('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  await checked(client.auth.setSession(fixture.users[0].session));
  for (const post of fixture.posts) {
    const result = await checked(client.rpc('moments_api', { operation: 'delete', payload: { id: post.id } }));
    await checked(client.storage.from('moments').remove(result.paths));
  }
  console.log('EVERYONE_LIVE_STORAGE_REMOVED');
} else throw Error('Use --prepare or --cleanup');
