import { useEffect } from 'react';
import Reanimated, { cancelAnimation, Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

export function MomentUploadProgressNative({ progress }: { progress: number }) {
  const amount = useSharedValue(0);
  useEffect(() => {
    amount.value = withTiming(progress, { duration: 240, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System });
    return () => cancelAnimation(amount);
  }, [amount, progress]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: amount.value }] }));
  return <Reanimated.View style={[{ flex: 1, backgroundColor: '#D6ECD9', borderRadius: 99, transformOrigin: 'left center' }, style]} />;
}
