import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from '../lib/motionPreferences';

/** The caller commits the response first, then awaits exit before removing the row. */
export function AnimatedDecisionRow({ height, onDecision, children }: {
  height: number;
  onDecision: (accept: boolean, exit: () => Promise<void>) => Promise<void>;
  children: (respond: (accept: boolean) => void, pending: boolean) => ReactNode;
}) {
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const x = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  const rowHeight = useRef(new Animated.Value(height)).current;
  const measuredHeight = useRef(height);
  const [collapsing, setCollapsing] = useState(false);
  const locked = useRef(false);
  const mounted = useRef(true);
  const finish = useRef<(() => void) | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; x.stopAnimation(); opacity.stopAnimation(); rowHeight.stopAnimation(); finish.current?.(); finish.current = null; };
  }, [opacity, rowHeight, x]);
  const respond = (accept: boolean) => {
    if (locked.current) return;
    locked.current = true; setPending(true);
    const exit = () => new Promise<void>((resolve) => {
      if (!mounted.current || reduced) { resolve(); return; }
      finish.current = resolve;
      Animated.parallel([
        Animated.timing(x, { toValue: (accept ? 1 : -1) * (width + 24), duration: 320, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0, delay: 90, duration: 230, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (!finished || !mounted.current) { finish.current = null; resolve(); return; }
        rowHeight.setValue(measuredHeight.current);
        setCollapsing(true);
        Animated.timing(rowHeight, { toValue: 0, duration: 170, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(() => { finish.current = null; resolve(); });
      });
    });
    void onDecision(accept, exit).catch(() => undefined).finally(() => {
      locked.current = false;
      if (mounted.current) { x.setValue(0); opacity.setValue(1); setCollapsing(false); setPending(false); }
    });
  };
  return <Animated.View style={{ height: collapsing ? rowHeight : undefined, overflow: 'hidden' }}>
    <Animated.View style={{ opacity, transform: [{ translateX: x }] }}>
      <View onLayout={(event) => { measuredHeight.current = event.nativeEvent.layout.height; }}>{children(respond, pending)}</View>
    </Animated.View>
  </Animated.View>;
}
