import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Reanimated, { Easing, interpolate, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { MusicRule, MusicRules } from '../lib/eventMusic';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';
import { LiquidSegmentedControl } from './LiquidSegmentedControl';

export type CardRect = { x: number; y: number; width: number; height: number };

const LIFT = 1.035;
const GAP = 12;
const EDGE = 12;
const PANEL_HEIGHT = 316;
const RULE_OPTIONS = [{ value: 'everyone', label: 'All' }, { value: 'hosts', label: 'Hosts' }, { value: 'nobody', label: 'Me' }] as const;
const PRESETS: { label: string; rule: MusicRule }[] = [{ label: 'Everyone', rule: 'everyone' }, { label: 'Hosts only', rule: 'hosts' }, { label: 'Just me', rule: 'nobody' }];
const ROWS: { key: keyof MusicRules; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'allow_play', label: 'Play & pause', icon: 'play' },
  { key: 'allow_skip', label: 'Skip', icon: 'play-skip-forward' },
  { key: 'allow_volume', label: 'Volume', icon: 'volume-medium' },
];

/**
 * Who can control the music, for the person playing it. Opened by pressing and holding the player: like the
 * message reaction menu, the page dims, the card lifts in place, and a panel springs out next to it. Changes
 * apply straight away.
 */
export function MusicControlMenu({ rect, rules, onChange, onClose, children }: {
  rect: CardRect; rules: MusicRules; onChange: (rules: MusicRules) => void; onClose: () => void; children: ReactNode;
}) {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const t = useSharedValue(0);
  const closing = useRef(false);

  // Below the card if it fits, else above; otherwise the panel sits at the bottom and the card rises to clear it.
  const top = insets.top + EDGE;
  const bottom = screenHeight - insets.bottom - EDGE;
  let panelTop: number;
  let shift = 0;
  let below = true;
  if (rect.y + rect.height + GAP + PANEL_HEIGHT <= bottom) panelTop = rect.y + rect.height + GAP;
  else if (rect.y - GAP - PANEL_HEIGHT >= top) { panelTop = rect.y - GAP - PANEL_HEIGHT; below = false; }
  else {
    panelTop = bottom - PANEL_HEIGHT;
    shift = Math.max(top - rect.y, panelTop - GAP - (rect.y + rect.height));
  }

  useEffect(() => {
    t.value = reduced ? withTiming(1, { duration: 140 }) : withSpring(1, { damping: 18, stiffness: 260, mass: .7 });
  }, [reduced, t]);
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    t.value = withTiming(0, { duration: 170, easing: Easing.out(Easing.cubic) });
    setTimeout(onClose, 175);
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { close(); return true; });
    return () => sub.remove();
  });

  const dim = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 1], [0, 1], 'clamp') }));
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: shift * Math.min(1, Math.max(0, t.value)) }, { scale: 1 + (reduced ? 0 : (LIFT - 1) * t.value) }] }));
  const pop = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, .5], [0, 1], 'clamp'), transform: [{ scale: interpolate(t.value, [0, 1], [.35, 1]) }] }));

  const preset = PRESETS.find((item) => rules.allow_play === item.rule && rules.allow_skip === item.rule && rules.allow_volume === item.rule)?.rule ?? null;
  return <Modal animationType="none" navigationBarTranslucent onRequestClose={close} statusBarTranslucent transparent visible>
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel="Close music controls" accessibilityRole="button" onPress={close} style={StyleSheet.absoluteFill}>
        <Reanimated.View style={[StyleSheet.absoluteFill, s.dim, dim]} />
      </Pressable>
      <Reanimated.View pointerEvents="none" style={[s.lifted, { left: rect.x, top: rect.y, width: rect.width, height: rect.height }, lift]}>{children}</Reanimated.View>
      <Reanimated.View style={[s.panel, { left: rect.x, top: panelTop, width: rect.width, transformOrigin: below ? 'top center' : 'bottom center' }, pop]}>
        <Text accessibilityRole="header" style={s.title}>Who can control your music</Text>
        <Text style={s.sub}>Everyone here still sees what’s playing.</Text>
        <View style={s.presets}>
          {PRESETS.map((item) => <Pressable accessibilityRole="radio" accessibilityState={{ checked: preset === item.rule }} key={item.rule}
            onPress={() => onChange({ allow_play: item.rule, allow_skip: item.rule, allow_volume: item.rule })} style={({ pressed }) => [s.preset, preset === item.rule && s.presetOn, pressed && s.pressed]}>
            <Text style={[s.presetText, preset === item.rule && s.presetTextOn]}>{item.label}</Text>
          </Pressable>)}
        </View>
        {ROWS.map((row, index) => <View key={row.key} style={[s.row, index ? s.rowLine : null]}>
          <View style={s.rowLabel}>
            <View style={s.rowIcon}><Ionicons color={colors.ink} name={row.icon} size={15} /></View>
            <Text style={s.rowText}>{row.label}</Text>
          </View>
          <LiquidSegmentedControl
            accessibilityLabel={`${row.label}: who can`} fontSize={12} height={34} onChange={(value) => onChange({ ...rules, [row.key]: value })}
            options={RULE_OPTIONS} style={s.segment} value={rules[row.key]}
          />
        </View>)}
      </Reanimated.View>
    </View>
  </Modal>;
}

const s = StyleSheet.create({
  dim: { backgroundColor: '#11110F52' },
  lifted: { position: 'absolute', shadowColor: '#000', shadowOpacity: .22, shadowRadius: 18, shadowOffset: { width: 0, height: 8 } },
  panel: {
    position: 'absolute', height: PANEL_HEIGHT, borderRadius: 22, backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingTop: 16,
    shadowColor: '#000', shadowOpacity: .16, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 16, letterSpacing: -.3 },
  sub: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, marginTop: 3 },
  presets: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 6 },
  preset: { flex: 1, height: 36, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  presetOn: { backgroundColor: colors.ink },
  presetText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  presetTextOn: { color: colors.inverse },
  pressed: { opacity: .6 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, height: 58 },
  rowLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#D6D7DB' },
  rowLabel: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  rowIcon: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  rowText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 15, flexShrink: 1 },
  segment: { width: 168 },
});
