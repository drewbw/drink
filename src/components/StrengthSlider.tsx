import type { KeyDownEvent } from 'react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { clampStrengthPercent, HOUSE_STRENGTH_PERCENT, MAX_STRENGTH_PERCENT, MIN_STRENGTH_PERCENT, STRONG_STRENGTH_PERCENT } from '../lib/drinkStrength';
import { colors, fonts } from '../theme';

const THUMB = 28;
const RANGE = MAX_STRENGTH_PERCENT - MIN_STRENGTH_PERCENT;
const PRESETS = [{ label: 'Light', value: 18 }, { label: 'House', value: HOUSE_STRENGTH_PERCENT }, { label: 'Strong', value: STRONG_STRENGTH_PERCENT }];
type Props = { value: number; onChange: (percent: number) => void; disabled?: boolean };

/** Local preview keeps the order form still. Only commit when the finger lifts. */
export function StrengthSlider({ value, onChange, disabled = false }: Props) {
  const [draft, setDraft] = useState(() => clampStrengthPercent(value));
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState(false);
  const dragging = useRef(false), claimed = useRef(false), origin = useRef(0);
  const committed = useRef(clampStrengthPercent(value));
  const latest = useRef({ value, onChange, disabled, width, draft });
  latest.current = { value, onChange, disabled, width, draft };

  useEffect(() => {
    if (!dragging.current) {
      committed.current = clampStrengthPercent(value);
      latest.current.draft = committed.current;
      setDraft(committed.current);
    }
  }, [value]);

  const preview = (next: number) => {
    const percent = clampStrengthPercent(next);
    latest.current.draft = percent;
    setDraft(percent);
    return percent;
  };
  const commit = (next: number) => {
    if (latest.current.disabled) return;
    const percent = preview(next);
    if (percent === committed.current) return;
    committed.current = percent;
    void Haptics.selectionAsync().catch(() => undefined);
    latest.current.onChange(percent);
  };
  const actions = useRef({ preview, commit });
  actions.current = { preview, commit };
  const drag = useMemo(() => {
    const shouldDrag = (gesture: { dx: number; dy: number; numberActiveTouches: number }) =>
      !latest.current.disabled && latest.current.width > THUMB && gesture.numberActiveTouches === 1 &&
      Math.abs(gesture.dx) > 5 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.3;
    const draggedPercent = (dx: number) => origin.current + dx / Math.max(1, latest.current.width - THUMB) * RANGE;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gesture) => shouldDrag(gesture),
      onMoveShouldSetPanResponderCapture: (_, gesture) => shouldDrag(gesture),
      onPanResponderGrant: () => {
        claimed.current = true;
        dragging.current = true;
        origin.current = latest.current.draft;
        setActive(true);
      },
      // Gesture displacement stays stable even when the touch target changes under the thumb.
      onPanResponderMove: (_, gesture) => {
        if (gesture.numberActiveTouches !== 1) {
          dragging.current = false;
          setActive(false);
          actions.current.preview(latest.current.value);
          return;
        }
        if (dragging.current && !latest.current.disabled) actions.current.preview(draggedPercent(gesture.dx));
      },
      onPanResponderRelease: (_, gesture) => {
        if (!dragging.current) return;
        dragging.current = false;
        setActive(false);
        actions.current.commit(draggedPercent(gesture.dx));
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => {
        dragging.current = false;
        setActive(false);
        actions.current.preview(latest.current.value);
      },
    });
  }, []);
  const fraction = (draft - MIN_STRENGTH_PERCENT) / RANGE;
  const adjust = (direction: number) => commit(latest.current.draft + direction);

  return <View style={[styles.block, disabled && styles.disabled]}>
    <View style={styles.heading}><Text style={styles.title}>Pour strength</Text><Text style={styles.value}>{draft}<Text style={styles.percent}>%</Text></Text></View>
    <Text style={styles.description}>Base spirit’s share of the mix · not ABV</Text>
    <View style={styles.controls}>
      <Pressable accessibilityRole="button" accessibilityLabel="Decrease strength by 1 percent" disabled={disabled || draft <= MIN_STRENGTH_PERCENT} onPress={() => adjust(-1)} style={[styles.step, draft <= MIN_STRENGTH_PERCENT && styles.disabled]}><Text style={styles.stepText}>−</Text></Pressable>
      <View {...drag.panHandlers} accessible focusable={!disabled} accessibilityRole="adjustable" accessibilityLabel="Pour strength" accessibilityState={{ disabled }}
        accessibilityHint="Swipe up or down to adjust by one percentage point."
        accessibilityValue={{ min: MIN_STRENGTH_PERCENT, max: MAX_STRENGTH_PERCENT, now: draft, text: `${draft}% base spirit, ${100 - draft}% mixer` }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        {...(Platform.OS === 'web' ? { 'aria-valuemin': MIN_STRENGTH_PERCENT, 'aria-valuemax': MAX_STRENGTH_PERCENT, 'aria-valuenow': draft, 'aria-valuetext': `${draft}% base spirit, ${100 - draft}% mixer` } : {})}
        onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'increment') adjust(1); else if (event.nativeEvent.actionName === 'decrement') adjust(-1); }}
        {...(Platform.OS === 'web' ? { onKeyDown: (event: KeyDownEvent | { key: string; preventDefault: () => void }) => { const key = 'key' in event ? event.key : event.nativeEvent.key;
          if (['ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'Home', 'End'].includes(key)) {
            event.preventDefault();
            if (key === 'Home') commit(MIN_STRENGTH_PERCENT);
            else if (key === 'End') commit(MAX_STRENGTH_PERCENT);
            else adjust(['ArrowRight', 'ArrowUp'].includes(key) ? 1 : -1);
          }
        } } : {})}
        onLayout={event => setWidth(event.nativeEvent.layout.width)}
        onTouchStart={() => { claimed.current = false; }} style={styles.slider}>
        <Pressable accessible={false} focusable={false} importantForAccessibility="no" disabled={disabled} style={styles.touch}
          onPress={event => {
            if (claimed.current || latest.current.width <= THUMB) return;
            const touch = event.nativeEvent;
            const x = Number.isFinite(touch.locationX) ? touch.locationX : 'offsetX' in touch ? Number(touch.offsetX) : NaN;
            if (Number.isFinite(x)) commit(MIN_STRENGTH_PERCENT + (x - THUMB / 2) / (latest.current.width - THUMB) * RANGE);
          }}>
          <View pointerEvents="none" style={styles.rail}>
            <View style={[styles.fill, { width: `${fraction * 100}%` }]} />
            <View style={[styles.houseTick, { left: `${(HOUSE_STRENGTH_PERCENT - MIN_STRENGTH_PERCENT) / RANGE * 100}%` }]} />
          </View>
          <View pointerEvents="none" style={[styles.thumb, active && styles.thumbActive, { left: Math.max(0, width - THUMB) * fraction }]} />
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Increase strength by 1 percent" disabled={disabled || draft >= MAX_STRENGTH_PERCENT} onPress={() => adjust(1)} style={[styles.step, draft >= MAX_STRENGTH_PERCENT && styles.disabled]}><Text style={styles.stepText}>+</Text></Pressable>
    </View>
    <View style={styles.scale}><Text style={styles.scaleText}>{MIN_STRENGTH_PERCENT}%</Text><Text style={styles.scaleText}>{MAX_STRENGTH_PERCENT}%</Text></View>
    <View style={styles.presets}>{PRESETS.map(preset => <Pressable key={preset.label} accessibilityRole="button" accessibilityLabel={`${preset.label} strength, ${preset.value} percent`} accessibilityState={{ selected: draft === preset.value }} disabled={disabled} onPress={() => commit(preset.value)} style={[styles.preset, draft === preset.value && styles.presetSelected]}><Text style={[styles.presetText, draft === preset.value && styles.presetTextSelected]}>{preset.label}</Text><Text style={styles.presetPercent}>{preset.value}%</Text></Pressable>)}</View>
  </View>;
}

const styles = StyleSheet.create({
  block: { gap: 3 }, heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  value: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 30, letterSpacing: -1.2, fontVariant: ['tabular-nums'] }, percent: { fontSize: 16, color: colors.muted, letterSpacing: 0 },
  description: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 16 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  step: { width: 44, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, stepText: { color: colors.ink, fontSize: 22, fontFamily: fonts.medium },
  slider: { flex: 1, height: 52 }, touch: { height: 52, justifyContent: 'center' },
  rail: { height: 6, marginHorizontal: THUMB / 2, borderRadius: 3, backgroundColor: colors.line }, fill: { height: 6, borderRadius: 3, backgroundColor: colors.ink },
  houseTick: { position: 'absolute', top: -4, width: 2, height: 14, borderRadius: 1, backgroundColor: colors.muted },
  thumb: { position: 'absolute', top: 12, width: THUMB, height: THUMB, borderRadius: THUMB / 2, backgroundColor: colors.canvas, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', elevation: 2, shadowColor: colors.ink, shadowOffset: { width: 0, height: 2 }, shadowOpacity: .12, shadowRadius: 4 },
  thumbActive: { transform: [{ scale: 1.12 }] },
  scale: { flexDirection: 'row', justifyContent: 'space-between', marginHorizontal: 64, marginTop: -3, marginBottom: 10 }, scaleText: { fontFamily: fonts.medium, fontSize: 9, color: colors.muted },
  presets: { flexDirection: 'row', gap: 6 }, preset: { flex: 1, minHeight: 48, paddingHorizontal: 4, paddingVertical: 8, gap: 2, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas, borderWidth: 1, borderColor: 'transparent' },
  presetSelected: { borderColor: colors.ink }, presetText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 11 }, presetTextSelected: { color: colors.ink, fontFamily: fonts.semibold }, presetPercent: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9 }, disabled: { opacity: .4 },
});
