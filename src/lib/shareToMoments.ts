import { NativeEventEmitter, NativeModules, Platform } from 'react-native';

export type SharedMoment = { uri: string; mimeType: string; kind: 'photo' | 'video'; name?: string | null };
type Bridge = { takeShared(): Promise<SharedMoment | null>; addListener(name: string): void; removeListeners(count: number): void };

// Present only in builds that include the share target (not Expo Go).
const bridge = (): Bridge | undefined => Platform.OS === 'android' ? NativeModules.Drink2Share : undefined;

export const shareToMomentsAvailable = () => Boolean(bridge());

/** The newest photo/video shared into DRINK2 from another app, handed out once. */
export async function takeSharedMoment(): Promise<SharedMoment | null> {
  const native = bridge();
  if (!native) return null;
  const shared = await native.takeShared();
  return shared && (shared.kind === 'photo' || shared.kind === 'video') && shared.uri ? shared : null;
}

/** Fires when something is shared to DRINK2 while it is already running. */
export function onSharedMoment(listener: () => void) {
  const native = bridge();
  if (!native) return () => undefined;
  const subscription = new NativeEventEmitter(native as never).addListener('Drink2ShareReceived', listener);
  return () => subscription.remove();
}
