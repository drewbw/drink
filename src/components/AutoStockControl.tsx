import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { getStockSettings, saveStockSettings, type StockSettings } from '../lib/stockAutomation';
import { supabase } from '../lib/supabase';
import { createCoalescedRefresh } from '../lib/refresh';
import { AppAlert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';

export function AutoStockControl({ eventId, settings, onSettings }: { eventId: string; settings: StockSettings | null; onSettings: (settings: StockSettings) => void }) {
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const callback = useRef(onSettings); callback.current = onSettings;
  useEffect(() => {
    let active = true;
    const refresh = createCoalescedRefresh(async () => {
      try { const next = await getStockSettings(eventId); if (active && !busy.current) { callback.current(next); setFailed(false); } }
      catch { if (active) setFailed(true); }
    }, 250);
    void refresh.run();
    const channel = supabase?.channel(`auto-stock-${eventId}`).on('postgres_changes', { schema: 'public', table: 'event_stock_settings', event: '*', filter: `event_id=eq.${eventId}` }, () => refresh.schedule()).subscribe();
    return () => { active = false; refresh.cancelPending(); if (channel) void supabase?.removeChannel(channel); };
  }, [eventId]);
  const change = async (next: StockSettings) => {
    if (busy.current) return;
    busy.current = true; setSaving(true);
    try { await saveStockSettings(eventId, next); callback.current(next); setFailed(false); }
    catch (error) { AppAlert.alert('Stock setting not saved', errorText(error)); }
    finally { busy.current = false; setSaving(false); }
  };
  return <View style={styles.control}>
    <View style={styles.row}><View style={styles.copy}><Text style={styles.title}>Auto quantity</Text><Text style={styles.detail}>{settings?.auto_quantity ? 'Tracks each drink made. Turn off to restock.' : 'Keep bases, mixers and ice in sync with orders.'}</Text></View>{saving ? <ActivityIndicator size="small" color={colors.ink} /> : null}<Pressable accessibilityRole="switch" accessibilityLabel="Auto quantity" accessibilityState={{ checked: settings?.auto_quantity ?? false, disabled: saving || !settings }} disabled={saving || !settings} hitSlop={10} onPress={() => { if (settings) void change({ ...settings, auto_quantity: !settings.auto_quantity }); }} style={[styles.toggle, settings?.auto_quantity && styles.toggleOn, (saving || !settings) && { opacity: .5 }]}><View style={[styles.thumb, settings?.auto_quantity && { alignSelf: 'flex-end' }]} /></Pressable></View>
    {failed ? <Pressable onPress={() => { void getStockSettings(eventId).then((next) => { onSettings(next); setFailed(false); }).catch(() => undefined); }}><Text style={styles.detail}>Couldn’t load auto quantity. Tap to retry.</Text></Pressable> : null}
    {settings ? <><Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded((value) => !value)} style={styles.rate}><Text style={styles.rateText}>Usage rate · {settings.consumption_rate}×</Text><Text style={styles.rateText}>{expanded ? '−' : '+'}</Text></Pressable>
      {expanded ? <View><View style={styles.rates}>{[.5, .75, 1, 1.5, 2].map((rate) => <Pressable key={rate} accessibilityRole="button" accessibilityLabel={`${rate} times stock usage`} accessibilityState={{ selected: rate === settings.consumption_rate, disabled: saving }} disabled={saving} onPress={() => void change({ ...settings, consumption_rate: rate })} style={[styles.rateChoice, rate === settings.consumption_rate && styles.selected]}><Text style={styles.rateText}>{rate}×</Text></Pressable>)}</View><Text style={styles.detail}>Estimated units: 700 mL spirits · 750 mL wine · 330 mL beer · 1 L mixers · 250 mL energy cans · 2 kg ice. Raise the rate for larger pours. Applies to future drinks.</Text></View> : null}</> : null}
  </View>;
}
const styles = StyleSheet.create({
  toggle: { width: 40, height: 24, borderRadius: 12, padding: 3, backgroundColor: colors.line }, toggleOn: { backgroundColor: colors.ink }, thumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.inverse },
  control: { marginTop: 24, paddingTop: 20, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }, row: { flexDirection: 'row', alignItems: 'center', gap: 12 }, copy: { flex: 1 }, title: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink }, detail: { fontFamily: fonts.regular, fontSize: 10, lineHeight: 16, color: colors.muted, marginTop: 5 }, rate: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14 }, rateText: { fontFamily: fonts.medium, fontSize: 10, color: colors.muted }, rates: { flexDirection: 'row', gap: 7, marginBottom: 8 }, rateChoice: { paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.line }, selected: { borderColor: colors.ink, backgroundColor: colors.surface },
});
