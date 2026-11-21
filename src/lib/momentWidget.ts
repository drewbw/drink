import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import { getSessionUser, supabaseUrl } from './supabase';
import { momentAction, momentLocalKey } from './moments';
import { randomUUID } from 'expo-crypto';

type Bridge = { configure(endpoint: string, token: string, owner: string): Promise<boolean>; clear(): Promise<boolean>; refresh(): Promise<boolean>; requestPin(): Promise<boolean> };
const bridge = (): Bridge | undefined => Platform.OS === 'android' ? NativeModules.Drink2Moments : undefined;
let epoch = 0;
let configuring: Promise<void> | null = null;
export const momentWidgetAvailable = () => Boolean(bridge());
export async function clearMomentWidget() { epoch++; configuring = null; await bridge()?.clear(); }
export function syncMomentWidget(force = false): Promise<void> {
  if (!bridge()) return Promise.resolve();
  if (configuring) return configuring;
  const version = epoch;
  const work = async () => {
    const user = (await getSessionUser()).data.user;
    if (!user || !supabaseUrl || version !== epoch) return;
    const key = await momentLocalKey('widget-device');
    let deviceId = await AsyncStorage.getItem(key);
    if (!deviceId) { deviceId = randomUUID(); await AsyncStorage.setItem(key, deviceId); }
    const stampKey = await momentLocalKey('widget-configured');
    const last = Number(await AsyncStorage.getItem(stampKey) ?? 0);
    if (force || Date.now() - last > 24 * 3600_000) {
      const { token } = await momentAction<{ token: string }>('widget-token', { device_id: deviceId });
      if (version !== epoch || (await getSessionUser()).data.user?.id !== user.id) return;
      await bridge()!.configure(`${supabaseUrl}/functions/v1/moments-widget`, token, user.id);
      if (version !== epoch) return;
      await AsyncStorage.setItem(stampKey, String(Date.now()));
    } else await bridge()!.refresh();
  };
  configuring = work().finally(() => { if (version === epoch) configuring = null; });
  return configuring;
}
export async function addMomentWidget() {
  if (!bridge()) throw new Error('The Moments widget needs a new Android development build. Your current install does not contain it yet.');
  await syncMomentWidget(true);
  const accepted = await bridge()!.requestPin();
  if (!accepted) throw new Error('Long-press an empty area of your home screen, choose Widgets, then DRINK2 → Moments.');
}
