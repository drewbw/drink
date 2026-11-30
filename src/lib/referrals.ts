import AsyncStorage from '@react-native-async-storage/async-storage';
import { Clipboard, Platform, Share } from 'react-native';
import { withTimeout } from './network';
import { refreshPlatinum } from './platinum';
import { supabase } from './supabase';

/**
 * Referral program: every 5 friends who join drink2 with your code earns you 7 days of Platinum.
 *
 * Attribution, in order of reliability:
 *  1. The share link is the Google Play listing with `referrer=ref=CODE`. Play hands that to the app
 *     after install (Install Referrer API, read through expo-application), so it survives the install.
 *  2. Links that open the app directly (https://drink2.co/?ref=CODE, drink2://ref/CODE).
 * Whatever is found is kept until a real (non-guest) account is signed in, then redeemed once.
 */

export const REFERRAL_GOAL = 5;
export const REFERRAL_REWARD_DAYS = 7;
const ANDROID_PACKAGE = 'com.drink2.mobile';
const PENDING_KEY = 'drink2:pending-referral';
const INSTALL_READ_KEY = 'drink2:install-referrer-read';
const CODE = /^[A-HJ-NP-Z2-9]{6}$/;

export type ReferralSummary = {
  code: string;
  count: number;
  goal: number;
  /** Friends towards the next reward (0-4). */
  progress: number;
  daysEarned: number;
  platinumUntil: string | null;
  /** New accounts that have not used a friend's code yet can still enter one. */
  canRedeem: boolean;
};

type Row = { code: string; count: number; goal: number; progress: number; days_earned: number; platinum_until: string | null; can_redeem: boolean };

export function normalizeReferralCode(value: string) {
  const clean = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return CODE.test(clean) ? clean : null;
}

export async function getMyReferrals(): Promise<ReferralSummary> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await withTimeout(supabase.rpc('get_my_referrals'));
  if (error) throw new Error((error as { hint?: string }).hint === 'account_required' ? 'Create an account to invite friends.' : 'Could not load your invites.');
  const row = data as Row;
  return {
    code: row.code, count: row.count, goal: row.goal || REFERRAL_GOAL, progress: row.progress,
    daysEarned: row.days_earned, platinumUntil: row.platinum_until, canRedeem: row.can_redeem,
  };
}

/** Refusals the server will give again however often it's asked: the remembered code is dropped. */
const FINAL_HINTS = new Set(['invalid_code', 'own_code', 'already_referred', 'too_late', 'circular']);

/** A refusal or failure from redeeming, with the server's stable reason when there is one. */
export class ReferralError extends Error {
  constructor(message: string, readonly hint: string | null) { super(message); }
  /** True when retrying can never work, so the code should be forgotten. */
  get final() { return this.hint !== null && FINAL_HINTS.has(this.hint); }
}

/** Redeems a friend's code for the signed-in account. Throws a ReferralError with a sentence fit to show. */
export async function redeemReferral(code: string): Promise<{ referrer: string; already: boolean }> {
  if (!supabase) throw new ReferralError('Supabase is not configured.', null);
  const clean = normalizeReferralCode(code);
  if (!clean) throw new ReferralError('Codes are 6 letters and numbers.', 'invalid_code');
  let result;
  try { result = await withTimeout(supabase.rpc('redeem_referral', { referral_code: clean })); }
  catch (error) { throw new ReferralError(error instanceof Error ? error.message : 'Could not use that code. Try again.', null); }
  const { data, error } = result;
  if (error) throw new ReferralError(error.message || 'Could not use that code. Try again.', (error as { hint?: string | null }).hint || null);
  const row = data as { referrer?: string; already?: boolean } | null;
  return { referrer: row?.referrer ?? 'your friend', already: row?.already === true };
}

export function referralLink(code: string) {
  return `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}&referrer=${encodeURIComponent(`ref=${code}`)}`;
}

/** Invites are link-only: installing from the link is what credits the friend to you. */
export async function shareReferral(code: string) {
  const url = referralLink(code);
  const message = `Join me on drink2, the app for the whole night. Download it here: ${url}`;
  await Share.share(Platform.OS === 'ios' ? { message, url } : { message, title: 'Join me on drink2' });
}

export function copyReferralLink(code: string) { Clipboard.setString(referralLink(code)); }

/** Pulls a referral code out of an incoming link, if it has one. */
export function parseReferralLink(url: string) {
  try {
    const custom = /^drink2:\/\/ref\/([A-Za-z0-9]{6})\b/i.exec(url);
    if (custom) return normalizeReferralCode(custom[1]);
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' && parsed.hostname === 'drink2.co') return normalizeReferralCode(parsed.searchParams.get('ref') ?? '');
  } catch { /* not a URL we know */ }
  return null;
}

type Pending = { code: string; savedAt: number; tries: number };
/** Past the server's 14-day window for new accounts, a remembered code can never be used. */
const PENDING_MAX_AGE = 15 * 24 * 60 * 60_000;
const MAX_TRIES = 40;
/** In-session retries after a temporary failure (offline, slow network, a busy code); later launches try again too. */
const RETRY_DELAYS = [15_000, 60_000, 5 * 60_000];

async function readPending(): Promise<Pending | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    // Older builds stored the bare code.
    if (!raw.startsWith('{')) { const code = normalizeReferralCode(raw); return code ? { code, savedAt: Date.now(), tries: 0 } : null; }
    const parsed = JSON.parse(raw) as Partial<Pending>;
    const code = normalizeReferralCode(String(parsed.code ?? ''));
    return code ? { code, savedAt: Number(parsed.savedAt) || Date.now(), tries: Number(parsed.tries) || 0 } : null;
  } catch { return null; }
}
const writePending = (pending: Pending) => AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending)).catch(() => undefined);
const clearPending = () => AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);

/** Keeps a code until an account can redeem it. The first code found wins (the install link is the most reliable). */
let remembering: Promise<void> = Promise.resolve();
export function rememberPendingReferral(code: string): Promise<void> {
  const clean = normalizeReferralCode(code);
  if (!clean) return Promise.resolve();
  // One at a time, so an install-link code and an opened link arriving together can't both pass the check.
  remembering = remembering.then(async () => {
    if (await readPending()) return;
    await writePending({ code: clean, savedAt: Date.now(), tries: 0 });
  }).catch(() => undefined);
  // Already signed in (a link opened on a fresh account): no need to wait for the next launch.
  return remembering.then(() => { void redeemPendingReferral(true); });
}

const redeemedListeners = new Set<(referrer: string) => void>();
/** Called once when a remembered code is redeemed for the first time. */
export function onReferralRedeemed(listener: (referrer: string) => void) {
  redeemedListeners.add(listener);
  return () => { redeemedListeners.delete(listener); };
}

/** Android only: the code Google Play passed through from the shared install link (read once). */
async function readInstallReferrer() {
  if (Platform.OS !== 'android') return null;
  try {
    if (await AsyncStorage.getItem(INSTALL_READ_KEY)) return null;
    const Application = await import('expo-application');
    const raw = await Application.getInstallReferrerAsync();
    // Marked read only once Play has answered: a failed read (Play services busy) is tried again next launch.
    await AsyncStorage.setItem(INSTALL_READ_KEY, '1');
    const match = /(?:^|[&?])ref(?:=|%3D)([A-Za-z0-9]{6})/i.exec(decodeURIComponent(raw ?? ''));
    return match ? normalizeReferralCode(match[1]) : null;
  } catch { return null; }
}

/** Call on launch: keeps any install-link code until there is an account to redeem it for. */
export async function captureInstallReferral() {
  const code = await readInstallReferrer();
  if (code) await rememberPendingReferral(code);
}

let inFlight: Promise<string | null> | null = null;
let rerun = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryStep = 0;

async function signedInAccount() {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    return user && !user.is_anonymous ? user.id : null;
  } catch { return null; }
}

async function attemptPending(): Promise<string | null> {
  const pending = await readPending();
  if (!pending) return null;
  if (Date.now() - pending.savedAt > PENDING_MAX_AGE || pending.tries >= MAX_TRIES) { await clearPending(); return null; }
  // Guests keep the code until they create an account.
  if (!await signedInAccount()) return null;
  try {
    const { referrer, already } = await redeemReferral(pending.code);
    await clearPending();
    retryStep = 0;
    void refreshPlatinum();
    if (!already) redeemedListeners.forEach((listener) => listener(referrer));
    return referrer;
  } catch (error) {
    if (error instanceof ReferralError && error.final) { await clearPending(); return null; }
    // Temporary (offline, timeout, a busy code, the server hiccuping): keep it and try again shortly.
    await writePending({ ...pending, tries: pending.tries + 1 });
    if (retryStep < RETRY_DELAYS.length) {
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => { void redeemPendingReferral(); }, RETRY_DELAYS[retryStep++]);
    }
    return null;
  }
}

/**
 * Once a real account is signed in, redeems a remembered code. Safe to call any time and from anywhere: calls are
 * collapsed into one in flight, guests are skipped, temporary failures retry, and only refusals that can never
 * succeed (own code, old account, already used) drop the code. Returns the friend's first name when it worked.
 */
export function redeemPendingReferral(fresh = false): Promise<string | null> {
  if (inFlight) {
    // A code was just saved while an attempt that may have read "nothing pending" is running: go again after it.
    if (fresh) rerun = true;
    return inFlight;
  }
  inFlight = attemptPending().catch(() => null).finally(() => {
    inFlight = null;
    if (rerun) { rerun = false; void redeemPendingReferral(); }
  });
  return inFlight;
}
