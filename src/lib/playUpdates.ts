import { Linking, NativeModules, Platform } from 'react-native';
import { withTimeout } from './network';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.drink2.mobile';
export async function checkPlayUpdate(): Promise<{ available: boolean; build: number } | null> {
  if (Platform.OS !== 'android' || !NativeModules.Drink2PlayUpdates?.check) return null;
  return withTimeout(NativeModules.Drink2PlayUpdates.check(), 8_000);
}
export async function openPlayStore(review = false) {
  try { await Linking.openURL(`market://details?id=com.drink2.mobile${review ? '&showAllReviews=true' : ''}`); }
  catch { await Linking.openURL(PLAY_STORE_URL + (review ? '&showAllReviews=true' : '')); }
}
