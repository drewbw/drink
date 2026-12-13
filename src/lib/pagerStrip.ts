import { cancelAnimation, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { PAGE_SPRING, momentsOffset, myBarOffset, pageRestListeners, pagerGrabListeners, pagerReleaseListeners, type SidePage } from './homeSwipe';
import { setMotionHeld } from './motionActivity';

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

// Which panel counts as focused follows `active`, but only once the strip has come to rest. A swipe names where it is
// headed the moment it is let go (so the next swipe's direction is right), and everything a panel does on gaining or
// losing focus (reading, subscribing, starting videos) then waits for the page to land instead of running under the
// slide. FOCUS_LIMIT_MS is the longest it waits, should a landing never be reported.
let focused: Panel = 'Home';
let focusTimer: ReturnType<typeof setTimeout> | null = null;
const FOCUS_LIMIT_MS = 500;
const focusListeners = new Set<() => void>();
const PAGER_HOLD = {};
export function subscribePanelFocus(listener: () => void) {
  focusListeners.add(listener);
  return () => { focusListeners.delete(listener); };
}
/** The panel that is showing and at rest: the one whose screen is "focused". */
export const getFocusedPanel = () => focused;
function settleFocus() {
  if (focusTimer) { clearTimeout(focusTimer); focusTimer = null; }
  setMotionHeld(PAGER_HOLD, false);
  if (focused === active) return;
  focused = active;
  focusListeners.forEach((listener) => listener());
}

/** The strip is showing `panel`. `moving`: it is still sliding there (a swipe just let go), so focus follows when it lands. */
export function setActivePanel(panel: Panel, moving = false) {
  if (active !== panel) { active = panel; notify(); }
  if (!moving) { settleFocus(); return; }
  if (focusTimer) clearTimeout(focusTimer);
  focusTimer = setTimeout(settleFocus, FOCUS_LIMIT_MS);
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
pageRestListeners.add((name, onScreen) => {
  if (onScreen) setActivePanel(name);
  else if (active === name) setActivePanel('Home');
  // The panel being left has gone: Home, where the swipe was headed, is at rest. (The far panel also reports "off"
  // the moment a swipe is let go, having never moved: that is not the strip coming to rest.)
  else if (active === 'Home' && focused === name) settleFocus();
});
// …and where a swipe is headed the moment it is let go, so the showing panel (and with it which way the next swipe
// may go) is already right before the strip has finished moving.
pagerReleaseListeners.add((target) => setActivePanel(target < 0 ? 'MyBar' : target > 0 ? 'Moments' : 'Home', true));
// A finger on the strip: decorative loops hold still until it has come to rest.
pagerGrabListeners.add(() => setMotionHeld(PAGER_HOLD, true));
