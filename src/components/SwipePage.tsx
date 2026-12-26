import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Dimensions, StyleSheet, useWindowDimensions, View } from 'react-native';
import Reanimated, { Easing, cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { LinearGradient } from 'expo-linear-gradient';
import { PanelContext } from './PagerPanel';
import { setPanelSwipeEnabled } from '../lib/pagerStrip';
import { CARD_EDGE, CARD_LANDED_AT, CARD_SPRING, PAGER, PAGE_SIDE, SWIPE, cardOffset, homeUnderCard, pageCommits, swipeCommitsOnRelease, type SidePage } from '../lib/homeSwipe';
import { SHEET_CONTENT_TRAIL, SHEET_PAGE_ARRIVE, SHEET_PAGE_SKIRT, SHEET_SNAP_BACK, SLIDE_DOWN, flingDownMs, slideDownMs } from '../lib/modalTransition';
import { useReducedMotion } from '../lib/motionPreferences';
import { pointNavSlider } from './NavSlider';
import { colors } from '../theme';
import { EntranceTempoScope, SHEET_TEMPO } from './ScreenMotion';

/* eslint-disable @typescript-eslint/no-explicit-any */
type PageNavigation = {
  addListener: (event: any, callback: (event: any) => void) => () => void;
  isFocused: () => boolean;
  canGoBack: () => boolean;
  goBack: () => void;
  dispatch: (action: any) => void;
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Mix / Moments.
 * Android: a panel of the Home strip (HomeScreen); the strip moves it, this only reports whether it may be swiped
 * (Moments turns swiping off while a sheet is open).
 * iOS: its own route. Mix leaves on a swipe left (commits early, then the native pop slides it away); Moments keeps
 * the system back swipe (full width on iOS 26+), which already goes its way.
 */
export function SwipePage({ name, navigation, enabled = true, onClose, children }: {
  name: SidePage; navigation: PageNavigation; enabled?: boolean;
  /** iOS: how Mix leaves on its swipe (default: goBack). */
  onClose?: () => void;
  children: ReactNode;
}) {
  return useContext(PanelContext)
    ? <StripPage name={name} enabled={enabled}>{children}</StripPage>
    : <RoutePage name={name} navigation={navigation} enabled={enabled} onClose={onClose}>{children}</RoutePage>;
}

function StripPage({ name, enabled, children }: { name: SidePage; enabled: boolean; children: ReactNode }) {
  useEffect(() => { setPanelSwipeEnabled(name, enabled); return () => setPanelSwipeEnabled(name, true); }, [enabled, name]);
  return <>{children}</>;
}

function RoutePage({ name, navigation, enabled, onClose, children }: { name: SidePage; navigation: PageNavigation; enabled: boolean; onClose?: () => void; children: ReactNode }) {
  const side = PAGE_SIDE[name];
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const committed = useSharedValue(false);
  const leave = useCallback(() => {
    pointNavSlider(0);
    if (closeRef.current) closeRef.current();
    else if (navigation.canGoBack()) navigation.goBack();
    // Still here (nothing to go back to, or the pop was refused): take swipes again.
    setTimeout(() => { if (navigation.isFocused()) { committed.value = false; pointNavSlider(side); } }, 700);
  }, [navigation, committed, side]);
  useEffect(() => navigation.addListener('focus', () => { committed.value = false; }), [navigation, committed]);
  const swipeBack = usePanGesture({
    enabled: enabled && side < 0,
    activeOffsetX: [-SWIPE.activate, 100000], failOffsetY: [-SWIPE.fail, SWIPE.fail], maxPointers: 1, cancelsJSResponder: true,
    onActivate: () => { committed.value = false; },
    onUpdate: (event) => {
      if (committed.value || -event.translationX < SWIPE.commit) return;
      committed.value = true;
      scheduleOnRN(leave);
    },
    onDeactivate: (event) => {
      if (committed.value || event.canceled || !swipeCommitsOnRelease(-event.translationX, -event.velocityX)) return;
      committed.value = true;
      scheduleOnRN(leave);
    },
  });
  if (side > 0) return <>{children}</>;
  return <GestureHandlerRootView style={styles.fill}>
    <GestureDetector gesture={swipeBack}>
      <View collapsable={false} style={styles.fill}>{children}</View>
    </GestureDetector>
  </GestureHandlerRootView>;
}

const BACK_ACTIONS = new Set(['GO_BACK', 'POP', 'POP_TO', 'POP_TO_TOP']);
/** A soft shadow beyond a moving page's leading edge; exits travel this much further so it never lingers. */
const EDGE_SHADOW = 24;
/** Leaving from rest: accelerates away and is still at full speed when it crosses the edge (no slow tail there). */
const EXIT_EASE = Easing.bezier(...SLIDE_DOWN.curve);
/** Leaving from a flick: starts at the finger's speed and carries on out. */
const FLING_EASE = Easing.out(Easing.quad);

/**
 * The animation that takes a page (offset 0..1) fully off screen and calls `done` the frame it gets there.
 * A timing curve rather than a spring, so it never decelerates into the edge and sits there looking stuck.
 * `velocity` is the release speed toward the exit, in px/s; `travel` the distance in px for offset 0 -> 1.
 */
function exitTo(from: number, velocity: number, travel: number, reduced: boolean, done: () => void) {
  'worklet';
  const finish = () => { 'worklet'; scheduleOnRN(done); };
  if (reduced) return withTiming(1, { duration: 140 }, finish);
  const remaining = Math.max(0, 1 - from) * travel;
  if (velocity > 300) {
    // Easing.out(quad) starts at twice its average speed: match that to the finger.
    return withTiming(1, { duration: flingDownMs(remaining, velocity), easing: FLING_EASE }, finish);
  }
  return withTiming(1, { duration: slideDownMs(1 - from), easing: EXIT_EASE }, finish);
}

/**
 * The spring that takes a card fully off the right edge (the same one it arrives on, so leaving is its exact reverse)
 * and calls `done` once it is there. `velocity` is the release speed toward the exit, in card-widths per second.
 */
function cardExit(velocity: number, reduced: boolean, done: () => void) {
  'worklet';
  const finish = () => { 'worklet'; scheduleOnRN(done); };
  return reduced ? withTiming(1, { duration: 140 }, finish) : withSpring(1, { ...CARD_SPRING, velocity }, finish);
}
/** A card also slides off when a navigate goes back to a screen below it (e.g. Message on a profile opened from that chat). */
const CARD_BACK_ACTIONS = new Set([...BACK_ACTIONS, 'NAVIGATE']);

type SheetNavigation = PageNavigation & { setOptions: (options: { animation: 'slide_from_bottom' }) => void };

/**
 * Join / Create event as a sheet over Home (Android). The route is a transparent modal with no native animation,
 * so the screen underneath stays drawn and this sheet moves itself on the UI thread:
 *  - it rises on mount on SHEET_PAGE_ARRIVE (lib/modalTransition): translateY only, one timed ease-out that lands
 *    exactly (no spring, no overshoot), with a scrim fading in underneath linearly from the same value; the content
 *    rides with the page, its sections fading in in a quick ripple without moving (SHEET_TEMPO);
 *  - backing out (back arrow, system back, popTo) holds the pop, slides the sheet fully off the bottom (shadow
 *    included) on an accelerating curve, and lets the pop through the frame it is gone: no rest-threshold wait;
 *  - a drag down from the header band follows the finger 1:1 (never above its resting place) and, on release,
 *    either slides off carrying the finger's speed or springs back from it.
 * Other removals (replaced by the event it just created, a reset) keep the native slide as before.
 * Elsewhere it renders its children as they are (iOS: native sheet slide with its own swipe down).
 */
export function SheetPage({ navigation, children }: { navigation: SheetNavigation; children: ReactNode }) {
  const { height } = useWindowDimensions();
  // Edge to edge, the window can be shorter than the screen: travel the whole screen plus the shadow.
  const travel = Math.max(height, Dimensions.get('screen').height) + EDGE_SHADOW;
  const travelRef = useRef(travel); travelRef.current = travel;
  const top = useSafeAreaInsets().top;
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced); reducedRef.current = reduced;
  const offset = useSharedValue(PAGER ? 1 : 0);
  const leaving = useSharedValue(false);
  const start = useSharedValue(0);
  // On its way out, its content stops taking touches at once (the route itself only pops when the move ends).
  const [passThrough, setPassThrough] = useState(false);
  useAnimatedReaction(() => leaving.value, (now, was) => { if (now !== was) scheduleOnRN(setPassThrough, now); });
  // A follower that chases the page on a softer spring: the content's few-px lag is the gap between the two.
  // Not on the way in: there the content rides with the page, so nothing is still moving once it has landed.
  const trail = useSharedValue(PAGER ? 1 : 0);
  const arrived = useSharedValue(false);
  useAnimatedReaction(() => offset.value, (value) => {
    if (!arrived.value) { trail.value = value; if (value <= 0) arrived.value = true; return; }
    trail.value = withSpring(value, SHEET_CONTENT_TRAIL.spring);
  });
  // Set once the sheet's own drag has taken it off screen: the pop that follows goes straight through.
  const released = useRef(false);
  const closeSelf = () => {
    if (released.current) return;
    released.current = true;
    if (navigation.canGoBack()) navigation.goBack();
  };
  useLayoutEffect(() => {
    if (!PAGER) return;
    offset.value = reducedRef.current ? withTiming(0, { duration: 160 }) : withTiming(0, { duration: SHEET_PAGE_ARRIVE.duration, easing: Easing.bezier(...SHEET_PAGE_ARRIVE.curve) });
    const off = navigation.addListener('beforeRemove', (event) => {
      if (released.current) return;
      event.preventDefault();
      if (leaving.value) return;
      leaving.value = true;
      const finish = () => { released.current = true; navigation.dispatch(event.data.action); };
      if (!BACK_ACTIONS.has(event.data.action?.type)) {
        navigation.setOptions({ animation: 'slide_from_bottom' });
        requestAnimationFrame(finish);
        return;
      }
      cancelAnimation(offset);
      offset.value = exitTo(offset.value, 0, travelRef.current, reducedRef.current, finish);
    });
    return off;
  }, [navigation, offset, leaving]);

  const pan = usePanGesture({
    enabled: PAGER,
    // Only the header band grabs the sheet, so its forms and lists keep their own scrolling.
    hitSlop: { top: 0, height: top + 76 },
    activeOffsetY: [-100000, SWIPE.activate], failOffsetX: [-SWIPE.fail * 2, SWIPE.fail * 2], maxPointers: 1, cancelsJSResponder: true,
    onActivate: () => {
      if (leaving.value) return;
      cancelAnimation(offset);
      // Grabbed mid-landing (slightly past rest): pick it up exactly where it is, no jump.
      start.value = offset.value;
    },
    onUpdate: (event) => {
      if (leaving.value) return;
      // 1:1 with the finger, never higher than where it was picked up or its resting place.
      offset.value = Math.min(1, Math.max(Math.min(0, start.value), start.value + event.translationY / travel));
    },
    onDeactivate: (event) => {
      if (leaving.value) return;
      const velocity = event.canceled ? 0 : event.velocityY;
      if (pageCommits(offset.value, velocity)) {
        leaving.value = true;
        offset.value = exitTo(offset.value, velocity, travel, reduced, closeSelf);
      } else {
        offset.value = withSpring(0, { ...SHEET_SNAP_BACK, velocity: velocity / travel });
      }
    },
  });

  // Transform only: one translateY from one value (slightly negative on the landing's overshoot, which the skirt
  // covers), and the scrim is that same value linearly.
  const slide = useAnimatedStyle(() => ({ transform: [{ translateY: travel * Math.min(1, offset.value) }] }));
  // Soft-clamped to SHEET_CONTENT_TRAIL.max px, so it never detaches however fast the page moves.
  const content = useAnimatedStyle(() => {
    const lag = reduced ? 0 : (trail.value - offset.value) * travel;
    return { transform: [{ translateY: SHEET_CONTENT_TRAIL.max * Math.tanh(lag / SHEET_CONTENT_TRAIL.max) }] };
  });
  const scrim = useAnimatedStyle(() => ({ opacity: .28 * (1 - Math.min(1, Math.max(0, offset.value))) }));
  if (!PAGER) return <>{children}</>;
  return <GestureHandlerRootView pointerEvents={passThrough ? 'none' : 'auto'} style={styles.fill}>
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, scrim]} />
    <GestureDetector gesture={pan}>
      <Reanimated.View collapsable={false} style={[styles.fill, styles.sheet, slide]}>
        <View pointerEvents="none" style={styles.edgeTop}>
          <LinearGradient colors={['rgba(17,17,15,0)', 'rgba(17,17,15,0.10)']} style={StyleSheet.absoluteFill} />
        </View>
        <View pointerEvents="none" style={styles.skirt} />
        {/* Clipped to the page, so trailing content never shows past its top edge. */}
        <View style={styles.clip}><Reanimated.View style={[styles.fill, content]}><EntranceTempoScope tempo={SHEET_TEMPO}>{children}</EntranceTempoScope></Reanimated.View></View>
      </Reanimated.View>
    </GestureDetector>
  </GestureHandlerRootView>;
}

/** What a card tells the screen inside it: once it has landed, the screen may mount its heavy parts. */
type CardSignal = { landed: boolean; listeners: Set<() => void> };
const CardContext = createContext<CardSignal | null>(null);
/**
 * Inside a CardPage: a subscribe function that calls back once the card has landed (straight away if it already
 * has) and returns an unsubscribe. Outside one it is null, so the screen falls back to the navigator's transitionEnd.
 */
export function useCardLanded() {
  const signal = useContext(CardContext);
  return signal ? (callback: () => void) => {
    if (signal.landed) { callback(); return () => undefined; }
    signal.listeners.add(callback);
    return () => { signal.listeners.delete(callback); };
  } : null;
}

let cardOwner: object | null = null;

type CardNavigation = PageNavigation & { getState: () => { index: number; routes: readonly { key: string; name: string }[] } };
/** A profile opened straight from Home (its Mix and Moments panels included). */
function sitsBesideHome(navigation: CardNavigation, route: { key: string; name: string }) {
  if (!PAGER || route.name !== 'Profile') return false;
  const { index, routes } = navigation.getState();
  const own = routes.findIndex((item) => item.key === route.key);
  return routes[own < 0 ? index : own - 1]?.name === 'Home';
}

/**
 * A conversation as an iOS-style card (Android). The route is a transparent modal with no native animation, so
 * the inbox stays drawn underneath and this card moves itself on the UI thread, one shared value for everything:
 *  - mount: springs in from the right from the very first frame (CARD_SPRING: critically damped, ~250ms), with
 *    the screen beneath dimming;
 *  - a profile straight over Home is a page beside it instead: Home travels the full width with it, their edges
 *    joined both ways, so nothing overlaps, dims or casts a shadow (like Mix · Home · Moments);
 *  - back of any kind (arrow, system back, popTo, a navigate back to a screen below): held, the card springs off
 *    the right on the same spring (the arrival in reverse), and the pop goes through the frame it is gone;
 *  - a swipe from the left edge follows the finger 1:1, interrupts an arrival, and on release springs off or back
 *    carrying the finger's speed.
 * JS hears about it only when the card has (all but) landed (useCardLanded) or left. Elsewhere it renders its children.
 */
export function CardPage({ navigation, route, children }: { navigation: CardNavigation; route: { key: string; name: string }; children: ReactNode }) {
  const { width } = useWindowDimensions();
  // Decided once, as it opens: what is under a card doesn't change while it is there.
  const [beside] = useState(() => sitsBesideHome(navigation, route));
  // Beside Home it travels exactly one page, so the two edges stay joined; over a page, its shadow has to clear too.
  const travel = beside ? width : width + EDGE_SHADOW;
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced); reducedRef.current = reduced;
  const offset = useSharedValue(PAGER ? 1 : 0);
  const leaving = useSharedValue(false);
  const start = useSharedValue(0);
  // On its way out, its content stops taking touches at once (the route itself only pops when the move ends).
  const [passThrough, setPassThrough] = useState(false);
  useAnimatedReaction(() => leaving.value, (now, was) => { if (now !== was) scheduleOnRN(setPassThrough, now); });
  const onTop = useSharedValue(true);
  const released = useRef(false);
  const owner = useRef({}).current;
  const signal = useRef<CardSignal>({ landed: false, listeners: new Set() }).current;
  const land = () => {
    if (signal.landed) return;
    signal.landed = true;
    const listeners = [...signal.listeners];
    signal.listeners.clear();
    listeners.forEach((listener) => listener());
  };
  const closeSelf = () => {
    if (released.current) return;
    released.current = true;
    if (navigation.canGoBack()) navigation.goBack();
  };
  // The screen beneath follows whichever card is on top.
  // (Reduced motion: the card only fades, so nothing drifts.)
  useAnimatedReaction(() => offset.value, (value) => { if (onTop.value) cardOffset.value = reduced ? 1 : value; });
  // The screen inside hears "landed" a couple of frames before the spring ends (its heavier setup then lands on the
  // card's last ~1.5%, and whatever it reveals on landing is not held back by the spring's tail).
  const landSent = useSharedValue(false);
  useAnimatedReaction(() => offset.value <= CARD_LANDED_AT && !leaving.value, (near) => {
    if (near && !landSent.value) { landSent.value = true; scheduleOnRN(land); }
  });

  useLayoutEffect(() => {
    if (!PAGER) { land(); return; }
    cardOwner = owner;
    cardOffset.value = 1;
    // Also set here (Home does it as it loses focus), for a profile restored at launch over a Home never yet shown.
    if (beside) homeUnderCard.value = true;
    // Started before the first paint, so the tap's very next frame is already moving.
    offset.value = reducedRef.current
      ? withTiming(0, { duration: 160 }, (finished) => { if (finished) scheduleOnRN(land); })
      : withSpring(0, CARD_SPRING, (finished) => { if (finished) scheduleOnRN(land); });
    const offFocus = navigation.addListener('focus', () => { cardOwner = owner; onTop.value = true; cardOffset.value = reducedRef.current ? 1 : offset.value; });
    const offBlur = navigation.addListener('blur', () => { onTop.value = false; });
    const offRemove = navigation.addListener('beforeRemove', (event) => {
      if (released.current) return;
      // Replaced or reset away: no slide to play, let it go as it is.
      if (!CARD_BACK_ACTIONS.has(event.data.action?.type)) { released.current = true; return; }
      event.preventDefault();
      if (leaving.value) return;
      leaving.value = true;
      const finish = () => { released.current = true; navigation.dispatch(event.data.action); };
      cancelAnimation(offset);
      // Going home from a page above this one: Home has to be beside this card again before they move.
      if (beside) { homeUnderCard.value = true; onTop.value = true; cardOffset.value = reducedRef.current ? 1 : offset.value; }
      offset.value = cardExit(0, reducedRef.current, finish);
    });
    return () => {
      offFocus(); offBlur(); offRemove();
      if (cardOwner === owner) { cardOwner = null; cancelAnimation(cardOffset); cardOffset.value = 1; }
    };
  }, [navigation]); // eslint-disable-line react-hooks/exhaustive-deps

  const pan = usePanGesture({
    enabled: PAGER,
    hitSlop: { left: 0, width: CARD_EDGE },
    activeOffsetX: [-100000, SWIPE.activate], failOffsetY: [-SWIPE.fail * 2, SWIPE.fail * 2], maxPointers: 1, cancelsJSResponder: true,
    onActivate: () => {
      if (leaving.value) return;
      cancelAnimation(offset);
      start.value = offset.value;
    },
    onUpdate: (event) => {
      if (leaving.value) return;
      offset.value = Math.min(1, Math.max(0, start.value + event.translationX / travel));
    },
    onDeactivate: (event) => {
      if (leaving.value) return;
      const velocity = event.canceled ? 0 : event.velocityX;
      if (pageCommits(offset.value, velocity)) {
        leaving.value = true;
        offset.value = cardExit(velocity / travel, reduced, closeSelf);
      } else {
        offset.value = withSpring(0, { ...CARD_SPRING, velocity: velocity / travel }, (finished) => { if (finished) scheduleOnRN(land); });
      }
    },
  });

  const slide = useAnimatedStyle(() => reduced
    ? { opacity: 1 - offset.value, transform: [{ translateX: 0 }] }
    : { opacity: 1, transform: [{ translateX: travel * offset.value }] });
  const scrim = useAnimatedStyle(() => ({ opacity: reduced || beside ? 0 : .14 * (1 - offset.value) }));
  if (!PAGER) return <CardContext.Provider value={signal}>{children}</CardContext.Provider>;
  return <CardContext.Provider value={signal}>
    <GestureHandlerRootView pointerEvents={passThrough ? 'none' : 'auto'} style={styles.fill}>
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, scrim]} />
      <GestureDetector gesture={pan}>
        <Reanimated.View collapsable={false} style={[styles.fill, styles.card, slide]}>
          {children}
          {beside ? null : <View pointerEvents="none" style={[styles.edge, styles.edgeLeft]}>
            <LinearGradient colors={['rgba(17,17,15,0)', 'rgba(17,17,15,0.10)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          </View>}
        </Reanimated.View>
      </GestureDetector>
    </GestureHandlerRootView>
  </CardContext.Provider>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: { backgroundColor: '#FFFFFF' },
  clip: { flex: 1, overflow: 'hidden' },
  skirt: { position: 'absolute', left: 0, right: 0, top: '100%', height: SHEET_PAGE_SKIRT, backgroundColor: '#FFFFFF' },
  card: { backgroundColor: colors.canvas },
  scrim: { backgroundColor: '#11110F' },
  edge: { position: 'absolute', top: 0, bottom: 0, width: 18 },
  edgeLeft: { left: -18 },
  edgeTop: { position: 'absolute', left: 0, right: 0, top: -16, height: 16 },
});
