import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';
import * as Device from 'expo-device';
import { getSessionUser, supabase } from './supabase';
import { getPreferences, notificationEnabled } from './preferences';
import { withTimeout } from './network';
import { playMessageSound, playSound } from './sounds';

// Importing the SDK itself starts native push-token auto-registration. Checking only our own
// listeners is too late in Expo Go, where that import raises the SDK-53 Android push error.
const Notifications: typeof import('expo-notifications') | null = isExpoGo() || Platform.OS === 'web'
  ? null : require('expo-notifications');

const BELL_CHANNEL = 'drink-bell-v1';
const SILENT_CHANNEL = 'drink-silent-v1';
const TOKEN_KEY = 'drink2-push-registration';
const recentNotifications = new Map<string, number>();
let registration: Promise<{ registered: boolean; reason?: string }> | null = null;

function isExpoGo() {
  // SDK 58 development builds can also report storeClient. The native Expo Go
  // marker distinguishes them even when ownership metadata is unavailable.
  return isRunningInExpoGo() || Constants.appOwnership === 'expo';
}

/** Expo Go cannot subscribe to Android's native remote push-token service. */
export function subscribePushTokenChanges(onChange: () => void) {
  if (!Notifications) return { remove() {} };
  return Notifications.addPushTokenListener(onChange);
}

function duplicateNotification(key: string) {
  const now = Date.now();
  for (const [id, at] of recentNotifications) if (now - at > 120_000) recentNotifications.delete(id);
  if (recentNotifications.has(key)) return true;
  recentNotifications.set(key, now);
  return false;
}

/** Direct-message pushes carry `notificationKind: 'direct-message'` and `screen: 'Chat'` (direct_messages insert trigger). */
const DIRECT_MESSAGE_KINDS = new Set(['direct-message']);
function isDirectMessagePush(kind: unknown, screen: unknown) {
  return (typeof kind === 'string' && DIRECT_MESSAGE_KINDS.has(kind)) || screen === 'Chat';
}

export function configureNotificationPresentation() {
  if (!Notifications) return;
  // Pushes name their Android channel. If it does not exist yet (fresh install, signed out,
  // registration not reached) Android falls back to a default-importance channel: no heads-up
  // banner and no custom sound. Create the channels at launch, independent of sign-in.
  void configureNotificationChannels().catch(() => undefined);
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data ?? {};
      const kind = data.notificationKind ?? 'new-order';
      const key = `${kind}:${(kind === 'new-order' || kind === 'drink-ready' ? data.requestId : data.notificationId) ?? notification.request.identifier}`;
      // While drink2 is open, chats never banner or chime: the inbox, unread badges and an open thread
      // already update live over realtime. Every other kind is unchanged.
      if (isDirectMessagePush(kind, data.screen) && AppState.currentState !== 'background') {
        return { shouldPlaySound: false, shouldSetBadge: false, shouldShowBanner: false, shouldShowList: false };
      }
      const show = notificationEnabled(kind) && !duplicateNotification(key);
      if (kind === 'direct-message' && show) playMessageSound(data.messageId);
      const audible = kind !== 'direct-message' && (kind !== 'price-drop' || data.alertMode === 'ringtone');
      return { shouldPlaySound: show && audible && getPreferences().notification_sound, shouldSetBadge: false, shouldShowBanner: show, shouldShowList: show };
    },
  });
}

export async function configureNotificationChannels() {
  if (Platform.OS !== 'android' || !Notifications) return;
  await Promise.all([
    Notifications.setNotificationCategoryAsync?.('bartender-round', [{ identifier: 'order-drink', buttonTitle: 'Order drink', options: { opensAppToForeground: true } }]),
    Notifications.setNotificationChannelAsync('drink-chat-bird-v1', { name: 'Chat messages', importance: Notifications.AndroidImportance.HIGH, sound: 'bird.wav' }),
    Notifications.setNotificationChannelAsync(BELL_CHANNEL, { name: 'drink2 bell', importance: Notifications.AndroidImportance.HIGH, sound: 'bell.wav', vibrationPattern: [0, 80, 60, 100] }),
    Notifications.setNotificationChannelAsync('moment-reaction-v1', { name: 'Moment reactions', importance: Notifications.AndroidImportance.HIGH, sound: 'clink.wav', vibrationPattern: [0, 40, 50, 40] }),
    Notifications.setNotificationChannelAsync(SILENT_CHANNEL, { name: 'drink2 silent alerts', importance: Notifications.AndroidImportance.HIGH, sound: null, enableVibrate: false }),
    Notifications.setNotificationChannelAsync('drink-price-ring-v1', { name: 'Price monitor ringtone', importance: Notifications.AndroidImportance.HIGH, sound: 'bell.wav', vibrationPattern: [0, 120, 80, 120] }),
    Notifications.setNotificationChannelAsync('drink-price-notification-v1', { name: 'Price monitor notifications', importance: Notifications.AndroidImportance.DEFAULT, sound: null, enableVibrate: false }),
  ]);
}

/**
 * Whether this phone lets drink2 show notifications. 'blocked' means the system won't ask again, so the
 * person has to turn it on in phone settings; 'off' means we can still ask; 'unsupported' covers Expo Go/web.
 */
export async function getNotificationAccess(): Promise<'on' | 'off' | 'blocked' | 'unsupported'> {
  if (!Notifications) return 'unsupported';
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return 'on';
    return current.canAskAgain === false ? 'blocked' : 'off';
  } catch { return 'unsupported'; }
}

export function registerPushNotifications(requestPermission = false) {
  if (registration) return registration;
  registration = register(requestPermission).finally(() => { registration = null; });
  return registration;
}

async function register(requestPermission: boolean): Promise<{ registered: boolean; reason?: string }> {
  if (isExpoGo()) return { registered: false, reason: 'Remote notifications require a development or release build. Expo Go supports in-app sounds only.' };
  if (!Notifications || !supabase || !Device.isDevice || !['ios', 'android'].includes(Platform.OS)) return { registered: false, reason: 'Notifications require a physical phone.' };
  // OTA config describes the update publisher, not the installed native Firebase setup.
  // Let the native SDK determine capability, and surface its registration error below.
  try {
    const { data } = await getSessionUser();
    const userId = data.user?.id;
    if (!userId) return { registered: false, reason: 'Please sign in again.' };
    await withTimeout(configureNotificationChannels(), 5_000);
    const current = await Notifications.getPermissionsAsync();
    const permission = current.granted || !requestPermission ? current : await Notifications.requestPermissionsAsync();
    if (!permission.granted) return { registered: false, reason: 'Allow notifications in your phone settings.' };
    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) return { registered: false, reason: 'Notification project is missing.' };
    const token = (await withTimeout(Notifications.getExpoPushTokenAsync({ projectId }), 12_000)).data;
    // A permission dialog/token fetch can outlive logout or an account switch.
    if ((await getSessionUser()).data.user?.id !== userId) return { registered: false };
    const { error } = await withTimeout(supabase.rpc('register_device_push_token', { token, device_platform: Platform.OS }));
    if (error) throw error;
    await AsyncStorage.setItem(TOKEN_KEY, JSON.stringify({ userId, token }));
    return { registered: true };
  } catch (error) {
    const detail = typeof error === 'object' && error && 'message' in error && typeof error.message === 'string'
      ? error.message.slice(0, 240) : typeof error === 'string' ? error.slice(0, 240) : 'Check your connection and try again.';
    return { registered: false, reason: `Could not register this phone. ${detail}` };
  }
}

export async function unregisterPushNotifications() {
  if (!supabase) return false;
  try {
    const cached = await AsyncStorage.getItem(TOKEN_KEY);
    if (!cached) return true;
    const { token } = JSON.parse(cached) as { token: string };
    const { error } = await withTimeout(supabase.from('device_push_tokens').delete().eq('expo_push_token', token), 6_000);
    if (error) return false;
    await AsyncStorage.removeItem(TOKEN_KEY);
    return true;
  } catch { return false; }
}

export async function showLocalDrinkNotification(title: string, body: string, eventId: string, requestId: string) {
  if (AppState.currentState !== 'active' || !notificationEnabled('new-order')) return;
  if (!Notifications) { if (getPreferences().notification_sound) playSound('bell'); return; }
  await configureNotificationChannels();
  const audible = getPreferences().notification_sound;
  await Notifications.scheduleNotificationAsync({
    content: { title, body, sound: audible ? 'bell.wav' : false, data: { eventId, requestId, screen: 'EventDetails', notificationKind: 'new-order' } },
    trigger: Platform.OS === 'android' ? { channelId: audible ? BELL_CHANNEL : SILENT_CHANNEL } : null,
  });
}

/** Bartender confirmation is an in-app effect; the guest receives a server-generated push. */
export async function showDeliveredDrinkNotification(_drinkName: string, _eventId: string) { playSound('success'); }

export async function previewNotificationBell() {
  if (!Notifications) { playSound('bell'); return; }
  await configureNotificationChannels();
  await Notifications.scheduleNotificationAsync({
    content: { title: 'drink2', body: 'Your drink was delivered.', sound: getPreferences().notification_sound ? 'bell.wav' : false, data: { notificationKind: 'drink-ready' } },
    trigger: Platform.OS === 'android' ? { channelId: getPreferences().notification_sound ? BELL_CHANNEL : SILENT_CHANNEL } : null,
  });
}
/** Rings the notification bell once for each new drink2 update this phone finds. */
export async function showUpdateNotification(key: string, message: string) {
  const storageKey = `drink2:update-alerted:${key}`;
  if (await AsyncStorage.getItem(storageKey).catch(() => null)) return;
  const audible = getPreferences().notification_sound;
  if (!Notifications) { if (audible) playSound('bell'); }
  else {
    await configureNotificationChannels();
    await Notifications.scheduleNotificationAsync({
      content: { title: 'drink2 update available', body: message, sound: audible ? 'bell.wav' : false, data: { notificationKind: 'app-update' } },
      trigger: Platform.OS === 'android' ? { channelId: audible ? BELL_CHANNEL : SILENT_CHANNEL } : null,
    });
  }
  // Only remembered once it has actually been shown, so a failure is retried next check.
  await AsyncStorage.setItem(storageKey, String(Date.now())).catch(() => undefined);
}
export { Notifications };
