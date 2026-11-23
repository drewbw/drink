import { useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { CocktailArtwork } from './DrinkArtwork';
import { WiggleIcon } from './Motion';
import { createDrinkDrop } from '../lib/drinkDrops';
import { newOrderKey } from '../lib/drinks';
import { type BarMenu, tintFor } from '../lib/bar';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';

export function LimitedDrinkComposer({ eventId, menu, onBack, onCreated }: { eventId: string; menu: BarMenu; onBack: () => void; onCreated: () => void }) {
  const { height } = useWindowDimensions();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [base, setBase] = useState<string | null>(null);
  const [mix, setMix] = useState<string | null>(null);
  const [spots, setSpots] = useState('10');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const action = useRef<{ signature: string; key: string } | null>(null);
  const [published, setPublished] = useState(false);
  const amount = Number(spots);
  const beer = base?.toLowerCase() === 'beer';
  const valid = Boolean(name.trim() && (base || mix) && Number.isInteger(amount) && amount >= 1 && amount <= 500);
  const publish = async () => {
    if (!valid || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    const signature = JSON.stringify([name.trim(), description.trim(), base, mix, amount]);
    if (action.current?.signature !== signature) action.current = { signature, key: newOrderKey() };
    try { await createDrinkDrop(eventId, { name: name.trim(), description: description.trim(), alcohol: base, mixer: mix, spots: amount, key: action.current.key }); setPublished(true); onCreated(); }
    catch (cause) { setError(errorText(cause)); }
    finally { lock.current = false; setBusy(false); }
  };
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} style={{ maxHeight: Math.max(220, Math.min(590, height - 140)) }}>
      <View style={styles.header}><Text style={styles.eyebrow}>A LITTLE SOMETHING SPECIAL</Text><Pressable accessibilityLabel="Back to new order" disabled={busy} onPress={onBack} style={styles.close}><WiggleIcon name="close" color={colors.ink} size={20} /></Pressable></View>
      <View style={styles.hero}><View style={{ flex: 1 }}><Text style={styles.title}>{published ? 'It’s out there.' : 'Make it limited.'}</Text><Text style={styles.subtitle}>{published ? 'Everyone at the event has been notified. Claims go straight to the bar.' : 'Your drink. A few spots. First to claim gets one.'}</Text></View><CocktailArtwork name={name || 'House special'} tint={tintFor(menu.pours.find((item) => item.name === base)?.item_key ?? '')} height={100} ice /></View>
      {published ? <Pressable accessibilityRole="button" onPress={onBack} style={styles.publish}><Text style={styles.publishText}>Back to the bar</Text></Pressable> : <>
        <TextInput accessibilityLabel="Limited drink name" maxLength={60} value={name} onChangeText={setName} editable={!busy} placeholder="Name your drink" placeholderTextColor={colors.muted} style={styles.input} />
        <TextInput accessibilityLabel="Limited drink description" maxLength={180} value={description} onChangeText={setDescription} editable={!busy} placeholder="A little description (optional)" placeholderTextColor={colors.muted} style={styles.input} />
        <Text style={styles.label}>BASE</Text><ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choices}><Choice label="Alcohol free" selected={!base} disabled={busy} onPress={() => setBase(null)} />{menu.pours.map((item) => <Choice key={item.item_key} label={item.name} selected={base === item.name} disabled={busy} onPress={() => { setBase(item.name); if (item.name.toLowerCase() === 'beer') setMix(null); }} />)}</ScrollView>
        <Text style={styles.label}>MIXER</Text>{beer ? <Text style={styles.subtitle}>Beer, on its own. No mixer or ice.</Text> : <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.choices}><Choice label="None" selected={!mix} disabled={busy} onPress={() => setMix(null)} />{[...menu.mixers, ...menu.waters].filter((item) => item.item_key !== 'ice').map((item) => <Choice key={item.item_key} label={item.name} selected={mix === item.name} disabled={busy} onPress={() => setMix(item.name)} />)}</ScrollView>}
        <View style={styles.spots}><View style={{ flex: 1 }}><Text style={styles.spotsLabel}>Available spots</Text><Text style={styles.subtitle}>1–500 · one per person · open for 1 hour</Text></View><TextInput accessibilityLabel="Number of limited drink spots" keyboardType="number-pad" maxLength={3} value={spots} editable={!busy} onChangeText={(value) => setSpots(value.replace(/\D/g, ''))} style={styles.amount} /></View>
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Pressable accessibilityRole="button" accessibilityState={{ disabled: !valid || busy, busy }} disabled={!valid || busy} onPress={() => void publish()} style={[styles.publish, (!valid || busy) && { opacity: .4 }]}>{busy ? <ActivityIndicator color={colors.inverse} /> : <><Text style={styles.publishText}>{valid ? `Drop ${amount} ${amount === 1 ? 'spot' : 'spots'}` : 'Drop spots'}</Text><WiggleIcon name="arrow-forward" color={colors.inverse} size={20} /></>}</Pressable>
      </>}
    </ScrollView>
  </KeyboardAvoidingView>;
}
function Choice({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled: boolean; onPress: () => void }) { return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} disabled={disabled} onPress={onPress} style={[styles.choice, selected && styles.selected]}><Text style={[styles.choiceText, selected && { color: colors.inverse }]}>{label}</Text></Pressable>; }
const styles = StyleSheet.create({ content: { paddingBottom: 22 }, header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, eyebrow: { color: colors.muted, fontFamily: fonts.medium, fontSize: 8, letterSpacing: 1.2 }, close: { padding: 10 }, hero: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 }, title: { fontFamily: fonts.semibold, fontSize: 28, letterSpacing: -1, color: colors.ink }, subtitle: { fontFamily: fonts.regular, fontSize: 10, lineHeight: 16, color: colors.muted, marginTop: 4 }, input: { borderBottomWidth: 1, borderColor: colors.line, color: colors.ink, fontFamily: fonts.medium, fontSize: 13, paddingVertical: 15 }, label: { fontFamily: fonts.medium, fontSize: 9, letterSpacing: 1.1, color: colors.muted, marginTop: 20, marginBottom: 10 }, choices: { gap: 7 }, choice: { borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 22 }, selected: { backgroundColor: colors.ink, borderColor: colors.ink }, choiceText: { fontFamily: fonts.medium, color: colors.ink, fontSize: 10 }, spots: { flexDirection: 'row', alignItems: 'center', marginTop: 23, marginBottom: 16 }, spotsLabel: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 13 }, amount: { width: 78, flexShrink: 0, padding: 13, textAlign: 'center', borderRadius: 14, backgroundColor: colors.surface, fontFamily: fonts.semibold, fontSize: 22, color: colors.ink }, publish: { minHeight: 58, borderRadius: 19, backgroundColor: colors.ink, padding: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, publishText: { fontFamily: fonts.semibold, color: colors.inverse, fontSize: 13 }, error: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 17, color: '#9E403A', marginBottom: 12 } });

