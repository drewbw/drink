import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CustomDrinkStudio, type CustomDrinkSpec } from '../components/CustomDrinkStudio';
import { Entrance, IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import {
  createDrinkRequest,
  getDrinkPresets,
  saveDrinkPreset,
  type DrinkPreset,
} from '../lib/drinks';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'DrinkRequest'>;
type OrderableDrink = Pick<DrinkPreset, 'id' | 'name' | 'alcohol' | 'mixer' | 'strength'> & { notes?: string | null };
const POPULAR_NAMES = ['Margarita', 'Espresso martini', 'Vodka soda', 'Gin & tonic', 'Mojito'];

export function DrinkRequestScreen({ navigation, route }: Props) {
  const [presets, setPresets] = useState<DrinkPreset[]>([]);
  const [selected, setSelected] = useState<DrinkPreset | null>(null);
  const [studioOpen, setStudioOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState<{ bartender: string; drink: string } | null>(null);
  const leaving = useRef(false);
  const handoff = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anim = useRef(createSuccessAnimation()).current;

  const load = useCallback(async () => {
    try {
      setPresets(await getDrinkPresets());
    } catch {
      Alert.alert('Presets unavailable', 'Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => () => { if (handoff.current) clearTimeout(handoff.current); }, []);

  const mine = useMemo(() => presets.filter((preset) => preset.owner_id), [presets]);
  const global = useMemo(() => presets.filter((preset) => !preset.owner_id), [presets]);
  const popular = useMemo(() => POPULAR_NAMES.flatMap((name) => global.filter((preset) => preset.name === name)), [global]);
  const remaining = useMemo(() => global.filter((preset) => !POPULAR_NAMES.includes(preset.name)), [global]);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    void Haptics.selectionAsync();
    Animated.parallel([
      Animated.timing(anim.opacity, { toValue: 0, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(anim.scale, { toValue: .95, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(anim.lift, { toValue: -18, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(anim.backdrop, { toValue: 0, duration: 300, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => navigation.navigate('EventDetails', { eventId: route.params.eventId, openTab: 'orders' }));
  }, [anim, navigation, route.params.eventId]);

  useEffect(() => {
    if (!success) return;
    anim.backdrop.setValue(0);
    anim.opacity.setValue(0);
    anim.scale.setValue(.9);
    anim.lift.setValue(46);
    anim.check.setValue(.3);
    anim.spin.setValue(0);
    anim.bar.setValue(0);
    anim.rings.forEach((ring) => ring.setValue(0));
    anim.lines.forEach((line) => line.setValue(0));

    const entry = Animated.parallel([
      Animated.timing(anim.backdrop, { toValue: 1, duration: 460, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(anim.opacity, { toValue: 1, duration: 430, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.spring(anim.scale, { toValue: 1, damping: 17, stiffness: 105, mass: .95, useNativeDriver: true }),
      Animated.spring(anim.lift, { toValue: 0, damping: 17, stiffness: 105, mass: .95, useNativeDriver: true }),
    ]);
    const rings = Animated.parallel([ringPulse(anim.rings[0], 0), ringPulse(anim.rings[1], 1050)]);
    const reveal = Animated.sequence([
      Animated.delay(300),
      Animated.parallel([
        Animated.spring(anim.check, { toValue: 1, damping: 13, stiffness: 130, mass: .8, useNativeDriver: true }),
        Animated.timing(anim.spin, { toValue: 1, duration: 720, easing: Easing.out(Easing.back(1.1)), useNativeDriver: true }),
      ]),
      Animated.stagger(120, anim.lines.map((line) => Animated.timing(line, { toValue: 1, duration: 460, easing: Easing.out(Easing.cubic), useNativeDriver: true }))),
      Animated.timing(anim.bar, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]);

    entry.start();
    rings.start();
    reveal.start(({ finished }) => { if (finished) leave(); });

    const timers = [
      setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), 40),
      setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), 340),
      setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft), 1020),
    ];
    return () => {
      timers.forEach(clearTimeout);
      entry.stop();
      rings.stop();
      reveal.stop();
    };
  }, [anim, leave, success]);

  const sendRequest = async (drink: OrderableDrink) => {
    setSending(true);
    try {
      const result = await createDrinkRequest(route.params.eventId, { ...drink, notes: drink.notes ?? undefined });
      return { bartender: result.assigned_bartender_name, drink: drink.name };
    } catch (error) {
      const message = error instanceof Error && error.message.includes('bartender')
        ? 'No bartender is available yet.'
        : 'Check your connection and try again.';
      Alert.alert('Could not request drink', message);
      return null;
    } finally {
      setSending(false);
    }
  };

  const requestPreset = async (preset: DrinkPreset) => {
    const result = await sendRequest(preset);
    if (result) setSuccess(result);
  };

  const requestCustom = async (spec: CustomDrinkSpec) => {
    const result = await sendRequest({ id: '', ...spec });
    if (!result) return;
    setStudioOpen(false);
    handoff.current = setTimeout(() => setSuccess(result), 340);
  };

  const saveCustom = async (spec: CustomDrinkSpec) => {
    setSaving(true);
    try {
      await saveDrinkPreset({ name: spec.name, alcohol: spec.alcohol, mixer: spec.mixer, strength: spec.strength });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Preset saved', 'It will be waiting at the top next time.');
      await load();
    } catch {
      Alert.alert('Could not save preset', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  return (
    <View style={styles.root}>
      <CustomDrinkStudio onClose={() => setStudioOpen(false)} onRequest={(spec) => void requestCustom(spec)} onSave={(spec) => void saveCustom(spec)} saving={saving} sending={sending} visible={studioOpen} />

      {/* An in-tree overlay rather than a Modal: dismissing and navigating in the same frame used to
          leave the native modal mid-transition, which surfaced as a stale callback error. */}
      {success ? <Animated.View style={[styles.successLayer, anim.backdropStyle]}>
          <Animated.View style={[styles.successCard, anim.cardStyle]}>
            <View style={styles.successIconStage}>
              <Animated.View style={[styles.successRing, anim.ringStyles[0]]} />
              <Animated.View style={[styles.successRing, anim.ringStyles[1]]} />
              <Animated.View style={[styles.successIcon, anim.checkStyle]}>
                <WiggleIcon color={colors.inverse} name="checkmark" size={32} />
              </Animated.View>
            </View>
            <Animated.View style={anim.lineStyles[0]}><Text style={styles.successKicker}>REQUEST SENT</Text></Animated.View>
            <Animated.View style={anim.lineStyles[1]}><Text numberOfLines={2} style={styles.successDrink}>{success?.drink}</Text></Animated.View>
            <Animated.View style={anim.lineStyles[2]}><Text style={styles.successBody}>{success?.bartender === 'Event bar' ? 'Your order is live in the bar queue.' : `${success?.bartender} has it. You are in the queue.`}</Text></Animated.View>
            <Animated.View style={[styles.successFoot, anim.lineStyles[3]]}>
              <SpringPressable onPress={leave} style={styles.successDone}><Text style={styles.successDoneText}>Back to the event</Text><WiggleIcon color={colors.inverse} name="arrow-forward" size={18} /></SpringPressable>
              <View style={styles.successBarTrack}><Animated.View style={[styles.successBarFill, anim.barStyle]} /></View>
            </Animated.View>
          </Animated.View>
        </Animated.View> : null}

      <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
        <View style={styles.header}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
          <Text style={styles.wordmark}>REQUEST DRINK</Text><View style={styles.headerButton} />
        </View>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Text numberOfLines={1} style={styles.event}>{route.params.eventTitle}</Text>
          <Text accessibilityRole="header" style={styles.title}>What can we make?</Text>

          <SpringPressable onPress={() => { setSelected(null); setStudioOpen(true); }} style={styles.studioCard}>
            <View style={styles.studioIcon}><WiggleIcon color={colors.ink} name="color-filter-outline" size={20} /></View>
            <View style={styles.studioCopy}>
              <Text style={styles.studioTitle}>Build your own</Text>
              <Text style={styles.studioCaption}>Base, mixer, strength, garnish — five steps.</Text>
            </View>
            <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />
          </SpringPressable>

          {mine.length ? <>
            <Text style={styles.sectionLabel}>YOUR SAVED DRINKS</Text>
            <View style={styles.list}>{mine.map((preset, index) => <Entrance delay={Math.min(index * 30, 180)} key={preset.id}><PresetCard onPress={() => setSelected(preset)} preset={preset} saved selected={selected?.id === preset.id} /></Entrance>)}</View>
          </> : null}

          <Text style={styles.sectionLabel}>MOST POPULAR</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.horizontal}>
            {popular.map((preset, index) => <Entrance delay={Math.min(index * 35, 175)} key={preset.id}><PresetCard compact onPress={() => setSelected(preset)} preset={preset} selected={selected?.id === preset.id} /></Entrance>)}
          </ScrollView>

          <Text style={styles.sectionLabel}>ALL DRINKS</Text>
          <View style={styles.list}>{remaining.map((preset, index) => <Entrance delay={Math.min(index * 24, 190)} key={preset.id}><PresetCard onPress={() => setSelected(preset)} preset={preset} selected={selected?.id === preset.id} /></Entrance>)}</View>
        </ScrollView>

        {selected ? <View style={styles.footer}>
          <SpringPressable disabled={sending} onPress={() => void requestPreset(selected)} style={[styles.requestButton, sending && styles.disabled]}>
            <Text style={styles.requestText}>{sending ? 'Routing' : `Send the ${selected.name.toLowerCase()}`}</Text>{sending ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
          </SpringPressable>
        </View> : null}
      </SafeAreaView>
    </View>
  );
}

function PresetCard({ compact = false, onPress, preset, saved = false, selected }: { compact?: boolean; onPress: () => void; preset: DrinkPreset; saved?: boolean; selected: boolean }) {
  return <SpringPressable onPress={() => { void Haptics.selectionAsync(); onPress(); }} scaleTo={.965} style={[styles.preset, compact && styles.presetCompact, selected && styles.presetSelected]}>
    <View style={[styles.presetIcon, selected && styles.presetIconSelected]}><WiggleIcon color={selected ? colors.ink : colors.inverse} name={saved ? 'bookmark' : 'wine-outline'} size={17} /></View>
    <View style={styles.presetCopy}><Text numberOfLines={1} style={[styles.presetName, selected && styles.presetNameSelected]}>{preset.name}</Text><Text numberOfLines={1} style={[styles.presetDetail, selected && styles.presetDetailSelected]}>{[preset.alcohol, preset.mixer, preset.strength].filter(Boolean).join(' · ')}</Text></View>
    {!compact ? <WiggleIcon color={selected ? colors.inverse : colors.faint} name={selected ? 'checkmark-circle' : 'chevron-forward'} size={19} /> : null}
  </SpringPressable>;
}

/**
 * Every animated node is built once, up front. Creating interpolations during render attaches new
 * native nodes to values that are mid-flight, which is what made the success sheet blow up.
 */
function createSuccessAnimation() {
  const backdrop = new Animated.Value(0);
  const opacity = new Animated.Value(0);
  const scale = new Animated.Value(.9);
  const lift = new Animated.Value(46);
  const check = new Animated.Value(.3);
  const spin = new Animated.Value(0);
  const rings = [new Animated.Value(0), new Animated.Value(0)];
  const lines = [0, 1, 2, 3].map(() => new Animated.Value(0));
  const bar = new Animated.Value(0);
  return {
    backdrop, opacity, scale, lift, check, spin, rings, lines, bar,
    backdropStyle: { opacity: backdrop },
    cardStyle: { opacity, transform: [{ translateY: lift }, { scale }] },
    checkStyle: { transform: [{ scale: check }, { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '0deg'] }) }] },
    // A hairline ripple off the tick: visible at the rim, gone before it reaches the card edge.
    ringStyles: rings.map((ring) => ({
      opacity: ring.interpolate({ inputRange: [0, .08, 1], outputRange: [0, .22, 0] }),
      transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.5] }) }],
    })),
    lineStyles: lines.map((line) => ({
      opacity: line,
      transform: [{ translateY: line.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
    })),
    barStyle: { transform: [{ scaleX: bar }] },
  };
}

function ringPulse(value: Animated.Value, lead: number) {
  return Animated.loop(Animated.sequence([
    Animated.delay(lead),
    Animated.timing(value, { toValue: 1, duration: 2100, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    Animated.delay(1050 - lead),
  ]));
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, root: { flex: 1, backgroundColor: colors.canvas }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8 },
  content: { paddingHorizontal: 24, paddingTop: 23, paddingBottom: 124 }, event: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase' }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 38, letterSpacing: -1.7, marginTop: 10, marginBottom: 24 },
  studioCard: { minHeight: 84, borderRadius: 24, backgroundColor: colors.ink, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' }, studioIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' }, studioCopy: { flex: 1, marginLeft: 13, marginRight: 10 }, studioTitle: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -.3 }, studioCaption: { color: colors.onInk, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  sectionLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3, marginTop: 28, marginBottom: 11 }, horizontal: { marginHorizontal: -24, paddingLeft: 24 }, list: { gap: 7 },
  preset: { minHeight: 67, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center' }, presetCompact: { width: 175, marginRight: 8, paddingRight: 13 }, presetSelected: { backgroundColor: colors.ink }, presetIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, presetIconSelected: { backgroundColor: colors.inverse }, presetCopy: { flex: 1, marginLeft: 11 }, presetName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, presetNameSelected: { color: colors.inverse }, presetDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, textTransform: 'capitalize' }, presetDetailSelected: { color: colors.onInk },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 11, paddingBottom: 18, backgroundColor: colors.canvas }, requestButton: { height: 60, borderRadius: 20, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 }, requestText: { flex: 1, marginRight: 12, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 }, disabled: { opacity: .55 },
  successLayer: { ...StyleSheet.absoluteFillObject, zIndex: 10, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.scrim },
  successCard: { width: '100%', borderRadius: 32, backgroundColor: colors.canvas, paddingHorizontal: 28, paddingTop: 38, paddingBottom: 24, alignItems: 'center', overflow: 'hidden' },
  successIconStage: { width: 66, height: 66, alignItems: 'center', justifyContent: 'center' }, successRing: { position: 'absolute', width: 66, height: 66, borderRadius: 33, borderWidth: 1, borderColor: colors.ink }, successIcon: { width: 66, height: 66, borderRadius: 33, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  successKicker: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.6, textAlign: 'center', marginTop: 30 }, successDrink: { color: colors.ink, fontFamily: fonts.regular, fontSize: 28, lineHeight: 34, letterSpacing: -1.3, textAlign: 'center', marginTop: 11 }, successBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 10 },
  successFoot: { alignSelf: 'stretch' }, successDone: { height: 58, borderRadius: 19, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, successDoneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 }, successBarTrack: { height: 2, borderRadius: 1, backgroundColor: colors.line, marginTop: 16, overflow: 'hidden' }, successBarFill: { width: '100%', height: 2, borderRadius: 1, backgroundColor: colors.ink, transformOrigin: 'left' },
});
