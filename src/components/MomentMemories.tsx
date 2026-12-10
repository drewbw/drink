import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { Easing, cancelAnimation, interpolate, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { SmoothModal } from './SmoothModal';
import { MomentMedia } from './MomentMedia';
import { LIQUID } from '../lib/liquid';
import { useReducedMotion } from '../lib/motionPreferences';
import type { MomentMemory } from '../lib/momentMemories';
import type { Moment } from '../lib/moments';
import { fonts } from '../theme';

const AMBER = '#F2A65A';
const GLASS = '#191917F2';
const PILL_H = 32;
const CARD_H = 84;
const PHOTO_MS = 5000;

/**
 * "On this night" in the feed. It grows out of the status bar as a card under the header, then after a few
 * seconds tucks itself back up into a small pill that sits in the header (between Home and the right-hand icons),
 * so it never sits over the moment you're watching. Tap the pill to bring the card back; tap the card to relive it.
 */
export function MomentMemoriesBanner({ memories, headerHeight, onOpen, onDismiss }: {
  memories: MomentMemory[]; headerHeight: number; onOpen: (index: number) => void; onDismiss: () => void;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const open = useSharedValue(0);
  const shown = useSharedValue(0);
  const [expanded, setExpanded] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const first = memories[0];

  const collapseLater = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setExpanded(false), 7000);
  };
  useEffect(() => {
    shown.value = withTiming(1, { duration: reduced ? 0 : 260 });
    collapseLater();
    return () => { if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    cancelAnimation(open);
    open.value = reduced ? withTiming(expanded ? 1 : 0, { duration: 160 }) : expanded ? withDelay(open.value === 0 && shown.value < 1 ? 380 : 0, withSpring(1, LIQUID.sheet)) : withSpring(0, LIQUID.sheet);
  }, [expanded, open, reduced, shown]);

  const pillWidth = 148;
  const cardWidth = width - 24;
  const pillTop = insets.top + 9;
  const cardTop = headerHeight + 4;
  const frame = useAnimatedStyle(() => {
    const t = open.value;
    return {
      opacity: shown.value,
      top: interpolate(t, [0, 1], [pillTop, cardTop]),
      left: interpolate(t, [0, 1], [(width - pillWidth) / 2, 12]),
      width: interpolate(t, [0, 1], [pillWidth, cardWidth]),
      height: interpolate(t, [0, 1], [PILL_H, CARD_H]),
      borderRadius: interpolate(t, [0, 1], [PILL_H / 2, 24]),
    };
  });
  const cardContent = useAnimatedStyle(() => ({ opacity: interpolate(open.value, [.55, 1], [0, 1], 'clamp'), transform: [{ scale: interpolate(open.value, [0, 1], [.92, 1]) }] }));
  const pillContent = useAnimatedStyle(() => ({ opacity: interpolate(open.value, [0, .35], [1, 0], 'clamp') }));

  if (!first) return null;
  const count = memories.length;
  const thumbs = memories.slice(0, 3);
  return <Reanimated.View pointerEvents="box-none" style={[s.frame, frame]}>
    <Reanimated.View pointerEvents={expanded ? 'none' : 'auto'} style={[StyleSheet.absoluteFill, pillContent]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`On this night: ${first.ago}. Show`} hitSlop={8}
        onPress={() => { void Haptics.selectionAsync().catch(() => undefined); setExpanded(true); collapseLater(); }} style={s.pill}>
        <Image source={{ uri: first.post.thumbnail_url, cacheKey: first.post.thumbnail_path }} style={s.pillThumb} contentFit="cover" />
        <Text numberOfLines={1} style={s.pillText}>On this night</Text>
        <Ionicons name="moon" size={12} color={AMBER} />
      </Pressable>
    </Reanimated.View>
    <Reanimated.View pointerEvents={expanded ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, cardContent]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`On this night, ${first.ago}, ${first.when}. ${count === 1 ? 'Open memory' : `Open ${count} memories`}`}
        onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined); onOpen(0); }} style={({ pressed }) => [s.card, pressed && { opacity: .86 }]}>
        <View style={s.stack}>
          {thumbs.slice().reverse().map((memory, reversed) => {
            const index = thumbs.length - 1 - reversed;
            return <View key={memory.post.id} style={[s.polaroid, { transform: [{ rotate: `${index === 0 ? -5 : index === 1 ? 7 : -12}deg` }, { translateX: index * 5 }] }]}>
              <Image source={{ uri: memory.post.thumbnail_url, cacheKey: memory.post.thumbnail_path }} style={s.polaroidImage} contentFit="cover" />
            </View>;
          })}
        </View>
        <View style={s.copy}>
          <View style={s.kickerRow}><Ionicons name="moon" size={11} color={AMBER} /><Text style={s.kicker}>ON THIS NIGHT</Text></View>
          <Text numberOfLines={1} style={s.title}>{first.ago.replace(' tonight', '')}</Text>
          <Text numberOfLines={1} style={s.sub}>{first.when}{count > 1 ? ` · ${count} moments` : ''}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#FFFFFF80" />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Hide memories until tomorrow" hitSlop={10} onPress={() => { shown.value = withTiming(0, { duration: 180 }, () => undefined); setTimeout(onDismiss, 190); }} style={s.close}>
        <Ionicons name="close" size={14} color="#FFFFFFB0" />
      </Pressable>
    </Reanimated.View>
  </Reanimated.View>;
}

/** Full-screen memories, story style: bars along the top under the status bar, tap the sides to step through. */
export function MomentMemoriesViewer({ memories, start, onClose, onReshare, resharing }: {
  memories: MomentMemory[]; start: number | null; onClose: () => void; onReshare: (post: Moment) => void; resharing: boolean;
}) {
  return <SmoothModal visible={start != null} motion="screen" statusBarTranslucent onRequestClose={onClose}>
    {start != null ? <Viewer memories={memories} start={start} onClose={onClose} onReshare={onReshare} resharing={resharing} /> : <View />}
  </SmoothModal>;
}

function Viewer({ memories, start, onClose, onReshare, resharing }: { memories: MomentMemory[]; start: number; onClose: () => void; onReshare: (post: Moment) => void; resharing: boolean }) {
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
    if (paused || resharing || !memory) return;
    // Photos move on by themselves; a video stays until you tap on.
    if (memory.post.kind === 'video') { progress.value = 1; return; }
    progress.value = withTiming(1, { duration: PHOTO_MS, easing: Easing.linear });
    const timer = setTimeout(() => stepRef.current(1), PHOTO_MS);
    return () => clearTimeout(timer);
  }, [index, memory, paused, progress, resharing]);
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  if (!memory) return null;
  const { post } = memory;
  return <View style={s.viewer}>
    <StatusBar style="light" />
    <MomentMedia key={post.id} uri={post.media_url} thumbnail={post.thumbnail_url} cacheKey={post.media_path} thumbnailKey={post.thumbnail_path} kind={post.kind} active={!resharing} fit="cover" controlsTop={insets.top + 70} />
    <View pointerEvents="none" style={[s.scrimTop, { height: insets.top + 110 }]} />
    <View pointerEvents="none" style={[s.scrimBottom, { height: insets.bottom + 170 }]} />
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
        <View style={s.moonBadge}><Ionicons name="moon" size={15} color={AMBER} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.kicker}>ON THIS NIGHT</Text>
          <Text numberOfLines={1} style={s.viewerTitle}>{memory.ago.replace(' tonight', '')} · {memory.when}</Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Close memories" hitSlop={8} onPress={onClose} style={s.viewerClose}><Ionicons name="close" size={24} color="#FFFFFF" /></Pressable>
      </View>
    </View>
    <View pointerEvents="box-none" style={[s.bottom, { paddingBottom: insets.bottom + 18 }]}>
      {post.caption ? <Text numberOfLines={2} style={s.caption}>{post.caption}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Reshare this memory as a new moment" disabled={resharing} onPress={() => onReshare(post)} style={({ pressed }) => [s.reshare, pressed && { transform: [{ scale: .97 }] }, resharing && { opacity: .6 }]}>
        <Ionicons name={resharing ? 'hourglass-outline' : 'repeat'} size={19} color="#11110F" />
        <Text style={s.reshareText}>{resharing ? 'Opening…' : 'Reshare tonight'}</Text>
      </Pressable>
    </View>
  </View>;
}

const s = StyleSheet.create({
  frame: { position: 'absolute', zIndex: 6, backgroundColor: GLASS, borderWidth: StyleSheet.hairlineWidth, borderColor: '#FFFFFF24', overflow: 'hidden' },
  pill: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7, paddingLeft: 4, paddingRight: 11 },
  pillThumb: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#2A2A27' },
  pillText: { flex: 1, color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 12 },
  card: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 12, paddingRight: 14 },
  stack: { width: 64, height: 66, justifyContent: 'center' },
  polaroid: { position: 'absolute', left: 2, width: 46, height: 58, borderRadius: 8, padding: 2, backgroundColor: '#FFFFFF' },
  polaroidImage: { flex: 1, borderRadius: 6, backgroundColor: '#2A2A27' },
  copy: { flex: 1, gap: 2 },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  kicker: { color: AMBER, fontFamily: fonts.bold, fontSize: 10, letterSpacing: 1.4 },
  title: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 17, letterSpacing: -.3 },
  sub: { color: '#FFFFFF99', fontFamily: fonts.regular, fontSize: 12 },
  close: { position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF14' },
  viewer: { flex: 1, backgroundColor: '#000000' },
  scrimTop: { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#00000059' },
  scrimBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#00000047' },
  taps: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, flexDirection: 'row' },
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 10 },
  bars: { flexDirection: 'row', gap: 4, height: 3 },
  bar: { flex: 1, borderRadius: 2, backgroundColor: '#FFFFFF4D', overflow: 'hidden' },
  barFill: { height: 3, backgroundColor: '#FFFFFF' },
  viewerHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, paddingLeft: 4 },
  moonBadge: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF1F' },
  viewerTitle: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 14, marginTop: 1 },
  viewerClose: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, gap: 14, alignItems: 'center' },
  caption: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 16, textAlign: 'center' },
  reshare: { flexDirection: 'row', alignItems: 'center', gap: 9, height: 52, paddingHorizontal: 24, borderRadius: 26, backgroundColor: '#FFFFFF' },
  reshareText: { color: '#11110F', fontFamily: fonts.bold, fontSize: 15 },
});
