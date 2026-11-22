import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import { getSessionUser, supabase, supabaseUrl } from './supabase';
import { momentAction, momentLocalKey } from './moments';
import { randomUUID } from 'expo-crypto';

// The widget itself is native (plugins/moments/Drink2MomentsPackage.kt). JS only
// hands it a scoped widget token bound to the current auth session; the widget
// then refreshes on its own with WorkManager. `status` exists only in builds
// with the snapshot widget, so it is optional here.
type Bridge = {
  configure(endpoint: string, token: string, owner: string): Promise<boolean>;
  clear(): Promise<boolean>;
  refresh(): Promise<boolean>;
  requestPin(): Promise<boolean>;
  status?: (owner: string) => Promise<{ configured: boolean; widgets: number }>;
};
// NativeModules lookup keeps Expo Go and iOS working: there the module is absent.
const bridge = (): Bridge | undefined => Platform.OS === 'android' ? (NativeModules.Drink2Moments as Bridge | undefined) : undefined;
let epoch = 0;
let configuring: Promise<void> | null = null;
let rerun = false;
let forceNext = false;
// Builds without `status` cannot report a lost token, so reconnect once per launch.
let legacyFirstSync = true;
export const momentWidgetAvailable = () => Boolean(bridge());

/** Signs the widget out (it then shows its signed-out state). Only call on a real sign-out. */
export async function clearMomentWidget() { epoch++; configuring = null; rerun = false; forceNext = false; await bridge()?.clear(); }

/** The auth session id inside the access token; the widget token is bound to it server-side. */
async function currentSessionId(): Promise<string> {
  try {
    const token = (await supabase?.auth.getSession())?.data.session?.access_token;
    const part = token?.split('.')[1];
    if (!part || typeof atob !== 'function') return '';
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')));
    return typeof json.session_id === 'string' ? json.session_id : '';
  } catch { return ''; }
}

/**
 * Keeps the native widget connected and fresh. Reissues the widget token when the
 * native side lost it (401 after a session change, restored backup, first run),
 * when the auth session changed, or once a day; otherwise just asks the widget
 * to refresh. Concurrent calls coalesce, and a call made while one is running
 * triggers one more pass afterwards so a just-posted moment is never missed.
 */
export function syncMomentWidget(force = false): Promise<void> {
  const native = bridge();
  if (!native) return Promise.resolve();
  if (configuring) { rerun = true; forceNext = forceNext || force; return configuring; }
  const version = epoch;
  const work = async (forced: boolean) => {
    const user = (await getSessionUser()).data.user;
    if (!user || !supabaseUrl || version !== epoch) return;
    const key = await momentLocalKey('widget-device');
    let deviceId = await AsyncStorage.getItem(key);
    if (!deviceId) { deviceId = randomUUID(); await AsyncStorage.setItem(key, deviceId); }
    const stampKey = await momentLocalKey('widget-configured');
    const [stamp = '0', stampSession = ''] = (await AsyncStorage.getItem(stampKey) ?? '0').split('|');
    const sessionId = await currentSessionId();
    const status = native.status ? await native.status(user.id).catch(() => null) : null;
    const legacyFirst = !native.status && legacyFirstSync;
    const stale = forced || legacyFirst || (status ? !status.configured : false)
      || (sessionId !== '' && sessionId !== stampSession)
      || Date.now() - Number(stamp) > 24 * 3600_000;
    if (stale) {
      const { token } = await momentAction<{ token: string }>('widget-token', { device_id: deviceId });
      if (version !== epoch || (await getSessionUser()).data.user?.id !== user.id) return;
      await native.configure(`${supabaseUrl}/functions/v1/moments-widget`, token, user.id);
      if (version !== epoch) return;
      await AsyncStorage.setItem(stampKey, `${Date.now()}|${sessionId}`);
      legacyFirstSync = false;
    } else await native.refresh();
  };
  const run = async () => {
    let forced = force;
    do {
      rerun = false; forceNext = false;
      try { await work(forced); } catch (error) { if (!rerun) throw error; }
      forced = forceNext;
    } while (rerun && version === epoch);
  };
  configuring = run().finally(() => { if (version === epoch) configuring = null; });
  return configuring;
}

export async function addMomentWidget() {
  if (!bridge()) throw new Error('The Moments widget needs a new Android development build. Your current install does not contain it yet.');
  await syncMomentWidget(true);
  const accepted = await bridge()!.requestPin();
  if (!accepted) throw new Error('Long-press an empty area of your home screen, choose Widgets, then drink2 → Moments.');
}
