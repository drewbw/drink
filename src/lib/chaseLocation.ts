import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import * as Location from 'expo-location';

export type ChaseFix = { lat: number; lng: number; accuracy: number | null; at: number };
export type LocationAccess = 'checking' | 'granted' | 'denied' | 'off';
/** False when the player allowed only an approximate location: the fix is then kilometres wide and no use to a chase. */
const isPrecise = (permission: Location.LocationPermissionResponse) => permission.ios?.accuracy !== 'reduced' && permission.android?.accuracy !== 'coarse';
/**
 * Whether a new fix should replace the one on screen. A phone coming out of a pocket or passing a building throws the
 * odd wild reading; a clearly worse fix is held back for a few seconds so the good one is not overwritten by it.
 */
export function betterFix(previous: ChaseFix | null, next: ChaseFix) {
  if (!previous || next.accuracy === null || previous.accuracy === null) return true;
  if (next.accuracy <= 20 || next.accuracy <= previous.accuracy * 1.5) return true;
  return next.at - previous.at > 8000;
}

/**
 * The location the chase screen draws with. Nothing is watched until `active`, and the watch stops with it.
 * (Reporting with the phone locked is chaseBackground's job.) Asks for the best fix the phone can give.
 * `heading` (degrees from north) is only tracked when asked for; it never leaves the phone.
 */
export function useChaseLocation(active: boolean, wantHeading: boolean) {
  const [access, setAccess] = useState<LocationAccess>('checking');
  const [fix, setFix] = useState<ChaseFix | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [precise, setPrecise] = useState(true);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const check = useCallback(async () => {
    try {
      const [permission, services] = await Promise.all([Location.getForegroundPermissionsAsync(), Location.hasServicesEnabledAsync()]);
      if (alive.current) { setAccess(!permission.granted ? 'denied' : services ? 'granted' : 'off'); setPrecise(!permission.granted || isPrecise(permission)); }
      return permission.granted && services;
    } catch { if (alive.current) setAccess('denied'); return false; }
  }, []);
  /** Shows the system prompt if it can still be shown. Resolves true once location can be read. */
  const request = useCallback(async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) { if (alive.current) setAccess('denied'); return false; }
    } catch { if (alive.current) setAccess('denied'); return false; }
    // Android: offer to switch on Google's location accuracy (Wi-Fi and cell assisted), which sharpens and speeds up the fix.
    if (Platform.OS === 'android') await Location.enableNetworkProviderAsync().catch(() => undefined);
    return check();
  }, [check]);
  useEffect(() => {
    if (!active) return;
    void check();
    // Coming back from Settings may have changed the answer.
    const sub = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    return () => sub.remove();
  }, [active, check]);
  useEffect(() => {
    if (!active || access !== 'granted') return;
    let stopped = false;
    let position: Location.LocationSubscription | null = null, compass: Location.LocationSubscription | null = null;
    // No distance filter: someone hiding in one spot keeps a fresh fix. Updates are thinned to one every couple of seconds.
    let last = 0;
    void Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 0 }, next => {
      if (stopped || !alive.current || Date.now() - last < 1800) return;
      const now = Date.now(), fresh = { lat: next.coords.latitude, lng: next.coords.longitude, accuracy: next.coords.accuracy ?? null, at: now };
      // A reading the phone has been holding on to is not where the player is now.
      if (now - next.timestamp > 10000) return;
      last = now;
      setFix(previous => betterFix(previous, fresh) ? fresh : previous);
    }).then(sub => { if (stopped) sub.remove(); else position = sub; }).catch(() => { if (alive.current) void check(); });
    if (wantHeading) void Location.watchHeadingAsync(next => {
      const value = next.trueHeading >= 0 ? next.trueHeading : next.magHeading;
      // Whole-degree steps of five keep the dial steady instead of redrawing on every tremor.
      if (!stopped && alive.current && value >= 0) setHeading(previous => { const rounded = Math.round(value / 5) * 5 % 360; return previous === rounded ? previous : rounded; });
    }).then(sub => { if (stopped) sub.remove(); else compass = sub; }).catch(() => undefined);
    return () => { stopped = true; position?.remove(); compass?.remove(); };
  }, [active, access, wantHeading, check]);
  useEffect(() => { if (!active) { setFix(null); setHeading(null); } }, [active]);
  return { access, fix, heading, precise, request };
}
