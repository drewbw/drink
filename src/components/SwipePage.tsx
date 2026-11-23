import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Dimensions, StyleSheet, useWindowDimensions, View } from 'react-native';
import Reanimated, { Easing, cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';
import { LinearGradient } from 'expo-linear-gradient';
import { CARD_EDGE, CARD_LANDED_AT, CARD_PARALLAX, CARD_SPRING, PAGER, PAGE_SIDE, PAGE_SPRING, SWIPE, chatCardOffset, pageClosers, pageCommits, pageOffset, pagePhase, quietPageTransition, type SidePage } from '../lib/homeSwipe';
import { SHEET_CONTENT_TRAIL, SHEET_EXIT, SHEET_FLING, SHEET_FLING_MAX_VELOCITY, SHEET_PAGE_SKIRT, SHEET_PAGE_SPRING, SHEET_SNAP_BACK } from '../lib/modalTransition';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors } from '../theme';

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
 * Messages / Moments as a page beside Home (see lib/homeSwipe). Android only; elsewhere it renders its children
 * as they are. The page's position is `pageOffset[name]`, written by the finger (Home's swipe in, or this page's
 * own swipe out) and by springs that start from the finger's velocity, so motion is continuous from touch to rest:
 *  - focus with nothing driving it (a button, a link): springs in from its side;
 *  - removal of any kind (back arrow, system back, popTo): held until the page has sprung off, then let through;
 *  - its own swipe toward its side: follows the finger 1:1, then commits or settles back with the release speed.
 * Everything runs on the UI thread; JS only hears about it when the page has fully arrived or fully left.
 */
export function SwipePage({ name, navigation, enabled = true, onClose, children }: {
  name: SidePage; navigation: PageNavigation; enabled?: boolean;
  /** How the page's own swipe leaves (default: goBack). Runs once the page is fully off screen. */
  onClose?: () => void;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced); reducedRef.current = reduced;
  const offset = pageOffset[name];
  const side = PAGE_SIDE[name];
  const leaving = useSharedValue(false);
  const start = useSharedValue(0);
  // On its way out or parked off screen, its content stops taking touches at once (the route itself only pops when the move ends).
  const [passThrough, setPassThrough] = useState(false);
  useAnimatedReaction(() => leaving.value || offset.value > .999, (now, was) => { if (now !== was) scheduleOnRN(setPassThrough, now); }, [leaving, offset]);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  // Once per page instance: a second pop from a page that is already leaving could take Home with it.
  const closed = useRef(false);
  const closeSelf = () => {
    if (closed.current) return;
    closed.current = true;
    pagePhase[name] = 'idle';
    if (closeRef.current) closeRef.current();
    else if (navigation.canGoBack()) navigation.goBack();
  };

  useEffect(() => {
    if (!PAGER) return;
    let released = false;
    // Home's drag was let go short: the page (already off screen) leaves without a sound.
    const close = () => {
      // Only if it is still meant to go (a new drag may have picked it up again in the meantime).
      if (pagePhase[name] !== 'cancelled' || closed.current) return;
      closed.current = true;
      pagePhase[name] = 'idle'; quietPageTransition();
      if (navigation.canGoBack()) navigation.goBack();
    };
    const enter = () => {
      pageClosers[name] = close;
      // Home's drag was let go before this page had even mounted: leave again, unseen.
      if (pagePhase[name] === 'cancelled') { close(); return; }
      if (pagePhase[name] === 'driving' || leaving.value) return;
      // Already on screen (coming back from a conversation or the camera): nothing moves.
      if (offset.value < .999) return;
      offset.value = reducedRef.current ? withTiming(0, { duration: 160 }) : withSpring(0, PAGE_SPRING);
    };
    const offFocus = navigation.addListener('focus', enter);
    const offBlur = navigation.addListener('blur', () => { if (pageClosers[name] === close) delete pageClosers[name]; });
    const offRemove = navigation.addListener('beforeRemove', (event) => {
      if (released) return;
      // Already off screen (Home's cancelled drag, or our own swipe finished): go straight away.
      if (offset.value > .999 && !leaving.value) { released = true; return; }
      event.preventDefault();
      if (leaving.value) return;
      leaving.value = true;
      const finish = () => { released = true; navigation.dispatch(event.data.action); };
      cancelAnimation(offset);
      offset.value = reducedRef.current
        ? withTiming(1, { duration: 160 }, () => scheduleOnRN(finish))
        : withSpring(1, PAGE_SPRING, () => scheduleOnRN(finish));
    });
    if (navigation.isFocused()) enter();
    return () => {
      offFocus(); offBlur(); offRemove();
      if (pageClosers[name] === close) delete pageClosers[name];
      // Gone for good (popped or reset): park the page off screen for next time, unless a drag is opening it.
      if (pagePhase[name] !== 'driving') { cancelAnimation(offset); offset.value = 1; pagePhase[name] = 'idle'; }
      leaving.value = false;
    };
  }, [navigation, name, offset, leaving]);

  // At rest fully open, only a swipe toward the page's own side is claimed (Messages: left, Moments: right), so
  // the page's content keeps the other direction. While it is anywhere else (springing in, springing out after a
  // let-go swipe), a touch in either direction grabs it right where it is.
  const [inFlight, setInFlight] = useState(false);
  useAnimatedReaction(() => offset.value > .001, (now, was) => { if (now !== was) scheduleOnRN(setInFlight, now); }, [offset]);
  const pan = usePanGesture({
    enabled: PAGER && enabled,
    activeOffsetX: inFlight ? [-SWIPE.activate, SWIPE.activate] : side < 0 ? [-SWIPE.activate, 100000] : [-100000, SWIPE.activate],
    failOffsetY: [-SWIPE.fail, SWIPE.fail], maxPointers: 1, cancelsJSResponder: true,
    onActivate: () => {
      if (leaving.value) return;
      cancelAnimation(offset);
      start.value = offset.value;
    },
    onUpdate: (event) => {
      if (leaving.value) return;
      offset.value = Math.min(1, Math.max(0, start.value + (event.translationX * side) / width));
    },
    onDeactivate: (event) => {
      if (leaving.value) return;
      // A system-cancelled touch settles by how far it got.
      const velocity = event.canceled ? 0 : event.velocityX * side;
      const go = pageCommits(offset.value, velocity);
      offset.value = withSpring(go ? 1 : 0, { ...PAGE_SPRING, velocity: velocity / width }, (finished) => {
        if (go && finished) scheduleOnRN(closeSelf);
      });
    },
  });

  // Messages also drifts back behind a conversation card as the card covers it (iOS push parallax).
  const drift = name === 'Chats';
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: side * width * offset.value - (drift ? CARD_PARALLAX * width * (1 - chatCardOffset.value) : 0) }] }));
  if (!PAGER) return <>{children}</>;
  return <GestureHandlerRootView pointerEvents={passThrough ? 'none' : 'auto'} style={styles.fill}>
    <GestureDetector gesture={pan}>
      <Reanimated.View collapsable={false} style={[styles.fill, slide]}>
        {children}
        {/* A soft shadow on the edge that faces Home; off screen once the page is fully in. */}
        <View pointerEvents="none" style={[styles.edge, side < 0 ? styles.edgeRight : styles.edgeLeft]}>
          <LinearGradient colors={side < 0 ? ['rgba(17,17,15,0.12)', 'rgba(17,17,15,0)'] : ['rgba(17,17,15,0)', 'rgba(17,17,15,0.12)']}
            start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </View>
      </Reanimated.View>
    </GestureDetector>
  </GestureHandlerRootView>;
}

const BACK_ACTIONS = new Set(['GO_BACK', 'POP', 'POP_TO', 'POP_TO_TOP']);
/** A soft shadow beyond a moving page's leading edge; exits travel this much further so it never lingers. */
const EDGE_SHADOW = 24;
/** Leaving from rest: accelerates away and is still at full speed when it crosses the edge (no slow tail there). */
const EXIT_EASE = Easing.bezier(.4, 0, .9, .45);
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
    const duration = Math.min(260, Math.max(110, (2 * remaining / velocity) * 1000));
    return withTiming(1, { duration, easing: FLING_EASE }, finish);
  }
  const duration = Math.max(150, 270 * Math.sqrt(Math.max(0, 1 - from)));
  return withTiming(1, { duration, easing: EXIT_EASE }, finish);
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
 *  - it springs up on mount on SHEET_PAGE_SPRING (lib/modalTransition): translateY only, landing ~1.7% past rest
 *    and settling, with a skirt of the page's colour below it so no gap ever shows, and a scrim fading in
 *    underneath linearly from the same value; the content inside trails the page by a few px and settles a beat
 *    after it;
 *  - backing out (back arrow, system back, popTo) holds the pop, slides the sheet fully off the bottom (shadow
 *    included) on an accelerating curve, and lets the pop through the frame it is gone: no rest-threshold wait;
 *  - a drag down from the header band follows the finger 1:1 (never above its resting place) and, on release,
 *    either springs off carrying the finger's speed or springs back from it.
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
  useAnimatedReaction(() => leaving.value, (now, was) => { if (now !== was) scheduleOnRN(setPassThrough, now); }, [leaving]);
  // A follower that chases the page on a softer spring: the content's few-px lag is the gap between the two.
  const trail = useSharedValue(PAGER ? 1 : 0);
  useAnimatedReaction(() => offset.value, (value) => { trail.value = withSpring(value, SHEET_CONTENT_TRAIL.spring); }, [offset, trail]);
  // Set once the sheet's own drag has taken it off screen: the pop that follows goes straight through.
  const released = useRef(false);
  const closeSelf = () => {
    if (released.current) return;
    released.current = true;
    if (navigation.canGoBack()) navigation.goBack();
  };
  useLayoutEffect(() => {
    if (!PAGER) return;
    offset.value = reducedRef.current ? withTiming(0, { duration: 160 }) : withSpring(0, SHEET_PAGE_SPRING);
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
      // The same soft glide as the modal sheets' close, visible the whole way down.
      offset.value = reducedRef.current
        ? exitTo(offset.value, 0, travelRef.current, true, finish)
        : withTiming(1, { duration: SHEET_EXIT.glide.duration, easing: Easing.bezier(...SHEET_EXIT.glide.curve) }, () => { scheduleOnRN(finish); });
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
        // One spring off the bottom carrying the finger's speed; clamped, so it ends the frame it is off screen.
        offset.value = reduced
          ? exitTo(offset.value, velocity, travel, reduced, closeSelf)
          : withSpring(1, { ...SHEET_FLING, velocity: Math.min(SHEET_FLING_MAX_VELOCITY, velocity / travel) }, () => { scheduleOnRN(closeSelf); });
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
        <View style={styles.clip}><Reanimated.View style={[styles.fill, content]}>{children}</Reanimated.View></View>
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

/**
 * A conversation as an iOS-style card (Android). The route is a transparent modal with no native animation, so
 * the inbox stays drawn underneath and this card moves itself on the UI thread, one shared value for everything:
 *  - mount: springs in from the right from the very first frame (CARD_SPRING: critically damped, ~250ms), with
 *    the screen beneath dimming and (Messages, Home) drifting back 30%;
 *  - back of any kind (arrow, system back, popTo, a navigate back to a screen below): held, the card springs off
 *    the right on the same spring (the arrival in reverse), and the pop goes through the frame it is gone;
 *  - a swipe from the left edge follows the finger 1:1, interrupts an arrival, and on release springs off or back
 *    carrying the finger's speed.
 * JS hears about it only when the card has (all but) landed (useCardLanded) or left. Elsewhere it renders its children.
 */
export function CardPage({ navigation, children }: { navigation: PageNavigation; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const travel = width + EDGE_SHADOW;
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced); reducedRef.current = reduced;
  const offset = useSharedValue(PAGER ? 1 : 0);
  const leaving = useSharedValue(false);
  const start = useSharedValue(0);
  // On its way out, its content stops taking touches at once (the route itself only pops when the move ends).
  const [passThrough, setPassThrough] = useState(false);
  useAnimatedReaction(() => leaving.value, (now, was) => { if (now !== was) scheduleOnRN(setPassThrough, now); }, [leaving]);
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
  useAnimatedReaction(() => offset.value, (value) => { if (onTop.value) chatCardOffset.value = reduced ? 1 : value; }, [offset, onTop, reduced]);
  // The screen inside hears "landed" a couple of frames before the spring ends (its heavier setup then lands on the
  // card's last ~1.5%, and whatever it reveals on landing is not held back by the spring's tail).
  const landSent = useSharedValue(false);
  useAnimatedReaction(() => offset.value <= CARD_LANDED_AT && !leaving.value, (near) => {
    if (near && !landSent.value) { landSent.value = true; scheduleOnRN(land); }
  }, [offset, leaving, landSent]);

  useLayoutEffect(() => {
    if (!PAGER) { land(); return; }
    cardOwner = owner;
    chatCardOffset.value = 1;
    // Started before the first paint, so the tap's very next frame is already moving.
    offset.value = reducedRef.current
      ? withTiming(0, { duration: 160 }, (finished) => { if (finished) scheduleOnRN(land); })
      : withSpring(0, CARD_SPRING, (finished) => { if (finished) scheduleOnRN(land); });
    const offFocus = navigation.addListener('focus', () => { cardOwner = owner; onTop.value = true; chatCardOffset.value = reducedRef.current ? 1 : offset.value; });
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
      offset.value = cardExit(0, reducedRef.current, finish);
    });
    return () => {
      offFocus(); offBlur(); offRemove();
      if (cardOwner === owner) { cardOwner = null; cancelAnimation(chatCardOffset); chatCardOffset.value = 1; }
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
  const scrim = useAnimatedStyle(() => ({ opacity: reduced ? 0 : .14 * (1 - offset.value) }));
  if (!PAGER) return <CardContext.Provider value={signal}>{children}</CardContext.Provider>;
  return <CardContext.Provider value={signal}>
    <GestureHandlerRootView pointerEvents={passThrough ? 'none' : 'auto'} style={styles.fill}>
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, scrim]} />
      <GestureDetector gesture={pan}>
        <Reanimated.View collapsable={false} style={[styles.fill, styles.card, slide]}>
          {children}
          <View pointerEvents="none" style={[styles.edge, styles.edgeLeft]}>
            <LinearGradient colors={['rgba(17,17,15,0)', 'rgba(17,17,15,0.10)']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
          </View>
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
  edgeRight: { right: -18 },
  edgeLeft: { left: -18 },
  edgeTop: { position: 'absolute', left: 0, right: 0, top: -16, height: 16 },
});
