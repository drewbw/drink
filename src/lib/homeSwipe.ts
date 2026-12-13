import { Platform, useWindowDimensions } from 'react-native';
import { cancelAnimation, makeMutable, useSharedValue, withSpring } from 'react-native-reanimated';
import { usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';

/**
 * Mix · Home · Moments as one pager (Android), finger-driven from end to end.
 *
 * The three are panels of one strip inside the Home screen (HomeScreen's HomeStrip, lib/pagerStrip): Mix just off
 * the left edge of Home, Moments just off the right. Each side panel's position is a shared value the finger writes
 * directly on the UI thread, and a spring carries on from the finger's own velocity when it lifts. A touch grabs the
 * strip wherever it is, mid-spring included, and moves it in whichever direction the finger goes, straight through
 * Home to the far panel if it keeps going. Nothing is opened, closed or rebuilt along the way, so Home → Mix → Home
 * → Moments can be swiped as fast as a hand can move.
 * iOS keeps Mix and Moments as routes with the system push (and the short commit-then-push below).
 */
export const PAGER = Platform.OS === 'android';

export const SWIPE = {
  /** Horizontal travel before the swipe claims the touch. */
  activate: 10,
  /** Vertical travel that hands the touch back to scrolling. */
  fail: 14,
  /** iOS: travel that commits mid-drag, without waiting for the finger to lift. */
  commit: 22,
  /** A release this fast (px/s) toward a page always goes on to it (and this fast away always comes back). */
  flick: 320,
  /** iOS: smallest travel a flick needs, so a tap with jitter never navigates. */
  flickMin: 8,
  /** iOS: how far the dragged page keeps gliding after commit, under the native slide. */
  glide: 44,
  /** iOS: matches the native slide, so the glide and the push finish together. */
  exitMs: 200,
  /** Android: share of a page past which a slow release goes on to it. */
  halfway: .35,
} as const;

/** A soft, slightly under-damped return for a swipe that didn't commit: settles, never snaps. */
export const SWIPE_RETURN_SPRING = { damping: 19, stiffness: 230, mass: .8 } as const;

/** Whether a release (not yet committed) should still go: a quick flick in the drag's direction (iOS). */
export function swipeCommitsOnRelease(dx: number, vx: number) {
  'worklet';
  return Math.abs(dx) >= SWIPE.commit || (Math.abs(dx) >= SWIPE.flickMin && Math.abs(vx) >= SWIPE.flick && Math.sign(vx) === Math.sign(dx));
}

export type SidePage = 'MyBar' | 'Moments';
export function isSidePage(name: string): name is SidePage {
  return name === 'MyBar' || name === 'Moments';
}

/** Where each page sits: 0 = fully on screen, 1 = fully off its side (My Bar left, Moments right). */
export const myBarOffset = makeMutable(1);
export const momentsOffset = makeMutable(1);
/** -1: the page lives off the left edge; 1: off the right. */
export const PAGE_SIDE: Record<SidePage, -1 | 1> = { MyBar: -1, Moments: 1 };
/**
 * Every settle of a page: critically damped (ratio 1.0) and clamped, so it carries on from the finger's speed and
 * never overshoots the edge. Half way in ~55ms, 90% in ~130ms, done in ~240ms from rest (a flick lands sooner).
 * Nothing waits on it: a new touch grabs the page wherever the spring has got to.
 */
export const PAGE_SPRING = { stiffness: 900, damping: 60, mass: 1, overshootClamping: true, energyThreshold: 2e-5 } as const;

/** Whether a release should go through. `progress` 0..1 toward the destination, `velocity` px/s toward it. */
export function pageCommits(progress: number, velocity: number) {
  'worklet';
  if (velocity >= SWIPE.flick) return true;
  if (velocity <= -SWIPE.flick) return false;
  return progress >= SWIPE.halfway;
}

/** Told whenever a page comes to rest, on screen (true) or off it (the Android strip tracks the showing panel). */
export const pageRestListeners = new Set<(name: SidePage, onScreen: boolean) => void>();

/** Told the moment a swipe is let go with where the pager is headed: -1 Mix, 0 Home, 1 Moments. */
export const pagerReleaseListeners = new Set<(target: -1 | 0 | 1) => void>();
function pagerReleased(target: -1 | 0 | 1) {
  pagerReleaseListeners.forEach((listener) => listener(target));
}

/** Told when a finger takes hold of the pager. */
export const pagerGrabListeners = new Set<() => void>();
function pagerGrabbed() {
  pagerGrabListeners.forEach((listener) => listener());
}

/** A page came to rest fully on screen. */
function pageLanded(name: SidePage) {
  pageRestListeners.forEach((listener) => listener(name, true));
}
/** A page came to rest fully off screen. */
function pageSettledOff(name: SidePage) {
  pageRestListeners.forEach((listener) => listener(name, false));
}

/** Swipes between Home, My Bar and Moments have no haptic (by request). Kept as a no-op for callers. */
export function swipeTick() {}

let quietUntil = 0;
/** No route-change sound for a moment (a Mix / Moments link redirecting into the strip). */
export function pageTransitionIsQuiet() {
  return Date.now() < quietUntil;
}
export function quietPageTransition(ms = 600) { quietUntil = Date.now() + ms; }

/** Springs one page to rest (0 on screen, 1 off) from `velocity` (offset units per second) and reports where it ended. */
function settlePage(name: SidePage, target: 0 | 1, velocity: number) {
  'worklet';
  const offset = name === 'MyBar' ? myBarOffset : momentsOffset;
  if (Math.abs(offset.value - target) < 1e-4 && velocity === 0) {
    offset.value = target;
    scheduleOnRN(target === 0 ? pageLanded : pageSettledOff, name);
    return;
  }
  offset.value = withSpring(target, { ...PAGE_SPRING, velocity }, (finished) => {
    // Interrupted (a new touch grabbed it): that touch settles it again when it lets go.
    if (finished) scheduleOnRN(target === 0 ? pageLanded : pageSettledOff, name);
  });
}

/**
 * The strip's pan. Position p runs from -1 (Mix) through 0 (Home) to 1 (Moments) and is read straight from the two
 * panels' offsets when the touch is claimed, so a grab never jumps, whatever is in flight. The finger moves p 1:1; on
 * release it goes to the next panel in the direction of a flick, or past SWIPE.halfway of the way to it, else back,
 * carrying the finger's speed.
 */
export function usePagerPan({ enabled = true, activeOffsetX }: { enabled?: boolean; activeOffsetX: [number, number] }) {
  const { width } = useWindowDimensions();
  const active = useSharedValue(false);
  const start = useSharedValue(0);
  const grabX = useSharedValue(0);
  const lastX = useSharedValue(0);
  const position = useSharedValue(0);

  const drag = (translationX: number) => {
    'worklet';
    lastX.value = translationX;
    const p = Math.min(1, Math.max(-1, start.value - (translationX - grabX.value) / width));
    position.value = p;
    myBarOffset.value = p < 0 ? 1 + p : 1;
    momentsOffset.value = p > 0 ? 1 - p : 1;
  };

  const settle = (velocityX: number) => {
    'worklet';
    if (!active.value) return;
    active.value = false;
    const p = position.value;
    const below = Math.max(-1, Math.floor(p));
    const above = Math.min(1, Math.ceil(p));
    // px/s toward Moments (a finger moving left).
    const toward = -velocityX;
    let target = below;
    if (below !== above) {
      if (toward >= SWIPE.flick) target = above;
      else if (toward <= -SWIPE.flick) target = below;
      else {
        const into = p - below;
        // Which way the swipe went: since the grab, or (barely moved since) the whole touch, activation slop included.
        const moved = Math.abs(p - start.value) > .02 ? p - start.value : -lastX.value;
        target = moved > 0 ? (into >= SWIPE.halfway ? above : below)
          : moved < 0 ? (1 - into >= SWIPE.halfway ? below : above)
          : (into >= .5 ? above : below);
      }
    }
    scheduleOnRN(pagerReleased, target as -1 | 0 | 1);
    // Page widths per second; only the page the pager is currently inside carries the finger's speed.
    const speed = toward / width;
    settlePage('MyBar', target < 0 ? 0 : 1, p < 0 ? speed : 0);
    settlePage('Moments', target > 0 ? 0 : 1, p > 0 ? -speed : 0);
  };

  return usePanGesture({
    enabled,
    activeOffsetX,
    failOffsetY: [-SWIPE.fail, SWIPE.fail],
    maxPointers: 1,
    cancelsJSResponder: true,
    onActivate: (event) => {
      // Caught mid-spring: stop it right where it is.
      cancelAnimation(myBarOffset);
      cancelAnimation(momentsOffset);
      const p = (myBarOffset.value - 1) + (1 - momentsOffset.value);
      start.value = p;
      position.value = p;
      grabX.value = event.translationX;
      lastX.value = event.translationX;
      active.value = true;
      scheduleOnRN(pagerGrabbed);
    },
    onUpdate: (event) => {
      if (active.value) drag(event.translationX);
    },
    onDeactivate: (event) => {
      if (!active.value) return;
      drag(event.translationX);
      // A system-cancelled touch settles by where it got to, not by its speed.
      settle(event.canceled ? 0 : event.velocityX);
    },
    onFinalize: () => {
      if (active.value) settle(0);
    },
  });
}

/**
 * Android: the card (CardPage, e.g. a profile) on top. 0 = the card fully on screen, 1 = off the right edge.
 * Only the card that is currently on top writes it; Home reads it to drift back behind the card (parallax).
 */
export const cardOffset = makeMutable(1);
/** How far the screen under a card drifts left as the card covers it (iOS push parallax). */
export const CARD_PARALLAX = .3;
/**
 * Every move of a card (CardPage: a profile): arriving, leaving, and settling back after a let-go
 * edge swipe. Critically damped (ratio ~1.01) and clamped, so it starts fast, lands smoothly and never overshoots:
 * half way in ~65ms, 90% in ~150ms, and the energy cut-off ends it ~3px short of rest at ~250ms instead of crawling
 * through an invisible tail. The same spring takes the card out, so leaving is the exact reverse of arriving (moving
 * from its very first frame, unlike an ease-in), and it carries on from the finger's speed on a release.
 */
export const CARD_SPRING = { stiffness: 800, damping: 57, mass: 1, overshootClamping: true, energyThreshold: 1.2e-4 } as const;
/** A card tells its screen it has landed once this close to rest (~1.5% of the width: its last 2-3 frames). */
export const CARD_LANDED_AT = .015;
/** Android: whether a card sits directly over Home (set by Home as it loses focus), so Home drifts back under it. */
export const homeUnderCard = makeMutable(false);
/** Width of the left-edge strip that starts a swipe back on a card. */
export const CARD_EDGE = 28;
