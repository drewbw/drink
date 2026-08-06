import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, SpringPressable } from '../components/Motion';
import {
  createDrinkRequest,
  getDrinkPresets,
  saveDrinkPreset,
  type DrinkPreset,
  type DrinkStrength,
} from '../lib/drinks';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'DrinkRequest'>;
type CustomDrink = { name: string; alcohol: string; mixer: string; strength: DrinkStrength };
const STRENGTHS: DrinkStrength[] = ['light', 'standard', 'strong'];
const POPULAR_NAMES = ['Margarita', 'Espresso martini', 'Vodka soda', 'Gin & tonic', 'Mojito'];

export function DrinkRequestScreen({ navigation, route }: Props) {
  const [presets, setPresets] = useState<DrinkPreset[]>([]);
  const [selected, setSelected] = useState<DrinkPreset | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState<CustomDrink>({ name: '', alcohol: '', mixer: '', strength: 'standard' });
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [success, setSuccess] = useState<{ bartender: string; drink: string } | null>(null);
  const successScale = useRef(new Animated.Value(.82)).current;
  const successOpacity = useRef(new Animated.Value(0)).current;
  const successLift = useRef(new Animated.Value(24)).current;
  const checkScale = useRef(new Animated.Value(.35)).current;
  const haloProgress = useRef(new Animated.Value(0)).current;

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

  const mine = useMemo(() => presets.filter((preset) => preset.owner_id), [presets]);
  const global = useMemo(() => presets.filter((preset) => !preset.owner_id), [presets]);
  const popular = useMemo(() => POPULAR_NAMES.flatMap((name) => global.filter((preset) => preset.name === name)), [global]);
  const remaining = useMemo(() => global.filter((preset) => !POPULAR_NAMES.includes(preset.name)), [global]);

  useEffect(() => {
    if (!success) return;
    successScale.setValue(.82);
    successOpacity.setValue(0);
    successLift.setValue(24);
    checkScale.setValue(.35);
    haloProgress.setValue(0);
    Animated.parallel([
      Animated.spring(successScale, { toValue: 1, damping: 13, stiffness: 175, mass: .7, useNativeDriver: true }),
      Animated.spring(successLift, { toValue: 0, damping: 15, stiffness: 150, mass: .7, useNativeDriver: true }),
      Animated.timing(successOpacity, { toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([
        Animated.delay(85),
        Animated.spring(checkScale, { toValue: 1, damping: 9, stiffness: 240, mass: .55, useNativeDriver: true }),
      ]),
      Animated.sequence([
        Animated.delay(120),
        Animated.timing(haloProgress, { toValue: 1, duration: 540, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]).start();
    const haptic = setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), 170);
    return () => clearTimeout(haptic);
  }, [checkScale, haloProgress, success, successLift, successOpacity, successScale]);

  const dismissSuccess = () => {
    Animated.parallel([
      Animated.timing(successOpacity, { toValue: 0, duration: 150, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(successScale, { toValue: .96, duration: 150, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
    ]).start(() => navigation.goBack());
  };

  const request = async (drink: Pick<DrinkPreset, 'id' | 'name' | 'alcohol' | 'mixer' | 'strength'>) => {
    setSending(true);
    try {
      const result = await createDrinkRequest(route.params.eventId, drink);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSuccess({ bartender: result.assigned_bartender_name, drink: drink.name });
    } catch (error) {
      const message = error instanceof Error && error.message.includes('bartender')
        ? 'No bartender is available yet.'
        : 'Check your connection and try again.';
      Alert.alert('Could not request drink', message);
    } finally {
      setSending(false);
    }
  };

  const requestCustom = async () => {
    const name = custom.name.trim() || [custom.alcohol, custom.mixer].filter(Boolean).join(' & ') || 'Custom drink';
    await request({ id: '', name, alcohol: custom.alcohol || null, mixer: custom.mixer || null, strength: custom.strength });
  };

  const saveCustom = async () => {
    const name = custom.name.trim() || [custom.alcohol, custom.mixer].filter(Boolean).join(' & ');
    if (!name) {
      Alert.alert('Name your drink', 'Add a drink name, alcohol, or mixer first.');
      return;
    }
    try {
      await saveDrinkPreset({ name, alcohol: custom.alcohol || null, mixer: custom.mixer || null, strength: custom.strength });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Preset saved', 'It will be at the top next time.');
      await load();
    } catch {
      Alert.alert('Could not save preset', 'Check your connection and try again.');
    }
  };

  if (loading) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <Modal animationType="fade" onRequestClose={dismissSuccess} statusBarTranslucent transparent visible={Boolean(success)}>
        <View style={styles.successBackdrop}><Animated.View style={[styles.successCard, { opacity: successOpacity, transform: [{ translateY: successLift }, { scale: successScale }] }]}>
          <View style={styles.successIconStage}><Animated.View style={[styles.successHalo, { opacity: haloProgress.interpolate({ inputRange: [0, .45, 1], outputRange: [0, .26, 0] }), transform: [{ scale: haloProgress.interpolate({ inputRange: [0, 1], outputRange: [.7, 1.85] }) }] }]} /><Animated.View style={[styles.successIcon, { transform: [{ scale: checkScale }] }]}><Ionicons color={colors.ink} name="checkmark" size={34} /></Animated.View></View>
          <Text style={styles.successKicker}>REQUEST SENT</Text><Text numberOfLines={2} style={styles.successDrink}>{success?.drink}</Text>
          <Text style={styles.successBody}>{success?.bartender === 'Event bar' ? 'Your order is live in the bar queue.' : `${success?.bartender} has it. You are in the queue.`}</Text>
          <Pressable onPress={dismissSuccess} style={styles.successDone}><Text style={styles.successDoneText}>Back to event</Text><Ionicons color={colors.ink} name="arrow-forward" size={18} /></Pressable>
        </Animated.View></View>
      </Modal>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={styles.header}>
          <Pressable accessibilityLabel="Go back" onPress={() => navigation.goBack()} style={styles.headerButton}><Ionicons color={colors.ink} name="arrow-back" size={21} /></Pressable>
          <Text style={styles.wordmark}>REQUEST DRINK</Text><View style={styles.headerButton} />
        </View>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text numberOfLines={1} style={styles.event}>{route.params.eventTitle}</Text>
          <Text accessibilityRole="header" style={styles.title}>What can we make?</Text>

          {mine.length ? <>
            <Text style={styles.sectionLabel}>YOUR PRESETS</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.horizontal}>
              {mine.map((preset, index) => <Entrance delay={Math.min(index * 35, 175)} key={preset.id}><PresetCard compact onPress={() => { setCustomOpen(false); setSelected(preset); }} preset={preset} selected={selected?.id === preset.id} /></Entrance>)}
            </ScrollView>
          </> : null}

          <Text style={styles.sectionLabel}>MOST POPULAR</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.horizontal}>
            {popular.map((preset, index) => <Entrance delay={Math.min(index * 35, 175)} key={preset.id}><PresetCard compact onPress={() => { setCustomOpen(false); setSelected(preset); }} preset={preset} selected={selected?.id === preset.id} /></Entrance>)}
          </ScrollView>

          <Text style={styles.sectionLabel}>ALL DRINKS</Text>
          <View style={styles.list}>{remaining.map((preset, index) => <Entrance delay={Math.min(index * 24, 190)} key={preset.id}><PresetCard onPress={() => { setCustomOpen(false); setSelected(preset); }} preset={preset} selected={selected?.id === preset.id} /></Entrance>)}</View>

          <SpringPressable onPress={() => { void Haptics.selectionAsync(); setSelected(null); setCustomOpen((value) => !value); }} style={[styles.customToggle, customOpen && styles.customToggleOpen]}>
            <View><Text style={[styles.customTitle, customOpen && styles.customTitleOpen]}>Custom</Text><Text style={[styles.customCaption, customOpen && styles.customCaptionOpen]}>Make it exactly yours</Text></View>
            <Ionicons color={customOpen ? colors.inverse : colors.ink} name={customOpen ? 'chevron-up' : 'add'} size={19} />
          </SpringPressable>

          {customOpen ? <View style={styles.customForm}>
            <Field label="DRINK NAME" onChangeText={(name) => setCustom((value) => ({ ...value, name }))} placeholder="My usual" value={custom.name} />
            <View style={styles.fieldRow}>
              <View style={styles.half}><Field label="ALCOHOL" onChangeText={(alcohol) => setCustom((value) => ({ ...value, alcohol }))} placeholder="Vodka" value={custom.alcohol} /></View>
              <View style={styles.half}><Field label="MIXER" onChangeText={(mixer) => setCustom((value) => ({ ...value, mixer }))} placeholder="Soda" value={custom.mixer} /></View>
            </View>
            <Text style={styles.fieldLabel}>STRENGTH</Text>
            <View style={styles.strengthRow}>{STRENGTHS.map((strength) => <Pressable key={strength} onPress={() => setCustom((value) => ({ ...value, strength }))} style={[styles.strength, custom.strength === strength && styles.strengthSelected]}><Text style={[styles.strengthText, custom.strength === strength && styles.strengthTextSelected]}>{strength}</Text></Pressable>)}</View>
            <Pressable onPress={() => void saveCustom()} style={styles.savePreset}><Ionicons color={colors.ink} name="bookmark-outline" size={16} /><Text style={styles.savePresetText}>Save as preset</Text></Pressable>
          </View> : null}
        </ScrollView>

        {(selected || customOpen) ? <View style={styles.footer}>
          <SpringPressable disabled={sending} onPress={() => selected ? void request(selected) : void requestCustom()} style={[styles.requestButton, sending && styles.disabled]}>
            <Text style={styles.requestText}>{sending ? 'Routing' : 'Request drink'}</Text>{sending ? <ActivityIndicator color={colors.inverse} /> : <Ionicons color={colors.inverse} name="arrow-forward" size={20} />}
          </SpringPressable>
        </View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PresetCard({ compact = false, onPress, preset, selected }: { compact?: boolean; onPress: () => void; preset: DrinkPreset; selected: boolean }) {
  return <SpringPressable onPress={() => { void Haptics.selectionAsync(); onPress(); }} scaleTo={.965} style={[styles.preset, compact && styles.presetCompact, selected && styles.presetSelected]}>
    <View style={[styles.presetIcon, selected && styles.presetIconSelected]}><Ionicons color={selected ? colors.ink : colors.inverse} name="wine-outline" size={17} /></View>
    <View style={styles.presetCopy}><Text numberOfLines={1} style={[styles.presetName, selected && styles.presetNameSelected]}>{preset.name}</Text><Text numberOfLines={1} style={[styles.presetDetail, selected && styles.presetDetailSelected]}>{[preset.alcohol, preset.mixer, preset.strength].filter(Boolean).join(' · ')}</Text></View>
    {!compact ? <Ionicons color={selected ? colors.inverse : colors.faint} name={selected ? 'checkmark-circle' : 'chevron-forward'} size={19} /> : null}
  </SpringPressable>;
}

function Field({ label, ...props }: { label: string; value: string; placeholder: string; onChangeText: (value: string) => void }) {
  return <View><Text style={styles.fieldLabel}>{label}</Text><TextInput autoCapitalize="words" placeholderTextColor={colors.faint} style={styles.input} {...props} /></View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 }, loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 62, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }, wordmark: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10, letterSpacing: 1.8 },
  content: { paddingHorizontal: 24, paddingTop: 23, paddingBottom: 124 }, event: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.2, textTransform: 'uppercase' }, title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 38, letterSpacing: -1.7, marginTop: 10 },
  sectionLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.3, marginTop: 28, marginBottom: 11 }, horizontal: { marginHorizontal: -24, paddingLeft: 24 }, list: { gap: 7 },
  preset: { minHeight: 67, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center' }, presetCompact: { width: 175, marginRight: 8, paddingRight: 13 }, presetSelected: { backgroundColor: colors.ink }, presetIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, presetIconSelected: { backgroundColor: colors.inverse }, presetCopy: { flex: 1, marginLeft: 11 }, presetName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 }, presetNameSelected: { color: colors.inverse }, presetDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, textTransform: 'capitalize' }, presetDetailSelected: { color: '#A9AAA5' },
  customToggle: { minHeight: 68, borderRadius: 20, marginTop: 9, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.line }, customToggleOpen: { backgroundColor: colors.ink, borderColor: colors.ink }, customTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, customTitleOpen: { color: colors.inverse }, customCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3 }, customCaptionOpen: { color: '#A9AAA5' },
  customForm: { paddingTop: 6 }, fieldRow: { flexDirection: 'row', gap: 10 }, half: { flex: 1 }, fieldLabel: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.1, marginTop: 18, marginBottom: 7 }, input: { height: 50, borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 14, color: colors.ink, fontFamily: fonts.medium, fontSize: 12 }, strengthRow: { flexDirection: 'row', gap: 7 }, strength: { flex: 1, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface }, strengthSelected: { backgroundColor: colors.ink }, strengthText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, textTransform: 'capitalize' }, strengthTextSelected: { color: colors.inverse }, savePreset: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }, savePresetText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 24, paddingTop: 11, paddingBottom: 18, backgroundColor: colors.canvas }, requestButton: { height: 60, borderRadius: 20, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 }, requestText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14 }, disabled: { opacity: .55 },
  successBackdrop: { flex: 1, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: '#00000099' }, successCard: { width: '100%', borderRadius: 30, backgroundColor: colors.ink, padding: 24 }, successIconStage: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }, successHalo: { position: 'absolute', width: 64, height: 64, borderRadius: 22, backgroundColor: '#B7FF00' }, successIcon: { width: 64, height: 64, borderRadius: 22, backgroundColor: '#B7FF00', alignItems: 'center', justifyContent: 'center' }, successKicker: { color: '#B7FF00', fontFamily: fonts.extraBold, fontSize: 8, letterSpacing: 1.5, marginTop: 25 }, successDrink: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 29, lineHeight: 35, letterSpacing: -1.2, marginTop: 7 }, successBody: { color: '#A9AAA5', fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 8 }, successDone: { height: 56, borderRadius: 18, backgroundColor: colors.inverse, paddingHorizontal: 17, marginTop: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, successDoneText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
});
