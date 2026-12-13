import { NavigationProvider, useNavigation, useRoute, type NavigationProp } from '@react-navigation/native';
import { createContext, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { RootStackParamList } from '../navigation/types';
import { getActivePanel, getFocusedPanel, getPanelParams, showPanel, subscribePanelFocus, subscribeStrip, type Panel } from '../lib/pagerStrip';

/** Set inside a strip panel (Android): SwipePage then renders its page plainly, the strip does the moving. */
export const PanelContext = createContext<Panel | null>(null);

type Navigation = NavigationProp<RootStackParamList>;
const STRIP = new Set(['Home', 'MyBar', 'Moments']);

/**
 * One panel of the Home strip. Its screen gets a navigation object of its own that is "focused" only while this
 * panel is showing and the Home route is on top, so focus effects, videos and pop-ups behave as if each panel were
 * still its own screen. Going back, or navigating to Home / Mix / Moments, slides the strip; anything else goes to
 * the real navigator (a recipe, a profile, the camera open over the strip as before).
 */
export function PagerPanel({ panel, children }: { panel: Panel; children: (navigation: Navigation, route: { key: string; name: string; params?: object }) => ReactNode }) {
  const home = useNavigation<Navigation>();
  const homeRoute = useRoute();
  const active = useSyncExternalStore(subscribePanelFocus, getFocusedPanel);
  const params = useSyncExternalStore(subscribeStrip, () => panel === 'Home' ? undefined : getPanelParams(panel));
  const homeRef = useRef(home); homeRef.current = home;

  const navigation = useMemo(() => {
    const focused = () => homeRef.current.isFocused() && getFocusedPanel() === panel;
    const listen = (type: 'focus' | 'blur', callback: () => void) => {
      let was = focused();
      const check = () => {
        const now = focused();
        if (now === was) return;
        was = now;
        if ((now ? 'focus' : 'blur') === type) callback();
      };
      const offStrip = subscribePanelFocus(check);
      const offFocus = homeRef.current.addListener('focus', check);
      const offBlur = homeRef.current.addListener('blur', check);
      return () => { offStrip(); offFocus(); offBlur(); };
    };
    const proxy: Navigation & { stripPanel: Panel } = Object.assign(Object.create(homeRef.current) as Navigation, {
      stripPanel: panel,
      isFocused: focused,
      canGoBack: () => panel !== 'Home' || homeRef.current.canGoBack(),
      goBack: () => { if (panel !== 'Home') showPanel('Home'); else homeRef.current.goBack(); },
      addListener: ((type: string, callback: () => void) => type === 'focus' || type === 'blur'
        ? listen(type, callback)
        : homeRef.current.addListener(type as never, callback as never)) as Navigation['addListener'],
      navigate: ((...args: unknown[]) => {
        const [name, next] = args as [string, Record<string, unknown> | undefined];
        if (typeof name === 'string' && STRIP.has(name)) showPanel(name as Panel, next);
        else (homeRef.current.navigate as (...a: unknown[]) => void)(...args);
      }) as Navigation['navigate'],
      setParams: ((next: Record<string, unknown>) => { if (panel !== 'Home') showPanel(panel, { ...getPanelParams(panel), ...next }, getActivePanel() === panel); }) as Navigation['setParams'],
    });
    return proxy;
  }, [panel]);

  // Focused only while showing: the key matches the Home route's then, so useIsFocused agrees with isFocused().
  const route = useMemo(() => ({
    key: active === panel ? homeRoute.key : `${homeRoute.key}-${panel}`,
    name: panel === 'Home' ? 'Home' : panel,
    params: panel === 'Home' ? homeRoute.params : params,
  }), [active, homeRoute.key, homeRoute.params, panel, params]);

  return <PanelContext.Provider value={panel}>
    <NavigationProvider route={route as never} navigation={navigation as never}>
      {children(navigation, route)}
    </NavigationProvider>
  </PanelContext.Provider>;
}
