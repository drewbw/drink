import type { ScrollViewInstance } from 'react-native';
import { useEffect, useMemo, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Animated, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { colors, fonts } from '../theme';

export type DrumItem = {
  key: string;
  label: string;
  note: string;
  /** Null draws the swatch as an outline, which is how "nothing added" reads. */
  tint: string | null;
  icon?: keyof typeof Ionicons.glyphMap;
};

type Props = {
  index: number;
  items: DrumItem[];
  onConfirm: () => void;
  onIndex: (index: number) => void;
  onPin?: (key: string) => void;
  pins?: string[];
};

const GAP = 12;

/**
 * A drum rather than a grid of pills: you spin through the bar's stock, it clicks under your thumb,
 * and whatever is centred is what you are pouring. Tapping the centred card locks it in.
 */
export function OptionDrum({ index, items, onConfirm, onIndex, onPin, pins = [] }: Props) {
  const { width } = useWindowDimensions();
  const card = Math.round(Math.min(172, Math.max(132, width * .43)));
  const snap = card + GAP;
  const side = Math.round((width - card) / 2);

  const scroll = useRef<ScrollViewInstance>(null);
  const offset = useRef(new Animated.Value(index * snap)).current;
  const settled = useRef(index);
  const layout = useRef({ keys: items.map((item) => item.key).join('|'), snap });
  const report = useRef(onIndex);
  report.current = onIndex;
  const motion = useMemo(() => items.map((_, at) => {
    const range = [(at - 1) * snap, at * snap, (at + 1) * snap];
    return { scale: offset.interpolate({ inputRange: range, outputRange: [.88, 1, .88], extrapolate: 'clamp' }), fade: offset.interpolate({ inputRange: range, outputRange: [.34, 1, .34], extrapolate: 'clamp' }) };
  }), [items, offset, snap]);

  // The parent can jump the selection (loading a saved combo); follow it without fighting the user.
  useEffect(() => {
    const keys = items.map((item) => item.key).join('|');
    const layoutChanged = layout.current.keys !== keys || layout.current.snap !== snap;
    layout.current = { keys, snap };
    if (index === settled.current && !layoutChanged) return;
    settled.current = index;
    scroll.current?.scrollTo({ x: index * snap, animated: false });
  }, [index, items, snap]);

  const track = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / snap);
    if (next === settled.current || next < 0 || next >= items.length) return;
    settled.current = next;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    report.current(next);
  };

  const press = (at: number) => {
    if (at === settled.current) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      onConfirm();
      return;
    }
    scroll.current?.scrollTo({ x: at * snap, animated: true });
  };

  return (
    <Animated.ScrollView keyboardShouldPersistTaps="handled"
      contentContainerStyle={[styles.track, { paddingHorizontal: side, gap: GAP }]}
      contentOffset={{ x: index * snap, y: 0 }}
      decelerationRate="fast"
      horizontal
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: offset } } }], { useNativeDriver: true, listener: track })}
      ref={scroll}
      scrollEventThrottle={16}
      showsHorizontalScrollIndicator={false}
      snapToInterval={snap}
      style={styles.drum}
    >
      {items.map((item, at) => {
        const { scale, fade } = motion[at];
        const on = at === index;
        return (
          <Animated.View key={item.key} style={{ opacity: fade, transform: [{ scale }] }}>
            <Pressable
              accessibilityLabel={item.label}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityHint={onPin ? 'Hold to pin or unpin this ingredient' : undefined}
              delayLongPress={500}
              onLongPress={onPin ? () => onPin(item.key) : undefined}
              onPress={() => press(at)}
              style={[styles.card, { width: card }, on && styles.cardOn]}
            >
              <View style={[styles.swatch, item.tint ? { backgroundColor: item.tint } : styles.swatchEmpty, on && styles.swatchOn]}>
                {/* Over a poured colour the icon always stays ink; only the bare outline flips. */}
                {item.icon ? <Ionicons color={colors.ink} name={item.icon} size={18} /> : null}
              </View>
              <Text style={[styles.label, on && styles.labelOn]}>{item.label}</Text>
              <Text style={[styles.note, on && styles.noteOn]}>{item.note}</Text>
              {pins.includes(item.key) ? <Ionicons color={colors.ink} name="bookmark" size={12} style={{ position: 'absolute', right: 12, top: 12 }} /> : null}
            </Pressable>
          </Animated.View>
        );
      })}
    </Animated.ScrollView>
  );
}

const styles = StyleSheet.create({
  drum: { flexGrow: 0 },
  track: { alignItems: 'center', paddingVertical: 4 },
  card: { minHeight: 108, paddingVertical: 12, borderRadius: 23, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingHorizontal: 16, justifyContent: 'center' },
  cardOn: { backgroundColor: colors.surface, borderColor: colors.ink },
  swatch: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  swatchEmpty: { borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  swatchOn: { borderColor: colors.onInkLine },
  label: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -.35, marginTop: 12 },
  labelOn: { color: colors.ink },
  note: { color: colors.muted, fontFamily: fonts.regular, fontSize: 8.5, marginTop: 3 },
  noteOn: { color: colors.muted },
});
