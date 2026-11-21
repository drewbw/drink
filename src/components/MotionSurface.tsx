import { forwardRef, type ReactNode } from 'react';
import { Pressable, View, type ViewInstance, type ViewProps } from 'react-native';
import { nativeMotionAvailable } from '../lib/nativeMotion';

export type MotionSurfaceProps = ViewProps & { children?: ReactNode; pressable?: boolean; animateLayout?: boolean };
const NativeSurface = nativeMotionAvailable
  ? (require('./MotionSurfaceNative') as typeof import('./MotionSurfaceNative')).MotionSurfaceNative : null;

/** Native size/position transitions run on the UI thread, with no JS work per frame. */
export const MotionSurface = forwardRef<ViewInstance, MotionSurfaceProps>(function MotionSurface({ pressable = false, animateLayout = true, ...props }, ref) {
  if (NativeSurface) return <NativeSurface {...props} pressable={pressable} animateLayout={animateLayout} ref={ref} />;
  const Surface = pressable ? Pressable : View;
  return <Surface {...props} ref={ref} />;
});
