import { Platform, useWindowDimensions } from 'react-native';
import { cancelAnimation, makeMutable, useSharedValue, withSpring } from 'react-native-reanimated';
import { usePanGesture } from 'react-native-gesture-handler';
import { scheduleOnRN } from 'react-native-worklets';

/**
 * Mix · Home · Moments as one pager (Android), finger-driven from end to end.
 *
 * Mix (the 'MyBar' route) lives just off the left edge of Home and Moments just off the right. Both routes are
 * transparent modals with no native animation, so Home stays drawn underneath and nothing native ever takes over:
 * each page's position is a shared value the finger writes directly on the UI thread, and a spring carries on from
 * the finger's own velocity when it lifts.
 *
 * Every pan in the pager (Home's, Mix's and Moments' own) runs the same model (usePagerPan): a touch grabs the pager
 * wherever it is, mid-spring included, and moves it from there in whichever direction the finger goes, straight
 * through Home to the far page if it keeps going. Nothing waits for a spring to finish or for a route to change, so
 * Home → Mix → Home → Moments can be swiped as fast as a hand can move. Routes follow the motion from the JS thread:
 * a page's route is opened the moment the finger starts revealing it, and taken out again (parked as a preloaded
 * route, still mounted, see SwipePage) once it has settled off screen with no finger on the pager.
 * iOS keeps its system push (and the short commit-then-push below).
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

/** 0..1 drag progress toward the commit point (iOS). */
export function swipeProgress(dx: number) {
  'worklet';
  return Math.min(1, Math.abs(dx) / SWIPE.commit);
}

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
export const pageOffset: Record<SidePage, typeof momentsOffset> = { MyBar: myBarOffset, Moments: momentsOffset };
/** -1: the page lives off the left edge; 1: off the right. */
export const PAGE_SIDE: Record<SidePage, -1 | 1> = { MyBar: -1, Moments: 1 };
/** A finger is on the pager (any of its pans is active). Routes are never taken out from under it. */
export const pagerHeld = makeMutable(false);
/**
 * A page sliding itself out ahead of a held removal (back arrow, system back, a tap on Home). The pager leaves it
 * alone (it can't be grabbed back, it is about to go), but still moves the other page, so Moments can be swiped in
 * while Mix is still on its way out.
 */
export const pageLeaving: Record<SidePage, typeof pagerHeld> = { MyBar: makeMutable(false), Moments: makeMutable(false) };
/**
 * The routes above Home are only Mix / Moments, so a page's own swipe may carry on through Home to the other page.
 * False while a page was opened over some other screen: then it only ever moves itself. Kept by Home.
 */
export const pagerLinked = makeMutable(true);
/** How far Home drifts the other way as a page covers it (iOS-style parallax). */
export const PARALLAX = .28;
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

/**
 * JS-side state of each page's route, as the pager left it:
 *  - 'driving': a swipe opened it and it hasn't settled yet (it must not animate itself in when it mounts);
 *  - 'cancelled': it settled off screen and still has to go: a swipe that let go before it ever landed (it leaves,
 *    quietly, straight away or the moment it has mounted), or a page waiting under the other one to be parked with it;
 *  - 'idle': anything else.
 * Route-change sounds are muted only while a page is 'driving'.
 */
export const pagePhase: Record<SidePage, 'idle' | 'driving' | 'cancelled'> = { MyBar: 'idle', Moments: 'idle' };
/** Each mounted page's way out once it has settled off screen (registered by SwipePage while its route is in the stack). */
export const pageClosers: Partial<Record<SidePage, () => void>> = {};

/** A page came to rest fully on screen. */
export function pageLanded(name: SidePage) {
  pagePhase[name] = 'idle';
}
/** A page came to rest fully off screen: its route can go (the page checks it is still off and nobody holds it). */
export function pageSettledOff(name: SidePage) {
  if (pagePhase[name] === 'driving') pagePhase[name] = 'cancelled';
  pageClosers[name]?.();
}

/** Swipes between Home, My Bar and Moments have no haptic (by request). Kept as a no-op for callers. */
export function swipeTick() {}

let quietUntil = 0;
/** No route-change sound while a swipe is opening a page, or as a let-go swipe puts it away again. */
export function pageTransitionIsQuiet() {
  return pagePhase.MyBar === 'driving' || pagePhase.Moments === 'driving' || Date.now() < quietUntil;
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
 * The pager's pan, for Home and for each page. Position p runs from -1 (Mix) through 0 (Home) to 1 (Moments) and
 * is read straight from the two pages' offsets when the touch is claimed, so a grab never jumps, whatever is in
 * flight. The finger moves p 1:1; on release it goes to the next page in the direction of a flick, or past
 * SWIPE.halfway of the way to it, else back, carrying the finger's speed.
 * `open` runs (JS) the first time a drag starts revealing a page, so its route is in place under the finger.
 */
export function usePagerPan({ owner, enabled = true, activeOffsetX, open }: {
  /** Home moves both pages; a page moves itself, and the other page too while the pager is linked. */
  owner: 'Home' | SidePage;
  enabled?: boolean;
  activeOffsetX: [number, number];
  open: (name: SidePage) => void;
}) {
  const { width } = useWindowDimensions();
  const active = useSharedValue(false);
  const movesBar = useSharedValue(false);
  const movesMoments = useSharedValue(false);
  const start = useSharedValue(0);
  const grabX = useSharedValue(0);
  const lastX = useSharedValue(0);
  const position = useSharedValue(0);
  const opened = useSharedValue(0);

  const drag = (translationX: number) => {
    'worklet';
    lastX.value = translationX;
    // A page that has just started leaving on its own (system back mid-drag) is let go.
    if (movesBar.value && pageLeaving.MyBar.value) movesBar.value = false;
    if (movesMoments.value && pageLeaving.Moments.value) movesMoments.value = false;
    const lo = movesBar.value ? -1 : 0;
    const hi = movesMoments.value ? 1 : 0;
    const p = Math.min(hi, Math.max(lo, start.value - (translationX - grabX.value) / width));
    position.value = p;
    if (movesBar.value) {
      const bar = p < 0 ? 1 + p : 1;
      myBarOffset.value = bar;
      if (bar < 1 && !(opened.value & 1)) { opened.value = opened.value | 1; scheduleOnRN(open, 'MyBar'); }
    }
    if (movesMoments.value) {
      const moments = p > 0 ? 1 - p : 1;
      momentsOffset.value = moments;
      if (moments < 1 && !(opened.value & 2)) { opened.value = opened.value | 2; scheduleOnRN(open, 'Moments'); }
    }
  };

  const settle = (velocityX: number) => {
    'worklet';
    if (!active.value) return;
    active.value = false;
    pagerHeld.value = false;
    const p = position.value;
    const lo = movesBar.value ? -1 : 0;
    const hi = movesMoments.value ? 1 : 0;
    const below = Math.max(lo, Math.floor(p));
    const above = Math.min(hi, Math.ceil(p));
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
    // Page widths per second; only the page the pager is currently inside carries the finger's speed.
    const speed = toward / width;
    if (movesBar.value) settlePage('MyBar', target < 0 ? 0 : 1, p < 0 ? speed : 0);
    else if (!pageLeaving.MyBar.value && myBarOffset.value > .999) scheduleOnRN(pageSettledOff, 'MyBar');
    if (movesMoments.value) settlePage('Moments', target > 0 ? 0 : 1, p > 0 ? -speed : 0);
    else if (!pageLeaving.Moments.value && momentsOffset.value > .999) scheduleOnRN(pageSettledOff, 'Moments');
  };

  return usePanGesture({
    enabled,
    activeOffsetX,
    failOffsetY: [-SWIPE.fail, SWIPE.fail],
    maxPointers: 1,
    cancelsJSResponder: true,
    onActivate: (event) => {
      const leftBar = pageLeaving.MyBar.value;
      const leftMoments = pageLeaving.Moments.value;
      // Both pages on screen at once (a link opened one over the other): a page's swipe moves only itself.
      const stacked = !leftBar && !leftMoments && myBarOffset.value < .999 && momentsOffset.value < .999;
      const linked = owner === 'Home' || (pagerLinked.value && !stacked);
      const bar = (owner !== 'Moments' || linked) && !leftBar;
      const moments = (owner !== 'MyBar' || linked) && !leftMoments;
      movesBar.value = bar;
      movesMoments.value = moments;
      if (!bar && !moments) return;
      // Caught mid-spring: stop it right where it is.
      if (bar) cancelAnimation(myBarOffset);
      if (moments) cancelAnimation(momentsOffset);
      const p = (bar ? myBarOffset.value - 1 : 0) + (moments ? 1 - momentsOffset.value : 0);
      start.value = p;
      position.value = p;
      grabX.value = event.translationX;
      lastX.value = event.translationX;
      opened.value = 0;
      active.value = true;
      pagerHeld.value = true;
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
