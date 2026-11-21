import { forwardRef, memo, useCallback, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { CameraView, type CameraViewProps } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';

function distance(event: GestureResponderEvent) {
  const [a, b] = event.nativeEvent.touches;
  return a && b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
}

/** Zoom updates stay local to the camera, without rerendering the composer. */
export const MomentCameraZoom = memo(forwardRef<CameraView, CameraViewProps & { zoomDisabled?: boolean }>(function MomentCameraZoom({ zoomDisabled = false, ...props }, ref) {
  const [zoom, setZoom] = useState(0);
  const current = useRef(0), disabled = useRef(zoomDisabled);
  disabled.current = zoomDisabled;
  const origin = useRef({ distance: 0, zoom: 0 });
  const change = useCallback((value: number) => {
    if (disabled.current || !Number.isFinite(value)) return;
    current.current = Math.max(0, Math.min(1, value));
    setZoom(current.current);
  }, []);
  const gesture = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (event) => !disabled.current && event.nativeEvent.touches.length === 2,
    onMoveShouldSetPanResponderCapture: (event) => !disabled.current && event.nativeEvent.touches.length === 2,
    onPanResponderGrant: (event) => { origin.current = { distance: distance(event), zoom: current.current }; },
    onPanResponderMove: (event) => {
      const next = distance(event);
      if (!next) return;
      if (!origin.current.distance) { origin.current = { distance: next, zoom: current.current }; return; }
      change(origin.current.zoom + Math.log(next / origin.current.distance) * .35);
    },
    onPanResponderTerminationRequest: () => true,
    onPanResponderRelease: () => { origin.current.distance = 0; },
    onPanResponderTerminate: () => { origin.current.distance = 0; },
  }), [change]);
  return <View style={StyleSheet.absoluteFill} {...gesture.panHandlers}>
    <CameraView {...props} ref={ref} zoom={zoom} />
    <View style={s.controls}>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom camera out" disabled={zoomDisabled || zoom === 0} onPress={() => change(current.current - .1)} style={[s.button, zoom === 0 && s.muted]}><Ionicons name="remove" size={21} color="#FFFFFF" /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Reset camera zoom, currently ${Math.round(zoom * 100)} percent`} disabled={zoomDisabled || zoom === 0} onPress={() => change(0)} style={s.button}><Ionicons name={zoom > 0 ? 'refresh-outline' : 'search-outline'} size={18} color="#FFFFFF" /></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Zoom camera in" disabled={zoomDisabled || zoom === 1} onPress={() => change(current.current + .1)} style={[s.button, zoom === 1 && s.muted]}><Ionicons name="add" size={21} color="#FFFFFF" /></Pressable>
    </View>
  </View>;
}));
const s = StyleSheet.create({
  controls: { position: 'absolute', bottom: 166, alignSelf: 'center', flexDirection: 'row', padding: 3, borderRadius: 24, backgroundColor: '#00000055' },
  button: { width: 42, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 21 },
  muted: { opacity: .35 },
});
