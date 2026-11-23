import { forwardRef, useEffect, useState, type Ref } from 'react';
import { AccessibilityInfo, FlatList, Platform, TurboModuleRegistry, type FlatListProps } from 'react-native';
import type { Moment } from '../lib/moments';

export type MomentPagerHandle = { scrollToOffset: (options: { offset: number; animated?: boolean }) => void };
export type MomentPagerProps = FlatListProps<Moment> & { pageHeight: number; headerHeight: number; enabled: boolean; reduced: boolean; onSwipeStart: () => void };

// Keep older installed binaries usable without importing missing native view managers.
const NativePager = Platform.OS !== 'web' && TurboModuleRegistry.get('ReanimatedModule') && TurboModuleRegistry.get('WorkletsModule') && TurboModuleRegistry.get('RNGestureHandlerModule')
  ? (require('./MomentFeedPagerNative') as typeof import('./MomentFeedPagerNative')).MomentFeedPagerNative : null;

export const MomentFeedPager = forwardRef<MomentPagerHandle, MomentPagerProps>(function MomentFeedPager(props, ref) {
  const [screenReader, setScreenReader] = useState(true);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isScreenReaderEnabled().then((value) => { if (mounted) setScreenReader(value); }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setScreenReader);
    return () => { mounted = false; subscription.remove(); };
  }, []);
  if (NativePager && !screenReader) return <NativePager {...props} ref={ref} />;
  const { pageHeight, headerHeight: _headerHeight, enabled, reduced: _reduced, onSwipeStart, ...listProps } = props;
  return <FlatList keyboardShouldPersistTaps="handled" {...listProps} ref={ref as Ref<FlatList<Moment>>} scrollEnabled={enabled} snapToInterval={pageHeight} disableIntervalMomentum decelerationRate="normal" onScrollBeginDrag={onSwipeStart} />;
});
