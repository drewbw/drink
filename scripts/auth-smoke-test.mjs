import { randomBytes } from 'node:crypto';

import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error('EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY are required.');
}

const stamp = Date.now().toString(36);
const email = process.env.AUTH_SMOKE_EMAIL ?? `drink2-auth-smoke-${stamp}@example.com`;
const password = process.env.AUTH_SMOKE_PASSWORD ?? `D2!${randomBytes(18).toString('base64url')}`;
const handle = `auth_${stamp.slice(-10)}`;
const persisted = new Map();
const storage = {
  getItem: async (name) => persisted.get(name) ?? null,
  setItem: async (name, value) => { persisted.set(name, value); },
  removeItem: async (name) => { persisted.delete(name); },
};
const clientOptions = {
  auth: {
    autoRefreshToken: false,
    detectSessionInUrl: false,
    persistSession: true,
    storage,
  },
};
const supabase = createClient(url, key, clientOptions);

const signup = await supabase.auth.signUp({
  email,
  password,
  options: {
    data: {
      display_name: 'Auth smoke test',
      handle,
    },
    emailRedirectTo: 'drink2://auth/callback',
  },
});

if (signup.error) throw signup.error;
if (!signup.data.user || !signup.data.session) {
  throw new Error('Signup did not return a confirmed user session.');
}

const userId = signup.data.user.id;
await supabase.auth.signOut({ scope: 'local' });

const login = await supabase.auth.signInWithPassword({ email, password });
if (login.error) throw login.error;
if (login.data.user?.id !== userId || !login.data.session) {
  throw new Error('Password login returned the wrong user or no session.');
}

const refreshed = await supabase.auth.refreshSession();
if (refreshed.error) throw refreshed.error;
if (refreshed.data.user?.id !== userId || !refreshed.data.session) {
  throw new Error('Session refresh returned the wrong user or no session.');
}

const coldClient = createClient(url, key, clientOptions);
const coldStart = await coldClient.auth.getSession();
if (coldStart.error) throw coldStart.error;
if (coldStart.data.session?.user.id !== userId) {
  throw new Error('A fresh client could not restore the persisted session.');
}

const profile = await supabase
  .from('profiles')
  .select('id, handle, display_name')
  .eq('id', userId)
  .single();

if (profile.error) throw profile.error;
if (profile.data.id !== userId || profile.data.handle !== handle) {
  throw new Error('The authenticated profile was not created correctly.');
}

await supabase.auth.signOut({ scope: 'local' });

console.log(`AUTH_SMOKE_OK email=${email}`);
console.log('SIGNUP_SESSION_OK=true');
console.log('PASSWORD_LOGIN_OK=true');
console.log('SESSION_REFRESH_OK=true');
console.log('COLD_START_SESSION_OK=true');
console.log('PROFILE_RLS_OK=true');
