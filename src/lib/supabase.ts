import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, processLock } from '@supabase/supabase-js';
import 'react-native-url-polyfill/auto';

import { reliableFetch, withTimeout } from './network';

export const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
export const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublishableKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabasePublishableKey!, {
      auth: {
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        flowType: 'implicit',
        lock: processLock,
      },
      global: { fetch: reliableFetch },
      db: { retry: false },
    })
  : null;

const wait = (milliseconds: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, milliseconds);
});

let observedSession: Awaited<ReturnType<NonNullable<typeof supabase>['auth']['getSession']>>['data']['session'] = null;

/** Restore the durable mobile session and refresh it before an expired access token reaches UI. */
export async function restorePersistedSession() {
  if (!supabase) return null;
  const { data, error } = await withTimeout(supabase.auth.getSession(), 8_000);
  if (error) throw error;
  let session = data.session;
  if (!session) return null;
  observedSession = session;
  const expiresSoon = typeof session.expires_at === 'number' && session.expires_at * 1000 <= Date.now() + 60_000;
  if (!expiresSoon) return session;
  try {
    const refreshed = await withTimeout(supabase.auth.refreshSession(session), 15_000);
    if (!refreshed.error && refreshed.data.session) {
      session = refreshed.data.session;
      observedSession = session;
    } else if (refreshed.error && !observedSession) {
      // The refresh token was rejected and Auth already signed out (SIGNED_OUT cleared observedSession):
      // handing back the dead session would put a signed-out person back on Home with failing requests.
      return null;
    }
  } catch {
    // Stay signed in while offline. Auto-refresh retries when the app returns to the foreground.
  }
  return session;
}

/** Identity is local UI state; every database operation still enforces JWT and row permissions. */
export async function getSessionUser() {
  if (observedSession) return { data: { user: observedSession.user }, error: null };
  if (!supabase) return { data: { user: null }, error: null };
  const { data, error } = await withTimeout(supabase.auth.getSession(), 8_000);
  return { data: { user: data.session?.user ?? null }, error };
}

export async function waitForPersistedSession(timeoutMs = 8000) {
  if (!supabase) return null;

  if (observedSession) return observedSession;

  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const { data } = await withTimeout(supabase.auth.getSession(), Math.max(1, timeoutMs - (Date.now() - startedAt)));
      if (data.session) {
        observedSession = data.session;
        return data.session;
      }
    } catch {
      // Session recovery is deliberately local. Keep waiting for the auth event/storage commit.
    }
    await wait(200);
  }
  return null;
}

if (supabase) {
  supabase.auth.onAuthStateChange((_event, session) => {
    observedSession = session;
  });

  if (AppState.currentState === 'active') supabase.auth.startAutoRefresh();
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
