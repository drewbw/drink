import { cancelAnimation, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { PAGE_SPRING, momentsOffset, myBarOffset, pageRestListeners, pagerReleaseListeners, type SidePage } from './homeSwipe';

/**
 * Android: Mix · Home · Moments as one strip inside the Home screen (see HomeScreen's HomeStrip). The three panels
 * are always built; a swipe only moves them, so nothing is torn down or rebuilt between swipes and they can be
 * swiped through as fast as a hand moves.
 *
 * Positions are the pager's shared values (myBarOffset / momentsOffset: 0 on screen, 1 off its side). This module
 * keeps the JS side: which panel is showing (it counts as "focused" only then), the params a panel was opened with
 * (Moments' post links, refresh keys…), and whether a panel currently allows swiping (Moments with a sheet open).
 */
export type Panel = 'Home' | SidePage;

let active: Panel = 'Home';
const params: Partial<Record<SidePage, Record<string, unknown> | undefined>> = {};
const swipeEnabled: Record<SidePage, boolean> = { MyBar: true, Moments: true };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

export function subscribeStrip(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const getActivePanel = () => active;
export const getPanelParams = (name: SidePage) => params[name];
export const panelSwipeEnabled = (name: SidePage) => swipeEnabled[name];

export function setPanelSwipeEnabled(name: SidePage, enabled: boolean) {
  if (swipeEnabled[name] === enabled) return;
  swipeEnabled[name] = enabled;
  notify();
}

/** The strip came to rest on `panel` (called by the pager when a page lands or settles off). */
export function setActivePanel(panel: Panel) {
  if (active === panel) return;
  active = panel;
  notify();
}

/** A page settled fully off screen: the strip is back on Home unless the other page is the one showing. */
export function panelSettledOff(name: SidePage) {
  if (active === name) setActivePanel('Home');
}

/**
 * Slides the strip to a panel (a button, a link, a notification, the back button). `nextParams` replaces the
 * panel's params (as navigating to a route would). `instant` puts it there without moving (restoring at launch).
 */
export function showPanel(panel: Panel, nextParams?: Record<string, unknown>, instant = false) {
  if (panel !== 'Home' && nextParams !== undefined) params[panel] = { ...nextParams };
  const bar = panel === 'MyBar' ? 0 : 1;
  const moments = panel === 'Moments' ? 0 : 1;
  cancelAnimation(myBarOffset);
  cancelAnimation(momentsOffset);
  if (instant) {
    myBarOffset.value = bar;
    momentsOffset.value = moments;
    setActivePanel(panel);
    notify();
    return;
  }
  const done = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(setActivePanel, panel); };
  myBarOffset.value = withSpring(bar, PAGE_SPRING, panel !== 'Moments' ? done : undefined);
  momentsOffset.value = withSpring(moments, PAGE_SPRING, panel === 'Moments' ? done : undefined);
  // New params for the panel already showing (a second notification tap): let it react straight away.
  notify();
}

// The pager's own swipes report where each page came to rest.
pageRestListeners.add((name, onScreen) => { if (onScreen) setActivePanel(name); else panelSettledOff(name); });
// …and where a swipe is headed the moment it is let go, so the showing panel (and with it which way the next swipe
// may go) is already right before the strip has finished moving.
pagerReleaseListeners.add((target) => setActivePanel(target < 0 ? 'MyBar' : target > 0 ? 'Moments' : 'Home'));
