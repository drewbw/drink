import { registerRootComponent } from 'expo';
import * as SplashScreen from 'expo-splash-screen';

import App from './App';
import { hideNativeSplash } from './src/components/BootScreen';

// Hold the native splash until BootScreen (the same lockup, drawn in JS) has laid out; it hides it then. The timer
// is only a backstop for a launch path that never reaches BootScreen, so the splash can never get stuck.
void SplashScreen.preventAutoHideAsync().catch(() => undefined);
setTimeout(hideNativeSplash, 10000);

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
