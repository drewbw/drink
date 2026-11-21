import { forwardRef, useContext } from 'react';
import { Pressable, type ViewInstance } from 'react-native';
import Reanimated, { Easing, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import type { MotionSurfaceProps } from './MotionSurface';
import { ModalTransitionContext } from '../lib/modalTransition';

export const SURFACE_LAYOUT = LinearTransition.duration(280).easing(Easing.bezier(.22, 1, .36, 1)).reduceMotion(ReduceMotion.System);
const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);

export const MotionSurfaceNative = forwardRef<ViewInstance, MotionSurfaceProps>(function MotionSurfaceNative({ pressable, animateLayout = true, ...props }, ref) {
  const transitioning = useContext(ModalTransitionContext);
  const layout = animateLayout && !transitioning ? SURFACE_LAYOUT : undefined;
  if (pressable) return <AnimatedPressable {...props} ref={ref} collapsable={false} layout={layout} />;
  return <Reanimated.View {...props} ref={ref} collapsable={false} layout={layout} />;
});
