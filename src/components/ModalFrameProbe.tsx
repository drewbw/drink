import { useCallback, useEffect, useRef } from 'react';
import Constants from 'expo-constants';
import { useFrameCallback, useSharedValue, type FrameCallback, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { localMotionAuditUrl, summarizeMotionFrames, type MotionFrameReport } from '../lib/motionFrameReport';

/** Opt-in local Expo QA only. Each transition sends one batch, never one JS call per frame. */
export function ModalFrameProbe({ progress, phase, enabled }: { progress: SharedValue<number>; phase: 'opening' | 'closing'; enabled: boolean }) {
  const samples = useSharedValue({ last: 0, intervals: [] as number[] });
  const handle = useRef<FrameCallback | null>(null), live = useRef(false);
  const report = useCallback((intervals: number[]) => {
    const explicitHost = typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_MOTION_AUDIT_HOST : undefined;
    const endpoint = localMotionAuditUrl(explicitHost || Constants.expoConfig?.hostUri);
    const summary = summarizeMotionFrames({ phase, intervals } satisfies MotionFrameReport);
    if (!endpoint || !summary) return;
    void fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phase, intervals }) }).catch(() => undefined);
  }, [phase]);
  const stop = useCallback(() => { if (live.current) handle.current?.setActive(false); }, []);
  const flush = useCallback(() => {
    'worklet';
    const recorded = samples.value.intervals;
    samples.value = { last: 0, intervals: [] };
    if (recorded.length) scheduleOnRN(report, recorded);
  }, [report, samples]);
  const callback = useCallback((frame: { timestamp: number }) => {
    'worklet';
    if (progress.value > 0 && progress.value < 1) {
      samples.modify((state) => {
        if (state.last && state.intervals.length < 240) state.intervals.push(frame.timestamp - state.last);
        state.last = frame.timestamp;
        return state;
      }, false);
    } else if (samples.value.last) {
      // A long final frame can complete the animation in one jump. Include that
      // interval before flushing rather than hiding the transition's worst stall.
      samples.modify((state) => {
        if (state.intervals.length < 240) state.intervals.push(frame.timestamp - state.last);
        return state;
      }, false);
      flush(); scheduleOnRN(stop);
    }
  }, [progress, samples, flush, stop]);
  const frame = useFrameCallback(callback, false);
  handle.current = frame;
  useEffect(() => {
    live.current = true;
    frame.setActive(enabled);
    return () => { live.current = false; frame.setActive(false); scheduleOnUI(flush); };
  }, [enabled, frame, flush]);
  return null;
}
