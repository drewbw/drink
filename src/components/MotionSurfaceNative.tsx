import { forwardRef, useContext } from 'react';
import { Pressable, type ViewInstance } from 'react-native';
import Reanimated, { Easing, LinearTransition, ReduceMotion } from 'react-native-reanimated';
import type { MotionSurfaceProps } from './MotionSurface';
import { ModalTransitionContext, POPUP_LAYOUT_SPRING, PopupMotionContext } from '../lib/modalTransition';

export const SURFACE_LAYOUT = LinearTransition.duration(280).easing(Easing.bezier(.22, 1, .36, 1)).reduceMotion(ReduceMotion.System);
/** Inside an open pop-up, size changes settle on a soft spring instead (no visible overshoot). */
const POPUP_LAYOUT = LinearTransition.springify().damping(POPUP_LAYOUT_SPRING.damping).stiffness(POPUP_LAYOUT_SPRING.stiffness).mass(POPUP_LAYOUT_SPRING.mass).reduceMotion(ReduceMotion.System);
const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);

export const MotionSurfaceNative = forwardRef<ViewInstance, MotionSurfaceProps>(function MotionSurfaceNative({ pressable, animateLayout = true, ...props }, ref) {
  const transitioning = useContext(ModalTransitionContext);
  const popup = useContext(PopupMotionContext);
  const layout = animateLayout && !transitioning ? popup ? POPUP_LAYOUT : SURFACE_LAYOUT : undefined;
  if (pressable) return <AnimatedPressable {...props} ref={ref} collapsable={false} layout={layout} />;
  return <Reanimated.View {...props} ref={ref} collapsable={false} layout={layout} />;
});
