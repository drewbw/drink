import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { type BarItem, type BarKind } from '../lib/bar';
import { applyStockPreset, DEFAULT_STOCK_PRESET, deleteStockPreset, getStockPresets, isBuiltInPreset, presetChoices, presetFromStock, saveStockPreset, type PresetItem, type StockPreset } from '../lib/stockPresets';
import { errorText } from '../lib/errors';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import { WiggleIcon } from './Motion';
import { AppAlert } from '../lib/dialogs';
import { useKeyboardInset } from './useKeyboardInset';

const KINDS: Array<[BarKind, string]> = [['alcohol', 'Bottles'], ['mixer', 'Mixers'], ['water', 'Water & ice'], ['coffee', 'Coffee'], ['cocktail', 'House cocktails']];
const keyOf = (item: PresetItem) => `${item.kind}:${item.item_key}`;
export function StockPresets({ eventId, stock, onApplied }: { eventId: string; stock: BarItem[]; onApplied: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardInset();
  const [saved, setSaved] = useState<StockPreset[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [selected, setSelected] = useState<StockPreset | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<Record<string, PresetItem>>({});
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const lock = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { let active = true; void getStockPresets().then((rows) => { if (active) { setSaved(rows); setLoadError(false); } }).catch(() => { if (active) setLoadError(true); }); return () => { active = false; }; }, [attempt]);
  const choices = useMemo(() => presetChoices(stock), [stock]);
  const close = () => { if (!lock.current) { setCreating(false); setSelected(null); setError(''); } };
  const start = () => { setPicked(Object.fromEntries(presetFromStock(stock).map((item) => [keyOf(item), item]))); setQuantities({}); setName(''); setError(''); setCreating(true); };
  const run = async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await task(); } catch (cause) { if (alive.current) setError(errorText(cause)); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  const save = () => run(async () => {
    const preset = await saveStockPreset(name, Object.values(picked));
    if (alive.current) { setSaved((rows) => [...rows, preset]); setCreating(false); }
  });
  const apply = () => run(async () => {
    if (!selected) return;
    await applyStockPreset(eventId, selected.items);
    if (alive.current) { setSelected(null); onApplied(); }
  });
  const remove = () => { if (!selected) return; const id = selected.id; AppAlert.alert('Delete preset?', selected.name, [{ text: 'Keep', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void run(async () => { await deleteStockPreset(id); if (alive.current) { setSaved((rows) => rows.filter((row) => row.id !== id)); setSelected(null); } }) }]); };
  const valid = name.trim().length > 0 && Object.keys(picked).length > 0 && Object.values(picked).every((item) => item.quantity > 0 && item.quantity <= 999);
  return <View style={styles.section}>
    <Text style={styles.label}>STOCK PRESETS</Text>
    <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelf}>
      {[DEFAULT_STOCK_PRESET, ...saved].map((preset, index) => <Pressable accessibilityRole="button" accessibilityLabel={`${preset.name}, ${preset.items.length} ${preset.items.length === 1 ? 'item' : 'items'}`} key={preset.id} onPress={() => { setError(''); setSelected(preset); }} style={styles.slot}><PresetBottle tint={['#B8BAA4', '#E6A777', '#AEC7CD'][index % 3]} /><Text style={styles.name}>{preset.name}</Text><Text style={styles.count}>{preset.items.length} {preset.items.length === 1 ? 'item' : 'items'}</Text></Pressable>)}
      <Pressable accessibilityRole="button" onPress={start} style={styles.slot}><View style={styles.addBottle}><WiggleIcon name="add" size={23} color={colors.muted} /></View><Text style={styles.name}>Add your own + preset</Text></Pressable>
    </ScrollView>
    {loadError ? <Pressable accessibilityRole="button" onPress={() => setAttempt((value) => value + 1)}><Text style={styles.error}>Couldn’t load your presets. Tap to retry.</Text></Pressable> : null}
    <Modal visible={creating || Boolean(selected)} transparent statusBarTranslucent animationType="fade" onRequestClose={close}><View style={styles.backdrop}><Pressable accessibilityLabel="Close presets" style={StyleSheet.absoluteFill} onPress={close} /><MotionSurface style={[styles.sheet, { maxHeight: Math.max(200, height - keyboard - insets.top - 20 - sheetGap(insets.bottom, keyboard)), marginBottom: keyboard + sheetGap(insets.bottom, keyboard) }]}><View style={styles.head}><Text accessibilityRole="header" style={styles.title}>{creating ? 'Your stock preset' : selected?.name}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close presets" disabled={busy} onPress={close} style={styles.close}><WiggleIcon name="close" size={21} color={colors.ink} /></Pressable></View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 16 }}>
        {creating ? <><TextInput accessibilityLabel="Preset name" maxLength={60} editable={!busy} value={name} onChangeText={setName} placeholder="Name your preset" placeholderTextColor={colors.muted} style={styles.input} />{KINDS.map(([kind, label]) => <View key={kind}><Text style={[styles.label, { marginTop: 20 }]}>{label.toUpperCase()}</Text>{choices.filter((item) => item.kind === kind).map((item) => { const key = keyOf(item); const on = Boolean(picked[key]); return <View key={key} style={styles.item}><Pressable accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: busy }} disabled={busy} onPress={() => { setQuantities((previous) => { const next = { ...previous }; delete next[key]; return next; }); setPicked((previous) => { const next = { ...previous }; if (next[key]) delete next[key]; else next[key] = item; return next; }); }} style={styles.itemName}><WiggleIcon name={on ? 'checkbox-outline' : 'square-outline'} size={18} color={on ? colors.ink : colors.faint} /><Text style={[styles.name, { flex: 1, textAlign: 'left' }]}>{item.name}</Text></Pressable>{on ? <TextInput accessibilityLabel={`${item.name} quantity`} keyboardType="decimal-pad" maxLength={8} editable={!busy} value={quantities[key] ?? String(picked[key].quantity || '')} onChangeText={(value) => { if (/^\d{0,3}(\.\d{0,4})?$/.test(value)) { setQuantities((previous) => ({ ...previous, [key]: value })); setPicked((previous) => ({ ...previous, [key]: { ...previous[key], quantity: Number(value) } })); } }} style={styles.quantity} /> : null}</View>; })}</View>)}</> : <><Text style={styles.detail}>Applies these counts to the bar. Other stock stays as it is.</Text>{selected?.items.map((item) => <View key={keyOf(item)} style={styles.item}><Text style={[styles.name, { flex: 1, textAlign: 'left' }]}>{item.name}</Text><Text style={styles.name}>× {item.quantity}</Text></View>)}</>}
      </ScrollView>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy || (creating && !valid) }} disabled={busy || (creating && !valid)} onPress={() => void (creating ? save() : apply())} style={[styles.action, (busy || (creating && !valid)) && { opacity: .4 }]}>{busy ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.actionText}>{creating ? 'Save preset' : 'Apply preset'}</Text>}</Pressable>
      {!creating && selected && !isBuiltInPreset(selected) ? <Pressable accessibilityRole="button" disabled={busy} onPress={remove} style={styles.delete}><Text style={styles.detail}>Delete preset</Text></Pressable> : null}
    </MotionSurface></View></Modal>
  </View>;
}
function PresetBottle({ tint }: { tint: string }) { return <View style={styles.bottle}><View style={styles.cap} /><View style={styles.neck} /><View style={[styles.body, { backgroundColor: tint }]}><View style={styles.band} /><View style={styles.band} /><View style={styles.band} /></View></View>; }
const styles = StyleSheet.create({ section: { marginTop: 28 }, label: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4, marginBottom: 10 }, shelf: { gap: 18, paddingVertical: 10 }, slot: { width: 87, alignItems: 'center', gap: 4 }, name: { fontFamily: fonts.medium, fontSize: 10, color: colors.ink, textAlign: 'center' }, count: { fontFamily: fonts.regular, fontSize: 9, color: colors.muted }, bottle: { height: 94, alignItems: 'center', justifyContent: 'flex-end', marginBottom: 4 }, cap: { width: 23, height: 7, backgroundColor: colors.ink, borderRadius: 3 }, neck: { width: 18, height: 10, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1 }, body: { width: 52, height: 73, borderRadius: 13, borderTopLeftRadius: 19, borderTopRightRadius: 19, borderWidth: 1, borderColor: '#11110F22', justifyContent: 'center', gap: 3, padding: 8 }, band: { height: 6, backgroundColor: '#FFFFFFAA', borderRadius: 2 }, addBottle: { height: 94, width: 52, borderRadius: 15, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line, alignItems: 'center', justifyContent: 'center', marginBottom: 4 }, backdrop: { ...FLOATING_HOST, backgroundColor: colors.scrim }, sheet: { ...FLOATING_SHEET, maxHeight: '90%', backgroundColor: colors.canvas, paddingHorizontal: 24, paddingTop: 18, paddingBottom: 20 }, head: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 14 }, title: { fontFamily: fonts.medium, color: colors.ink, fontSize: 25, letterSpacing: -.8, flex: 1 }, close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, input: { minHeight: 52, borderRadius: 15, backgroundColor: colors.surface, paddingHorizontal: 16, color: colors.ink, fontFamily: fonts.medium, fontSize: 14 }, detail: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, color: colors.muted, marginTop: 8 }, item: { minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 12 }, itemName: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }, quantity: { width: 65, textAlign: 'center', minHeight: 38, backgroundColor: colors.surface, borderRadius: 9, color: colors.ink }, action: { minHeight: 56, borderRadius: 18, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', marginTop: 12 }, actionText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.inverse }, error: { color: '#9E403A', fontFamily: fonts.medium, fontSize: 11, marginVertical: 10 }, delete: { minHeight: 44, alignItems: 'center', justifyContent: 'center' } });
