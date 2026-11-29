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

/** Redeems a friend's code for the signed-in account. Throws a sentence fit to show. */
export async function redeemReferral(code: string): Promise<{ referrer: string }> {
  if (!supabase) throw new Error('Supabase is not configured.');
  const clean = normalizeReferralCode(code);
  if (!clean) throw new Error('Codes are 6 letters and numbers.');
  const { data, error } = await withTimeout(supabase.rpc('redeem_referral', { referral_code: clean }));
  if (error) throw new Error(error.message || 'Could not use that code. Try again.');
  return { referrer: (data as { referrer?: string } | null)?.referrer ?? 'your friend' };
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

export async function rememberPendingReferral(code: string) {
  try { await AsyncStorage.setItem(PENDING_KEY, code); } catch { /* best effort */ }
}

/** Android only: the code Google Play passed through from the shared install link (read once). */
async function readInstallReferrer() {
  if (Platform.OS !== 'android') return null;
  try {
    if (await AsyncStorage.getItem(INSTALL_READ_KEY)) return null;
    await AsyncStorage.setItem(INSTALL_READ_KEY, '1');
    const Application = await import('expo-application');
    const raw = await Application.getInstallReferrerAsync();
    const match = /(?:^|[&?])ref(?:=|%3D)([A-Za-z0-9]{6})/i.exec(decodeURIComponent(raw ?? ''));
    return match ? normalizeReferralCode(match[1]) : null;
  } catch { return null; }
}

/** Call on launch: keeps any install-link code until there is an account to redeem it for. */
export async function captureInstallReferral() {
  const code = await readInstallReferrer();
  if (code) await rememberPendingReferral(code);
}

/**
 * Once a real account is signed in, redeems a remembered code. Returns the friend's first name
 * when it worked; codes that can never work (own code, old account, already used) are dropped.
 */
export async function redeemPendingReferral(): Promise<string | null> {
  let code: string | null = null;
  try { code = await AsyncStorage.getItem(PENDING_KEY); } catch { return null; }
  if (!code) return null;
  try {
    const { referrer } = await redeemReferral(code);
    await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
    void refreshPlatinum();
    return referrer;
  } catch (error) {
    // Network trouble: keep it for next launch. Anything else is final.
    const message = error instanceof Error ? error.message : '';
    if (!/took too long|network|fetch/i.test(message)) await AsyncStorage.removeItem(PENDING_KEY).catch(() => undefined);
    return null;
  }
}
