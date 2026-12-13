import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ambientLoopCount } from '../lib/motionActivity';
import { bottleAudit } from './Bottle';
import { localMotionAuditUrl } from '../lib/motionFrameReport';

const WINDOW_MS = 2000;

/**
 * Opt-in local Expo QA only (EXPO_PUBLIC_MOTION_AUDIT=1): how fast the phone is really drawing the app, screen by
 * screen. Every two seconds it sums up the gaps between frames (one JS call per window, never per frame), shows them
 * in a corner and sends them to the local preview server. A steady ~16.7ms on a 120Hz phone means the phone is
 * holding the app at 60; uneven gaps mean frames are being missed. Frame gaps only: nothing about the account.
 */
export function FrameMeter({ screen }: { screen: string }) {
  const insets = useSafeAreaInsets();
  const [line, setLine] = useState('…');
  const where = useRef(screen); where.current = screen;
  const samples = useSharedValue({ start: 0, last: 0, gaps: [] as number[] });
  // How late the JS thread's own timer runs (its worst lag in the window): a busy JS thread shows here, not in frames.
  const js = useRef({ last: Date.now(), worst: 0, renders: 0 });
  useEffect(() => {
    const timer = setInterval(() => { const now = Date.now(); js.current.worst = Math.max(js.current.worst, now - js.current.last - 50); js.current.last = now; }, 50);
    return () => clearInterval(timer);
  }, []);
  const report = useCallback((gaps: number[], bottles: number[]) => {
    const sorted = [...gaps].sort((a, b) => a - b);
    if (sorted.length < 5) return;
    const total = sorted.reduce((sum, value) => sum + value, 0);
    const median = sorted[Math.floor(sorted.length / 2)];
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * .95) - 1)];
    const max = sorted[sorted.length - 1];
    // Gaps well over the usual one: frames the phone asked for and did not get.
    const missed = sorted.filter((value) => value > median * 1.6).length;
    const loops = ambientLoopCount();
    const jsLag = js.current.worst; js.current.worst = 0;
    const [bottleMs, bottleDraws, bottlesSeen, bottleFails] = bottles;
    setLine(`${where.current} · ${(1000 * sorted.length / total).toFixed(0)}fps · ${median.toFixed(1)}/${p95.toFixed(1)}/${max.toFixed(0)}ms · ${missed} late · ${loops} loops · js ${jsLag.toFixed(0)} · b ${bottleMs.toFixed(0)}ms/${bottleDraws}/${bottlesSeen}/${bottleFails}`);
    const explicitHost = typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_MOTION_AUDIT_HOST : undefined;
    const endpoint = localMotionAuditUrl(explicitHost || Constants.expoConfig?.hostUri);
    if (!endpoint) return;
    void fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'meter', screen: where.current, frames: sorted.length, medianMs: median, p95Ms: p95, maxMs: max, missed, loops, jsLag, bottleMs, bottleDraws, bottlesSeen, bottleFails }) }).catch(() => undefined);
  }, []);
  const frame = useFrameCallback((info) => {
    'worklet';
    samples.modify((state) => {
      'worklet';
      if (state.last) state.gaps.push(info.timestamp - state.last);
      else state.start = info.timestamp;
      state.last = info.timestamp;
      return state;
    }, false);
    if (info.timestamp - samples.value.start < WINDOW_MS) return;
    const gaps = samples.value.gaps;
    samples.value = { start: info.timestamp, last: info.timestamp, gaps: [] };
    const bottles = bottleAudit ? bottleAudit.value : [0, 0, 0, 0];
    if (bottleAudit) bottleAudit.value = [0, 0, bottles[2], 0];
    scheduleOnRN(report, gaps, bottles);
  }, false);
  useEffect(() => { frame.setActive(true); return () => frame.setActive(false); }, [frame]);
  return <View pointerEvents="none" style={[styles.badge, { top: insets.top + 4 }]}><Text style={styles.text}>{line}</Text></View>;
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', left: 8, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: '#18241FE6', borderRadius: 8, zIndex: 200 },
  text: { color: '#D4F4DF', fontSize: 10, fontWeight: '600' },
});
