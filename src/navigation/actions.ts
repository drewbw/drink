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

/** A right swipe dismisses Moments toward the right and reveals the actual Home route. */
export function slideHomeFromMoments(navigation: Navigation & { popTo?: (name: 'Home') => void; replace?: (name: 'Home') => void }) {
  // Android: Mix and Moments are panels of the Home strip; their goBack slides it home (components/PagerPanel).
  if ('stripPanel' in navigation) { navigation.goBack(); return; }
  const state = navigation.getState?.();
  if (state?.routes.slice(0, state.index).some((route) => route.name === 'Home') && navigation.popTo) navigation.popTo('Home');
  else if (state?.index === 0 && state.routeNames.includes('Home') && navigation.replace) navigation.replace('Home');
  else goHomeSafely(navigation);
}

/**
 * Push a profile card, unless that same profile is already the top route: a second tap that lands while the first
 * push is still animating in would otherwise stack an identical card on top (and need two backs to leave).
 */
export function pushProfile(navigation: Pick<NavigationProp<RootStackParamList>, 'getState'> & { push: (name: 'Profile', params: { profileId: string }) => void }, profileId: string) {
  const state = navigation.getState?.();
  const top = state?.routes[state.index];
  if (top?.name === 'Profile' && (top.params as { profileId?: string } | undefined)?.profileId === profileId) return;
  navigation.push('Profile', { profileId });
}

/** When the navigator first became ready (0 until then): a screen mounted well after it was opened by hand, not restored at launch. */
export const navigationClock = { readyAt: 0 };
