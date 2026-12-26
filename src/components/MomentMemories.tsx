import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { SmoothModal } from './SmoothModal';
import { MomentMedia } from './MomentMedia';
import { LIQUID } from '../lib/liquid';
import { useReducedMotion } from '../lib/motionPreferences';
import type { MomentMemory } from '../lib/momentMemories';
import { fonts } from '../theme';

const AMBER = '#F2A65A';
const GLASS = '#191917F2';
const CARD_H = 74;
const PHOTO_MS = 5000;
/** Home sizes the cards to the space above its greeting, between these. */
export const MEMORY_TILE_MAX = 168;
export const MEMORY_TILE_MIN = 100;

/**
 * "On this day" on Home, Google Photos style: a row of tall photo cards, one per anniversary (1 month ago, 1 year
 * ago…). Each shows its first moment edge to edge with when it was along the bottom, and opens the viewer at its
 * first moment. Opening one puts the row away until tomorrow (Home does that).
 */
export function MomentMemoriesCard({ memories, onOpen, height = MEMORY_TILE_MAX }: { memories: MomentMemory[]; onOpen: (index: number) => void; height?: number }) {
  if (!memories.length) return null;
  // One card per anniversary, in the order they were found (most recent first), remembering where each starts.
  const groups: { ago: string; when: string; start: number; count: number; cover: MomentMemory }[] = [];
  memories.forEach((memory, index) => {
    const last = groups[groups.length - 1];
    if (last && last.ago === memory.ago) last.count++;
    else groups.push({ ago: memory.ago, when: memory.when, start: index, count: 1, cover: memory });
  });
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.rowScroll} contentContainerStyle={s.row}>
    {groups.map((group) => <Pressable key={group.ago} accessibilityRole="button" accessibilityLabel={`On this day, ${group.ago}, ${group.when}. ${group.count === 1 ? 'Open memory' : `Open ${group.count} memories`}`}
      onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); onOpen(group.start); }}
      style={({ pressed }) => [s.tile, { height }, pressed && { transform: [{ scale: .97 }] }]}>
      <Image source={{ uri: group.cover.post.thumbnail_url, cacheKey: group.cover.post.thumbnail_path }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
      <LinearGradient pointerEvents="none" colors={['#00000000', '#000000A6']} style={[s.tileFade, { height: Math.min(92, height * .6) }]} />
      {group.count > 1 ? <View style={s.tileCount}><Ionicons name="images" size={10} color="#FFFFFF" /><Text style={s.tileCountText}>{group.count}</Text></View> : null}
      <View style={s.tileCopy}>
        <Text numberOfLines={height < 130 ? 1 : 2} style={s.tileTitle}>{group.ago.replace(' today', '')}</Text>
        <Text numberOfLines={1} style={s.tileSub}>{group.when}</Text>
      </View>
    </Pressable>)}
  </ScrollView>;
}

/** Full-screen memories, story style: bars along the top under the status bar, tap the sides to step through. No tinted bands: the words sit on their own small glass chips. */
export function MomentMemoriesViewer({ memories, start, onClose }: {
  memories: MomentMemory[]; start: number | null; onClose: () => void;
}) {
  return <SmoothModal visible={start != null} motion="screen" statusBarTranslucent onRequestClose={onClose}>
    {start != null ? <Viewer memories={memories} start={start} onClose={onClose} /> : <View />}
  </SmoothModal>;
}

function Viewer({ memories, start, onClose }: { memories: MomentMemory[]; start: number; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(Math.min(start, memories.length - 1));
  const [paused, setPaused] = useState(false);
  const progress = useSharedValue(0);
  const memory = memories[index];
  const step = (direction: 1 | -1) => {
    void Haptics.selectionAsync().catch(() => undefined);
    const next = index + direction;
    if (next < 0) { progress.value = 0; return; }
    if (next >= memories.length) { onClose(); return; }
    setIndex(next);
  };
  const stepRef = useRef(step); stepRef.current = step;
  useEffect(() => {
    cancelAnimation(progress);
    progress.value = 0;
    if (paused || !memory) return;
    // Photos move on by themselves; a video stays until you tap on.
    if (memory.post.kind === 'video') { progress.value = 1; return; }
    progress.value = withTiming(1, { duration: PHOTO_MS, easing: Easing.linear });
    const timer = setTimeout(() => stepRef.current(1), PHOTO_MS);
    return () => clearTimeout(timer);
  }, [index, memory, paused, progress]);
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  if (!memory) return null;
  const { post } = memory;
  return <View style={s.viewer}>
    <StatusBar style="light" />
    <MomentMedia key={post.id} uri={post.media_url} thumbnail={post.thumbnail_url} cacheKey={post.media_path} thumbnailKey={post.thumbnail_path} kind={post.kind} active fit="cover" controlsTop={insets.top + 70} />
    <View style={s.taps}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous memory" onPress={() => step(-1)} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} style={{ width: width * .32 }} />
      <Pressable accessibilityRole="button" accessibilityLabel="Next memory" onPress={() => step(1)} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} style={{ flex: 1 }} />
    </View>
    <View pointerEvents="box-none" style={[s.top, { paddingTop: insets.top + 6 }]}>
      <View style={s.bars}>
        {memories.map((item, i) => <View key={item.post.id} style={s.bar}>
          {i < index ? <View style={[s.barFill, { width: '100%' }]} /> : i === index ? <Reanimated.View style={[s.barFill, fill]} /> : null}
        </View>)}
      </View>
      <View style={s.viewerHead}>
        <View style={s.headChip}>
          <Ionicons name="moon" size={13} color={AMBER} />
          <Text numberOfLines={1} style={s.viewerTitle}>{memory.ago.replace(' today', '')} · {memory.when}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close memories" hitSlop={8} onPress={onClose} style={s.viewerClose}><Ionicons name="close" size={22} color="#FFFFFF" /></Pressable>
      </View>
    </View>
    <View pointerEvents="box-none" style={[s.bottom, { paddingBottom: insets.bottom + 18 }]}>
      {post.caption ? <View style={s.captionChip}><Text textBreakStrategy="simple" style={s.caption}>{post.caption}</Text></View> : null}
    </View>
  </View>;
}

const s = StyleSheet.create({
  rowScroll: { flexGrow: 0 },
  row: { paddingHorizontal: 24, gap: 10, alignItems: 'center' },
  tile: { width: 124, height: 168, borderRadius: 18, overflow: 'hidden', backgroundColor: '#1D1D1B' },
  tileFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 92 },
  tileCount: { position: 'absolute', top: 8, left: 8, flexDirection: 'row', alignItems: 'center', gap: 4, height: 22, paddingHorizontal: 7, borderRadius: 11, backgroundColor: '#00000066' },
  tileCountText: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 11, lineHeight: 14 },
  tileCopy: { position: 'absolute', left: 11, right: 11, bottom: 11 },
  tileTitle: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 15, lineHeight: 19, letterSpacing: -.2 },
  tileSub: { color: '#FFFFFFCC', fontFamily: fonts.medium, fontSize: 11, lineHeight: 15, marginTop: 1 },

  card: { height: CARD_H, flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 6, borderRadius: 20, backgroundColor: '#141413F5', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF1F' },
  cardPressed: { backgroundColor: '#1D1D1BF5' },
  thumbWrap: { width: 52, height: 52 },
  thumb: { width: 52, height: 52, borderRadius: 13, backgroundColor: '#2A2A27', borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF26' },
  countBadge: { position: 'absolute', right: -5, bottom: -5, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, borderWidth: 2, borderColor: '#141413', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  countText: { color: '#141413', fontFamily: fonts.bold, fontSize: 10, lineHeight: 12 },
  copy: { flex: 1, marginLeft: 13, marginRight: 10 },
  title: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15.5, letterSpacing: -.2, lineHeight: 20 },
  sub: { color: '#FFFFFF80', fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  view: { height: 30, paddingHorizontal: 14, borderRadius: 15, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  viewText: { color: '#141413', fontFamily: fonts.bold, fontSize: 13 },
  divider: { width: StyleSheet.hairlineWidth, height: 28, backgroundColor: '#FFFFFF24', marginLeft: 8 },
  close: { width: 34, height: 44, alignItems: 'center', justifyContent: 'center' },
  viewer: { flex: 1, backgroundColor: '#000000' },
  taps: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 10 },
  bars: { flexDirection: 'row', gap: 4, height: 3 },
  bar: { flex: 1, borderRadius: 2, backgroundColor: '#FFFFFF59', overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: '#FFFFFF' },
  viewerHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  headChip: { flexDirection: 'row', alignItems: 'center', gap: 7, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: GLASS, flexShrink: 1 },
  viewerTitle: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 13 },
  viewerClose: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: GLASS },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, gap: 12, alignItems: 'center' },
  captionChip: { maxWidth: '100%', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: GLASS },
  caption: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
