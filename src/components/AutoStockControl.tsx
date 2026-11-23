import type { KeyDownEvent } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { getStockSettings, saveStockSettings, type StockSettings } from '../lib/stockAutomation';
import { supabase } from '../lib/supabase';
import { createCoalescedRefresh } from '../lib/refresh';
import { AppAlert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

const MIN_RATE = .25, MAX_RATE = 12, RATE_STEP = .05, THUMB_SIZE = 22;
const cleanRate = (value: number) => Math.max(MIN_RATE, Math.min(MAX_RATE, Number((Math.round(value / RATE_STEP) * RATE_STEP).toFixed(2))));
const rateLabel = (value: number) => `${Number(value.toFixed(2))}×`;

/** Retarget from the visible number so rapid drags never restart the count. */
function SmoothMultiplier({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const current = useRef(value);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) { current.current = value; setDisplay(value); return; }
    const from = current.current;
    if (from === value) return;
    const started = Date.now();
    const timer = setInterval(() => {
      const progress = Math.min(1, (Date.now() - started) / 90);
      const next = from + (value - from) * (1 - Math.pow(1 - progress, 3));
      current.current = progress === 1 ? value : next;
      setDisplay(current.current);
      if (progress === 1) clearInterval(timer);
    }, 16);
    return () => clearInterval(timer);
  }, [value, reduced]);
  return <Text accessible={false} style={styles.value}>{rateLabel(display)}</Text>;
}

export function AutoStockControl({ eventId, settings, onSettings }: { eventId: string; settings: StockSettings | null; onSettings: (settings: StockSettings) => void }) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const revision = useRef(0);
  const callback = useRef(onSettings); callback.current = onSettings;
  const scope = useRef(0);
  useEffect(() => {
    const epoch = ++scope.current;
    busy.current = false; setSaving(false);
    const refresh = createCoalescedRefresh(async () => {
      const version = revision.current;
      try { const next = await getStockSettings(eventId); if (scope.current === epoch && version === revision.current && !busy.current) { callback.current(next); setFailed(false); } }
      catch { if (scope.current === epoch) setFailed(true); }
    }, 250);
    void refresh.run();
    const channel = supabase?.channel(`auto-stock-${eventId}-${Math.random().toString(36).slice(2, 10)}`).on('postgres_changes', { schema: 'public', table: 'event_stock_settings', event: '*', filter: `event_id=eq.${eventId}` }, () => refresh.schedule()).subscribe();
    return () => { scope.current++; refresh.cancelPending(); if (channel) void supabase?.removeChannel(channel); };
  }, [eventId]);
  const change = async (next: StockSettings): Promise<boolean> => {
    if (busy.current) return false;
    const epoch = scope.current;
    busy.current = true; revision.current++; setSaving(true);
    try {
      await saveStockSettings(eventId, next);
      if (scope.current !== epoch) return false;
      callback.current(next); setFailed(false); return true;
    } catch (error) {
      if (scope.current === epoch) AppAlert.alert('Stock setting not saved', errorText(error));
      return false;
    } finally { if (scope.current === epoch) { revision.current++; busy.current = false; setSaving(false); } }
  };
  const retry = async () => {
    const epoch = scope.current;
    const version = revision.current;
    try { const next = await getStockSettings(eventId); if (scope.current === epoch && version === revision.current && !busy.current) { callback.current(next); setFailed(false); } } catch { /* Keep the retry visible. */ }
  };
  return <View style={styles.control}>
    <View style={styles.row}>
      <View style={styles.copy}><Text style={styles.title}>Auto quantity</Text></View>
      {saving ? <ActivityIndicator accessibilityLabel="Saving stock settings" size="small" color={colors.muted}/> : null}
      <LiquidStockToggle checked={settings?.auto_quantity ?? false} disabled={saving || !settings} onChange={() => { if (settings) void change({ ...settings, auto_quantity: !settings.auto_quantity }); }}/>
    </View>
    {failed ? <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.retry}><Text style={styles.detail}>Couldn’t load settings. Tap to retry.</Text></Pressable> : null}
    {settings ? <StockUsageSlider key={eventId} value={settings.consumption_rate} disabled={saving} onCommit={rate => change({ ...settings, consumption_rate: rate })}/> : null}
  </View>;
}

function LiquidStockToggle({checked,disabled,onChange}:{checked:boolean;disabled:boolean;onChange:()=>void}){
  const [preview,setPreview]=useState(checked);
  const position=useRef(new Animated.Value(checked?1:0)).current;
  const stretch=useRef(new Animated.Value(0)).current;
  const reduced=useReducedMotion();
  const previous=useRef(checked);
  useEffect(()=>{if(!disabled)setPreview(checked);},[checked,disabled]);
  useEffect(()=>{
    position.stopAnimation();stretch.stopAnimation();
    if(reduced||previous.current===preview){position.setValue(preview?1:0);stretch.setValue(0);previous.current=preview;return;}
    previous.current=preview;
    const animation=Animated.parallel([
      Animated.timing(position,{toValue:preview?1:0,duration:180,easing:Easing.out(Easing.cubic),useNativeDriver:true}),
      Animated.sequence([Animated.timing(stretch,{toValue:1,duration:65,easing:Easing.out(Easing.quad),useNativeDriver:true}),Animated.timing(stretch,{toValue:0,duration:115,easing:Easing.out(Easing.cubic),useNativeDriver:true})]),
    ]);animation.start();return()=>animation.stop();
  },[preview,reduced,position,stretch]);
  return <Pressable accessibilityRole="switch" accessibilityLabel="Auto quantity" accessibilityState={{checked:preview,disabled}} disabled={disabled} hitSlop={10} onPress={()=>{setPreview(!preview);void Haptics.selectionAsync().catch(()=>undefined);onChange();}} style={[styles.toggle,preview&&styles.toggleOn,disabled&&{opacity:.5}]}>
    <Animated.View style={[styles.thumb,{transform:[{translateX:position.interpolate({inputRange:[0,1],outputRange:[0,16]})},{scaleX:stretch.interpolate({inputRange:[0,1],outputRange:[1,1.25]})},{scaleY:stretch.interpolate({inputRange:[0,1],outputRange:[1,.85]})}]}]}/>
  </Pressable>;
}

/** Preview while moving; persist once on release. Vertical gestures stay with the list. */
export function StockUsageSlider({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (rate: number) => Promise<boolean> }) {
  const [draft, setDraft] = useState(value);
  const [width, setWidth] = useState(0);
  const dragging = useRef(false), pending = useRef(false), origin = useRef(0), mounted = useRef(true);
  const latest = useRef({ value, draft, disabled, onCommit, width }); latest.current = { value, draft, disabled, onCommit, width };
  useEffect(() => { if (!dragging.current && !pending.current) setDraft(value); }, [value]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const fromPosition = (x: number) => Number.isFinite(x) ? cleanRate(MIN_RATE + Math.max(0, Math.min(1, (x - THUMB_SIZE / 2) / Math.max(1, latest.current.width - THUMB_SIZE))) * (MAX_RATE - MIN_RATE)) : latest.current.value;
  const preview = (x: number) => { const next = fromPosition(x); latest.current.draft = next; setDraft(next); return next; };
  const commit = async (next: number) => {
    const state = latest.current;
    if (state.disabled || pending.current) return;
    if (Math.abs(next - state.value) < .001) { setDraft(state.value); return; }
    pending.current = true; setDraft(next);
    void Haptics.selectionAsync().catch(() => undefined);
    let saved = false;
    try { saved = await state.onCommit(next); } catch { /* The owning control reports save failures. */ } finally {
      pending.current = false;
      if (mounted.current) setDraft(saved ? next : latest.current.value);
    }
  };
  const actions = useRef({ preview, commit }); actions.current = { preview, commit };
  const shouldDrag = (gesture: { dx: number; dy: number }) => !latest.current.disabled && !pending.current && latest.current.width > THUMB_SIZE && Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.25;
  const drag = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => shouldDrag(gesture),
    onMoveShouldSetPanResponderCapture: (_, gesture) => shouldDrag(gesture),
    onPanResponderGrant: () => { dragging.current = true; origin.current = THUMB_SIZE / 2 + (latest.current.draft - MIN_RATE) / (MAX_RATE - MIN_RATE) * (latest.current.width - THUMB_SIZE); },
    onPanResponderMove: (_, gesture) => { if (!latest.current.disabled) actions.current.preview(origin.current + gesture.dx); },
    onPanResponderRelease: (_, gesture) => { dragging.current = false; void actions.current.commit(actions.current.preview(origin.current + gesture.dx)); },
    onPanResponderTerminate: () => { dragging.current = false; setDraft(latest.current.value); },
  })).current;
  const adjust = (direction: number) => { if (!latest.current.disabled && !pending.current) void commit(cleanRate(latest.current.value + direction * RATE_STEP)); };
  const fraction = Math.max(0, Math.min(1, (draft - MIN_RATE) / (MAX_RATE - MIN_RATE)));
  return <View style={styles.rateBlock}>
    <View style={styles.row}><Text style={styles.rateTitle}>Usage rate</Text><SmoothMultiplier value={draft}/></View>
    <View {...drag.panHandlers} accessible focusable={!disabled} accessibilityRole="adjustable" accessibilityLabel="Stock usage rate" accessibilityState={{ disabled }} accessibilityValue={{ min: MIN_RATE, max: MAX_RATE, now: draft, text: `${rateLabel(draft)} stock usage. 1× is standard.` }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={event => adjust(event.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      {...(Platform.OS === 'web' ? { 'aria-valuemin': MIN_RATE, 'aria-valuemax': MAX_RATE, 'aria-valuenow': draft, 'aria-valuetext': `${rateLabel(draft)} stock usage. 1× is standard.` } : {})}
      {...(Platform.OS === 'web' ? { onKeyDown: (event: KeyDownEvent | { key: string; preventDefault: () => void }) => { const key = 'key' in event ? event.key : event.nativeEvent.key; if (['ArrowRight','ArrowUp','ArrowLeft','ArrowDown'].includes(key)) { event.preventDefault(); adjust(['ArrowRight','ArrowUp'].includes(key) ? 1 : -1); } } } : {})}
      style={[styles.slider, disabled && { opacity: .45 }]}>
      {/* Pressable installs its own responder handlers. Keep it inside the drag owner. */}
      <Pressable accessible={false} focusable={false} importantForAccessibility="no" disabled={disabled} style={styles.sliderTouch}
        onPress={event => { const touch = event.nativeEvent; const x = Number.isFinite(touch.locationX) ? touch.locationX : 'offsetX' in touch ? Number(touch.offsetX) : NaN; if (!pending.current && width > THUMB_SIZE && Number.isFinite(x)) void commit(fromPosition(x)); }}>
      <View pointerEvents="none" style={styles.rail}><View style={[styles.fill, { width: `${fraction * 100}%` }]}/><View style={[styles.standardTick, { left: `${(1 - MIN_RATE) / (MAX_RATE - MIN_RATE) * 100}%` }]}/></View>
      <View pointerEvents="none" style={[styles.sliderThumb, { left: Math.max(0, width - THUMB_SIZE) * fraction }]}/>
      </Pressable>
    </View>
    <View style={styles.row}><Text style={styles.scale}>0.25×</Text><Text style={styles.scale}>3×</Text></View>
  </View>;
}

const styles = StyleSheet.create({
  control: { marginTop: 24, paddingTop: 20, paddingBottom: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }, copy: { flex: 1 },
  title: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink }, detail: { fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, color: colors.muted, marginTop: 5 },
  toggle: { width: 40, height: 24, borderRadius: 12, padding: 3, backgroundColor: colors.line }, toggleOn: { backgroundColor: colors.ink }, thumb: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.inverse },
  retry: { minHeight: 44, justifyContent: 'center' }, rateBlock: { marginTop: 23 }, rateTitle: { fontFamily: fonts.medium, fontSize: 12, color: colors.ink }, value: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink, fontVariant: ['tabular-nums'] },
  slider: { height: 44 }, sliderTouch: { height: 44, justifyContent: 'center' }, rail: { height: 4, borderRadius: 2, marginHorizontal: THUMB_SIZE / 2, backgroundColor: colors.line }, fill: { height: 4, backgroundColor: colors.ink, borderRadius: 2 },
  standardTick: { position: 'absolute', height: 8, width: 1, top: -2, backgroundColor: colors.muted },
  sliderThumb: { position: 'absolute', top: 11, width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_SIZE / 2, backgroundColor: colors.ink, borderWidth: 3, borderColor: colors.canvas },
  scale: { fontFamily: fonts.regular, fontSize: 10, color: colors.muted },
});
