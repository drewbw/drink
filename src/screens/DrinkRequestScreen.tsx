import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DrinkGlass } from '../components/DrinkGlass';
import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { OptionDrum, type DrumItem } from '../components/OptionDrum';
import {
  buildBarMenu,
  DEFAULT_TINT,
  getCachedEventBar,
  getEventBar,
  ICE,
  isFizzy,
  isReorderable,
  nameBuiltDrink,
  tintFor,
  type BarItem,
  type MenuDrink,
} from '../lib/bar';
import {
  createDrinkRequest,
  forgetSavedDrink,
  getMyRecentDrinks,
  getSavedDrinks,
  saveDrink,
  type DrinkStrength,
  type SavedDrink,
} from '../lib/drinks';
import { errorText } from '../lib/errors';
import { getGuestFullMenu } from '../lib/events';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { getPreferences } from '../lib/preferences';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { playSound } from '../lib/sounds';

type Props = NativeStackScreenProps<RootStackParamList, 'DrinkRequest'>;
type Mode = 'beverage' | 'cocktails';
type Step = 'base' | 'with' | 'pour';
type Combo = { id: string | null; name: string; alcohol: string | null; mixer: string | null; strength: DrinkStrength };

const NO_ALCOHOL = 'no-alcohol';
const STRAIGHT = 'straight-up';
/** How much of the glass each pour takes, before the mixer tops it up. */
const POUR_FILL: Record<DrinkStrength, number> = { none: 0, light: .15, standard: .23, strong: .33 };
const FULL = .8;
const POURS: Array<{ value: DrinkStrength; label: string; note: string; icon: DrumItem['icon'] }> = [
  { value: 'light', label: 'Light', note: 'Half a shot', icon: 'partly-sunny-outline' },
  { value: 'standard', label: 'Standard', note: 'One shot', icon: 'speedometer-outline' },
  { value: 'strong', label: 'Strong', note: 'Double pour', icon: 'flame-outline' },
];
const STEP_COPY: Record<Step, { label: string; prompt: string }> = {
  base: { label: 'Base', prompt: 'What is it built on?' },
  with: { label: 'With', prompt: 'What goes in with it?' },
  pour: { label: 'Pour', prompt: 'How heavy a hand?' },
};

export function DrinkRequestScreen({ navigation, route }: Props) {
  const initialStock = useRef(getCachedEventBar(route.params.eventId)).current;
  const [stock, setStock] = useState<BarItem[]>(initialStock ?? []);
  const [fullMenu, setFullMenu] = useState(route.params.fullMenu ?? false);
  const [saved, setSaved] = useState<SavedDrink[]>([]);
  const [usuals, setUsuals] = useState<Combo[]>([]);
  const [mode, setMode] = useState<Mode>('beverage');
  const [step, setStep] = useState<Step>('base');
  const [baseAt, setBaseAt] = useState(0);
  const [mixAt, setMixAt] = useState(0);
  const [pourAt, setPourAt] = useState(1);
  const [cocktailKey, setCocktailKey] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [stageHeight, setStageHeight] = useState(0);
  const [loading, setLoading] = useState(initialStock === undefined);
  const [loadError, setLoadError] = useState(false);
  const loadVersion = useRef(0);
  const [sending, setSending] = useState(false);
  const submitting = useRef(false);
  const [keeping, setKeeping] = useState(false);
  const [kept, setKept] = useState(false);
  const [success, setSuccess] = useState<{ bartender: string; drink: string } | null>(null);
  const leaving = useRef(false);
  const anim = useRef(createSuccessAnimation()).current;

  const load = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoadError(false);
    try {
      const [bar, unrestricted] = await withTimeout(Promise.all([
        getEventBar(route.params.eventId),
        typeof route.params.fullMenu === 'boolean'
          ? Promise.resolve(route.params.fullMenu)
          : getGuestFullMenu(route.params.eventId),
      ]));
      if (version !== loadVersion.current) return;
      setStock(bar);
      setFullMenu(unrestricted);
      void withTimeout(getSavedDrinks()).then((mine) => { if (version === loadVersion.current) setSaved(mine); }).catch(() => undefined);
      void withTimeout(getMyRecentDrinks()).then((recent) => {
        if (version === loadVersion.current) setUsuals(recent.map((row) => ({ id: null, name: row.drink_name, alcohol: row.alcohol, mixer: row.mixer, strength: row.strength })));
      }).catch(() => undefined);
    } catch {
      if (version === loadVersion.current) setLoadError(true);
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  }, [route.params.eventId, route.params.fullMenu]);

  useFocusEffect(useCallback(() => { void load(); return () => { loadVersion.current += 1; }; }, [load]));
  // A bottle running dry mid-party must take the line off this screen without a refresh.
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const channel = client
      .channel(`bar-menu-${route.params.eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_bar_items', filter: `event_id=eq.${route.params.eventId}` },
        () => void getEventBar(route.params.eventId).then(setStock).catch(() => undefined))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${route.params.eventId}` },
        () => void getGuestFullMenu(route.params.eventId).then(setFullMenu).catch(() => undefined))
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [route.params.eventId]);

  const menu = useMemo(() => buildBarMenu(stock, fullMenu), [fullMenu, stock]);
  const hasPours = menu.pours.length > 0;

  // The base wheel always exists, even on a bar with nothing poured yet — an absent step reads as a
  // broken app, where a single honest card plus the line below it reads as an unstocked bar.
  const baseItems = useMemo<DrumItem[]>(() => [
    ...menu.pours.map((item) => ({ key: item.item_key, label: item.name, note: 'On the shelf', tint: tintFor(item.item_key) })),
    { key: NO_ALCOHOL, label: 'No alcohol', note: 'Soft all the way', tint: null, icon: 'leaf-outline' as const },
  ], [menu.pours]);
  const basePick = baseItems[Math.min(baseAt, baseItems.length - 1)] ?? baseItems[0];
  const alcoholic = hasPours && basePick?.key !== NO_ALCOHOL;
  const withItems = useMemo<DrumItem[]>(() => [
    ...menu.waters
      .filter((item) => item.item_key !== ICE || alcoholic)
      .map((item) => ({ key: item.item_key, label: item.name, note: item.item_key === ICE ? 'On the rocks' : 'Water', tint: tintFor(item.item_key) })),
    ...menu.mixers.map((item) => ({ key: item.item_key, label: item.name, note: 'Mixer', tint: tintFor(item.item_key) })),
    { key: STRAIGHT, label: 'Straight up', note: 'Nothing added', tint: null, icon: 'remove-outline' as const },
  ], [alcoholic, menu.mixers, menu.waters]);
  const mixPick = withItems[Math.min(mixAt, withItems.length - 1)] ?? withItems[0];
  const strength = POURS[Math.min(pourAt, POURS.length - 1)]?.value ?? 'standard';

  const pourItems = useMemo<DrumItem[]>(
    () => POURS.map((item) => ({ key: item.value, label: item.label, note: item.note, tint: basePick?.tint ?? null, icon: item.icon })),
    [basePick?.tint],
  );

  // Only the pour step is conditional: there is nothing to measure in a drink with no spirit in it.
  const flow = useMemo<Step[]>(
    () => ['base', 'with', ...(alcoholic ? (['pour'] as Step[]) : [])],
    [alcoholic],
  );
  const at = Math.max(0, flow.indexOf(step));
  const current = flow[Math.min(at, flow.length - 1)] ?? 'with';

  const cocktail = cocktailKey ? menu.cocktails.find((item) => item.key === cocktailKey) ?? null : null;
  const straight = mixPick?.key === STRAIGHT;
  const built = useMemo<MenuDrink | null>(() => {
    if (!basePick) return null;
    const spirit = alcoholic ? basePick.label : null;
    const mixer = straight ? null : mixPick?.label ?? null;
    if (!spirit && !mixer) return null;
    return {
      key: 'built',
      name: nameBuiltDrink(spirit, mixer, straight ? undefined : mixPick?.key),
      alcohol: spirit,
      mixer,
      strength: spirit ? strength : 'none',
      detail: null,
      tint: (alcoholic ? basePick.tint : mixPick?.tint) ?? DEFAULT_TINT,
    };
  }, [alcoholic, basePick, mixPick, straight, strength]);

  const order = mode === 'cocktails' ? cocktail : built;

  // What actually sits in the glass. A neat pour gets a deeper measure so it does not look forgotten.
  const glass = useMemo(() => {
    if (mode === 'cocktails') {
      return cocktail
        ? { baseTint: cocktail.tint, mixTint: null, baseFill: FULL, mixFill: 0, fizzy: false }
        : { baseTint: null, mixTint: null, baseFill: 0, mixFill: 0, fizzy: false };
    }
    const pour = alcoholic ? POUR_FILL[strength] : 0;
    const deep = straight ? Math.min(.52, pour * 1.9) : pour;
    return {
      baseTint: alcoholic ? basePick?.tint ?? null : null,
      mixTint: straight ? null : mixPick?.tint ?? null,
      baseFill: deep,
      mixFill: straight ? 0 : Math.max(0, FULL - deep),
      fizzy: (!straight && isFizzy(mixPick?.key ?? null)) || (alcoholic && isFizzy(basePick?.key ?? null)),
    };
  }, [alcoholic, basePick, cocktail, mixPick, mode, straight, strength]);

  const combos = useMemo(() => {
    const names = new Set(saved.map((item) => item.name.toLowerCase()));
    const all: Combo[] = [
      ...saved.map((item) => ({ id: item.id, name: item.name, alcohol: item.alcohol, mixer: item.mixer, strength: item.strength })),
      ...usuals.filter((item) => !names.has(item.name.toLowerCase())),
    ];
    return all.filter((item) => isReorderable({ drink_name: item.name, alcohol: item.alcohol, mixer: item.mixer }, menu)).slice(0, 6);
  }, [menu, saved, usuals]);

  /** Drops a saved combo back into the builder so the glass fills with it, not just the ticket. */
  const loadCombo = (combo: Combo) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const asCocktail = menu.cocktails.find((item) => item.name.toLowerCase() === combo.name.toLowerCase());
    if (asCocktail) {
      setMode('cocktails');
      setCocktailKey(asCocktail.key);
      return;
    }
    const baseIndex = combo.alcohol
      ? baseItems.findIndex((item) => item.label.toLowerCase() === combo.alcohol?.toLowerCase())
      : baseItems.findIndex((item) => item.key === NO_ALCOHOL);
    const mixIndex = combo.mixer
      ? withItems.findIndex((item) => item.label.toLowerCase() === combo.mixer?.toLowerCase())
      : withItems.findIndex((item) => item.key === STRAIGHT);
    if (baseIndex < 0 || mixIndex < 0) return;
    setMode('beverage');
    setBaseAt(baseIndex);
    setMixAt(mixIndex);
    if (combo.strength !== 'none') setPourAt(Math.max(0, POURS.findIndex((item) => item.value === combo.strength)));
    setStep(combo.alcohol ? 'pour' : 'with');
  };

  const advance = () => {
    const next = flow[at + 1];
    if (next) setStep(next);
  };

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    void Haptics.selectionAsync();
    Animated.parallel([
      Animated.timing(anim.opacity, { toValue: 0, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(anim.scale, { toValue: .95, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(anim.lift, { toValue: -18, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
      Animated.timing(anim.backdrop, { toValue: 0, duration: 300, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(() => navigation.navigate('EventDetails', { eventId: route.params.eventId, openTab: 'orders' }));
  }, [anim, navigation, route.params.eventId]);

  useEffect(() => {
    if (!success) return;
    anim.backdrop.setValue(0);
    anim.opacity.setValue(0);
    anim.scale.setValue(.9);
    anim.lift.setValue(46);
    anim.check.setValue(.3);
    anim.spin.setValue(0);
    anim.bar.setValue(0);
    anim.rings.forEach((ring) => ring.setValue(0));
    anim.lines.forEach((line) => line.setValue(0));

    const entry = Animated.parallel([
      Animated.timing(anim.backdrop, { toValue: 1, duration: 460, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(anim.opacity, { toValue: 1, duration: 430, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.spring(anim.scale, { toValue: 1, damping: 17, stiffness: 105, mass: .95, useNativeDriver: true }),
      Animated.spring(anim.lift, { toValue: 0, damping: 17, stiffness: 105, mass: .95, useNativeDriver: true }),
    ]);
    const rings = Animated.parallel([ringPulse(anim.rings[0], 0), ringPulse(anim.rings[1], 1050)]);
    const reveal = Animated.sequence([
      Animated.delay(300),
      Animated.parallel([
        Animated.spring(anim.check, { toValue: 1, damping: 13, stiffness: 130, mass: .8, useNativeDriver: true }),
        Animated.timing(anim.spin, { toValue: 1, duration: 720, easing: Easing.out(Easing.back(1.1)), useNativeDriver: true }),
      ]),
      Animated.stagger(120, anim.lines.map((line) => Animated.timing(line, { toValue: 1, duration: 460, easing: Easing.out(Easing.cubic), useNativeDriver: true }))),
      Animated.timing(anim.bar, { toValue: 1, duration: 1700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]);

    entry.start();
    rings.start();
    reveal.start(({ finished }) => { if (finished) leave(); });

    const timers = [
      setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light), 40),
      setTimeout(() => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), 340),
      setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft), 1020),
    ];
    return () => {
      timers.forEach(clearTimeout);
      entry.stop();
      rings.stop();
      reveal.stop();
    };
  }, [anim, leave, success]);

  const send = async (confirmed = false) => {
    if (!order || submitting.current) return;
    if (!confirmed && getPreferences().confirm_orders) {
      Alert.alert('Send this order?', order.name, [{ text: 'Cancel', style: 'cancel' }, { text: 'Send order', onPress: () => void send(true) }]);
      return;
    }
    submitting.current = true;
    setSending(true);
    try {
      const result = await createDrinkRequest(route.params.eventId, {
        name: order.name,
        alcohol: order.alcohol,
        mixer: order.mixer,
        strength: order.strength,
        notes: note.trim() || null,
      });
      setSuccess({ bartender: result.assigned_bartender_name, drink: order.name });
      playSound('success');
    } catch (error) {
      Alert.alert('Could not request drink', errorText(error));
    } finally {
      submitting.current = false;
      setSending(false);
    }
  };

  const keep = async () => {
    if (!order) return;
    setKeeping(true);
    try {
      await saveDrink({ name: order.name, alcohol: order.alcohol, mixer: order.mixer, strength: order.strength });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setKept(true);
      setSaved(await getSavedDrinks());
      setTimeout(() => setKept(false), 2200);
    } catch {
      Alert.alert('Could not save it', 'Check your connection and try again.');
    } finally {
      setKeeping(false);
    }
  };

  const forget = (combo: Combo) => {
    if (!combo.id) return;
    Alert.alert(`Forget ${combo.name}?`, 'It stops showing up as a shortcut.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Forget', style: 'destructive', onPress: () => {
        setSaved((current) => current.filter((item) => item.id !== combo.id));
        void forgetSavedDrink(combo.id!).catch(() => void load());
      } },
    ]);
  };

  if (loading) return <SafeAreaView style={styles.loading}><ActivityIndicator color={colors.ink} /></SafeAreaView>;
  if (loadError) return <LoadFailure onBack={() => navigation.goBack()} onRetry={() => { setLoading(true); void load(); }} />;

  const guestWaters = menu.waters.filter((item) => item.item_key !== ICE);
  const barIsEmpty = !menu.cocktails.length && !menu.pours.length && !menu.mixers.length && !guestWaters.length;
  const glassHeight = Math.round(Math.max(128, Math.min(260, stageHeight - 68)));
  const spec = order ? [order.alcohol, order.mixer, order.strength === 'none' ? null : `${order.strength} pour`].filter(Boolean).join('  ·  ') : null;
  const more = mode === 'beverage' && at < flow.length - 1;
  const drum = current === 'base' ? { items: baseItems, index: Math.min(baseAt, baseItems.length - 1), set: setBaseAt }
    : current === 'with' ? { items: withItems, index: Math.min(mixAt, withItems.length - 1), set: setMixAt }
    : { items: pourItems, index: Math.min(pourAt, POURS.length - 1), set: setPourAt };

  return (
    <View style={styles.root}>
      {/* An in-tree overlay rather than a Modal: dismissing and navigating in the same frame used to
          leave the native modal mid-transition, which surfaced as a stale callback error. */}
      {success ? <Animated.View style={[styles.successLayer, anim.backdropStyle]}>
          <Animated.View style={[styles.successCard, anim.cardStyle]}>
            <View style={styles.successIconStage}>
              <Animated.View style={[styles.successRing, anim.ringStyles[0]]} />
              <Animated.View style={[styles.successRing, anim.ringStyles[1]]} />
              <Animated.View style={[styles.successIcon, anim.checkStyle]}>
                <WiggleIcon color={colors.inverse} name="checkmark" size={32} />
              </Animated.View>
            </View>
            <Animated.View style={anim.lineStyles[0]}><Text style={styles.successKicker}>REQUEST SENT</Text></Animated.View>
            <Animated.View style={anim.lineStyles[1]}><Text numberOfLines={2} style={styles.successDrink}>{success?.drink}</Text></Animated.View>
            <Animated.View style={anim.lineStyles[2]}><Text style={styles.successBody}>{success?.bartender === 'Event bar' ? 'Your order is live in the bar queue.' : `${success?.bartender} has it. You are in the queue.`}</Text></Animated.View>
            <Animated.View style={[styles.successFoot, anim.lineStyles[3]]}>
              <SpringPressable onPress={leave} style={styles.successDone}><Text style={styles.successDoneText}>Back to the event</Text><WiggleIcon color={colors.inverse} name="arrow-forward" size={18} /></SpringPressable>
              <View style={styles.successBarTrack}><Animated.View style={[styles.successBarFill, anim.barStyle]} /></View>
            </Animated.View>
          </Animated.View>
        </Animated.View> : null}

      <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
        <View style={styles.header}>
          <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => navigation.goBack()} size={21} style={styles.headerButton} />
          <Text numberOfLines={1} style={styles.wordmark}>{route.params.eventTitle.toUpperCase()}</Text>
          {combos.length
            ? <IconButton accessibilityLabel="Your saved drinks" color={colors.ink} name="bookmark-outline" onPress={() => { void Haptics.selectionAsync(); setSheetOpen(true); }} size={19} style={styles.headerButton} />
            : <View style={styles.headerButton} />}
        </View>

        {/* Saved combos live one tap away rather than as a permanent shelf eating the glass's room. */}
        <Modal animationType="slide" onRequestClose={() => setSheetOpen(false)} transparent visible={sheetOpen}>
          <Pressable onPress={() => setSheetOpen(false)} style={styles.sheetBackdrop}>
            <Pressable style={styles.sheet}>
              <Text style={styles.sheetTitle}>Your drinks</Text>
              <Text style={styles.sheetCaption}>Tap to load it back into the glass. Hold to forget one.</Text>
              <View style={styles.sheetList}>{combos.map((combo) => (
                <Pressable
                  key={`${combo.id ?? 'recent'}-${combo.name}`}
                  onLongPress={() => forget(combo)}
                  onPress={() => { loadCombo(combo); setSheetOpen(false); }}
                  style={styles.sheetRow}
                >
                  <WiggleIcon color={colors.ink} name={combo.id ? 'bookmark' : 'repeat'} size={15} />
                  <View style={styles.sheetCopy}>
                    <Text numberOfLines={1} style={styles.sheetName}>{combo.name}</Text>
                    <Text numberOfLines={1} style={styles.sheetSpec}>{[combo.alcohol, combo.mixer].filter(Boolean).join(' · ') || 'Straight back to the bar'}</Text>
                  </View>
                  <WiggleIcon color={colors.faint} name="chevron-forward" size={17} />
                </Pressable>
              ))}</View>
            </Pressable>
          </Pressable>
        </Modal>

        {barIsEmpty ? <View style={styles.emptyScreen}>
          <WiggleIcon color={colors.muted} name="wine-outline" size={26} />
          <Text style={styles.emptyTitle}>The bar is not open yet</Text>
          <Text style={styles.emptyText}>Whoever is running the bar has not said what is on site. Give them a minute.</Text>
        </View> : <>
          <ModeSwitch mode={mode} onChange={(next) => { void Haptics.selectionAsync(); setMode(next); }} cocktails={menu.cocktails.length} />

          {mode === 'beverage' ? <>
            <View onLayout={(event) => setStageHeight(event.nativeEvent.layout.height)} style={styles.stage}>
              <DrinkGlass baseFill={glass.baseFill} baseTint={glass.baseTint} fizzy={glass.fizzy} height={glassHeight} mixFill={glass.mixFill} mixTint={glass.mixTint} />
              <View style={styles.stageCopy}>
                <Entrance delay={0} distance={9} duration={320} key={order?.name ?? 'nothing'}>
                  <Text numberOfLines={1} style={styles.stageName}>{order?.name ?? 'Start pouring'}</Text>
                </Entrance>
                <Text numberOfLines={1} style={styles.stageSpec}>{spec ?? 'Spin the wheel below'}</Text>
              </View>
            </View>

            <View style={styles.rail}>{flow.map((item) => {
              const on = item === current;
              return <Pressable key={item} onPress={() => { void Haptics.selectionAsync(); setStep(item); }} style={styles.railStep}>
                <Text style={[styles.railText, on && styles.railTextOn]}>{STEP_COPY[item].label.toUpperCase()}</Text>
                <View style={[styles.railBar, on && styles.railBarOn]} />
              </Pressable>;
            })}</View>

            {current === 'base' && !hasPours
              ? <Text style={styles.hint}>No spirits on the shelf yet — the bar has not listed any.</Text>
              : null}
            <OptionDrum index={drum.index} items={drum.items} key={current} onConfirm={advance} onIndex={drum.set} />
          </> : <ScrollView contentContainerStyle={styles.cocktailList} showsVerticalScrollIndicator={false}>
            {menu.cocktails.length ? menu.cocktails.map((drink, index) => {
              const on = cocktailKey === drink.key;
              return <Entrance delay={Math.min(index * 22, 200)} key={drink.key}>
                <WigglePressable onPress={() => { void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setCocktailKey(drink.key); }} style={[styles.cocktail, on && styles.cocktailOn]}>
                  <View style={[styles.cocktailSwatch, { backgroundColor: drink.tint }]} />
                  <View style={styles.cocktailCopy}>
                    <Text numberOfLines={1} style={[styles.cocktailName, on && styles.cocktailNameOn]}>{drink.name}</Text>
                    <Text numberOfLines={1} style={[styles.cocktailNote, on && styles.cocktailNoteOn]}>{[drink.alcohol, drink.detail].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <WiggleIcon color={on ? colors.ink : colors.faint} name={on ? 'checkmark-circle' : 'add-circle-outline'} size={21} />
                </WigglePressable>
              </Entrance>;
            }) : <View style={styles.emptyCard}>
              <WiggleIcon color={colors.muted} name="color-filter-outline" size={22} />
              <Text style={styles.emptyTitle}>No cocktails yet</Text>
              <Text style={styles.emptyText}>They appear here as the bar stocks the bottles for them. Build your own instead.</Text>
            </View>}
          </ScrollView>}

          <View style={styles.footer}>
            {noteOpen ? <TextInput
              autoFocus
              maxLength={120}
              onBlur={() => { if (!note.trim()) setNoteOpen(false); }}
              onChangeText={setNote}
              placeholder="No ice, extra lime, ..."
              placeholderTextColor={colors.faint}
              selectionColor={colors.ink}
              style={styles.noteInput}
              value={note}
            /> : null}
            <View style={styles.footerRow}>
              <Pressable accessibilityLabel="Add a note for the bar" onPress={() => setNoteOpen((open) => !open)} style={[styles.chipButton, note.trim() ? styles.chipButtonOn : null]}>
                <WiggleIcon color={note.trim() ? colors.inverse : colors.ink} name="chatbubble-ellipses-outline" size={17} />
              </Pressable>
              <Pressable accessibilityLabel="Save this combo" disabled={!order || keeping} onPress={() => void keep()} style={[styles.chipButton, kept && styles.chipButtonOn, !order && styles.dimmed]}>
                {keeping ? <ActivityIndicator color={colors.ink} size="small" /> : <WiggleIcon color={kept ? colors.inverse : colors.ink} name={kept ? 'bookmark' : 'bookmark-outline'} size={17} />}
              </Pressable>
              {/* One button, one meaning at a time: walk the steps, then send what is in the glass. */}
              <SpringPressable containerStyle={styles.sendWrap} disabled={(!order && !more) || sending} onPress={() => (more ? advance() : void send())} style={[styles.send, ((!order && !more) || sending) && styles.dimmed]}>
                <Text numberOfLines={1} style={styles.sendText}>{sending ? 'Sending to the bar' : more ? 'Continue' : order ? `Send the ${order.name.toLowerCase()}` : 'Pick your pour'}</Text>
                {sending ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
              </SpringPressable>
            </View>
          </View>
        </>}
      </SafeAreaView>
    </View>
  );
}

/** Beverage leads, because building your own is the thing people come back for. */
function ModeSwitch({ cocktails, mode, onChange }: { cocktails: number; mode: Mode; onChange: (mode: Mode) => void }) {
  const [width, setWidth] = useState(0);
  const slide = useRef(new Animated.Value(0)).current;
  const half = width ? (width - 8) / 2 : 0;
  useEffect(() => {
    Animated.spring(slide, { toValue: mode === 'beverage' ? 0 : half, damping: 19, stiffness: 200, mass: .7, useNativeDriver: true }).start();
  }, [half, mode, slide]);
  return <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={styles.modes}>
    {half ? <Animated.View style={[styles.modeHighlight, { width: half, transform: [{ translateX: slide }] }]} /> : null}
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: mode === 'beverage' }} onPress={() => onChange('beverage')} style={styles.mode}>
      <Text style={[styles.modeText, mode === 'beverage' && styles.modeTextOn]}>Build your own</Text>
    </Pressable>
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: mode === 'cocktails' }} onPress={() => onChange('cocktails')} style={styles.mode}>
      <Text style={[styles.modeText, mode === 'cocktails' && styles.modeTextOn]}>Cocktails{cocktails ? ` · ${cocktails}` : ''}</Text>
    </Pressable>
  </View>;
}

/**
 * Every animated node is built once, up front. Creating interpolations during render attaches new
 * native nodes to values that are mid-flight, which is what made the success sheet blow up.
 */
function createSuccessAnimation() {
  const backdrop = new Animated.Value(0);
  const opacity = new Animated.Value(0);
  const scale = new Animated.Value(.9);
  const lift = new Animated.Value(46);
  const check = new Animated.Value(.3);
  const spin = new Animated.Value(0);
  const rings = [new Animated.Value(0), new Animated.Value(0)];
  const lines = [0, 1, 2, 3].map(() => new Animated.Value(0));
  const bar = new Animated.Value(0);
  return {
    backdrop, opacity, scale, lift, check, spin, rings, lines, bar,
    backdropStyle: { opacity: backdrop },
    cardStyle: { opacity, transform: [{ translateY: lift }, { scale }] },
    checkStyle: { transform: [{ scale: check }, { rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['-30deg', '0deg'] }) }] },
    // A hairline ripple off the tick: visible at the rim, gone before it reaches the card edge.
    ringStyles: rings.map((ring) => ({
      opacity: ring.interpolate({ inputRange: [0, .08, 1], outputRange: [0, .22, 0] }),
      transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 2.5] }) }],
    })),
    lineStyles: lines.map((line) => ({
      opacity: line,
      transform: [{ translateY: line.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
    })),
    barStyle: { transform: [{ scaleX: bar }] },
  };
}

function ringPulse(value: Animated.Value, lead: number) {
  return Animated.loop(Animated.sequence([
    Animated.delay(lead),
    Animated.timing(value, { toValue: 1, duration: 2100, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    Animated.delay(1050 - lead),
  ]));
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  root: { flex: 1, backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { height: 56, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { flex: 1, textAlign: 'center', color: colors.ink, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.8 },

  modes: { height: 42, marginHorizontal: 20, marginTop: 2, padding: 3, borderRadius: 15, backgroundColor: colors.surface, flexDirection: 'row' },
  modeHighlight: { position: 'absolute', left: 3, top: 3, bottom: 3, borderRadius: 12, backgroundColor: colors.ink },
  mode: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  modeText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10.5 },
  modeTextOn: { color: colors.inverse },

  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, paddingHorizontal: 22, paddingTop: 26, paddingBottom: 30 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 27, lineHeight: 33, letterSpacing: -1.2 },
  sheetCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 7 },
  sheetList: { marginTop: 20, gap: 7 },
  sheetRow: { minHeight: 62, borderRadius: 19, backgroundColor: colors.surface, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center' },
  sheetCopy: { flex: 1, marginHorizontal: 13 },
  sheetName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, letterSpacing: -.3 },
  sheetSpec: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9.5, marginTop: 3 },

  stage: { flex: 1, minHeight: 188, alignItems: 'center', justifyContent: 'center', paddingTop: 8 },
  stageCopy: { alignItems: 'center', marginTop: 13, paddingHorizontal: 24 },
  stageName: { color: colors.ink, fontFamily: fonts.regular, fontSize: 25, lineHeight: 30, letterSpacing: -1.1, textAlign: 'center' },
  stageSpec: { color: colors.muted, fontFamily: fonts.medium, fontSize: 9, letterSpacing: .25, marginTop: 5, textTransform: 'capitalize' },

  rail: { flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginTop: 3, marginBottom: 2 },
  railStep: { flex: 1, gap: 5 },
  railText: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.2 },
  railTextOn: { color: colors.ink },
  railBar: { height: 3, borderRadius: 2, backgroundColor: colors.line },
  railBarOn: { backgroundColor: colors.ink },
  hint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, paddingHorizontal: 20, marginTop: 12 },

  cocktailList: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 16, gap: 6 },
  cocktail: { minHeight: 62, borderRadius: 19, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center' },
  cocktailOn: { backgroundColor: colors.surface, borderColor: colors.ink },
  cocktailSwatch: { width: 34, height: 34, borderRadius: 17 },
  cocktailCopy: { flex: 1, marginHorizontal: 13 },
  cocktailName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, letterSpacing: -.3 },
  cocktailNameOn: { color: colors.ink },
  cocktailNote: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9.5, marginTop: 3 },
  cocktailNoteOn: { color: colors.muted },

  emptyScreen: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40 },
  emptyCard: { borderRadius: 22, backgroundColor: colors.surface, padding: 24, alignItems: 'center' },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 13 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 7 },

  footer: { paddingHorizontal: 20, paddingTop: 9, paddingBottom: 7, backgroundColor: colors.canvas },
  noteInput: { height: 48, borderRadius: 15, backgroundColor: colors.surface, paddingHorizontal: 15, marginBottom: 9, color: colors.ink, fontFamily: fonts.medium, fontSize: 12.5 },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chipButton: { width: 48, height: 54, borderRadius: 18, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  chipButtonOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  sendWrap: { flex: 1 },
  send: { height: 54, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 17 },
  sendText: { flex: 1, marginRight: 10, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  dimmed: { opacity: .4 },

  successLayer: { ...StyleSheet.absoluteFill, zIndex: 10, padding: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.scrim },
  successCard: { width: '100%', borderRadius: 32, backgroundColor: colors.canvas, paddingHorizontal: 28, paddingTop: 38, paddingBottom: 24, alignItems: 'center', overflow: 'hidden' },
  successIconStage: { width: 66, height: 66, alignItems: 'center', justifyContent: 'center' },
  successRing: { position: 'absolute', width: 66, height: 66, borderRadius: 33, borderWidth: 1, borderColor: colors.ink },
  successIcon: { width: 66, height: 66, borderRadius: 33, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  successKicker: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.6, textAlign: 'center', marginTop: 30 },
  successDrink: { color: colors.ink, fontFamily: fonts.regular, fontSize: 28, lineHeight: 34, letterSpacing: -1.3, textAlign: 'center', marginTop: 11 },
  successBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 10 },
  successFoot: { alignSelf: 'stretch' },
  successDone: { height: 58, borderRadius: 19, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  successDoneText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  successBarTrack: { height: 2, borderRadius: 1, backgroundColor: colors.line, marginTop: 16, overflow: 'hidden' },
  successBarFill: { width: '100%', height: 2, borderRadius: 1, backgroundColor: colors.ink, transformOrigin: 'left' },
});
