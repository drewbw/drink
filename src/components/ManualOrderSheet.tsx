import { useCallback, useEffect, useState } from 'react';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from './Motion';
import { createDrinkRequest, getDrinkPresets, type DrinkPreset } from '../lib/drinks';
import { colors, fonts } from '../theme';

type Props = {
  eventId: string;
  onClose: () => void;
  onCreated: () => void;
  visible: boolean;
};

/** Walk-ups still happen at a real bar: the bartender logs them straight into the queue. */
export function ManualOrderSheet({ eventId, onClose, onCreated, visible }: Props) {
  const [presets, setPresets] = useState<DrinkPreset[]>([]);
  const [selected, setSelected] = useState<DrinkPreset | null>(null);
  const [guestName, setGuestName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setPresets((await getDrinkPresets()).filter((preset) => !preset.owner_id));
    } catch {
      Alert.alert('Drinks unavailable', 'Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!visible) return;
    setSelected(null);
    setGuestName('');
    void load();
  }, [load, visible]);

  const submit = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await createDrinkRequest(eventId, {
        id: selected.id,
        name: selected.name,
        alcohol: selected.alcohol,
        mixer: selected.mixer,
        strength: selected.strength,
        notes: guestName.trim() ? `Walk-up for ${guestName.trim()}` : 'Walk-up at the bar',
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onCreated();
      onClose();
    } catch {
      Alert.alert('Could not add the order', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal animationType="slide" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <View style={styles.backdrop}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.sheet}>
            <View style={styles.head}>
              <View>
                <Text style={styles.kicker}>WALK-UP ORDER</Text>
                <Text style={styles.title}>Add to the queue.</Text>
              </View>
              <IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={19} style={styles.close} />
            </View>

            <Text style={styles.label}>WHO IS IT FOR</Text>
            <TextInput
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={40}
              onChangeText={setGuestName}
              placeholder="Optional name"
              placeholderTextColor={colors.faint}
              returnKeyType="done"
              selectionColor={colors.ink}
              style={styles.input}
              value={guestName}
            />

            <Text style={styles.label}>THE DRINK</Text>
            {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : (
              <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.listWrap}>
                {presets.map((preset, index) => {
                  const active = selected?.id === preset.id;
                  return <Entrance delay={Math.min(index * 18, 160)} key={preset.id}>
                    <WigglePressable onPress={() => { void Haptics.selectionAsync(); setSelected(preset); }} style={[styles.row, active && styles.rowActive]}>
                      <View style={styles.rowCopy}>
                        <Text numberOfLines={1} style={[styles.rowName, active && styles.rowNameActive]}>{preset.name}</Text>
                        <Text numberOfLines={1} style={[styles.rowMeta, active && styles.rowMetaActive]}>{[preset.alcohol, preset.mixer].filter(Boolean).join(' · ') || preset.strength}</Text>
                      </View>
                      <WiggleIcon color={active ? colors.inverse : colors.faint} name={active ? 'checkmark-circle' : 'ellipse-outline'} size={19} />
                    </WigglePressable>
                  </Entrance>;
                })}
              </ScrollView>
            )}

            <SpringPressable disabled={!selected || saving} onPress={() => void submit()} style={[styles.submit, (!selected || saving) && styles.submitOff]}>
              <Text style={styles.submitText}>{saving ? 'Adding' : selected ? `Queue the ${selected.name.toLowerCase()}` : 'Pick a drink'}</Text>
              {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />}
            </SpringPressable>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: { maxHeight: '92%', borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, paddingHorizontal: 22, paddingTop: 22, paddingBottom: 22 },
  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  kicker: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 27, letterSpacing: -1.2, marginTop: 6 },
  close: { width: 40, height: 40, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.1, marginTop: 24, marginBottom: 9 },
  input: { height: 52, borderRadius: 17, backgroundColor: colors.surface, paddingHorizontal: 16, color: colors.ink, fontFamily: fonts.medium, fontSize: 13 },
  loader: { marginVertical: 30 },
  listWrap: { maxHeight: 260, marginHorizontal: -4 },
  list: { gap: 6, paddingHorizontal: 4, paddingBottom: 4 },
  row: { minHeight: 60, borderRadius: 18, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center' },
  rowActive: { backgroundColor: colors.ink, borderColor: colors.ink },
  rowCopy: { flex: 1, marginRight: 12 },
  rowName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  rowNameActive: { color: colors.inverse },
  rowMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9, marginTop: 3, textTransform: 'capitalize' },
  rowMetaActive: { color: colors.onInk },
  submit: { height: 58, borderRadius: 19, backgroundColor: colors.ink, paddingHorizontal: 19, marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  submitOff: { opacity: .45 },
  submitText: { flex: 1, marginRight: 12, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
});
