import type { AuthError, Session } from '@supabase/supabase-js';

import { isNetworkFailure } from './network';
import {
  supabase,
  supabasePublishableKey,
  supabaseUrl,
  waitForPersistedSession,
} from './supabase';

type PasswordResult = {
  data: { user: Session['user'] | null; session: Session | null };
  error: AuthError | Error | null;
};

type PasswordTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  error?: string;
  error_code?: string;
  error_description?: string;
  msg?: string;
};

const SDK_PASSWORD_TIMEOUT_MS = 8000;
const XHR_RETRY_DELAY_MS = 700;

function sessionResult(session: Session): PasswordResult {
  return { data: { user: session.user, session }, error: null };
}

function emptySessionResult(error: Error): PasswordResult {
  return { data: { user: null, session: null }, error };
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function exchangePasswordWithXhr(email: string, password: string) {
  return new Promise<PasswordTokenResponse>((resolve, reject) => {
    if (!supabaseUrl || !supabasePublishableKey) {
      reject(new Error('Authentication has not been connected yet.'));
      return;
    }

    const request = new XMLHttpRequest();
    request.open('POST', `${supabaseUrl}/auth/v1/token?grant_type=password`);
    request.timeout = 15000;
    request.setRequestHeader('apikey', supabasePublishableKey);
    request.setRequestHeader('Authorization', `Bearer ${supabasePublishableKey}`);
    request.setRequestHeader('Content-Type', 'application/json');
    request.setRequestHeader('X-Client-Info', 'drink2-react-native-xhr');
    request.onload = () => {
      let payload: PasswordTokenResponse = {};
      try {
        payload = JSON.parse(request.responseText || '{}') as PasswordTokenResponse;
      } catch {
        reject(new Error(`Account service returned an unreadable response (${request.status}).`));
        return;
      }

      if (request.status >= 200 && request.status < 300) {
        resolve(payload);
        return;
      }

      reject(new Error(
        payload.error_description
          ?? payload.msg
          ?? payload.error
          ?? `Account service rejected the request (${request.status}).`,
      ));
    };
    request.onerror = () => reject(new Error('Network request failed'));
    request.ontimeout = () => reject(new Error('Account request timed out'));
    request.send(JSON.stringify({ email, password }));
  });
}

async function exchangePasswordWithXhrRetry(email: string, password: string) {
  try {
    return await exchangePasswordWithXhr(email, password);
  } catch (error) {
    if (!isNetworkFailure(error)) throw error;
    await wait(XHR_RETRY_DELAY_MS);
    return exchangePasswordWithXhr(email, password);
  }
}

/**
 * Uses Supabase's supported client first. Some Android 11/OkHttp combinations can deliver the
 * password grant to GoTrue but reject the fetch promise while reading the response. In that one
 * case, recover an already-persisted session or repeat the idempotent password grant through
 * React Native's independent XMLHttpRequest bridge, then persist it through Supabase normally.
 */
export async function signInWithPasswordResilient(email: string, password: string): Promise<PasswordResult> {
  if (!supabase) throw new Error('Authentication has not been connected yet.');

  try {
    const result = await withTimeout(
      supabase.auth.signInWithPassword({ email, password }),
      SDK_PASSWORD_TIMEOUT_MS,
      'Account request timed out',
    );
    if (!result.error || !isNetworkFailure(result.error)) return result;
  } catch (error) {
    if (!isNetworkFailure(error)) throw error;
  }

  const recoveredSession = await waitForPersistedSession(2500);
  if (recoveredSession && !recoveredSession.user.is_anonymous && (!recoveredSession.user.email || recoveredSession.user.email.toLowerCase() === email.toLowerCase())) return sessionResult(recoveredSession);

  try {
    const tokens = await exchangePasswordWithXhrRetry(email, password);
    if (!tokens.access_token || !tokens.refresh_token) {
      throw new Error(tokens.error_description ?? tokens.msg ?? tokens.error ?? 'Account service returned no session.');
    }

    const { data, error } = await supabase.auth.setSession({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    });
    if (data.session) return sessionResult(data.session);
    if (error) throw error;
    throw new Error('Account service returned no session.');
  } catch (error) {
    const finalSession = await waitForPersistedSession(4000);
    if (finalSession && !finalSession.user.is_anonymous && (!finalSession.user.email || finalSession.user.email.toLowerCase() === email.toLowerCase())) return sessionResult(finalSession);
    const normalizedError = error instanceof Error ? error : new Error(String(error));
    if (!isNetworkFailure(normalizedError)) return emptySessionResult(normalizedError);
    throw normalizedError;
  }
}
