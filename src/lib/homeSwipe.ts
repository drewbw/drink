import { Platform } from 'react-native';
import { makeMutable } from 'react-native-reanimated';

/**
 * Home <-> Messages / Moments, as one continuous, finger-driven motion (Android).
 *
 * Messages lives just off the left edge of Home and Moments just off the right. Both routes are presented as
 * transparent modals with no native animation, so Home stays drawn underneath and nothing native ever takes
 * over mid-gesture: the page's position is one shared value that the finger writes directly (UI thread), and
 * a spring carries on from the finger's own velocity when it lifts. Opening (Home's swipe or a button) and
 * leaving (the page's swipe, its back arrow, the system back) all move that same value, so there is never a
 * handoff, a jump or a change of speed. iOS keeps its system push (and the short commit-then-push below).
 */
export const PAGER = Platform.OS === 'android';

export const SWIPE = {
  /** Horizontal travel before the swipe claims the touch. */
  activate: 10,
  /** Vertical travel that hands the touch back to scrolling. */
  fail: 14,
  /** iOS: travel that commits mid-drag, without waiting for the finger to lift. */
  commit: 28,
  /** A release this fast (px/s) toward the destination always commits (and this fast away always cancels). */
  flick: 420,
  /** iOS: smallest travel a flick needs, so a tap with jitter never navigates. */
  flickMin: 8,
  /** iOS: how far the dragged page keeps gliding after commit, under the native slide. */
  glide: 44,
  /** iOS: matches the native slide, so the glide and the push finish together. */
  exitMs: 200,
  /** Android: share of the width past which a slow release commits. */
  halfway: .38,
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

export type SidePage = 'Chats' | 'Moments';

/** Where each page sits: 0 = fully on screen, 1 = fully off its side (Messages left, Moments right). */
export const chatsOffset = makeMutable(1);
export const momentsOffset = makeMutable(1);
export const pageOffset: Record<SidePage, typeof chatsOffset> = { Chats: chatsOffset, Moments: momentsOffset };
/** -1: the page lives off the left edge; 1: off the right. */
export const PAGE_SIDE: Record<SidePage, -1 | 1> = { Chats: -1, Moments: 1 };
/** How far Home drifts the other way as a page covers it (iOS-style parallax). */
export const PARALLAX = .28;
/** Critically damped and clamped: picks up the release velocity, never overshoots the edge, ~280ms. */
// energyThreshold: the spring reports done once within ~0.4% of the travel (about 1.5px), instead of crawling
// through an invisible ~250ms tail; the route only pops (and Home only takes touches again) when it reports done.
export const PAGE_SPRING = { stiffness: 600, damping: 49, mass: 1, overshootClamping: true, energyThreshold: 2e-5 } as const;

/** Whether a release should go through. `progress` 0..1 toward the destination, `velocity` px/s toward it. */
export function pageCommits(progress: number, velocity: number) {
  'worklet';
  if (velocity >= SWIPE.flick) return true;
  if (velocity <= -SWIPE.flick) return false;
  return progress >= SWIPE.halfway;
}

/**
 * JS-side handshake between Home's drag and the page it opens. Home navigates the moment the drag starts
 * ('driving'), so the page is mounted under the finger; if the drag is let go short, the page is told to
 * leave ('cancelled') and closes itself, straight away or as soon as it has mounted.
 */
export const pagePhase: Record<SidePage, 'idle' | 'driving' | 'cancelled'> = { Chats: 'idle', Moments: 'idle' };
export const pageClosers: Partial<Record<SidePage, () => void>> = {};
export function cancelPage(name: SidePage) {
  pagePhase[name] = 'cancelled';
  pageClosers[name]?.();
}

/** Swipes between Home, Moments and Messages have no haptic (by request). Kept as a no-op for callers. */
export function swipeTick() {}

let quietUntil = 0;
/** No route-change sound while a swipe is opening a page, or as a let-go swipe puts it away again. */
export function pageTransitionIsQuiet() {
  return pagePhase.Chats !== 'idle' || pagePhase.Moments !== 'idle' || Date.now() < quietUntil;
}
export function quietPageTransition(ms = 600) { quietUntil = Date.now() + ms; }

/**
 * Android: the conversation card (CardPage) over Messages. 0 = the card fully on screen, 1 = off the right edge.
 * Only the card that is currently on top writes it; Messages reads it to drift back behind the card (parallax).
 */
export const chatCardOffset = makeMutable(1);
/** How far the screen under a card drifts left as the card covers it (iOS push parallax). */
export const CARD_PARALLAX = .3;
/**
 * Every move of a card (CardPage: a conversation, a profile): arriving, leaving, and settling back after a let-go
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
