import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Animated, Modal, PanResponder, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from './Motion';
import type { DrinkStrength } from '../lib/drinks';
import { colors, fonts } from '../theme';

export type CustomDrinkSpec = {
  name: string;
  alcohol: string | null;
  mixer: string | null;
  strength: DrinkStrength;
  notes: string | null;
};

type Draft = { base: string | null; mixer: string | null; strength: DrinkStrength; garnish: string | null };
type Option = { icon: IconName; note: string; value: string };
type IconName = keyof typeof Ionicons.glyphMap;

const NO_ALCOHOL = 'No alcohol';
const NO_MIXER = 'Straight up';
const NO_GARNISH = 'No garnish';

const BASES: Option[] = [
  { value: 'Vodka', note: 'Clean, neutral', icon: 'snow-outline' },
  { value: 'Gin', note: 'Botanical, bright', icon: 'leaf-outline' },
  { value: 'Tequila', note: 'Agave, warm', icon: 'sunny-outline' },
  { value: 'White rum', note: 'Light, sweet', icon: 'partly-sunny-outline' },
  { value: 'Dark rum', note: 'Rich, molasses', icon: 'moon-outline' },
  { value: 'Whiskey', note: 'Smoky, bold', icon: 'flame-outline' },
  { value: 'Bourbon', note: 'Vanilla, oak', icon: 'bonfire-outline' },
  { value: 'Aperol', note: 'Bitter orange', icon: 'aperture-outline' },
  { value: 'Prosecco', note: 'Sparkling, dry', icon: 'sparkles-outline' },
  { value: NO_ALCOHOL, note: 'Zero proof', icon: 'ban-outline' },
];
const MIXERS: Option[] = [
  { value: 'Soda water', note: 'Crisp, dry', icon: 'water-outline' },
  { value: 'Tonic water', note: 'Bitter, bright', icon: 'beaker-outline' },
  { value: 'Cola', note: 'Sweet, classic', icon: 'pint-outline' },
  { value: 'Ginger beer', note: 'Spiced, sharp', icon: 'flash-outline' },
  { value: 'Lemonade', note: 'Sweet, citrus', icon: 'sunny-outline' },
  { value: 'Orange juice', note: 'Fresh, round', icon: 'nutrition-outline' },
  { value: 'Cranberry', note: 'Tart, red', icon: 'heart-outline' },
  { value: 'Pineapple', note: 'Tropical', icon: 'leaf-outline' },
  { value: 'Grapefruit soda', note: 'Zesty, pink', icon: 'color-filter-outline' },
  { value: 'Lime + mint', note: 'Garden fresh', icon: 'flower-outline' },
  { value: 'Coffee', note: 'Dark, rich', icon: 'cafe-outline' },
  { value: NO_MIXER, note: 'Nothing added', icon: 'remove-outline' },
];
const GARNISHES: Option[] = [
  { value: 'Lime wedge', note: 'The default', icon: 'leaf-outline' },
  { value: 'Lemon twist', note: 'Oils on top', icon: 'sunny-outline' },
  { value: 'Fresh mint', note: 'Slap it first', icon: 'flower-outline' },
  { value: 'Orange slice', note: 'Sweet edge', icon: 'nutrition-outline' },
  { value: 'Cherry', note: 'Old school', icon: 'ellipse' },
  { value: 'Olive', note: 'Savoury', icon: 'ellipse-outline' },
  { value: 'Salt rim', note: 'Sharpens it', icon: 'sparkles-outline' },
  { value: 'Cucumber', note: 'Cool, clean', icon: 'water-outline' },
  { value: NO_GARNISH, note: 'Keep it plain', icon: 'ban-outline' },
];
const STRENGTHS: Array<{ pour: string; note: string; value: DrinkStrength; icon: IconName }> = [
  { value: 'light', pour: 'Half a shot', note: 'Barely there. Made for a long night.', icon: 'partly-sunny-outline' },
  { value: 'standard', pour: 'One shot', note: 'The house measure. Balanced.', icon: 'speedometer-outline' },
  { value: 'strong', pour: 'Double shot', note: 'Heavy hand. You have been warned.', icon: 'flame-outline' },
];
const STEPS: Array<{ kicker: string; title: string; caption: string; icon: IconName }> = [
  { kicker: 'STEP 01', title: 'Choose your base.', caption: 'The spirit everything else is built on.', icon: 'wine-outline' },
  { kicker: 'STEP 02', title: 'Pick your mixer.', caption: 'What it gets stretched with.', icon: 'water-outline' },
  { kicker: 'STEP 03', title: 'How strong?', caption: 'Tell the bartender how to pour it.', icon: 'speedometer-outline' },
  { kicker: 'STEP 04', title: 'Finishing touch.', caption: 'The bit that makes it look expensive.', icon: 'flower-outline' },
  { kicker: 'LAST STEP', title: 'Your drink.', caption: 'Everything the bar needs to know.', icon: 'checkmark-circle-outline' },
];

type Props = {
  onClose: () => void;
  onRequest: (drink: CustomDrinkSpec) => void;
  onSave: (drink: CustomDrinkSpec) => void;
  saving: boolean;
  sending: boolean;
  visible: boolean;
};

export function CustomDrinkStudio({ onClose, onRequest, onSave, saving, sending, visible }: Props) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>({ base: null, mixer: null, strength: 'standard', garnish: null });
  const spec = buildSpec(draft);
  const ready = [draft.base, draft.mixer, draft.strength, draft.garnish][step] !== null;
  const last = step === STEPS.length - 1;

  const go = (next: number) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setStep(Math.min(Math.max(next, 0), STEPS.length - 1));
  };
  const choose = (patch: Partial<Draft>) => {
    void Haptics.selectionAsync();
    setDraft((value) => ({ ...value, ...patch }));
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} statusBarTranslucent visible={visible}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
        <View style={styles.header}>
          <IconButton accessibilityLabel="Close the drink builder" color={colors.ink} name="close" onPress={onClose} size={22} style={styles.headerButton} />
          <Text style={styles.wordmark}>BUILD YOUR OWN</Text>
          <Text style={styles.stepCount}>{String(step + 1).padStart(2, '0')}<Text style={styles.stepCountTotal}> / {String(STEPS.length).padStart(2, '0')}</Text></Text>
        </View>
        <View style={styles.progress}>{STEPS.map((item, index) => <View key={item.kicker} style={[styles.progressSegment, index <= step && styles.progressSegmentDone]} />)}</View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <Entrance delay={20} distance={14} key={step}>
            <View style={styles.stepMark}><Ionicons color={colors.ink} name={STEPS[step].icon} size={19} /></View>
            <Text style={styles.kicker}>{STEPS[step].kicker}</Text>
            <Text accessibilityRole="header" style={styles.title}>{STEPS[step].title}</Text>
            <Text style={styles.caption}>{STEPS[step].caption}</Text>
            {step > 0 && !last ? <Text numberOfLines={1} style={styles.breadcrumb}>{summarise(draft, step)}</Text> : null}

            {step === 0 ? <OptionGrid onSelect={(base) => choose({ base })} options={BASES} selected={draft.base} /> : null}
            {step === 1 ? <OptionGrid onSelect={(mixer) => choose({ mixer })} options={MIXERS} selected={draft.mixer} /> : null}
            {step === 2 ? <StrengthSlider onChange={(strength) => choose({ strength })} value={draft.strength} /> : null}
            {step === 3 ? <OptionGrid onSelect={(garnish) => choose({ garnish })} options={GARNISHES} selected={draft.garnish} /> : null}

            {last ? <View style={styles.review}>
              <LinearGradient colors={['#2F2F2A', '#11110F']} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={styles.reviewCard}>
                <Text style={styles.reviewKicker}>BUILT BY YOU</Text>
                <Text style={styles.reviewName}>{spec.name}</Text>
                <View style={styles.reviewDivider} />
                <SpecRow label="BASE" onPress={() => go(0)} value={draft.base ?? '—'} />
                <SpecRow label="MIXER" onPress={() => go(1)} value={draft.mixer ?? '—'} />
                <SpecRow label="STRENGTH" onPress={() => go(2)} value={draft.strength} />
                <SpecRow label="GARNISH" last onPress={() => go(3)} value={draft.garnish ?? '—'} />
              </LinearGradient>
              <SpringPressable disabled={sending} onPress={() => onRequest(spec)} style={[styles.send, sending && styles.dimmed]}>
                <Text style={styles.sendText}>{sending ? 'Routing to the bar' : 'Send it to the bar'}</Text>
                {sending ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
              </SpringPressable>
              <WigglePressable disabled={saving} onPress={() => onSave(spec)} style={styles.savePreset}>
                {saving ? <ActivityIndicator color={colors.ink} /> : <><WiggleIcon color={colors.ink} name="bookmark-outline" size={16} /><Text style={styles.savePresetText}>Save as a preset</Text></>}
              </WigglePressable>
            </View> : null}
          </Entrance>
        </ScrollView>

        {last ? null : <View style={styles.footer}>
          {step > 0 ? <WigglePressable onPress={() => go(step - 1)} style={styles.back}><WiggleIcon color={colors.ink} name="arrow-back" size={18} /></WigglePressable> : null}
          <SpringPressable containerStyle={styles.nextWrap} disabled={!ready} onPress={() => go(step + 1)} style={[styles.next, !ready && styles.dimmed]}>
            <Text style={styles.nextText}>{ready ? 'Continue' : 'Pick one to continue'}</Text>
            <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />
          </SpringPressable>
        </View>}
      </SafeAreaView>
    </Modal>
  );
}

/** A drag-or-tap slider that snaps to the three pours the bar actually recognises. */
function StrengthSlider({ onChange, value }: { onChange: (value: DrinkStrength) => void; value: DrinkStrength }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const index = STRENGTHS.findIndex((item) => item.value === value);
  const current = STRENGTHS[index] ?? STRENGTHS[1];
  const step = trackWidth ? trackWidth / (STRENGTHS.length - 1) : 0;
  const thumb = useRef(new Animated.Value(0)).current;
  const latest = useRef({ index, step });
  latest.current = { index, step };

  useEffect(() => {
    if (!step) return;
    Animated.spring(thumb, { toValue: index * step, damping: 18, stiffness: 210, mass: .7, useNativeDriver: true }).start();
  }, [index, step, thumb]);

  const settle = (position: number) => {
    const { step: width } = latest.current;
    if (!width) return;
    const next = Math.round(Math.min(Math.max(position, 0), width * (STRENGTHS.length - 1)) / width);
    if (next !== latest.current.index) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onChange(STRENGTHS[next].value);
    }
  };

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => settle(event.nativeEvent.locationX),
    onPanResponderMove: (event) => settle(event.nativeEvent.locationX),
  })).current;

  return <View style={styles.slider}>
    <View style={styles.sliderReadout}>
      <View style={styles.sliderMark}><Ionicons color={colors.inverse} name={current.icon} size={19} /></View>
      <View style={styles.sliderCopy}>
        <Text style={styles.sliderValue}>{current.value}</Text>
        <Text style={styles.sliderPour}>{current.pour}</Text>
      </View>
    </View>
    <Text style={styles.sliderNote}>{current.note}</Text>

    <View onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)} style={styles.sliderTrack} {...pan.panHandlers}>
      <View style={styles.sliderRail} />
      {STRENGTHS.map((item, stop) => <View key={item.value} style={[styles.sliderStop, { left: stop * step - 3 }, stop <= index && styles.sliderStopOn]} />)}
      {step ? <Animated.View style={[styles.sliderThumb, { transform: [{ translateX: thumb }] }]} /> : null}
    </View>

    <View style={styles.sliderLabels}>{STRENGTHS.map((item, stop) => <Text key={item.value} style={[styles.sliderLabel, stop === 0 && styles.sliderLabelStart, stop === STRENGTHS.length - 1 && styles.sliderLabelEnd, stop === index && styles.sliderLabelOn]}>{item.value}</Text>)}</View>
  </View>;
}

function OptionGrid({ onSelect, options, selected }: { onSelect: (value: string) => void; options: Option[]; selected: string | null }) {
  return <View style={styles.grid}>{options.map((option, index) => {
    const active = selected === option.value;
    return <Entrance delay={Math.min(index * 28, 200)} distance={12} key={option.value} style={styles.gridItem}>
      <WigglePressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onSelect(option.value)} style={[styles.optionCard, active && styles.optionCardActive]}>
        <View style={styles.optionTop}>
          <WiggleIcon color={active ? colors.inverse : colors.ink} name={option.icon} size={20} />
          <View style={[styles.optionDot, active && styles.optionDotActive]}>{active ? <WiggleIcon color={colors.ink} name="checkmark" size={11} /> : null}</View>
        </View>
        <Text numberOfLines={1} style={[styles.optionName, active && styles.invertedName]}>{option.value}</Text>
        <Text numberOfLines={1} style={[styles.optionNote, active && styles.invertedNote]}>{option.note}</Text>
      </WigglePressable>
    </Entrance>;
  })}</View>;
}

function SpecRow({ label, last = false, onPress, value }: { label: string; last?: boolean; onPress: () => void; value: string }) {
  return <WigglePressable onPress={onPress} style={[styles.specRow, last && styles.specRowLast]}>
    <Text style={styles.specLabel}>{label}</Text>
    <Text numberOfLines={1} style={styles.specValue}>{value}</Text>
    <WiggleIcon color={colors.onInkFaint} name="create-outline" size={13} />
  </WigglePressable>;
}

function summarise(draft: Draft, step: number) {
  return [draft.base, step > 1 ? draft.mixer : null, step > 2 ? draft.strength : null].filter(Boolean).join('  ·  ');
}

export function buildSpec(draft: Draft): CustomDrinkSpec {
  const alcohol = draft.base && draft.base !== NO_ALCOHOL ? draft.base : null;
  const mixer = draft.mixer && draft.mixer !== NO_MIXER ? draft.mixer : null;
  const garnish = draft.garnish && draft.garnish !== NO_GARNISH ? draft.garnish : null;
  const name = alcohol && mixer ? `${alcohol} & ${mixer.toLowerCase()}`
    : alcohol ? `${alcohol}, neat`
    : mixer ? `${mixer}, zero proof`
    : 'Custom drink';
  return { name, alcohol, mixer, strength: draft.strength, notes: garnish ? `Garnish: ${garnish.toLowerCase()}` : null };
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 60, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8 },
  stepCount: { width: 40, color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, textAlign: 'right' },
  stepCountTotal: { color: colors.faint },
  progress: { flexDirection: 'row', gap: 4, paddingHorizontal: 24, paddingTop: 4 },
  progressSegment: { flex: 1, height: 3, borderRadius: 2, backgroundColor: colors.line },
  progressSegmentDone: { backgroundColor: colors.ink },
  content: { paddingHorizontal: 24, paddingTop: 30, paddingBottom: 130 },
  stepMark: { width: 46, height: 46, borderRadius: 16, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  kicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 36, letterSpacing: -1.7, marginTop: 11 },
  caption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, maxWidth: 290, marginTop: 9 },
  breadcrumb: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: .6, marginTop: 16, textTransform: 'uppercase' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 24 },
  gridItem: { width: '48.3%' },
  optionCard: { minHeight: 118, borderRadius: 22, borderWidth: 1, borderColor: colors.line, padding: 15, justifyContent: 'flex-end' },
  optionCardActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  optionTop: { position: 'absolute', left: 15, right: 13, top: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionDot: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  optionDotActive: { backgroundColor: colors.inverse, borderColor: colors.inverse },
  optionName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, letterSpacing: -.3 },
  optionNote: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 4 },
  invertedName: { color: colors.inverse },
  invertedNote: { color: colors.onInk },
  slider: { marginTop: 26 },
  sliderReadout: { flexDirection: 'row', alignItems: 'center' },
  sliderMark: { width: 50, height: 50, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  sliderCopy: { flex: 1, marginLeft: 14 },
  sliderValue: { color: colors.ink, fontFamily: fonts.regular, fontSize: 26, letterSpacing: -1.1, textTransform: 'capitalize' },
  sliderPour: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: .8, marginTop: 3, textTransform: 'uppercase' },
  sliderNote: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 16 },
  sliderTrack: { height: 52, marginTop: 26, marginHorizontal: 11, justifyContent: 'center' },
  sliderRail: { height: 3, borderRadius: 2, backgroundColor: colors.line },
  sliderStop: { position: 'absolute', width: 7, height: 7, borderRadius: 4, backgroundColor: colors.line },
  sliderStopOn: { backgroundColor: colors.ink },
  sliderThumb: { position: 'absolute', left: -14, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.ink, borderWidth: 4, borderColor: colors.canvas },
  sliderLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  sliderLabel: { flex: 1, color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: .8, textAlign: 'center', textTransform: 'uppercase' },
  sliderLabelStart: { textAlign: 'left' },
  sliderLabelEnd: { textAlign: 'right' },
  sliderLabelOn: { color: colors.ink },
  review: { marginTop: 24 },
  reviewCard: { borderRadius: 28, padding: 22, overflow: 'hidden' },
  reviewKicker: { color: colors.onInk, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.5 },
  reviewName: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 30, lineHeight: 36, letterSpacing: -1.3, marginTop: 9 },
  reviewDivider: { height: 1, backgroundColor: colors.onInkLine, marginTop: 20 },
  specRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#FFFFFF12' },
  specRowLast: { borderBottomWidth: 0 },
  specLabel: { width: 88, color: colors.onInkFaint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2 },
  specValue: { flex: 1, color: colors.inverse, fontFamily: fonts.medium, fontSize: 12, textTransform: 'capitalize' },
  send: { height: 62, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sendText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  savePreset: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 4 },
  savePresetText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 20, flexDirection: 'row', alignItems: 'center', gap: 9, backgroundColor: colors.canvas },
  back: { width: 60, height: 60, borderRadius: 20, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  nextWrap: { flex: 1 },
  next: { height: 60, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nextText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 },
  dimmed: { opacity: .45 },
});
