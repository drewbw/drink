import { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Platform } from 'react-native';
import Constants from 'expo-constants';
import type PurchasesType from 'react-native-purchases';
import { rememberMyPlatinumBadge } from './flags';
import { withTimeout } from './network';
import { getSessionUser, supabase } from './supabase';

/** RevenueCat entitlement and Play Console product that make up drink2 Platinum. */
export const PLATINUM_ENTITLEMENT = 'platinum';
export const PLATINUM_PRODUCT_ID = 'platinum_monthly';
/** Shown until the store's localised price arrives (or where the store is unavailable, e.g. Expo Go). */
export const PLATINUM_FALLBACK_PRICE = 'NZ$2.99';
const ANDROID_PACKAGE = 'com.drink2.mobile';
const REVENUECAT_ANDROID_KEY = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY;

export type PlatinumStatus = {
  active: boolean;
  /** The member's choice to show the badge beside their name. */
  showBadge: boolean;
  status: string | null;
  store: string | null;
  expiresAt: string | null;
};

const INACTIVE: PlatinumStatus = { active: false, showBadge: true, status: null, store: null, expiresAt: null };

// ---------------------------------------------------------------------------------------------
// Membership (source of truth: the server, written only by the RevenueCat webhook or an admin)
// ---------------------------------------------------------------------------------------------

let current: PlatinumStatus | null = null;
let inflight: Promise<PlatinumStatus> | null = null;
// When the status was last read. Thirteen screens use usePlatinum; each one used to re-read it on every mount.
let fetchedAt = 0;
const FRESH_MS = 60_000;
const listeners = new Set<(status: PlatinumStatus) => void>();
const publish = (next: PlatinumStatus) => { current = next; listeners.forEach((listener) => listener(next)); };

type MyPlatinumRow = { active: boolean | null; status: string | null; store: string | null; expires_at: string | null; show_badge: boolean | null };

/** Re-reads the signed-in member's Platinum status. Never throws: a failed read keeps what we knew. */
export function refreshPlatinum(): Promise<PlatinumStatus> {
  if (inflight) return inflight;
  inflight = (async () => {
    if (!supabase) return current ?? INACTIVE;
    try {
      const { data, error } = await withTimeout(supabase.rpc('get_my_platinum'));
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as MyPlatinumRow | null | undefined;
      const next: PlatinumStatus = row
        ? { active: row.active === true, showBadge: row.show_badge !== false, status: row.status, store: row.store, expiresAt: row.expires_at }
        : INACTIVE;
      fetchedAt = Date.now();
      publish(next);
      return next;
    } catch {
      return current ?? INACTIVE;
    }
  })().finally(() => { inflight = null; });
  return inflight;
}

/** Forget the cached status (sign-out / account switch). */
export function resetPlatinum() { current = null; fetchedAt = 0; listeners.forEach((listener) => listener(INACTIVE)); }

/** After saving the profile, every screen reflects the badge choice straight away. */
export function rememberPlatinumBadge(show: boolean) { if (current) publish({ ...current, showBadge: show }); }

/** Saves whether the blue diamond shows beside your name, and updates every screen straight away. */
export async function setPlatinumBadge(show: boolean) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const id = (await getSessionUser()).data.user?.id;
  if (!id) throw new Error('Sign in again to change this.');
  const { error } = await withTimeout(supabase.from('profiles').update({ show_platinum_badge: show }).eq('id', id));
  if (error) throw error;
  rememberPlatinumBadge(show);
  rememberMyPlatinumBadge(id, show);
}

/** The signed-in member's Platinum status; null until first known. */
export function usePlatinum() {
  const [status, setStatus] = useState<PlatinumStatus | null>(current);
  useEffect(() => {
    listeners.add(setStatus);
    // Known and recent: use it. Anything that changes membership (a purchase, a restore) calls refresh itself.
    if (current && Date.now() - fetchedAt < FRESH_MS) setStatus(current);
    else void refreshPlatinum().then(setStatus);
    return () => { listeners.delete(setStatus); };
  }, []);
  const refresh = useCallback(() => refreshPlatinum(), []);
  return useMemo(() => ({ platinum: status, refresh }), [status, refresh]);
}

/**
 * Asks the server to re-read this member's subscription from RevenueCat and record it now, instead of waiting for
 * the store's webhook. Never throws; the webhook still lands on its own if this can't run.
 */
export async function syncPlatinum(): Promise<void> {
  if (!supabase) return;
  try { await withTimeout(supabase.functions.invoke('revenuecat-webhook', { body: { sync: true } }), 15000); } catch { /* the webhook covers it */ }
}

/** Confirms a new purchase with the server, then polls until it shows (usually instant, at most a few seconds). */
export async function waitForPlatinum(timeoutMs = 20000): Promise<boolean> {
  await syncPlatinum();
  // The window starts once the sync is done (it can take a while on a cold server), and always checks once.
  if ((await refreshPlatinum()).active) return true;
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if ((await refreshPlatinum()).active) return true;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Google Play purchases (RevenueCat). Unavailable in Expo Go, on iOS for now, or without a key.
// ---------------------------------------------------------------------------------------------

let purchasesModule: typeof PurchasesType | null | undefined;
function loadPurchases(): typeof PurchasesType | null {
  if (purchasesModule !== undefined) return purchasesModule;
  // Expo Go can't take a Play payment. Detected the same ways the RevenueCat SDK does (its own check is the ExpoGo
  // module), so it's never configured there: no "Error configuring Purchases" in development.
  const expoGo = Constants.executionEnvironment === 'storeClient' || Constants.appOwnership === 'expo'
    || Boolean((globalThis as { expo?: { modules?: { ExpoGo?: unknown } } }).expo?.modules?.ExpoGo);
  if (expoGo || Platform.OS !== 'android' || !REVENUECAT_ANDROID_KEY) return (purchasesModule = null);
  try {
    // Required lazily so Expo Go and builds without the native module never load it.
    purchasesModule = (require('react-native-purchases') as { default: typeof PurchasesType }).default;
  } catch {
    purchasesModule = null;
  }
  return purchasesModule;
}

/** Whether this build can take a Google Play payment. */
export function purchasesAvailable() { return loadPurchases() !== null; }

let configured = false;
let purchaser: string | null = null;

/** Ties RevenueCat to the signed-in account, so the webhook knows whose membership a purchase is. */
export async function configurePurchases(userId: string | null) {
  if (purchaser !== userId) resetPlatinum();
  const Purchases = loadPurchases();
  if (!Purchases) { purchaser = userId; return; }
  try {
    if (!userId) {
      if (configured && purchaser) await Purchases.logOut().catch(() => undefined);
      purchaser = null;
      return;
    }
    if (!configured) {
      Purchases.configure({ apiKey: REVENUECAT_ANDROID_KEY!, appUserID: userId });
      configured = true;
    } else if (purchaser !== userId) {
      await Purchases.logIn(userId);
    }
    purchaser = userId;
  } catch {
    // Purchases stay unavailable this session; the rest of the app is unaffected.
  }
}

async function platinumPackage() {
  const Purchases = loadPurchases();
  if (!Purchases || !configured) return null;
  const offerings = await withTimeout(Purchases.getOfferings());
  const offering = offerings.current;
  return offering?.monthly ?? offering?.availablePackages.find((item) => item.product.identifier.startsWith(PLATINUM_PRODUCT_ID)) ?? null;
}

/** The store's localised monthly price, e.g. "NZ$2.99". */
export async function getPlatinumPrice(): Promise<string> {
  try { return (await platinumPackage())?.product.priceString ?? PLATINUM_FALLBACK_PRICE; } catch { return PLATINUM_FALLBACK_PRICE; }
}

export type PurchaseOutcome = 'subscribed' | 'pending' | 'cancelled';

/**
 * Opens Google Play's checkout. 'subscribed' once the server has recorded it; 'pending' when Play
 * confirmed but the webhook has not landed yet (it will shortly).
 */
export async function purchasePlatinum(): Promise<PurchaseOutcome> {
  const Purchases = loadPurchases();
  if (!Purchases) throw new Error('Subscriptions are available in the Google Play version of drink2.');
  const item = await platinumPackage();
  if (!item) throw new Error('drink2 Platinum is not available right now. Please try again soon.');
  try {
    const { customerInfo } = await Purchases.purchasePackage(item);
    if (!customerInfo.entitlements.active[PLATINUM_ENTITLEMENT]) return 'cancelled';
  } catch (error) {
    if ((error as { userCancelled?: boolean } | null)?.userCancelled) return 'cancelled';
    throw error;
  }
  return (await waitForPlatinum()) ? 'subscribed' : 'pending';
}

/**
 * Restores a Play subscription bought on another device or before reinstalling. 'pending' means
 * Google confirmed it but our server has not caught up yet (it will within a minute).
 */
export async function restorePlatinum(): Promise<'restored' | 'pending' | 'none'> {
  const Purchases = loadPurchases();
  if (!Purchases) throw new Error('Restoring is available in the Google Play version of drink2.');
  const info = await Purchases.restorePurchases();
  if (!info.entitlements.active[PLATINUM_ENTITLEMENT]) return (await refreshPlatinum()).active ? 'restored' : 'none';
  return (await waitForPlatinum(12000)) ? 'restored' : 'pending';
}

/** Google Play's own page to cancel or change the subscription. */
export function manageSubscription() {
  return Linking.openURL(`https://play.google.com/store/account/subscriptions?sku=${PLATINUM_PRODUCT_ID}&package=${ANDROID_PACKAGE}`);
}
