import { useCallback, useMemo, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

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

export function DrinkRequestScreen({ navigation, route }: Props) {
  const [presets, setPresets] = useState<DrinkPreset[]>([]);
  const [selected, setSelected] = useState<DrinkPreset | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [custom, setCustom] = useState<CustomDrink>({ name: '', alcohol: '', mixer: '', strength: 'standard' });
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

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

  const request = async (drink: Pick<DrinkPreset, 'id' | 'name' | 'alcohol' | 'mixer' | 'strength'>) => {
    setSending(true);
    try {
      const result = await createDrinkRequest(route.params.eventId, drink);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Request sent', `${result.assigned_bartender_name} has it.`, [
        { text: 'Done', onPress: () => navigation.goBack() },
      ]);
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
              {mine.map((preset) => <PresetCard compact key={preset.id} onPress={() => { setCustomOpen(false); setSelected(preset); }} preset={preset} selected={selected?.id === preset.id} />)}
            </ScrollView>
          </> : null}

          <Text style={styles.sectionLabel}>POPULAR</Text>
          <View style={styles.list}>{global.map((preset) => <PresetCard key={preset.id} onPress={() => { setCustomOpen(false); setSelected(preset); }} preset={preset} selected={selected?.id === preset.id} />)}</View>

          <Pressable onPress={() => { setSelected(null); setCustomOpen((value) => !value); }} style={[styles.customToggle, customOpen && styles.customToggleOpen]}>
            <View><Text style={[styles.customTitle, customOpen && styles.customTitleOpen]}>Custom</Text><Text style={[styles.customCaption, customOpen && styles.customCaptionOpen]}>Make it exactly yours</Text></View>
            <Ionicons color={customOpen ? colors.inverse : colors.ink} name={customOpen ? 'chevron-up' : 'add'} size={19} />
          </Pressable>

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
          <Pressable disabled={sending} onPress={() => selected ? void request(selected) : void requestCustom()} style={[styles.requestButton, sending && styles.disabled]}>
            <Text style={styles.requestText}>{sending ? 'Routing' : 'Request drink'}</Text>{sending ? <ActivityIndicator color={colors.inverse} /> : <Ionicons color={colors.inverse} name="arrow-forward" size={20} />}
          </Pressable>
        </View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PresetCard({ compact = false, onPress, preset, selected }: { compact?: boolean; onPress: () => void; preset: DrinkPreset; selected: boolean }) {
  return <Pressable onPress={onPress} style={[styles.preset, compact && styles.presetCompact, selected && styles.presetSelected]}>
    <View style={[styles.presetIcon, selected && styles.presetIconSelected]}><Ionicons color={selected ? colors.ink : colors.inverse} name="wine-outline" size={17} /></View>
    <View style={styles.presetCopy}><Text numberOfLines={1} style={[styles.presetName, selected && styles.presetNameSelected]}>{preset.name}</Text><Text numberOfLines={1} style={[styles.presetDetail, selected && styles.presetDetailSelected]}>{[preset.alcohol, preset.mixer, preset.strength].filter(Boolean).join(' · ')}</Text></View>
    {!compact ? <Ionicons color={selected ? colors.inverse : colors.faint} name={selected ? 'checkmark-circle' : 'chevron-forward'} size={19} /> : null}
  </Pressable>;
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
});
