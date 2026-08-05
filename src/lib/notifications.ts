import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';

import { supabase } from './supabase';

export function configureNotificationPresentation() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function registerPushNotifications() {
  if (!supabase || !Device.isDevice || !['ios', 'android'].includes(Platform.OS)) return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('drink-orders', {
      name: 'Drink orders',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
      vibrationPattern: [0, 180, 80, 220],
    });
  }
  const current = await Notifications.getPermissionsAsync();
  const permission = current.status === 'granted' ? current : await Notifications.requestPermissionsAsync();
  if (permission.status !== 'granted') return false;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return false;
  try {
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return false;
    const { error } = await supabase.from('device_push_tokens').upsert({
      user_id: userData.user.id,
      expo_push_token: token,
      platform: Platform.OS,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'expo_push_token' });
    return !error;
  } catch {
    return false;
  }
}

export async function showLocalDrinkNotification(title: string, body: string, eventId: string) {
  await Notifications.scheduleNotificationAsync({
    content: { title, body, sound: 'default', data: { eventId, screen: 'EventDetails' } },
    trigger: null,
  });
}

export { Notifications };
