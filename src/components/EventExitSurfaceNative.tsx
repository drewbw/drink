import { useEffect, useRef, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { colors } from '../theme';

export type EventExitSurfaceProps = {
  exiting: boolean;
  height: number;
  duration: number;
  curve: readonly [number, number, number, number];
  onExited: () => void;
  children: ReactNode;
};

export function EventExitSurfaceNative({ exiting, height, duration, curve, onExited, children }: EventExitSurfaceProps) {
  const progress = useSharedValue(0);
  const epoch = useRef(0);
  useEffect(() => {
    const current = ++epoch.current;
    if (!exiting) {
      progress.value = 0;
      return;
    }
    const finish = () => { if (epoch.current === current) onExited(); };
    progress.value = withTiming(1, { duration, easing: Easing.bezier(...curve) }, (finished) => {
      if (finished) scheduleOnRN(finish);
    });
    return () => { epoch.current++; cancelAnimation(progress); };
  }, [curve, duration, exiting, onExited, progress]);
  const motion = useAnimatedStyle(() => ({ transform: [{ translateY: progress.value * height }] }));
  return <Reanimated.View style={[styles.surface, motion]} pointerEvents={exiting ? 'none' : 'auto'}>{children}</Reanimated.View>;
}

const styles = StyleSheet.create({
  surface: { flex: 1, backgroundColor: colors.surface },
});
