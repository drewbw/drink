import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import type { Session } from '@supabase/supabase-js';

import { isNetworkFailure } from './network';
import { supabase, waitForPersistedSession } from './supabase';

WebBrowser.maybeCompleteAuthSession();

export const authRedirectUrl = makeRedirectUri({
  scheme: 'drink2',
  path: 'auth/callback',
});

export type GoogleAuthResult =
  | { status: 'success'; session: Session }
  | { status: 'cancelled' };

let activeCallbackUrl: string | null = null;
let activeCallback: Promise<Session | null> | null = null;
let lastCompletedCallbackUrl: string | null = null;
let lastCompletedSession: Session | null = null;

async function processAuthCallback(url: string) {
  if (!supabase) {
    throw new Error('Authentication has not been connected yet.');
  }

  const [beforeFragment, fragment = ''] = url.split('#', 2);
  const query = beforeFragment.includes('?') ? beforeFragment.split('?', 2)[1] : '';
  const params = new URLSearchParams([query, fragment].filter(Boolean).join('&'));
  const authError = params.get('error_description') ?? params.get('error');
  if (authError) {
    throw new Error(decodeURIComponent(authError.replace(/\+/g, ' ')));
  }

  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token');
  if (!accessToken || !refreshToken) return null;

  const { data, error } = await supabase.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  if (error) {
    const persistedSession = await waitForPersistedSession();
    if (persistedSession) return persistedSession;
    throw error;
  }
  return data.session;
}

export function completeAuthFromUrl(url: string) {
  if (url === lastCompletedCallbackUrl) return Promise.resolve(lastCompletedSession);
  if (url === activeCallbackUrl && activeCallback) return activeCallback;

  activeCallbackUrl = url;
  activeCallback = processAuthCallback(url).then((session) => {
    lastCompletedCallbackUrl = url;
    lastCompletedSession = session;
    return session;
  }).finally(() => {
    activeCallbackUrl = null;
    activeCallback = null;
  });
  return activeCallback;
}

export async function signInWithGoogle(): Promise<GoogleAuthResult> {
  if (!supabase) throw new Error('Authentication has not been connected yet.');

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: authRedirectUrl,
      skipBrowserRedirect: true,
      queryParams: { prompt: 'select_account' },
    },
  });
  if (error) throw error;
  if (!data.url) throw new Error('Google sign-in could not be started.');

  let result: Awaited<ReturnType<typeof WebBrowser.openAuthSessionAsync>>;
  try {
    result = await WebBrowser.openAuthSessionAsync(data.url, authRedirectUrl);
  } catch (error) {
    const persistedSession = await waitForPersistedSession();
    if (persistedSession && !persistedSession.user.is_anonymous) return { status: 'success', session: persistedSession };
    if (isNetworkFailure(error)) {
      throw new Error('Google sign-in did not finish. Please try again.');
    }
    throw error;
  }

  if (result.type !== 'success') {
    // Android Custom Tabs can dismiss a fraction before Linking delivers the callback.
    // Give the app-level callback enough time to persist that already-completed session.
    const persistedSession = await waitForPersistedSession(6000);
    return persistedSession && !persistedSession.user.is_anonymous
      ? { status: 'success', session: persistedSession }
      : { status: 'cancelled' };
  }

  let session: Session | null;
  try {
    session = await completeAuthFromUrl(result.url);
  } catch (error) {
    session = await waitForPersistedSession();
    if (!session || session.user.is_anonymous) throw error;
  }
  if (!session || session.user.is_anonymous) throw new Error('Google did not return a valid sign-in session.');
  return { status: 'success', session };
}
