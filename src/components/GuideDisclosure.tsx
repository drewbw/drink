import { useEffect, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { LIQUID } from '../lib/liquid';
import { useReducedMotion } from '../lib/motionPreferences';

/**
 * A liquid fold: the height springs to the measured content (a soft ~4% overshoot, settled fast)
 * and the content fades with it. Children mount on first open and then stay, so closing keeps the
 * text in place while it folds away.
 */
export function SpringDisclosure({ open, children }: { open: boolean; children: ReactNode }) {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  const [measured, setMeasured] = useState(0);
  const height = useSharedValue(0);
  const full = useSharedValue(1);

  useEffect(() => { if (open) setMounted(true); }, [open]);
  useEffect(() => {
    const target = open ? measured : 0;
    full.value = Math.max(1, measured);
    height.value = reduced ? withTiming(target, { duration: 0 }) : withSpring(target, LIQUID.sheet);
  }, [full, height, measured, open, reduced]);

  const frame = useAnimatedStyle(() => ({ height: Math.max(0, height.value) }));
  const fade = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, height.value / full.value)) }));

  return (
    <Reanimated.View
      accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
      pointerEvents={open ? 'auto' : 'none'}
      style={[{ overflow: 'hidden' }, frame]}
    >
      <Reanimated.View
        onLayout={(event) => setMeasured(Math.ceil(event.nativeEvent.layout.height))}
        style={[{ position: 'absolute', top: 0, left: 0, right: 0 }, fade]}
      >
        {mounted ? children : null}
      </Reanimated.View>
    </Reanimated.View>
  );
}

/** A chevron that springs between pointing down (closed) and up (open). */
export function SpringChevron({ open, color, size = 18, style }: { open: boolean; color: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    turn.value = reduced ? withTiming(open ? 1 : 0, { duration: 0 }) : withSpring(open ? 1 : 0, LIQUID.thumb);
  }, [open, reduced, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  return (
    <View style={style}>
      <Reanimated.View style={spin}><Ionicons color={color} name="chevron-down" size={size} /></Reanimated.View>
    </View>
  );
}
