import { Linking, Platform } from 'react-native';
export type DeliveryProvider = 'Uber Eats' | 'DoorDash';
const PROVIDERS = {
  'Uber Eats': { scheme: 'ubereats://', web: 'https://www.ubereats.com/' },
  DoorDash: { scheme: 'doordash://', web: 'https://www.doordash.com/' },
} as const;
export async function installedDeliveryProviders(): Promise<DeliveryProvider[]> {
  if (Platform.OS === 'web') return [];
  const names = Object.keys(PROVIDERS) as DeliveryProvider[];
  const available = await Promise.all(names.map((name) => Linking.canOpenURL(PROVIDERS[name].scheme).catch(() => false)));
  return names.filter((_, index) => available[index]);
}
export async function openDeliveryProvider(name: DeliveryProvider) {
  const provider = PROVIDERS[name];
  // Prefer the installed app; universal HTTPS remains usable if the app was just uninstalled.
  if (Platform.OS !== 'web' && await Linking.canOpenURL(provider.scheme).catch(() => false)) {
    try { await Linking.openURL(provider.scheme); return; } catch { /* Fall through to the service's website. */ }
  }
  await Linking.openURL(provider.web);
}
export function uberRideLink(affiliate?: string) {
  if (affiliate && /^https:\/\/(?:[a-z0-9-]+\.)*(?:uber\.com|uber\.sjv\.io)\//i.test(affiliate)) return { url: affiliate, affiliate: true };
  return { url: 'https://m.uber.com/ul/?action=setPickup&pickup=my_location', affiliate: false };
}
export async function openUberRide() { await Linking.openURL(uberRideLink(process.env.EXPO_PUBLIC_UBER_AFFILIATE_URL).url); }
