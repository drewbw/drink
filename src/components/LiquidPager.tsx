import { useCallback, useEffect, useReducer, useRef, type ReactNode } from 'react';
import { StyleSheet, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useReducedMotion } from '../lib/motionPreferences';

/** Soft and slightly underdamped: the pane glides in and lands with a hint of give. */
const PANE_SPRING = { damping: 21, stiffness: 190, mass: .9 };
const HEIGHT_SPRING = { damping: 24, stiffness: 210, mass: .9, overshootClamping: true };
/** How far a pane travels, as a share of the pager width. */
const TRAVEL = .42;

type Leaving = { key: string; node: ReactNode; dir: number };

export type TabSwapProps = {
  /** Index of the selected tab. Moving to a higher index slides content left; a lower index slides it right. */
  index: number;
  /** Optional identity for the pane; defaults to the index. */
  transitionKey?: string | number;
  children: ReactNode;
  /**
   * Fill the parent (flex: 1) instead of sizing to the content. Use it when the panes are scroll
   * views inside a bounded box; otherwise the pager animates its height between panes.
   */
  fill?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * Liquid content swap for segmented tabs. When `index` changes, the old pane slides out in the
 * direction of travel while the new pane slides in from the other side on a soft spring, with a
 * slight scale and fade. Both panes keep their React identity, so a leaving scroll view keeps its
 * offset instead of remounting. Reduced motion swaps instantly.
 */
export function TabSwap({ index, transitionKey, children, fill, style }: TabSwapProps) {
  const reduced = useReducedMotion();
  const key = String(transitionKey ?? index);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const state = useRef({ key, index, dir: 0, children: children as ReactNode, leaving: [] as Leaving[] });
  const s = state.current;
  if (s.key !== key) {
    const dir = Math.sign(index - s.index) || 1;
    // Keep at most one older pane in flight so rapid taps never stack up views.
    s.leaving = reduced ? [] : [...s.leaving.filter((item) => item.key !== key && item.key !== s.key).slice(-1), { key: s.key, node: s.children, dir }];
    s.dir = reduced ? 0 : dir;
    s.key = key; s.index = index;
  }
  s.children = children;
  const width = useSharedValue(0);
  const height = useSharedValue(-1);
  const measured = useRef(-1);
  const animating = s.leaving.length > 0;

  const done = useCallback((leftKey: string) => {
    const current = state.current;
    const next = current.leaving.filter((item) => item.key !== leftKey);
    if (next.length === current.leaving.length) return;
    current.leaving = next;
    rerender();
  }, []);
  const onPaneHeight = useCallback((next: number) => {
    if (fill) return;
    const previous = measured.current;
    measured.current = next;
    cancelAnimation(height);
    // The frame always carries the current pane's height, so a swap starts locked to the old pane
    // and springs to the new one. Outside a swap it follows the content directly.
    if (state.current.leaving.length && previous >= 0 && !reduced) height.value = withSpring(next, HEIGHT_SPRING);
    else height.value = next;
  }, [fill, height, reduced]);
  const frame = useAnimatedStyle(() => (fill ? {} : { height: height.value < 0 ? undefined : height.value }));
  const onLayout = useCallback((event: LayoutChangeEvent) => { width.value = event.nativeEvent.layout.width; }, [width]);

  const panes: { key: string; node: ReactNode; role: 'in' | 'out'; dir: number }[] = [
    ...s.leaving.map((item) => ({ ...item, role: 'out' as const })),
    { key: s.key, node: children, role: 'in' as const, dir: s.dir },
  ];
  return <Reanimated.View onLayout={onLayout} style={[fill && styles.fill, animating && styles.clip, style, frame]}>
    {panes.map((pane) => <Pane key={pane.key} paneKey={pane.key} role={pane.role} dir={pane.dir} fill={Boolean(fill)} width={width} onDone={done} onHeight={pane.role === 'in' ? onPaneHeight : undefined}>{pane.node}</Pane>)}
  </Reanimated.View>;
}

/** Alias for screens that read better as a pager. */
export const LiquidPager = TabSwap;

function Pane({ paneKey, role, dir, fill, width, onDone, onHeight, children }: { paneKey: string; role: 'in' | 'out'; dir: number; fill: boolean; width: SharedValue<number>; onDone: (key: string) => void; onHeight?: (height: number) => void; children: ReactNode }) {
  // -1..1: 0 is resting in place; positive sits to the right, negative to the left.
  const x = useSharedValue(role === 'in' ? dir : 0);
  useEffect(() => {
    if (role === 'in') {
      x.value = dir === 0 && x.value === 0 ? 0 : withSpring(0, PANE_SPRING);
      return;
    }
    let settled = false;
    const finish = () => { if (settled) return; settled = true; onDone(paneKey); };
    x.value = withSpring(-dir, { ...PANE_SPRING, overshootClamping: true }, (finished) => { if (finished) scheduleOnRN(finish); });
    // A cancelled spring must never strand an invisible pane over the content.
    const timer = setTimeout(finish, 900);
    return () => clearTimeout(timer);
  }, [dir, onDone, paneKey, role, x]);
  const motion = useAnimatedStyle(() => {
    const away = Math.min(1, Math.abs(x.value));
    return {
      opacity: Math.max(0, 1 - away * 1.35),
      transform: [{ translateX: x.value * width.value * TRAVEL }, { scale: 1 - away * .035 }],
    };
  });
  const out = role === 'out';
  return <Reanimated.View
    pointerEvents={out ? 'none' : 'auto'}
    accessibilityElementsHidden={out}
    importantForAccessibility={out ? 'no-hide-descendants' : 'auto'}
    onLayout={onHeight ? (event) => onHeight(event.nativeEvent.layout.height) : undefined}
    style={[out ? (fill ? StyleSheet.absoluteFill : styles.leaving) : fill && styles.fill, motion]}>
    {children}
  </Reanimated.View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clip: { overflow: 'hidden' },
  leaving: { position: 'absolute', top: 0, left: 0, right: 0 },
});
