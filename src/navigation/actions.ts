import type { NavigationProp } from '@react-navigation/native';
import type { RootStackParamList } from './types';

type Navigation = Pick<NavigationProp<RootStackParamList>, 'canGoBack' | 'goBack' | 'getState' | 'reset'>;
const authRoutes = new Set(['Welcome', 'SignIn', 'SignUp']);

/** Links and restored screens can be stack roots. Never dispatch an unhandled GO_BACK there. */
export function goBackSafely(navigation: Navigation) {
  const state = navigation.getState?.();
  const current = state?.routes[state.index]?.name;
  const previous = state && state.index > 0 ? state.routes[state.index - 1]?.name : undefined;
  const returningToAuth = previous && authRoutes.has(previous) && current && !authRoutes.has(current);
  if (navigation.canGoBack?.() && !returningToAuth) navigation.goBack();
  else goHomeSafely(navigation);
}

export function goHomeSafely(navigation: Navigation) {
  const names = navigation.getState?.().routeNames;
  const name = names && !names.includes('Home') ? 'Welcome' : 'Home';
  navigation.reset({ index: 0, routes: [{ name }] });
}
