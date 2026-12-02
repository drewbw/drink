import { Platform, Vibration } from 'react-native';
import { startRing, stopRing } from './sounds';

/** A ringtone price alert being shown in the app. */
export type PriceRing = { id: string; productId?: string; product: string; price?: string; retailer?: string };

let current: PriceRing | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
// Call-like buzz that matches the ringtone's ring-ring rhythm (Android repeats it until stopped).
const BUZZ = [0, 650, 260, 650, 1200];
let buzzTimer: ReturnType<typeof setTimeout> | null = null;

export const getPriceRing = () => current;
export function subscribePriceRing(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function isRingtonePriceAlert(data: Record<string, unknown> | undefined | null) {
  return data?.notificationKind === 'price-drop' && data?.alertMode === 'ringtone';
}

/** Splits "Gordon's Gin is now NZ$40.99 at Big Barrel." into its parts (falls back to the whole sentence). */
export function parsePriceAlert(body: string) {
  const match = /^(.+?) is now ((?:NZ|A|AU)?\$\s?[\d,]+(?:\.\d{2})?) at (.+?)\.?$/.exec(body.trim());
  return match ? { product: match[1], price: match[2], retailer: match[3] } : { product: body.trim() || 'A bottle you watch dropped in price' };
}

/** Rings the phone (sound + buzz) and shows the ringing card. A newer alert replaces the one on screen. */
export function ringPriceAlert(alert: { id: string; productId?: string; body: string }) {
  current = { id: alert.id, productId: alert.productId, ...parsePriceAlert(alert.body) };
  startRing(25_000);
  if (Platform.OS === 'android') {
    Vibration.vibrate(BUZZ, true);
    if (buzzTimer) clearTimeout(buzzTimer);
    buzzTimer = setTimeout(silencePriceRing, 25_000);
  } else Vibration.vibrate();
  emit();
}

/** Stops the ringing but leaves the card up. */
export function silencePriceRing() {
  stopRing();
  Vibration.cancel();
  if (buzzTimer) { clearTimeout(buzzTimer); buzzTimer = null; }
}

export function dismissPriceRing(id?: string) {
  if (id && current?.id !== id) return;
  silencePriceRing();
  current = null;
  emit();
}

/** The price-market preview when someone picks "Ringtone": the first ring-ring. */
export function previewPriceRing() { startRing(2_700); }
