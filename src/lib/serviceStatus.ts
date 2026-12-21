import { supabasePublishableKey, supabaseUrl } from './supabase';

/**
 * Is the backend there at all? drink2 can't do anything without Supabase, and the way it is most likely to go
 * away is billing: Supabase restricts a project over unpaid usage (402 "Service for this project is restricted"),
 * pauses it (540), or removes it (the host stops answering). Any of those shows the "temporarily unavailable" page
 * instead of a half-working app. Being offline is not an outage: that stays the ordinary "Couldn't connect" screen.
 */
export type ServiceStatus = 'available' | 'unavailable' | 'offline';

// Preview only: show the page without breaking anything. Flip PREVIEW_OUTAGE (or run npm run
// start:phone:unavailable). Guarded by __DEV__, so it can never show in a release build even if left on.
const PREVIEW_OUTAGE = false;
export const previewUnavailable = typeof __DEV__ !== 'undefined' && __DEV__ && (PREVIEW_OUTAGE || process.env.EXPO_PUBLIC_PREVIEW_UNAVAILABLE === '1');

const BLOCKED = /restricted|paused|suspended|billing|quota|payment required|exceed_/i;
// Small, always-up endpoints used only to tell "Supabase is gone" apart from "this phone is offline".
const CONNECTIVITY = ['https://clients3.google.com/generate_204', 'https://www.apple.com/library/test/success.html'];

async function timedFetch(url: string, init: RequestInit = {}, milliseconds = 6_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try { return await fetch(url, { ...init, signal: controller.signal }); }
  finally { clearTimeout(timer); }
}

async function internetWorks() {
  const results = await Promise.allSettled(CONNECTIVITY.map((url) => timedFetch(url, { method: 'HEAD' }, 5_000)));
  return results.some((result) => result.status === 'fulfilled');
}

export async function checkServiceStatus(): Promise<ServiceStatus> {
  if (previewUnavailable) return 'unavailable';
  if (!supabaseUrl || !supabasePublishableKey) return 'available';
  let response: Response;
  try {
    response = await timedFetch(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: supabasePublishableKey } });
  } catch {
    // Supabase didn't answer. If the rest of the internet does, it's Supabase that's gone, not the phone's signal.
    // One retry first, so a single dropped request never shows the outage page.
    try {
      response = await timedFetch(`${supabaseUrl}/auth/v1/health`, { headers: { apikey: supabasePublishableKey } });
    } catch {
      return (await internetWorks()) ? 'unavailable' : 'offline';
    }
  }
  if (response.status === 402 || response.status === 540) return 'unavailable';
  if (response.ok) return 'available';
  const body = await response.text().catch(() => '');
  return BLOCKED.test(body) ? 'unavailable' : 'available';
}
