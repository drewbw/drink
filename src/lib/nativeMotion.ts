import { Platform, TurboModuleRegistry } from 'react-native';

// Older installed clients and web previews retain the lightweight JS fallback.
export const nativeMotionAvailable = Platform.OS !== 'web' && Boolean(
  TurboModuleRegistry?.get?.('ReanimatedModule') && TurboModuleRegistry?.get?.('WorkletsModule'),
);
