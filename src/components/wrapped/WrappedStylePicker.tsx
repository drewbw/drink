import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance, type StyleProp, type ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useReducedMotion } from '../../lib/motionPreferences';
import { colors, fonts } from '../../theme';
import {
  LOGICAL_WIDTH, WRAPPED_STYLE_FORMATS,
  type WrappedData, type WrappedFormat, type WrappedMedia, type WrappedStyle,
} from './shared';

type Props = {
  styles: readonly WrappedStyle[];
  selectedId: string;
  onSelect: (id: string) => void;
  /** Same data the full-size card renders, so previews are live. */
  receipt: WrappedData;
  media?: WrappedMedia;
  /** Previews follow the current share format. */
  format?: WrappedFormat;
  /**
   * Formats to keep previews mounted for (always includes `format`). Hidden ones stay rendered with
   * display none, so switching format is a style flip rather than five full poster re-renders.
   */
  formats?: readonly WrappedFormat[];
  /** Width of each mini preview in points. */
  previewWidth?: number;
  style?: StyleProp<ViewStyle>;
};

const GAP = 12;
const RING = 4;
/** Peak horizontal stretch of the travelling ring (scaleX at the top of its squish). */
const STRETCH_X = 1.12;
/** The ring's scaleY dips on the stretch and can overshoot a touch above 1 as it settles. */
const STRETCH_Y = 0.94;
const SETTLE_Y = 1.02;

/** A full poster rendered at its 360pt logical width, then scaled down as one layer. */
const Preview = memo(function Preview({ style, receipt, media, format, width, hidden }: { style: WrappedStyle; receipt: WrappedData; media?: WrappedMedia; format: WrappedFormat; width: number; hidden: boolean }) {
  const ratio = WRAPPED_STYLE_FORMATS[format].ratio;
  const scale = width / LOGICAL_WIDTH;
  const { Component } = style;
  // Same element across hide/show, so React skips the poster subtree when only `hidden` changes.
  const poster = useMemo(() => <Component width={LOGICAL_WIDTH} format={format} receipt={receipt} media={media} />, [Component, format, receipt, media]);
  return <View pointerEvents="none" style={[picker.preview, { width, height: width * ratio, borderRadius: Math.round(width * 0.09) }, hidden && picker.hidden]}>
    <View style={{ width: LOGICAL_WIDTH, height: LOGICAL_WIDTH * ratio, transformOrigin: 'top left', transform: [{ scale }] }}>
      {poster}
    </View>
  </View>;
});

const ONLY_POST: readonly WrappedFormat[] = ['post'];

/**
 * Horizontal, snap-scrolling row of live mini posters. One ring travels between
 * them with a liquid stretch-and-settle, and selection ticks a haptic.
 */
export const WrappedStylePicker = memo(function WrappedStylePicker({ styles: list, selectedId, onSelect, receipt, media, format = 'post', formats = ONLY_POST, previewWidth = 92, style }: Props) {
  const mounted = formats.includes(format) ? formats : [...formats, format];
  const reduced = useReducedMotion();
  const index = Math.max(0, list.findIndex((item) => item.id === selectedId));
  const step = previewWidth + GAP;
  const previewHeight = previewWidth * WRAPPED_STYLE_FORMATS[format].ratio;
  // Room the ring needs beyond a preview: its inset plus the most its scale can push past that.
  // Travel is clamped to the first and last item below, so there is no translate overshoot to allow for.
  const ringW = previewWidth + RING * 2;
  const ringH = previewHeight + RING * 2;
  const reachX = Math.ceil(RING + (ringW * (STRETCH_X - 1)) / 2) + 2;
  const reachY = Math.ceil(RING + (ringH * (SETTLE_Y - 1)) / 2) + 2;
  const side = Math.max(20, reachX + 4);
  const position = useRef(new Animated.Value(index)).current;
  const stretch = useRef(new Animated.Value(0)).current;
  const scroll = useRef<ScrollViewInstance>(null);
  const [viewport, setViewport] = useState(0);
  const previous = useRef(index);

  useEffect(() => {
    if (viewport > 0) scroll.current?.scrollTo({ x: Math.max(0, index * step - (viewport - side * 2 - previewWidth) / 2), animated: !reduced });
    if (previous.current === index) return;
    previous.current = index;
    position.stopAnimation();
    stretch.stopAnimation();
    if (reduced) {
      position.setValue(index);
      stretch.setValue(0);
      return;
    }
    Animated.parallel([
      Animated.spring(position, { toValue: index, damping: 17, stiffness: 190, mass: 0.9, useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(stretch, { toValue: 1, duration: 120, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(stretch, { toValue: 0, damping: 13, stiffness: 150, mass: 0.8, useNativeDriver: true }),
      ]),
    ]).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, reduced, viewport]);

  useEffect(() => () => { position.stopAnimation(); stretch.stopAnimation(); }, [position, stretch]);

  const last = Math.max(1, list.length - 1);
  const ring = useMemo(() => ({
    transform: [
      // Clamped so the spring's overshoot never carries the ring past the first or last preview.
      { translateX: position.interpolate({ inputRange: [0, last], outputRange: [0, last * step], extrapolate: 'clamp' }) },
      { scaleX: stretch.interpolate({ inputRange: [-1, 0, 1], outputRange: [1 - (STRETCH_X - 1), 1, STRETCH_X], extrapolate: 'clamp' }) },
      { scaleY: stretch.interpolate({ inputRange: [-1, 0, 1], outputRange: [SETTLE_Y, 1, STRETCH_Y], extrapolate: 'clamp' }) },
    ],
  }), [position, stretch, step, last]);

  const choose = (id: string) => {
    if (id !== selectedId) void Haptics.selectionAsync();
    onSelect(id);
  };

  return <ScrollView keyboardShouldPersistTaps="handled"
    ref={scroll}
    horizontal
    showsHorizontalScrollIndicator={false}
    snapToInterval={step}
    decelerationRate="fast"
    onLayout={(event) => setViewport(event.nativeEvent.layout.width)}
    // The ring is drawn outside each preview, so the content inset (not the previews) must cover its full reach,
    // including the first and last items against the ScrollView's own clipping edges.
    contentContainerStyle={{ paddingHorizontal: side, paddingTop: reachY, paddingBottom: 4 }}
    style={style}
    accessibilityRole="tablist"
    accessibilityLabel="Wrapped style"
  >
    <View style={[picker.visible, { flexDirection: 'row', columnGap: GAP }]}>
      {list.map((item, i) => {
        const selected = i === index;
        return <Pressable
          key={item.id}
          onPress={() => choose(item.id)}
          accessibilityRole="tab"
          accessibilityLabel={`${item.name} style`}
          accessibilityState={{ selected }}
          style={({ pressed }) => [{ width: previewWidth, alignItems: 'center' }, pressed && !selected && picker.pressed]}
        >
          {mounted.map((f) => <Preview key={f} style={item} receipt={receipt} media={media} format={f} width={previewWidth} hidden={f !== format} />)}
          <Text allowFontScaling={false} numberOfLines={1} style={[picker.label, { color: selected ? colors.ink : colors.muted, marginTop: RING + 7 }]}>{item.name}</Text>
        </Pressable>;
      })}
      {/* Drawn last and above the previews, so it never slips behind a neighbour mid-travel. */}
      <Animated.View pointerEvents="none" style={[picker.ring, {
        left: -RING,
        top: -RING,
        width: ringW,
        height: ringH,
        borderRadius: Math.round(previewWidth * 0.09) + RING,
      }, ring]} />
    </View>
  </ScrollView>;
});

const picker = StyleSheet.create({
  preview: { overflow: 'hidden', backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  ring: { position: 'absolute', zIndex: 1, borderWidth: 2, borderColor: colors.ink },
  visible: { overflow: 'visible' },
  hidden: { display: 'none' },
  label: { fontFamily: fonts.semibold, fontSize: 11, letterSpacing: 0.2 },
  pressed: { opacity: 0.7, transform: [{ scale: 0.97 }] },
});
