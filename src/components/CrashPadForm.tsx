import { useEffect, useRef, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type KeyboardTypeOptions } from 'react-native';

import { ESSENTIALS, defaultHostPhone, type StayDraft } from '../lib/crashPad';
import { colors, fonts } from '../theme';

type Field = keyof Omit<StayDraft, 'essentials' | 'check_in_at' | 'check_out_at'>;

/** Everything an overnight guest needs, in the order they'll look for it. */
export function CrashPadForm({ draft, onChange }: { draft: StayDraft; onChange: (draft: StayDraft) => void }) {
  const set = (field: Field) => (value: string) => onChange({ ...draft, [field]: value });
  // Fill "Your number" once from the account (or the number used last time), never over a typed one.
  const latest = useRef({ draft, onChange });
  latest.current = { draft, onChange };
  useEffect(() => {
    if (draft.host_phone?.trim()) return;
    let active = true;
    void defaultHostPhone().then((phone) => {
      const current = latest.current;
      if (active && phone && !current.draft.host_phone?.trim()) current.onChange({ ...current.draft, host_phone: phone });
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = (key: string) => {
    void Haptics.selectionAsync();
    onChange({ ...draft, essentials: draft.essentials.includes(key) ? draft.essentials.filter((item) => item !== key) : [...draft.essentials, key] });
  };
  const checkIn = draft.check_in_at ? new Date(draft.check_in_at) : new Date();
  const checkOut = draft.check_out_at ? new Date(draft.check_out_at) : new Date(checkIn.getTime() + 14 * 3_600_000);

  return <View>
    <Section label="YOUR NUMBER" hint="Guests can call or text you from the Stayover. Only people staying can see it.">
      <Input icon="call-outline" keyboardType="phone-pad" maxLength={40} onChangeText={set('host_phone')} placeholder="Your phone number" value={draft.host_phone} />
    </Section>

    <Section label="WI-FI">
      <Input icon="wifi-outline" maxLength={64} onChangeText={set('wifi_name')} placeholder="Network name" value={draft.wifi_name} />
      <Input icon="lock-closed-outline" maxLength={128} onChangeText={set('wifi_password')} placeholder="Password" value={draft.wifi_password} />
    </Section>

    <Section label="THE STAY">
      <Input icon="location-outline" maxLength={300} multiline onChangeText={set('address')} placeholder="Address" value={draft.address} />
      <StayTimePicker label="CHECK-IN" value={checkIn} onChange={(date) => {
        const nextOut = checkOut.getTime() <= date.getTime() ? new Date(date.getTime() + 12 * 3_600_000) : checkOut;
        onChange({ ...draft, check_in_at: date.toISOString(), check_out_at: nextOut.toISOString() });
      }} />
      <StayTimePicker label="CHECK-OUT" minimum={checkIn} value={checkOut} onChange={(date) => onChange({ ...draft, check_out_at: date.toISOString() })} />
    </Section>

    <Section label="WHERE YOU'RE SLEEPING">
      <Input icon="bed-outline" maxLength={500} multiline onChangeText={set('sleeping_notes')} placeholder="Spare room, first door on the left. Sofa bed folds out." value={draft.sleeping_notes} />
    </Section>

    <Section label="PROVIDED" hint="Tick what you've got ready for them.">
      <View style={styles.essentials}>{ESSENTIALS.map((item) => {
        const on = draft.essentials.includes(item.key);
        return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on }} key={item.key} onPress={() => toggle(item.key)} style={[styles.essential, on && styles.essentialOn]}>
          <Ionicons color={on ? colors.inverse : colors.ink} name={on ? 'checkmark-circle' : item.icon} size={15} />
          <Text numberOfLines={1} style={[styles.essentialText, on && styles.essentialTextOn]}>{item.label}</Text>
        </Pressable>;
      })}</View>
      <Input icon="bag-handle-outline" maxLength={500} multiline onChangeText={set('bring_notes')} placeholder="Bring your own: contact lens case, a hoodie, slippers" value={draft.bring_notes} />
    </Section>

    <Section label="HOUSE NOTES">
      <Input icon="keypad-outline" maxLength={64} onChangeText={set('door_code')} placeholder="Door or gate code" value={draft.door_code} />
      <Input icon="car-outline" maxLength={300} multiline onChangeText={set('parking_notes')} placeholder="Parking" value={draft.parking_notes} />
      <Input icon="home-outline" maxLength={1000} multiline onChangeText={set('house_rules')} placeholder="Pets, quiet hours, breakfast, shoes off…" value={draft.house_rules} />
    </Section>

    <Section label="EMERGENCY CONTACT">
      <Input icon="person-outline" maxLength={80} onChangeText={set('emergency_name')} placeholder="Name" value={draft.emergency_name} />
      <Input icon="call-outline" keyboardType="phone-pad" maxLength={40} onChangeText={set('emergency_phone')} placeholder="Phone number" value={draft.emergency_phone} />
    </Section>
  </View>;
}

function Section({ children, hint, label }: { children: ReactNode; hint?: string; label: string }) {
  return <View style={styles.section}>
    <Text style={styles.label}>{label}</Text>
    {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    <View style={styles.sectionBody}>{children}</View>
  </View>;
}

function Input({ icon, keyboardType, maxLength, multiline = false, onChangeText, placeholder, value }: {
  icon: keyof typeof Ionicons.glyphMap; keyboardType?: KeyboardTypeOptions; maxLength: number; multiline?: boolean;
  onChangeText: (value: string) => void; placeholder: string; value: string | null;
}) {
  return <View style={[styles.input, multiline && styles.inputMultiline]}>
    <Ionicons color={colors.muted} name={icon} size={17} style={multiline ? styles.inputIconTop : undefined} />
    <TextInput autoCapitalize={keyboardType ? 'none' : 'sentences'} autoCorrect={false} keyboardType={keyboardType} maxLength={maxLength} multiline={multiline} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.faint} style={[styles.inputText, multiline && styles.inputTextMultiline]} value={value ?? ''} />
  </View>;
}

const DAY = new Intl.DateTimeFormat('en-NZ', { weekday: 'short' });
const DATE = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short' });
const VALUE = new Intl.DateTimeFormat('en-NZ', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const MINUTES = [0, 15, 30, 45];

/** Day, hour, minute and AM/PM chips: quick to hit one-handed, no native picker needed. */
export function StayTimePicker({ label, minimum, onChange, value }: { label: string; minimum?: Date; onChange: (date: Date) => void; value: Date }) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (minimum && minimum.getTime() < start.getTime()) start.setTime(new Date(minimum).setHours(0, 0, 0, 0));
  if (value.getTime() < start.getTime()) start.setTime(new Date(value).setHours(0, 0, 0, 0));
  const days = Array.from({ length: 15 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
  const hour12 = value.getHours() % 12 || 12;
  const period = value.getHours() >= 12 ? 'PM' : 'AM';
  const update = (change: (next: Date) => void) => { const next = new Date(value); change(next); next.setSeconds(0, 0); void Haptics.selectionAsync(); onChange(next); };
  const setHour = (hour: number, nextPeriod: string) => update((next) => next.setHours((hour % 12) + (nextPeriod === 'PM' ? 12 : 0)));
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const today = new Date();
  return <View style={styles.picker}>
    <View style={styles.pickerHead}><Text style={styles.pickerLabel}>{label}</Text><Text style={styles.pickerValue}>{VALUE.format(value)}</Text></View>
    <ScrollView contentContainerStyle={styles.track} horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}>
      {days.map((day) => {
        const on = sameDay(day, value);
        const name = sameDay(day, today) ? 'Today' : sameDay(day, new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)) ? 'Tmrw' : DAY.format(day);
        return <Pressable accessibilityLabel={`${label} ${DATE.format(day)}`} accessibilityRole="radio" accessibilityState={{ selected: on }} key={day.toISOString()} onPress={() => update((next) => next.setFullYear(day.getFullYear(), day.getMonth(), day.getDate()))} style={[styles.dayChip, on && styles.chipOn]}>
          <Text style={[styles.dayName, on && styles.chipTextOn]}>{name}</Text>
          <Text style={[styles.dayDate, on && styles.chipTextOn]}>{day.getDate()}</Text>
        </Pressable>;
      })}
    </ScrollView>
    <ScrollView contentContainerStyle={styles.track} horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}>
      {Array.from({ length: 12 }, (_, index) => index + 1).map((hour) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: hour === hour12 }} key={hour} onPress={() => setHour(hour, period)} style={[styles.chip, hour === hour12 && styles.chipOn]}><Text style={[styles.chipText, hour === hour12 && styles.chipTextOn]}>{hour}</Text></Pressable>)}
    </ScrollView>
    <View style={styles.minuteRow}>
      <View style={styles.minutes}>{MINUTES.map((minute) => {
        const on = value.getMinutes() === minute;
        return <Pressable accessibilityLabel={`${minute} minutes`} accessibilityRole="radio" accessibilityState={{ selected: on }} key={minute} onPress={() => update((next) => next.setMinutes(minute))} style={[styles.chip, on && styles.chipOn]}><Text style={[styles.chipText, on && styles.chipTextOn]}>{String(minute).padStart(2, '0')}</Text></Pressable>;
      })}</View>
      <View style={styles.periods}>{(['AM', 'PM'] as const).map((option) => <Pressable accessibilityRole="radio" accessibilityState={{ selected: option === period }} key={option} onPress={() => setHour(hour12, option)} style={[styles.period, option === period && styles.chipOn]}><Text style={[styles.periodText, option === period && styles.chipTextOn]}>{option}</Text></Pressable>)}</View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  section: { marginTop: 22 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4 },
  hint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10, marginTop: 4 },
  sectionBody: { gap: 8, marginTop: 10 },
  input: { minHeight: 52, borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputMultiline: { alignItems: 'flex-start', paddingVertical: 4 },
  inputIconTop: { marginTop: 12 },
  inputText: { flex: 1, minHeight: 50, color: colors.ink, fontFamily: fonts.medium, fontSize: 13, paddingVertical: 12 },
  inputTextMultiline: { minHeight: 44, maxHeight: 140, textAlignVertical: 'top' },
  essentials: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  essential: { minHeight: 38, borderRadius: 13, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  essentialOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  essentialText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 },
  essentialTextOn: { color: colors.inverse },
  picker: { borderRadius: 20, backgroundColor: colors.surface, paddingVertical: 14, gap: 8, overflow: 'hidden' },
  pickerHead: { paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pickerLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.3 },
  pickerValue: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  track: { paddingHorizontal: 12, gap: 6 },
  dayChip: { width: 46, minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  dayName: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8 },
  dayDate: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 2 },
  chip: { width: 38, minHeight: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  chipOn: { backgroundColor: colors.ink },
  chipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 12 },
  chipTextOn: { color: colors.inverse },
  minuteRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  minutes: { flexDirection: 'row', gap: 6 },
  periods: { flexDirection: 'row', borderRadius: 11, padding: 3, backgroundColor: colors.canvas },
  period: { width: 38, minHeight: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  periodText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9 },
});
