import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Path, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { Entrance, SpringPressable } from './Motion';
import { SOFT_LINE } from './RoleAvatar';
import { canShareMusic, musicSharingOn, openMusicApp, shareMusicIntoEvent } from '../lib/eventMusic';
import { useReducedMotion } from '../lib/motionPreferences';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

const HIDDEN_KEY = 'drink2:music-card-hidden:';
/** Leaves gently and lands softly, so the page below glides up with no jolt at either end. */
const CLOSE_EASE = Easing.bezier(.45, 0, .1, 1);

/** A note between two bars of sound. */
function MusicArt() {
  return <Svg height={34} viewBox="0 0 80 80" width={34}>
    {[[2, 42, 28], [66, 34, 36]].map(([x, y, height]) => <Rect fill="#CDBFF0" height={height} key={x} rx={4} width={8} x={x} y={y} />)}
    <Path d="M33 58V16Q33 12 37 11L55 6Q59 5 59 9V16Q59 19 56 20L41 24V58Z" fill="#7F68C4" />
    <Path d="M41 58A12 10 0 1 1 29 48Q37 48 41 54Z" fill="#7F68C4" />
  </Svg>;
}

/**
 * An event with no music on: invites whoever is here to share theirs. It opens the switch in Settings, and once that
 * is on, starts sharing into this event and says what to do next. Only on phones that can share, only while sharing
 * is off, and closing it keeps it away for this event. `preview` (Expo Go) always shows it.
 * Render it only while nobody at the event is sharing.
 */
export function ShareMusicCard({ eventId, preview = false, onClose }: { eventId: string; preview?: boolean; onClose?: () => void }) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [step, setStep] = useState<'hidden' | 'invite' | 'ready'>(preview ? 'invite' : 'hidden');
  const invited = useRef(false);
  const closed = useRef(false);
  // Closing: the card fades and settles back while its space eases shut, so what's below glides up into it.
  const reduced = useReducedMotion();
  const [closing, setClosing] = useState(false);
  const height = useRef(0);
  const fullHeight = useSharedValue(-1);
  const shut = useSharedValue(0);
  const fade = useSharedValue(1);
  useEffect(() => () => { cancelAnimation(shut); cancelAnimation(fade); }, [shut, fade]);
  const space = useAnimatedStyle(() => ({ height: fullHeight.value < 0 ? undefined : fullHeight.value * (1 - shut.value) }));
  const look = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ scale: 1 - .04 * (1 - fade.value) }] }));

  // Checked each time the event comes back into view, so returning from Settings picks up the change.
  useFocusEffect(useCallback(() => {
    if (preview || !canShareMusic()) return;
    let current = true;
    void (async () => {
      const [on, hidden] = await Promise.all([musicSharingOn(), AsyncStorage.getItem(HIDDEN_KEY + eventId).catch(() => null)]);
      if (!current || closed.current || hidden === '1') return;
      if (!on) { invited.current = true; setStep('invite'); return; }
      // Already sharing before the card was ever shown: nothing to promote.
      if (!invited.current) { setStep('hidden'); return; }
      setStep('ready');
      void shareMusicIntoEvent(eventId);
    })();
    return () => { current = false; };
  }, [eventId, preview]));

  if (step === 'hidden') return null;
  const ready = step === 'ready';
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    setClosing(true);
    onClose?.();
    if (!preview) void AsyncStorage.setItem(HIDDEN_KEY + eventId, '1').catch(() => undefined);
    const gone = () => setStep('hidden');
    fullHeight.value = height.current;
    fade.value = withTiming(0, { duration: reduced ? 140 : 240, easing: Easing.out(Easing.quad) });
    shut.value = withDelay(reduced ? 140 : 70, withTiming(1, { duration: reduced ? 0 : 480, easing: CLOSE_EASE }, (finished) => { 'worklet'; if (finished) scheduleOnRN(gone); }));
  };
  return <Reanimated.View pointerEvents={closing ? 'none' : 'auto'} style={[closing && s.clip, space]}>
    <View onLayout={closing ? undefined : (event) => { height.current = event.nativeEvent.layout.height; }} style={s.room}>
    {/* Fades as one layer, so the button and outline never show through each other. */}
    <Reanimated.View needsOffscreenAlphaCompositing={closing} renderToHardwareTextureAndroid={closing} style={look}>
    <Entrance distance={12} duration={380} style={s.card}>
    <View style={s.top}>
      <View style={s.art}><MusicArt /></View>
      <View style={s.copy}>
        <Text style={s.title}>{ready ? 'You’re ready to play' : 'Be the DJ'}</Text>
        <Text style={s.body}>{ready ? 'Press play in your music app and the song shows up here.' : 'Play from your phone and everyone here sees the song.'}</Text>
      </View>
      <Pressable accessibilityLabel="Hide music sharing for this event" accessibilityRole="button" hitSlop={12} onPress={close} style={s.close}><Ionicons color={colors.faint} name="close" size={18} /></Pressable>
    </View>
    <SpringPressable accessibilityHint={ready ? undefined : 'Opens the music switch in Settings'} accessibilityRole="button" onPress={() => { if (ready) void openMusicApp(); else navigation.navigate('Settings', { focus: 'music' }); }} scaleTo={.98} style={s.button}>
      <Ionicons color={colors.inverse} name={ready ? 'play' : 'musical-notes'} size={16} />
      <Text style={s.buttonText}>{ready ? 'Open music app' : 'Share my music'}</Text>
    </SpringPressable>
    </Entrance>
    </Reanimated.View>
    </View>
  </Reanimated.View>;
}

const s = StyleSheet.create({
  card: { borderRadius: 26, borderWidth: 1, borderColor: SOFT_LINE, backgroundColor: colors.canvas, padding: 16 },
  // The gap above is part of the card's space, so it closes up too.
  room: { paddingTop: 26 },
  clip: { overflow: 'hidden' },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  art: { width: 52, height: 52, borderRadius: 17, backgroundColor: '#F4F1FB', alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, paddingTop: 2 },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, letterSpacing: -.4 },
  body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12.5, lineHeight: 18, marginTop: 2 },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  button: { minHeight: 48, borderRadius: 24, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 16 },
  buttonText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -.1 },
});
