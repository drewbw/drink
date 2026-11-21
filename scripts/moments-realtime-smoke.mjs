import fs from 'node:fs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const env = fs.readFileSync('.env', 'utf8');
const read = (name) => env.match(new RegExp('^' + name + '=(.*)$', 'm'))?.[1].trim().replace(/^['"]|['"]$/g, '');
const fixturePath = '.codex-audit/moments-fixture.json';
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const clients = [];
const checked = async (promise) => { const { data, error } = await promise; if (error) throw Error(error.message); return data; };
for (const user of fixture.users.slice(0, 4)) {
  const client = createClient(read('EXPO_PUBLIC_SUPABASE_URL'), read('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'), { auth: { persistSession: false, autoRefreshToken: false } });
  await checked(client.auth.setSession(user.session)); clients.push(client);
}
const channels = [];
const events = [];
async function subscribe(client, person, expected) {
  const channel = client.channel(`moments:${person}`, { config: { private: true } }).on('broadcast', { event: 'change' }, ({ payload }) => events.push(payload)); channels.push(channel);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Realtime join deadline')), 15000);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') { clearTimeout(timer); if (expected) resolve(); else reject(Error('Outsider joined a private channel')); }
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') { clearTimeout(timer); if (!expected) resolve(); else reject(Error('Authorized channel could not subscribe')); }
    });
  });
}
try {
  await subscribe(clients[1], fixture.users[1].id, true);
  await subscribe(clients[3], fixture.users[1].id, false);
  console.log('PASS private broadcast channels admit only their owner');
  const id = randomUUID(); fixture.posts.push(id); fs.writeFileSync(fixturePath, JSON.stringify(fixture));
  const call = (i, operation, payload = {}) => checked(clients[i].rpc('moments_api', { operation, payload }));
  const post = await call(0, 'prepare', { id, kind: 'photo', mime: 'image/jpeg', bytes: 1, duration: 0 });
  for (const name of [post.media_path, post.thumbnail_path]) await checked(clients[0].storage.from('moments').upload(name, new Uint8Array([255]), { contentType: 'image/jpeg' }));
  await call(0, 'publish', { id, recipients: [fixture.users[1].id], caption: 'QA', preset: 'custom' });
  const waitFor = async (kind) => {
    const started = Date.now();
    while (!events.some((event) => event.kind === kind && event.postId === id)) {
      if (Date.now() - started > 10000) throw Error(`No ${kind} broadcast`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  await waitFor('new');
  await call(0, 'delete', { id }); await waitFor('deleted');
  await checked(clients[0].storage.from('moments').remove([post.media_path, post.thumbnail_path]));
  console.log('PASS new posts and deletion broadcast to the authorized recipient');
  console.log('MOMENTS_REALTIME_OK');
} finally { await Promise.all(clients.map((client) => client.removeAllChannels())); }
