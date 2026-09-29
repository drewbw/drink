import { randomBytes } from 'node:crypto';

import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const iterations = Number(process.env.PROFILE_SMOKE_ITERATIONS ?? 20);

if (!url || !key) throw new Error('Supabase URL and publishable key are required.');

const stamp = Date.now().toString(36);
const email = `drink2-profile-smoke-${stamp}@example.com`;
const password = `D2!${randomBytes(18).toString('base64url')}`;
const handle = `profile_${stamp.slice(-10)}`;
const client = createClient(url, key, {
  auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
});

const signup = await within(client.auth.signUp({
  email,
  password,
  options: { data: { display_name: 'Profile smoke test', handle } },
}), 10_000, 'Signup');
if (signup.error || !signup.data.session?.user) throw signup.error ?? new Error('Signup returned no session.');

const userId = signup.data.session.user.id;

for (let index = 0; index < iterations; index += 1) {
  const session = await within(client.auth.getSession(), 2_000, 'Local session read');
  if (session.error || session.data.session?.user.id !== userId) throw session.error ?? new Error('Wrong persisted session.');

  const profile = await within(client.from('profiles').select('*').eq('id', userId).maybeSingle(), 8_000, 'Profile query');
  if (profile.error || profile.data?.handle !== handle) throw profile.error ?? new Error('Profile did not load.');

  const [allEvents, completedEvents, friends, division] = await within(Promise.all([
    client.from('events').select('id', { count: 'exact', head: true }).eq('owner_id', userId),
    client.from('events').select('id', { count: 'exact', head: true }).eq('owner_id', userId).eq('status', 'completed'),
    client.from('friendships').select('id', { count: 'exact', head: true }).or(`user_one.eq.${userId},user_two.eq.${userId}`),
    client.rpc('get_profile_division', { target_profile_id: userId }),
  ]), 8_000, 'Profile decoration query');

  for (const result of [allEvents, completedEvents, friends, division]) {
    if (result.error) throw result.error;
  }
}

await client.auth.signOut({ scope: 'local' });

console.log(`PROFILE_SMOKE_OK iterations=${iterations}`);
console.log(`PROFILE_SMOKE_USER_ID=${userId}`);

function within(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} exceeded ${timeoutMs}ms`)), timeoutMs);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}
