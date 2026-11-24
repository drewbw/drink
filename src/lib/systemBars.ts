import { NativeModules, Platform } from 'react-native';

type Bridge = { setNavigationBarContrast(enforced: boolean): void };

/**
 * Switches Android's see-through navigation-bar contrast strip on or off (it tints the bottom of full-screen dark
 * screens). A no-op on iOS, in Expo Go and on builds without the native module.
 */
export function setNavigationBarContrast(enforced: boolean) {
  if (Platform.OS !== 'android') return;
  (NativeModules.Drink2SystemBars as Bridge | undefined)?.setNavigationBarContrast(enforced);
}
