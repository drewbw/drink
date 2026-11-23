import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View, type ListRenderItemInfo } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useDerivedValue, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { MOMENT_PAGE_RETURN_MS, MOMENT_PAGE_SETTLE_MS, momentReleaseSlope, momentSwipeOffset, momentSwipeTarget } from '../lib/momentPaging';
import { momentCubeHinge } from '../lib/momentCube';
import type { Moment } from '../lib/moments';
import type { MomentPagerHandle, MomentPagerProps } from './MomentFeedPager';

type MomentViewToken = Parameters<NonNullable<MomentPagerProps['onViewableItemsChanged']>>[0]['viewableItems'][number];
const SEPARATORS: ListRenderItemInfo<Moment>['separators'] = { highlight() {}, unhighlight() {}, updateProps() {} };
const PAGE_EASING = Easing.bezier(.22, .48, .26, 1);
const MomentCubeFace = memo(function MomentCubeFace({ index, height, position, reduced, interactive, children }: { index: number; height: number; position: SharedValue<number>; reduced: boolean; interactive: boolean; children: ReactNode }) {
  const poseValue = useDerivedValue(() => momentCubeHinge(index, position.value, height, reduced));
  const clip = useAnimatedStyle(() => ({ opacity: poseValue.value.opacity, transform: [{ translateY: poseValue.value.clipShift }] }));
  const unclip = useAnimatedStyle(() => ({ transform: [{ translateY: -poseValue.value.clipShift }] }));
  const face = useAnimatedStyle(() => {
    const pose = poseValue.value;
    return { transform: [
      { translateY: pose.hingeY },
      { perspective: Math.max(1000, height * 3) },
      { rotateX: `${pose.rotation}rad` },
      { translateY: -pose.pivotY },
    ] };
  });
  const shade = useAnimatedStyle(() => ({ opacity: poseValue.value.shade }));
  return <Reanimated.View pointerEvents={interactive ? 'auto' : 'none'} importantForAccessibility={interactive ? 'auto' : 'no-hide-descendants'} testID={`moment-cube-slot-${index}`} collapsable={false} style={[StyleSheet.absoluteFill, s.clip, clip]}>
    <Reanimated.View collapsable={false} style={[StyleSheet.absoluteFill, unclip]}>
      <Reanimated.View collapsable={false} style={[StyleSheet.absoluteFill, s.face, face]}>
        {children}
        <Reanimated.View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, s.shade, shade]} />
      </Reanimated.View>
    </Reanimated.View>
  </Reanimated.View>;
});

export const MomentFeedPagerNative = forwardRef<MomentPagerHandle, MomentPagerProps>(function MomentFeedPagerNative({ pageHeight, headerHeight, enabled, reduced, onSwipeStart, onRefresh, refreshing, data, renderItem, keyExtractor, onViewableItemsChanged, onEndReached }, ref) {
  const count = data?.length ?? 0;
  const position = useSharedValue(0);
  const start = useSharedValue(0);
  const translationStart = useSharedValue(0);
  const anchor = useSharedValue(0);
  const previousHeight = useSharedValue(pageHeight);
  const [windowIndex, setWindowIndex] = useState(0);
  const lastVisible = useRef<MomentViewToken | null>(null);
  const endReceipt = useRef('');
  const mounted = useRef(true);
  const moveWindow = useCallback((index: number) => { if (mounted.current) setWindowIndex(index); }, []);
  const landed = useCallback((index: number) => {
    if (!mounted.current || !data?.[index]) return;
    setWindowIndex(index);
    const item = data[index];
    const key = keyExtractor?.(item, index) ?? item.id;
    if (lastVisible.current?.key !== key) {
      const next = { item, key, index, isViewable: true };
      const changed = lastVisible.current ? [{ ...lastVisible.current, isViewable: false }, next] : [next];
      lastVisible.current = next;
      onViewableItemsChanged?.({ viewableItems: [next], changed });
    }
    if (index >= count - 2 && onEndReached) {
      const receipt = `${count}:${key}`;
      if (endReceipt.current !== receipt) { endReceipt.current = receipt; onEndReached({ distanceFromEnd: Math.max(0, count - 1 - index) * pageHeight }); }
    }
  }, [count, data, keyExtractor, onEndReached, onViewableItemsChanged, pageHeight]);
  const landedRef = useRef(landed);
  landedRef.current = landed;
  useEffect(() => {
    if (count) landedRef.current(Math.max(0, Math.min(count - 1, lastVisible.current?.index ?? 0)));
  }, [count]);
  const reset = useCallback((offset: number, animated: boolean) => {
    'worklet';
    cancelAnimation(position);
    const next = Math.max(0, Math.min(Math.max(0, count - 1) * pageHeight, offset));
    const index = Math.round(next / pageHeight);
    anchor.value = index;
    scheduleOnRN(moveWindow, index);
    if (animated && !reduced) {
      position.value = withTiming(next, { duration: MOMENT_PAGE_SETTLE_MS, easing: PAGE_EASING }, finished => {
        if (finished) scheduleOnRN(landed, index);
      });
    } else { position.value = next; scheduleOnRN(landed, index); }
  }, [anchor, count, pageHeight, position, reduced, moveWindow, landed]);
  useImperativeHandle(ref, () => ({ scrollToOffset: ({ offset, animated }) => scheduleOnUI(reset, offset, animated === true) }), [reset]);
  useEffect(() => {
    scheduleOnUI(() => {
      'worklet';
      const max = Math.max(0, count - 1) * pageHeight;
      if (previousHeight.value !== pageHeight || position.value > max || !enabled) {
        const index = Math.max(0, Math.min(count - 1, Math.round(position.value / previousHeight.value)));
        cancelAnimation(position);
        position.value = index * pageHeight;
        anchor.value = index;
        scheduleOnRN(landed, index);
      }
      previousHeight.value = pageHeight;
    });
  }, [anchor, count, enabled, pageHeight, position, previousHeight, landed]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; scheduleOnUI(() => { 'worklet'; cancelAnimation(position); }); }; }, [position]);
  const gesture = usePanGesture({
    enabled, activeOffsetY: [-9, 9], failOffsetX: [-24, 24], maxPointers: 1, cancelsJSResponder: true,
    onActivate: event => {
      cancelAnimation(position);
      start.value = position.value;
      translationStart.value = event.translationY;
      anchor.value = Math.max(0, Math.min(count - 1, Math.round(position.value / pageHeight)));
      scheduleOnRN(moveWindow, anchor.value);
      scheduleOnRN(onSwipeStart);
    },
    onUpdate: event => {
      position.value = momentSwipeOffset(start.value, event.translationY - translationStart.value, anchor.value, pageHeight, count);
    },
    onDeactivate: event => {
      const target = momentSwipeTarget(anchor.value, position.value - anchor.value * pageHeight, event.velocityY, pageHeight, count, event.canceled);
      const duration = target === anchor.value ? MOMENT_PAGE_RETURN_MS : MOMENT_PAGE_SETTLE_MS;
      const slope = event.canceled ? 0 : momentReleaseSlope(target * pageHeight - position.value, event.velocityY, duration);
      // The destination takes touches as soon as it is chosen, not when the ~720ms settle ends: otherwise a tap on
      // the moment already on screen lands on a face with pointerEvents none and does nothing.
      if (target !== anchor.value) scheduleOnRN(moveWindow, target);
      position.value = withTiming(target * pageHeight, { duration: reduced ? 0 : duration, easing: Easing.bezier(.24, .24 * slope, .32, 1) }, finished => {
        if (finished) scheduleOnRN(landed, target);
      });
      if (!event.canceled && anchor.value === 0 && start.value < 1 && event.translationY > 96 && onRefresh && !refreshing) scheduleOnRN(onRefresh);
    },
  });
  const faces: ReactNode[] = [];
  // Stable keys preserve the visible media while the bounded five-post window advances.
  for (let index = Math.max(0, windowIndex - 2); index <= Math.min(count - 1, windowIndex + 2); index++) {
    const item = data![index];
    faces.push(<MomentCubeFace key={keyExtractor?.(item, index) ?? item.id} index={index} height={pageHeight} position={position} reduced={reduced} interactive={index === windowIndex}>{renderItem?.({ item, index, separators: SEPARATORS })}</MomentCubeFace>);
  }
  return <GestureHandlerRootView style={s.fill}>
    <GestureDetector gesture={gesture}><View style={s.viewport} collapsable={false}>{faces}</View></GestureDetector>
    {refreshing ? <View pointerEvents="none" style={[s.refresh, { top: headerHeight + 12 }]}><ActivityIndicator color="#11110F" /></View> : null}
  </GestureHandlerRootView>;
});
const s = StyleSheet.create({ fill: { flex: 1, backgroundColor: '#11110F' }, viewport: { flex: 1, overflow: 'hidden' }, clip: { overflow: 'hidden' }, face: { backfaceVisibility: 'hidden' }, shade: { backgroundColor: '#000000' }, refresh: { position: 'absolute', alignSelf: 'center', padding: 12, borderRadius: 24, backgroundColor: '#FFFFFF' } });
