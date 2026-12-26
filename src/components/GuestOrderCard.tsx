import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Reanimated, { cancelAnimation, Easing, FadeInDown, interpolate, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import { CocktailArtwork } from './DrinkArtwork';
import { SuccessTick } from './SuccessTick';
import { CoffeeCup } from './CoffeeMenu';
import { orderNote, type DrinkRequest } from '../lib/drinks';
import { drinkSpec } from '../lib/bar';
import { useReducedMotion } from '../lib/motionPreferences';
import { useScreenEntering } from './ScreenMotion';
import { colors, fonts } from '../theme';
import { useAmbientMotion } from '../lib/motionActivity';

const STEPS = ['Ordered', 'Being made', 'Ready'];

const waitLabel = (iso: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return minutes < 1 ? 'Just now' : minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)}h ${minutes % 60}m ago`;
};

/** One clean card per order: what it is, where it's up to, and the one thing you can do next. */
export function GuestOrderCard({ request, index, onCancel, onPickup }: { request: DrinkRequest; index: number; onCancel: () => void; onPickup: () => Promise<void> }) {
  const reduced = useReducedMotion();
  const done = request.request_status === 'completed';
  const pickup = request.fulfilment_mode === 'pickup';
  const coffee = !request.alcohol && !request.mixer && /(?:^|\n)Coffee: /.test(request.notes ?? '');
  const coffeeSpec = request.notes?.match(/(?:^|\n)Coffee: ([^\n]+)/)?.[1];
  const spec = coffee ? coffeeSpec : drinkSpec(request);
  const note = orderNote(request.notes);
  const [collecting, setCollecting] = useState(false);
  const busy = useRef(false);
  // "N min ago" is computed at render time, so re-render on a slow clock while the order is open.
  const [, setClock] = useState(0);
  useEffect(() => {
    if (done) return;
    const timer = setInterval(() => setClock((value) => value + 1), 30000);
    return () => clearInterval(timer);
  }, [done]);

  // Progress: ordered → being made → ready/delivered, with a gentle breathing glow while it's being made.
  const progress = useSharedValue(done ? 1 : .5);
  const breathe = useSharedValue(0);
  useEffect(() => { progress.value = withTiming(done ? 1 : .5, { duration: reduced ? 0 : 700, easing: Easing.bezier(.22, 1, .36, 1) }); }, [done, progress, reduced]);
  // Only while its screen is the one showing, and never under a moving finger.
  const ambient = useAmbientMotion({ yieldToTouch: true });
  useEffect(() => {
    if (done || reduced) { breathe.value = 0; return; }
    if (!ambient) return;
    breathe.value = withRepeat(withSequence(withTiming(1, { duration: 900 }), withTiming(0, { duration: 900 })), -1);
    return () => cancelAnimation(breathe);
  }, [ambient, breathe, done, reduced]);
  // Two styles on purpose: the width only changes when the order moves on, so the breathing glow (every frame) never
  // sends the bar back through layout.
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  const glow = useAnimatedStyle(() => ({ opacity: interpolate(breathe.value, [0, 1], [1, .55]) }));
  // Only a live change to done plays the drop; a card that mounts already delivered just shows it.
  const doneOnMount = useRef(done);
  const pop = useSharedValue(0);
  useEffect(() => {
    if (!done || reduced || doneOnMount.current) return;
    pop.value = withSequence(withTiming(1, { duration: 110 }), withSpring(0, { damping: 6, stiffness: 260, mass: .55 }));
  }, [done, pop, reduced]);
  // Jelly, not a plain scale: wider and shorter on the hit, then a gooey wobble back.
  const pill = useAnimatedStyle(() => ({ transform: [{ scaleX: 1 + .12 * pop.value }, { scaleY: 1 - .1 * pop.value }] }));

  const status = done ? (pickup ? 'Ready to collect' : 'Delivered') : 'Being made';
  // Cards rise in with the screen; one that arrives after the page has landed just crossfades.
  const entering = useScreenEntering(reduced ? undefined : FadeInDown.delay(Math.min(index * 70, 280)).duration(420).springify().damping(18), reduced);
  const by = request.assigned_bartender_name && request.assigned_bartender_name !== 'Event bar' ? request.assigned_bartender_name : null;

  return <Reanimated.View entering={entering} style={s.card}>
    <View style={s.top}>
      <View style={s.art}>{coffee
        ? <CoffeeCup liquid="#C9A27E" shape={/iced/i.test(request.drink_name) ? 'glass' : /espresso|macchiato|piccolo|cortado/i.test(request.drink_name) ? 'small' : 'cup'} milky={!/black|espresso|americano/i.test(request.drink_name)} height={66} />
        : <CocktailArtwork name={request.drink_name} tint="#C69A59" height={66} ice={!/beer|wine|cider/i.test(request.drink_name)} />}</View>
      <View style={s.copy}>
        <Reanimated.View style={[s.status, done && s.statusDone, pill]}>
          {done ? <SuccessTick disc={false} size={12} tickColor={colors.inverse} animate={!doneOnMount.current} /> : <View style={s.dot} />}
          <Text style={[s.statusText, done && s.statusTextDone]}>{status}</Text>
        </Reanimated.View>
        <Text style={s.name}>{request.drink_name}</Text>
        {spec ? <Text numberOfLines={2} style={s.spec}>{spec}</Text> : null}
        {note ? <Text numberOfLines={2} style={s.spec}>“{note}”</Text> : null}
      </View>
    </View>

    <View style={s.track}><Reanimated.View style={[s.fillSlot, fill]}><Reanimated.View style={[s.fill, done && s.fillDone, glow]} /></Reanimated.View></View>
    <View style={s.steps}>{STEPS.map((step, i) => <Text key={step} style={[s.step, (i === 0 || (i === 1) || done) && s.stepOn]}>{i === 2 ? (pickup ? 'Ready' : 'Delivered') : step}</Text>)}</View>

    <View style={s.footer}>
      <Text numberOfLines={1} style={s.meta}>{[waitLabel(request.created_at), by ? `by ${by}` : null, pickup ? 'Pick up' : 'Delivery'].filter(Boolean).join('  ·  ')}</Text>
      {pickup && done ? <Pressable accessibilityRole="button" accessibilityLabel="Got it, I have my drink" accessibilityState={{ busy: collecting }} disabled={collecting} hitSlop={6} onPress={() => { if (busy.current) return; busy.current = true; setCollecting(true); void onPickup().finally(() => { busy.current = false; setCollecting(false); }); }} style={({ pressed }) => [s.primary, pressed && s.pressed]}>
        {collecting ? <ActivityIndicator size="small" color={colors.inverse} /> : <><Ionicons name="hand-left-outline" size={15} color={colors.inverse} /><Text style={s.primaryText}>Got it</Text></>}
      </Pressable> : null}
      {!done ? <Pressable accessibilityRole="button" accessibilityLabel="Cancel this order" hitSlop={6} onPress={onCancel} style={({ pressed }) => [s.secondary, pressed && s.pressed]}><Text style={s.secondaryText}>Cancel</Text></Pressable> : null}
    </View>
  </Reanimated.View>;
}

const s = StyleSheet.create({
  card: { borderRadius: 20, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, paddingVertical: 12 },
  top: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  art: { width: 72, height: 80, borderRadius: 16, backgroundColor: '#F4F3EE', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  copy: { flex: 1, minWidth: 0 },
  status: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, height: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: '#F1EFE8' },
  statusDone: { backgroundColor: colors.ink },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#E39B3B' },
  statusText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  statusTextDone: { color: colors.inverse },
  name: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 19, lineHeight: 25, letterSpacing: -.5, marginTop: 8 },
  spec: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 3 },
  track: { height: 5, borderRadius: 3, backgroundColor: '#EFEDE6', marginTop: 12, overflow: 'hidden' },
  fillSlot: { height: '100%' },
  fill: { width: '100%', height: '100%', borderRadius: 3, backgroundColor: '#E39B3B' },
  fillDone: { backgroundColor: colors.ink },
  steps: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 },
  step: { color: colors.faint, fontFamily: fonts.medium, fontSize: 10 },
  stepOn: { color: colors.ink },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  meta: { flex: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 11 },
  primary: { height: 38, paddingHorizontal: 16, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.ink },
  primaryText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12 },
  secondary: { height: 38, paddingHorizontal: 16, borderRadius: 999, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  secondaryText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  pressed: { opacity: .8, transform: [{ scale: .97 }] },
});
