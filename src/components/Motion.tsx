import { useEffect, useRef, type PropsWithChildren, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  type PressableProps,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

const reducedMotionPreference = AccessibilityInfo.isReduceMotionEnabled();

type EntranceProps = PropsWithChildren<{
  delay?: number;
  distance?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}>;

export function Entrance({ children, delay = 0, distance = 18, duration = 460, style }: EntranceProps) {
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let alive = true;
    void reducedMotionPreference.then((reduced) => {
      if (!alive) return;
      if (reduced) {
        progress.setValue(1);
        return;
      }
      Animated.timing(progress, {
        toValue: 1,
        delay,
        duration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    });
    return () => {
      alive = false;
      progress.stopAnimation();
    };
  }, [delay, duration, progress]);

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) },
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [.985, 1] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

type SpringPressableProps = Omit<PressableProps, 'children' | 'style'> & {
  children: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
  scaleTo?: number;
  style?: StyleProp<ViewStyle>;
};

export function SpringPressable({ children, containerStyle, onPressIn, onPressOut, scaleTo = .975, style, ...props }: SpringPressableProps) {
  const scale = useRef(new Animated.Value(1)).current;

  const spring = (toValue: number) => {
    Animated.spring(scale, {
      toValue,
      damping: 16,
      stiffness: 260,
      mass: .55,
      useNativeDriver: true,
    }).start();
  };

  return (
    <Animated.View style={[styles.container, containerStyle, { transform: [{ scale }] }]}>
      <Pressable
        {...props}
        onPressIn={(event) => {
          spring(scaleTo);
          onPressIn?.(event);
        }}
        onPressOut={(event) => {
          spring(1);
          onPressOut?.(event);
        }}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({ container: { alignSelf: 'stretch' } });
