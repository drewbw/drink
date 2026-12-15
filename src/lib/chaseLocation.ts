import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';

export type ChaseFix = { lat: number; lng: number; accuracy: number | null; at: number };
export type LocationAccess = 'checking' | 'granted' | 'denied' | 'off';

/**
 * Foreground location for a running chase. Nothing is watched until `active`, and the watch stops with it.
 * `heading` (degrees from north) is only tracked when asked for; it never leaves the phone.
 */
export function useChaseLocation(active: boolean, wantHeading: boolean) {
  const [access, setAccess] = useState<LocationAccess>('checking');
  const [fix, setFix] = useState<ChaseFix | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const check = useCallback(async () => {
    try {
      const [permission, services] = await Promise.all([Location.getForegroundPermissionsAsync(), Location.hasServicesEnabledAsync()]);
      if (alive.current) setAccess(!permission.granted ? 'denied' : services ? 'granted' : 'off');
      return permission.granted && services;
    } catch { if (alive.current) setAccess('denied'); return false; }
  }, []);
  /** Shows the system prompt if it can still be shown. Resolves true once location can be read. */
  const request = useCallback(async () => {
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) { if (alive.current) setAccess('denied'); return false; }
    } catch { if (alive.current) setAccess('denied'); return false; }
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
    // No distance filter: someone hiding in one spot keeps a fresh fix. Updates are thinned to one every few seconds.
    let last = 0;
    void Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 4000, distanceInterval: 0 }, next => {
      if (stopped || !alive.current || Date.now() - last < 3500) return;
      last = Date.now();
      setFix({ lat: next.coords.latitude, lng: next.coords.longitude, accuracy: next.coords.accuracy ?? null, at: last });
    }).then(sub => { if (stopped) sub.remove(); else position = sub; }).catch(() => { if (alive.current) void check(); });
    if (wantHeading) void Location.watchHeadingAsync(next => {
      const value = next.trueHeading >= 0 ? next.trueHeading : next.magHeading;
      // Whole-degree steps of five keep the dial steady instead of redrawing on every tremor.
      if (!stopped && alive.current && value >= 0) setHeading(previous => { const rounded = Math.round(value / 5) * 5 % 360; return previous === rounded ? previous : rounded; });
    }).then(sub => { if (stopped) sub.remove(); else compass = sub; }).catch(() => undefined);
    return () => { stopped = true; position?.remove(); compass?.remove(); };
  }, [active, access, wantHeading, check]);
  useEffect(() => { if (!active) { setFix(null); setHeading(null); } }, [active]);
  return { access, fix, heading, request };
}
