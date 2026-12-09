import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/** How volumes read across the app on this phone. Millilitres/litres by default; US fluid ounces/gallons on request. */
export type VolumeUnit = 'ml' | 'oz';

const KEY = 'drink2:volume-unit';
const ML_PER_OZ = 29.5735;
const OZ_PER_GALLON = 128;

let unit: VolumeUnit = 'ml';
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

// Read once at startup; until it arrives (a few ms) everything reads in mL, the default.
void AsyncStorage.getItem(KEY).then((saved) => { if (saved === 'oz' && unit !== 'oz') { unit = 'oz'; notify(); } }).catch(() => undefined);

export function getVolumeUnit() { return unit; }
export function setVolumeUnit(next: VolumeUnit) {
  if (next === unit) return;
  unit = next;
  notify();
  void AsyncStorage.setItem(KEY, next).catch(() => undefined);
}
/** Re-renders when the unit changes. */
export function useVolumeUnit() {
  return useSyncExternalStore(subscribe, getVolumeUnit, getVolumeUnit);
}
// Module level: an inline subscribe function makes React resubscribe on every render.
function subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }

const trim = (value: number, digits: number) => Number(value.toFixed(digits)).toLocaleString('en-NZ', { maximumFractionDigits: digits });

/** A serve or container: "250 mL" / "8.5 oz" ("1.5 L" from a litre up). */
export function formatVolume(ml: number, as: VolumeUnit = unit) {
  if (as === 'oz') { const oz = ml / ML_PER_OZ; return `${trim(oz, oz < 10 ? 1 : 0)} oz`; }
  return ml >= 1000 ? `${trim(ml / 1000, 2)} L` : `${Math.round(ml)} mL`;
}

/** A big total: "12.4 L" / "419 oz" (gallons from 128 oz up: "3.3 gal"). `value` is the number, `unit` its label. */
export function bigVolume(litres: number, as: VolumeUnit = unit) {
  if (as === 'oz') {
    const oz = (litres * 1000) / ML_PER_OZ;
    return oz >= OZ_PER_GALLON
      ? { value: trim(oz / OZ_PER_GALLON, oz / OZ_PER_GALLON < 100 ? 1 : 0), unit: 'gal', noun: 'gallons' }
      : { value: trim(oz, 0), unit: 'oz', noun: 'ounces' };
  }
  return { value: trim(litres, litres < 100 ? 1 : 0), unit: 'L', noun: 'litres' };
}
