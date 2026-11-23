import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardInset } from './useKeyboardInset';
import { closeBartenderRound, getActiveBartenderRound, startBartenderRound, type BartenderRound } from '../lib/bartenderRounds';
import { newOrderKey } from '../lib/drinks';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';
import { WiggleIcon } from './Motion';

export function BartenderRoundComposer({ eventId, onBack, onCreated }: { eventId: string; onBack: () => void; onCreated: () => void }) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [maxDrinks, setMaxDrinks] = useState('20');
  const [round, setRound] = useState<BartenderRound | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const key = useRef<{ amount: number; key: string } | null>(null);
  const lock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { let active = true; setLoading(true); setError(''); void getActiveBartenderRound(eventId).then((value) => { if (active) setRound(value); }).catch((cause) => { if (active) setError(errorText(cause)); }).finally(() => { if (active) setLoading(false); }); return () => { active = false; }; }, [eventId, attempt]);
  const amount = Number(maxDrinks);
  const valid = Number.isInteger(amount) && amount >= 1 && amount <= 500;
  const submit = async () => {
    if (lock.current || loading || (!round && !valid)) return;
    lock.current = true; setBusy(true); setError('');
    try {
      if (round) { await closeBartenderRound(round.id); if (mounted.current) setRound(null); }
      else {
        if (key.current?.amount !== amount) key.current = { amount, key: newOrderKey() };
        await startBartenderRound(eventId, amount, key.current.key);
        if (mounted.current) { setPublished(true); onCreated(); }
      }
    } catch (cause) { if (mounted.current) setError(errorText(cause)); }
    finally { lock.current = false; if (mounted.current) setBusy(false); }
  };
  return <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: Math.max(160, Math.min(480, height - insets.top - insets.bottom - keyboard - 70)) }} contentContainerStyle={styles.content}><View style={styles.header}><Text accessibilityRole="header" style={styles.title}>New bartender round</Text><Pressable accessibilityRole="button" accessibilityLabel="Back to new order" disabled={busy} onPress={onBack} style={styles.close}><WiggleIcon name="close" color={colors.ink} size={21} /></Pressable></View>
    <Text style={styles.body}>{published ? 'The round is open. Everyone at the event has an Order drink invitation.' : round ? `${round.max_drinks - round.ordered_drinks} of ${round.max_drinks} ${round.max_drinks === 1 ? 'drink' : 'drinks'} left in the current round. Close it before starting another.` : 'Invite everyone at the event to choose a drink. One per person, up to your total limit. Open for one hour.'}</Text>
    {loading ? <ActivityIndicator color={colors.ink} style={{ margin: 25 }} /> : !round && !published ? <View style={styles.limit}><View style={{ flex: 1 }}><Text style={styles.limitLabel}>Max drinks</Text><Text style={styles.body}>Total for the whole round · 1–500</Text></View><TextInput accessibilityLabel="Maximum drinks for the whole round" editable={!busy} keyboardType="number-pad" maxLength={3} value={maxDrinks} onChangeText={(value) => setMaxDrinks(value.replace(/\D/g, ''))} style={styles.amount} /></View> : null}
    {error ? <><Text accessibilityRole="alert" style={styles.error}>{error}</Text><Pressable accessibilityRole="button" hitSlop={8} onPress={() => setAttempt((value) => value + 1)}><Text style={[styles.body, { textDecorationLine: 'underline' }]}>Refresh round status</Text></Pressable></> : null}
    <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy || loading || (!round && !valid) }} disabled={busy || loading || (!round && !valid)} onPress={published ? onBack : () => void submit()} style={[styles.action, (busy || loading || (!round && !valid)) && { opacity: .4 }]}>{busy ? <ActivityIndicator color={colors.inverse} /> : <Text style={styles.actionText}>{published ? 'Back to the bar' : round ? 'Close current round' : 'Start round & notify everyone'}</Text>}</Pressable>
  </ScrollView>;
}
const styles = StyleSheet.create({ content: { paddingTop: 18, paddingBottom: 24 }, header: { flexDirection: 'row', alignItems: 'center', gap: 10 }, title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 27, letterSpacing: -.9, flex: 1 }, close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 9 }, limit: { marginVertical: 25, flexDirection: 'row', alignItems: 'center', gap: 12 }, limitLabel: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 }, amount: { width: 78, borderRadius: 16, padding: 14, backgroundColor: colors.surface, color: colors.ink, fontFamily: fonts.medium, fontSize: 24, textAlign: 'center' }, action: { minHeight: 58, marginTop: 22, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink }, actionText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 }, error: { color: '#9E403A', fontFamily: fonts.medium, fontSize: 11, marginTop: 12 } });
