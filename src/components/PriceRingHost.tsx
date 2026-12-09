import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isMarketEnabled } from '../lib/marketSwitch';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { SpringPressable } from './Motion';
import { Notifications } from '../lib/notifications';
import { dismissPriceRing, getPriceRing, isRingtonePriceAlert, ringPriceAlert, silencePriceRing, subscribePriceRing, type PriceRing } from '../lib/priceRing';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

const GREEN = '#087F5B';

/**
 * A ringtone price alert that lands while drink2 is open: the phone rings (the same ringtone the push plays when the
 * app is closed) and this card shows the drop, until it is opened or dismissed.
 */
export function PriceRingHost({ onView }: { onView: (productId?: string) => void }) {
  const current = useSyncExternalStore(subscribePriceRing, getPriceRing, getPriceRing);
  const [shown, setShown] = useState<PriceRing | null>(current);
  const [closing, setClosing] = useState(false);
  const after = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!Notifications) return;
    const received = Notifications.addNotificationReceivedListener((notification) => {
      const data = notification.request.content.data as Record<string, unknown> | undefined;
      if (!isRingtonePriceAlert(data) || AppState.currentState !== 'active' || !isMarketEnabled()) return;
      ringPriceAlert({ id: notification.request.identifier, productId: typeof data?.productId === 'string' ? data.productId : undefined, body: notification.request.content.body ?? '' });
    });
    // Leaving the app stops the ringing (the card is still there on return).
    const state = AppState.addEventListener('change', (next) => { if (next !== 'active') silencePriceRing(); });
    return () => { received.remove(); state.remove(); silencePriceRing(); };
  }, []);

  useEffect(() => { if (current) { setShown(current); setClosing(false); } }, [current]);

  if (!shown) return null;
  const close = (then?: () => void) => {
    if (closing) return;
    silencePriceRing();
    after.current = then ?? null;
    setClosing(true);
  };
  const finish = () => {
    dismissPriceRing(shown.id);
    // A newer alert that rang while this one was leaving takes its place.
    setShown(getPriceRing()); setClosing(false);
    const next = after.current; after.current = null; next?.();
  };

  return <Modal motion="popup" transparent animationType="fade" statusBarTranslucent visible={!closing} onDismiss={finish} onRequestClose={() => close()}>
    <View style={s.backdrop}>
      <Pressable accessibilityLabel="Dismiss price alert" onPress={() => close()} style={StyleSheet.absoluteFill} />
      <MotionSurface accessibilityViewIsModal accessibilityRole="alert" style={s.card}>
        <View style={s.brand}>
          <Text style={s.wordmark}>drink2</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close price alert" hitSlop={12} onPress={() => close()} style={s.close}><Ionicons name="close" size={12} color={colors.inverse} /></Pressable>
        </View>
        <RingingBell ringing={!closing} />
        <Text style={s.eyebrow}>PRICE MONITOR</Text>
        <Text accessibilityRole="header" style={s.product} numberOfLines={3}>{shown.product}</Text>
        {shown.price ? <Text style={s.price} numberOfLines={1} adjustsFontSizeToFit>{shown.price}</Text> : null}
        {shown.retailer ? <Text style={s.retailer} numberOfLines={2}>at {shown.retailer}</Text> : null}
        <View style={s.actions}>
          <SpringPressable accessibilityRole="button" onPress={() => close(() => onView(shown.productId))} style={s.primary}>
            <Ionicons name="pricetag-outline" size={16} color={colors.inverse} />
            <Text style={s.primaryText}>View deal</Text>
          </SpringPressable>
          <SpringPressable accessibilityRole="button" onPress={() => close()} style={s.secondary}>
            <Text style={s.secondaryText}>Dismiss</Text>
          </SpringPressable>
        </View>
      </MotionSurface>
    </View>
  </Modal>;
}

/** An ink bell that shakes in ring-ring bursts, with soft green rings spreading out behind it. */
function RingingBell({ ringing }: { ringing: boolean }) {
  const reduced = useReducedMotion();
  const tilt = useSharedValue(0);
  const wave = useSharedValue(0);
  useEffect(() => {
    if (reduced || !ringing) { cancelAnimation(tilt); cancelAnimation(wave); tilt.value = withTiming(0, { duration: 160 }); return; }
    const shake = (n: number) => Array.from({ length: n }, (_, i) => withTiming(i % 2 ? -13 : 13, { duration: 58, easing: Easing.inOut(Easing.sin) }));
    // ring (0.64s) · gap · ring · long pause, in step with the ringtone.
    tilt.value = withRepeat(withSequence(...shake(10), withTiming(0, { duration: 60 }), withDelay(140, withSequence(...shake(10), withTiming(0, { duration: 60 }))), withTiming(0, { duration: 900 })), -1);
    wave.value = 0;
    wave.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1);
    return () => { cancelAnimation(tilt); cancelAnimation(wave); };
  }, [reduced, ringing, tilt, wave]);
  const bell = useAnimatedStyle(() => ({ transform: [{ rotate: `${tilt.value}deg` }] }));
  const ringA = useAnimatedStyle(() => ({ opacity: reduced ? 0 : .28 * (1 - wave.value), transform: [{ scale: 1 + wave.value * .85 }] }));
  const ringB = useAnimatedStyle(() => {
    const v = (wave.value + .5) % 1;
    return { opacity: reduced ? 0 : .28 * (1 - v), transform: [{ scale: 1 + v * .85 }] };
  });
  return <View style={s.bellWrap} accessible={false}>
    <Reanimated.View style={[s.ring, ringA]} />
    <Reanimated.View style={[s.ring, ringB]} />
    <View style={s.bell}><Reanimated.View style={bell}><Ionicons name="notifications" size={30} color={colors.inverse} /></Reanimated.View></View>
    <View style={s.drop}><Ionicons name="arrow-down" size={12} color={colors.inverse} /></View>
  </View>;
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 26, backgroundColor: '#11110F66' },
  card: { width: '100%', maxWidth: 400, alignSelf: 'center', backgroundColor: colors.canvas, borderRadius: 26, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 20, alignItems: 'center' },
  brand: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  wordmark: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 10, lineHeight: 14, letterSpacing: -.5 },
  close: { height: 22, width: 22, borderRadius: 11, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  bellWrap: { width: 132, height: 132, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  ring: { position: 'absolute', width: 78, height: 78, borderRadius: 39, backgroundColor: GREEN },
  bell: { width: 78, height: 78, borderRadius: 39, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  drop: { position: 'absolute', right: 30, bottom: 30, width: 26, height: 26, borderRadius: 13, borderWidth: 3, borderColor: colors.canvas, backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { marginTop: 4, color: GREEN, fontFamily: fonts.bold, fontSize: 10.5, lineHeight: 15, letterSpacing: 1.4 },
  product: { marginTop: 8, color: colors.ink, fontFamily: fonts.semibold, fontSize: 20, lineHeight: 27, letterSpacing: -.6, textAlign: 'center' },
  price: { marginTop: 6, color: colors.ink, fontFamily: fonts.extraBold, fontSize: 38, lineHeight: 48, letterSpacing: -1.6, textAlign: 'center' },
  retailer: { marginTop: 2, color: colors.muted, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  actions: { alignSelf: 'stretch', gap: 8, marginTop: 20 },
  primary: { minHeight: 50, borderRadius: 16, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.ink, paddingHorizontal: 16 },
  primaryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  secondary: { minHeight: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, paddingHorizontal: 16 },
  secondaryText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 19 },
});
