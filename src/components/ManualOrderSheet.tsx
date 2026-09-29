import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from './Motion';
import { useKeyboardInset } from './useKeyboardInset';
import { buildBarMenu, getEventBar, ICE, nameBuiltDrink, tintFor, type BarItem, type MenuDrink } from '../lib/bar';
import { cancelDrinkRequest, createDrinkRequest, type DrinkRequest, type DrinkStrength, type ManualServeDetails } from '../lib/drinks';
import { errorText } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { colors, fonts } from '../theme';
import { withTimeout } from '../lib/network';
import { playSound } from '../lib/sounds';

type Props = {
  eventId: string;
  initialStock?: BarItem[];
  onClose: () => void;
  onCreated: () => void;
  /** Tonight's tickets, so the lists sort by what this room is actually drinking. */
  requests: DrinkRequest[];
  runnerMode?: boolean;
  unrestricted: boolean;
  visible: boolean;
};

type Mode = 'booze' | 'cocktails';
type Pending = {
  name: string;
  alcohol: string | null;
  mixer: string | null;
  strengthLevel: number;
  tint: string;
  ice: ManualServeDetails['ice'];
  glass: ManualServeDetails['glass'];
};
type Success = { id: string; name: string };
const SUCCESS_MS = 880;
const DEFAULT_STRENGTH_LEVEL = 36;
const ICE_OPTIONS: Array<{ value: ManualServeDetails['ice']; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'light', label: 'Light' },
  { value: 'regular', label: 'Regular' },
  { value: 'extra', label: 'Extra' },
];
const GLASS_OPTIONS: Array<{ value: ManualServeDetails['glass']; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'rocks', label: 'Rocks' },
  { value: 'highball', label: 'Highball' },
  { value: 'wine', label: 'Wine' },
];
/**
 * A cocktail night stays a cocktail night. Kept outside the component so the choice survives the
 * screen unmounting — reopening the sheet should never drop the bartender back on the wrong side.
 */
let lastMode: Mode = 'booze';

/**
 * A walk-up: base, top, name, done. The ticket goes to the whole bar rather than one bartender, and
 * if the name belongs to somebody at the event the order becomes theirs, so the live status lands on
 * their phone instead of the bartender's.
 */
export function ManualOrderSheet({ eventId, initialStock, onClose, onCreated, requests, runnerMode = false, unrestricted, visible }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [stock, setStock] = useState<BarItem[]>([]);
  const [mode, setMode] = useState<Mode>(lastMode);
  const [baseKey, setBaseKey] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [guestName, setGuestName] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [success, setSuccess] = useState<Success | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialStockRef = useRef(initialStock);
  initialStockRef.current = initialStock;
  const successAnim = useRef(new Animated.Value(0)).current;
  const modeAnim = useRef(new Animated.Value(1)).current;
  const sheetY = useRef(new Animated.Value(0)).current;

  const readyForNext = useCallback(() => {
    busy.current = false;
    setSending(false);
    setBaseKey(null);
    setPending(null);
    setGuestName('');
    setSettingsOpen(false);
    setSuccess(null);
    successAnim.setValue(0);
  }, [successAnim]);

  const dismissSheet = useCallback(() => {
    Keyboard.dismiss();
    Animated.timing(sheetY, {
      toValue: 620,
      duration: 210,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(() => {
      sheetY.setValue(0);
      onClose();
    });
  }, [onClose, sheetY]);

  const drag = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_, gesture) => gesture.dy > 4 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderMove: (_, gesture) => sheetY.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 72 || gesture.vy > 0.85) {
        dismissSheet();
        return;
      }
      Animated.spring(sheetY, { toValue: 0, damping: 20, stiffness: 220, mass: .75, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => {
      Animated.spring(sheetY, { toValue: 0, damping: 20, stiffness: 220, mass: .75, useNativeDriver: true }).start();
    },
  }), [dismissSheet, sheetY]);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setStock(await withTimeout(getEventBar(eventId)));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (!visible) return;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    readyForNext();
    sheetY.setValue(0);
    if (initialStockRef.current) {
      setStock(initialStockRef.current);
      setLoading(false);
    }
    void load();
  }, [load, readyForNext, sheetY, visible]);

  useEffect(() => {
    if (!visible || !supabase) return;
    const client = supabase;
    const channel = client
      .channel(`manual-bar-${eventId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_bar_items', filter: `event_id=eq.${eventId}` }, () => void load())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [eventId, load, visible]);

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  const menu = useMemo(() => buildBarMenu(stock, unrestricted), [stock, unrestricted]);

  /**
   * Ranked once, off tonight's tickets. Nothing below re-sorts as the bartender taps: a list that
   * rearranges under a thumb mid-order is how the wrong drink gets queued.
   */
  const tally = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (value: string | null) => {
      if (!value) return;
      counts.set(value.toLowerCase(), (counts.get(value.toLowerCase()) ?? 0) + 1);
    };
    for (const request of requests) {
      bump(request.drink_name);
      bump(request.alcohol);
      bump(request.mixer);
    }
    return counts;
  }, [requests]);
  const rank = useCallback((name: string) => tally.get(name.toLowerCase()) ?? 0, [tally]);

  const bases = useMemo(() => [...menu.pours].sort((a, b) => rank(b.name) - rank(a.name) || a.name.localeCompare(b.name)), [menu.pours, rank]);
  const tops = useMemo(() => [...menu.waters, ...menu.mixers].sort((a, b) => rank(b.name) - rank(a.name) || a.name.localeCompare(b.name)), [menu.mixers, menu.waters, rank]);
  const cocktails = useMemo(() => [...menu.cocktails].sort((a, b) => rank(b.name) - rank(a.name) || a.name.localeCompare(b.name)), [menu.cocktails, rank]);
  const base = baseKey ? bases.find((item) => item.item_key === baseKey) ?? null : null;

  const swap = (next: Mode) => {
    if (next === mode) return;
    void Haptics.selectionAsync();
    modeAnim.stopAnimation();
    lastMode = next;
    setMode(next);
    setBaseKey(null);
    modeAnim.setValue(.72);
    Animated.timing(modeAnim, { toValue: 1, duration: 135, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  };

  const pickBase = (item: BarItem) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setBaseKey(item.item_key === baseKey ? null : item.item_key);
  };
  const pickTop = (item: BarItem | null) => {
    if (!base && !item) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setPending({
      name: nameBuiltDrink(base?.name ?? null, item?.name ?? null, item?.item_key),
      alcohol: base?.name ?? null,
      mixer: item?.name ?? null,
      strengthLevel: base ? DEFAULT_STRENGTH_LEVEL : 0,
      tint: base ? tintFor(base.item_key) : item ? tintFor(item.item_key) : colors.line,
      ice: 'regular',
      glass: item?.item_key === ICE || !item ? 'rocks' : 'highball',
    });
  };
  const pickCocktail = (drink: MenuDrink) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setPending({
      name: drink.name,
      alcohol: drink.alcohol,
      mixer: drink.mixer,
      strengthLevel: levelForStrength(drink.strength),
      tint: drink.tint,
      ice: 'regular',
      glass: drink.alcohol?.toLowerCase().includes('wine') ? 'wine' : 'auto',
    });
  };

  const send = async () => {
    const forName = guestName.trim();
    if (!pending || !forName || busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      const { strengthLevel, ...order } = pending;
      const ratio = pending.alcohol ? ratioForLevel(strengthLevel) : '0:1';
      const created = await createDrinkRequest(eventId, {
        ...order,
        strength: pending.alcohol ? strengthForLevel(strengthLevel) : 'none',
        forName,
        unassigned: true,
        serve: { ice: pending.ice, glass: pending.glass, ratio },
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Keyboard.dismiss();
      onCreated();
      setSending(false);
      setSuccess({ id: created.request_id, name: pending.name });
      playSound('success');
      successAnim.setValue(0);
      Animated.timing(successAnim, { toValue: 1, duration: 560, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
      closeTimer.current = setTimeout(runnerMode ? readyForNext : onClose, SUCCESS_MS);
    } catch (error) {
      busy.current = false;
      setSending(false);
      Alert.alert('Could not add the order', errorText(error));
    }
  };

  const undo = async () => {
    if (!success) return;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    try {
      await cancelDrinkRequest(success.id);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      onCreated();
      busy.current = false;
      setSuccess(null);
      setSending(false);
      successAnim.setValue(0);
    } catch (error) {
      Alert.alert('Could not undo', errorText(error));
      closeTimer.current = setTimeout(onClose, 300);
    }
  };

  const nothing = !menu.pours.length && !menu.mixers.length && !menu.waters.some((item) => item.item_key !== ICE) && !menu.cocktails.length;

  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.backdrop}>
        {/* The sheet lifts itself: KeyboardAvoidingView is inert inside an Android Modal. */}
        <Animated.View style={{ transform: [{ translateY: sheetY }] }}>
          <Pressable style={[styles.sheet, { paddingBottom: 14 + (keyboard ? 0 : insets.bottom), marginBottom: keyboard }]}>
            <View accessibilityLabel="Swipe down to close" accessibilityRole="adjustable" {...drag.panHandlers} style={styles.dragHandle}>
              <View style={styles.grip} />
            </View>

            {loadError ? <View style={{ padding: 28, alignItems: 'center', gap: 20 }}><Text style={{ color: colors.ink, fontFamily: fonts.medium }}>Menu unavailable.</Text><SpringPressable onPress={() => { setLoading(true); void load(); }}><Text style={{ color: colors.ink, fontFamily: fonts.semibold }}>Try again</Text></SpringPressable></View> : success ? <SuccessMoment animation={successAnim} name={success.name} onUndo={() => void undo()} /> : pending ? <>
              {/* Both picks are in. One field, one button, and the keyboard is already up. */}
              <View style={styles.head}>
                <View style={styles.headCopy}>
                  <View style={styles.pendingRow}>
                    <View style={[styles.pendingDot, { backgroundColor: pending.tint }]} />
                    <Text numberOfLines={2} style={styles.pendingName}>{pending.name}</Text>
                  </View>
                </View>
                <IconButton accessibilityLabel="Back" color={colors.ink} name="arrow-back" onPress={() => setPending(null)} size={19} style={styles.close} />
              </View>

              <TextInput
                autoCapitalize="words"
                autoCorrect={false}
                autoFocus
                maxLength={40}
                onChangeText={setGuestName}
                onSubmitEditing={() => void send()}
                placeholder="Name or @handle"
                placeholderTextColor={colors.faint}
                returnKeyType="done"
                selectionColor={colors.ink}
                style={styles.input}
                value={guestName}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: settingsOpen }}
                onPress={() => { Keyboard.dismiss(); setSettingsOpen((current) => !current); }}
                style={styles.settingsToggle}
              >
                <View>
                  <Text style={styles.settingsToggleTitle}>Other settings</Text>
                  <Text style={styles.settingsToggleMeta}>{serviceSummary(pending)}</Text>
                </View>
                <WiggleIcon color={colors.faint} name={settingsOpen ? 'chevron-up' : 'chevron-down'} size={15} />
              </Pressable>
              {settingsOpen ? <View style={styles.settingsPanel}>
                <OptionRow
                  label="ICE"
                  onChange={(ice) => setPending((current) => current ? { ...current, ice } : current)}
                  options={ICE_OPTIONS}
                  value={pending.ice}
                />
                <OptionRow
                  label="GLASS"
                  onChange={(glass) => setPending((current) => current ? { ...current, glass } : current)}
                  options={GLASS_OPTIONS}
                  value={pending.glass}
                />
                {pending.alcohol ? <StrengthSlider
                  onChange={(strengthLevel) => setPending((current) => current ? { ...current, strengthLevel } : current)}
                  value={pending.strengthLevel}
                /> : null}
              </View> : null}
              <SpringPressable disabled={sending || !guestName.trim()} onPress={() => void send()} style={[styles.queue, (sending || !guestName.trim()) && styles.dimmed]}>
                <Text style={styles.queueText}>{sending ? 'Adding' : guestName.trim() ? `Queue it for ${guestName.trim()}` : 'Add a person'}</Text>
                {sending ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />}
              </SpringPressable>
            </> : <>
              <View style={styles.head}>
                <View style={styles.headCopy}>
                  <Text numberOfLines={1} style={styles.title}>{base ? `${base.name} and…` : 'New order.'}</Text>
                </View>
                <IconButton accessibilityLabel="Close" color={colors.ink} name="close" onPress={onClose} size={19} style={styles.close} />
              </View>

              <View style={styles.modes}>
                <ModeTile mode="booze" on={mode === 'booze'} onPress={() => swap('booze')} />
                <ModeTile mode="cocktails" on={mode === 'cocktails'} onPress={() => swap('cocktails')} />
              </View>

              {loading ? <View style={styles.menuFrame}><ActivityIndicator color={colors.ink} style={styles.loader} /></View> : nothing ? <View style={[styles.menuFrame, styles.emptyState]}>
                <WiggleIcon color={colors.muted} name="wine-outline" size={24} />
                <Text style={styles.emptyTitle}>Nothing stocked yet</Text>
              </View> : <Animated.View style={styles.menuFrame}><Animated.View style={[styles.menuTransition, { opacity: modeAnim, transform: [{ translateY: modeAnim.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }] }]}>
                <View style={[styles.columns, mode !== 'booze' && styles.panelHidden]}>
                <View style={styles.column}>
                  <Text style={styles.columnLabel}>BASE</Text>
                  <ScrollView contentContainerStyle={styles.columnList} showsVerticalScrollIndicator={false} style={styles.columnScroll}>
                    {bases.length ? bases.map((item) => (
                      <Chip key={item.item_key} label={item.name} on={baseKey === item.item_key} onPress={() => pickBase(item)} tint={tintFor(item.item_key)} />
                    )) : <Text style={styles.columnEmpty}>No spirits on the shelf.</Text>}
                  </ScrollView>
                </View>

                <View style={styles.column}>
                  <Text style={styles.columnLabel}>MIX</Text>
                  <ScrollView contentContainerStyle={styles.columnList} showsVerticalScrollIndicator={false} style={styles.columnScroll}>
                    {tops.map((item) => {
                      const iced = item.item_key === ICE;
                      return <Chip
                        key={item.item_key}
                        label={iced ? 'On the rocks' : item.name}
                        muted={iced && !base}
                        onPress={() => pickTop(item)}
                        tint={tintFor(item.item_key)}
                      />;
                    })}
                  </ScrollView>
                </View>
                </View>
                <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false} style={[styles.gridWrap, mode !== 'cocktails' && styles.panelHidden]}>
                {cocktails.length ? cocktails.map((drink) => (
                  <Pressable key={drink.key} onPress={() => pickCocktail(drink)} style={styles.tile}>
                    {/* A pool of the drink's own colour spilling out of the corner. */}
                    <View style={[styles.tileBlob, { backgroundColor: drink.tint }]} />
                    <View style={[styles.tileWash, { backgroundColor: drink.tint }]} />
                    <Text numberOfLines={2} style={styles.tileName}>{drink.name}</Text>
                  </Pressable>
                )) : <Text style={styles.columnEmpty}>No cocktails are makeable from what is stocked.</Text>}
                </ScrollView>
              </Animated.View></Animated.View>}
            </>}
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

function SuccessMoment({ animation, name, onUndo }: { animation: Animated.Value; name: string; onUndo: () => void }) {
  const scale = animation.interpolate({ inputRange: [0, .55, 1], outputRange: [.7, 1.08, 1] });
  const copy = animation.interpolate({ inputRange: [0, .35, 1], outputRange: [0, 0, 1] });
  return <View style={styles.success}>
    <View style={styles.successStage}>
      <Animated.View style={[styles.successHalo, { opacity: animation.interpolate({ inputRange: [0, .5, 1], outputRange: [0, .32, 0] }), transform: [{ scale: animation.interpolate({ inputRange: [0, 1], outputRange: [.4, 1.7] }) }] }]} />
      {Array.from({ length: 8 }, (_, index) => <Animated.View
        key={index}
        style={[styles.successRay, {
          opacity: animation.interpolate({ inputRange: [0, .4, 1], outputRange: [0, 1, 0] }),
          transform: [{ rotate: `${index * 45}deg` }, { translateY: animation.interpolate({ inputRange: [0, 1], outputRange: [-25, -42] }) }, { scaleY: animation }],
        }]}
      />)}
      <Animated.View style={[styles.successTick, { transform: [{ scale }] }]}><WiggleIcon color={colors.ink} name="checkmark" size={30} /></Animated.View>
    </View>
    <Animated.Text numberOfLines={1} style={[styles.successName, { opacity: copy, transform: [{ translateY: copy.interpolate({ inputRange: [0, 1], outputRange: [9, 0] }) }] }]}>{name}</Animated.Text>
    <Animated.Text style={[styles.successCaption, { opacity: copy }]}>On the board</Animated.Text>
    <Animated.View style={{ opacity: copy }}><Pressable accessibilityRole="button" hitSlop={14} onPress={onUndo}><Text style={styles.successUndo}>Undo</Text></Pressable></Animated.View>
  </View>;
}

function ModeTile({ mode, on, onPress }: { mode: Mode; on: boolean; onPress: () => void }) {
  const booze = mode === 'booze';
  const selection = useRef(new Animated.Value(on ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(selection, { toValue: on ? 1 : 0, damping: 16, stiffness: 190, mass: .7, useNativeDriver: true }).start();
  }, [on, selection]);
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress} style={styles.modeWrap}>
    <Animated.View style={{ transform: [{ translateY: selection.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) }, { scale: selection.interpolate({ inputRange: [0, 1], outputRange: [1, .985] }) }] }}>
      <LinearGradient
        colors={on ? (booze ? ['#0B0B0A', '#30302B'] : ['#252522', '#11110F']) : [colors.surface, colors.surface]}
        end={{ x: 1, y: 1 }}
        start={{ x: 0, y: 0 }}
        style={[styles.mode, on && styles.modeOn]}
      >
        {booze ? <>
          <View style={[styles.boozeOrb, on && styles.boozeOrbOn]} />
          <View style={[styles.boozePour, on && styles.boozePourOn]}><View style={styles.boozeShine} /></View>
        </> : <View style={[styles.cocktailMark, on && styles.cocktailMarkOn]}><View style={styles.cocktailStem} /></View>}
        <View style={styles.modeCopy}>
          <Text style={[styles.modeKicker, on && styles.modeKickerOn]}>{booze ? 'BUILD A POUR' : 'FROM THE MENU'}</Text>
          <Text style={[styles.modeText, on && styles.modeTextOn]}>{booze ? 'Booze' : 'Cocktails'}</Text>
        </View>
        {on ? <View style={styles.modeCheck}><WiggleIcon color={colors.ink} name="checkmark" size={11} /></View> : null}
      </LinearGradient>
    </Animated.View>
  </Pressable>;
}

function OptionRow<T extends string>({ label, onChange, options, value }: { label: string; onChange: (value: T) => void; options: Array<{ value: T; label: string }>; value: T }) {
  return <View style={styles.optionBlock}>
    <Text style={styles.optionLabel}>{label}</Text>
    <View style={styles.optionRow}>{options.map((option) => {
      const selected = option.value === value;
      return <Pressable accessibilityRole="button" accessibilityState={{ selected }} key={option.value} onPress={() => { void Haptics.selectionAsync(); onChange(option.value); }} style={[styles.option, selected && styles.optionOn]}>
        <Text style={[styles.optionText, selected && styles.optionTextOn]}>{option.label}</Text>
      </Pressable>;
    })}</View>
  </View>;
}

function StrengthSlider({ onChange, value }: { onChange: (value: number) => void; value: number }) {
  const [width, setWidth] = useState(0);
  const update = (locationX: number) => onChange(Math.max(0, Math.min(100, Math.round((locationX / Math.max(1, width)) * 100))));
  return <View style={styles.strengthBlock}>
    <View style={styles.strengthHead}><Text style={styles.optionLabel}>STRENGTH</Text><Text style={styles.ratio}>{ratioForLevel(value)}</Text></View>
    <View
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityLabel={`Strength ${ratioForLevel(value)}`}
      accessibilityRole="adjustable"
      accessibilityValue={{ min: 0, max: 100, now: value }}
      onAccessibilityAction={(event) => onChange(Math.max(0, Math.min(100, value + (event.nativeEvent.actionName === 'increment' ? 5 : -5))))}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onMoveShouldSetResponder={() => true}
      onResponderGrant={(event) => update(event.nativeEvent.locationX)}
      onResponderMove={(event) => update(event.nativeEvent.locationX)}
      onResponderRelease={() => { void Haptics.selectionAsync(); }}
      onStartShouldSetResponder={() => true}
      style={styles.slider}
    >
      <View style={styles.sliderRail} />
      <View style={[styles.sliderFill, { width: `${value}%` }]} />
      <View style={[styles.sliderThumb, { left: `${value}%` }]} />
      <View style={styles.sliderLabels}><Text style={styles.sliderLabel}>1:8</Text><Text style={[styles.sliderLabel, styles.sliderHouse]}>HOUSE</Text><Text style={styles.sliderLabel}>6:1</Text></View>
    </View>
  </View>;
}

function serviceSummary(pending: Pending) {
  const ratio = pending.alcohol ? ratioForLevel(pending.strengthLevel) : null;
  return [pending.ice === 'none' ? 'No ice' : `${pending.ice} ice`, pending.glass === 'auto' ? 'Auto glass' : pending.glass, ratio].filter(Boolean).join('  ·  ');
}

function levelForStrength(strength: DrinkStrength) {
  if (strength === 'light') return 15;
  if (strength === 'strong') return 40;
  if (strength === 'none') return 0;
  return DEFAULT_STRENGTH_LEVEL;
}

function strengthForLevel(level: number): DrinkStrength {
  if (level < 20) return 'light';
  if (level < 40) return 'standard';
  return 'strong';
}

function ratioForLevel(level: number) {
  const alcoholToMixer = .125 * Math.pow(48, Math.max(0, Math.min(100, level)) / 100);
  const clean = (part: number) => {
    const rounded = Math.round(part * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  return alcoholToMixer < 1 ? `1:${clean(1 / alcoholToMixer)}` : `${clean(alcoholToMixer)}:1`;
}

function Chip({ label, muted = false, on = false, onPress, tint }: { label: string; muted?: boolean; on?: boolean; onPress: () => void; tint: string | null }) {
  return <Pressable accessibilityState={{ selected: on, disabled: muted }} disabled={muted} onPress={onPress} style={[styles.chip, on && styles.chipOn, muted && styles.chipMuted]}>
    <View style={[styles.chipTint, tint ? { backgroundColor: tint } : styles.chipTintBare]}><View style={styles.chipGlint} /></View>
    <Text numberOfLines={1} style={[styles.chipName, on && styles.chipNameOn]}>{label}</Text>
    <View style={[styles.chipPick, on && styles.chipPickOn]}>{on ? <WiggleIcon color={colors.ink} name="checkmark" size={10} /> : null}</View>
  </Pressable>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  // No percentage max-height: the sheet is exactly as tall as its content, so a short bar does not
  // open a half-screen slab with a flat empty bottom.
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 3 },
  dragHandle: { height: 28, marginHorizontal: -20, alignItems: 'center', justifyContent: 'center' },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line },

  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: 17 },
  headCopy: { flex: 1, marginRight: 12 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 31, lineHeight: 38, letterSpacing: -1.5 },
  caption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 6 },
  close: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },

  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pendingDot: { width: 30, height: 30, borderRadius: 15 },
  pendingName: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 34, letterSpacing: -1.3 },

  modes: { flexDirection: 'row', gap: 8, marginTop: 18 },
  modeWrap: { flex: 1 },
  mode: { height: 92, borderRadius: 22, borderWidth: 1, borderColor: colors.line, padding: 14, justifyContent: 'flex-end', overflow: 'hidden' },
  modeOn: { borderColor: colors.ink },
  modeCopy: { zIndex: 2 },
  modeKicker: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 6.5, letterSpacing: 1.15 },
  modeKickerOn: { color: colors.onInk },
  modeText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: -.45, marginTop: 3 },
  modeTextOn: { color: colors.inverse },
  modeCheck: { position: 'absolute', right: 10, top: 10, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.inverse, alignItems: 'center', justifyContent: 'center' },
  boozeOrb: { position: 'absolute', width: 92, height: 92, borderRadius: 46, right: -30, top: -45, backgroundColor: colors.line, opacity: .7 },
  boozeOrbOn: { backgroundColor: '#FFFFFF', opacity: .09 },
  boozePour: { position: 'absolute', width: 20, height: 54, borderRadius: 8, right: 25, top: 14, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line, overflow: 'hidden', transform: [{ rotate: '12deg' }] },
  boozePourOn: { backgroundColor: '#EFEFE9', borderColor: '#FFFFFF66' },
  boozeShine: { position: 'absolute', width: 3, top: 7, bottom: 9, left: 4, borderRadius: 2, backgroundColor: '#FFFFFFAA' },
  cocktailMark: { position: 'absolute', right: 22, top: 12, width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.line },
  cocktailMarkOn: { borderColor: '#FFFFFF66', backgroundColor: '#FFFFFF12' },
  cocktailStem: { position: 'absolute', width: 1, height: 22, backgroundColor: colors.line, left: 16, top: 31 },

  columns: { flexDirection: 'row', gap: 9, marginTop: 18 },
  menuFrame: { height: 318, overflow: 'hidden' },
  menuTransition: { width: '100%' },
  panelHidden: { display: 'none' },
  column: { flex: 1 },
  columnLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4, marginBottom: 10 },
  columnScroll: { maxHeight: 264 },
  columnList: { gap: 5, paddingBottom: 2 },
  columnEmpty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 17 },

  chip: { height: 58, borderRadius: 19, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingLeft: 10, paddingRight: 11, flexDirection: 'row', alignItems: 'center', gap: 11, overflow: 'hidden' },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink, transform: [{ scale: .985 }] },
  chipMuted: { opacity: .3 },
  chipTint: { width: 12, height: 38, borderRadius: 6, overflow: 'hidden' },
  chipTintBare: { borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  chipGlint: { position: 'absolute', left: 2, top: 4, bottom: 8, width: 2, borderRadius: 1, backgroundColor: '#FFFFFF88' },
  chipName: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, letterSpacing: -.3 },
  chipNameOn: { color: colors.inverse },
  chipPick: { width: 20, height: 20, borderRadius: 10, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  chipPickOn: { backgroundColor: colors.inverse, borderColor: colors.inverse },

  gridWrap: { maxHeight: 300, marginHorizontal: -3, marginTop: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingHorizontal: 3, paddingBottom: 3 },
  tile: { width: '48.5%', height: 96, borderRadius: 22, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingBottom: 13, justifyContent: 'flex-end', overflow: 'hidden' },
  tileBlob: { position: 'absolute', top: -26, right: -20, width: 78, height: 78, borderRadius: 39 },
  tileWash: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: .07 },
  tileName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 17, letterSpacing: -.3 },

  input: { height: 64, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 19, marginTop: 24, color: colors.ink, fontFamily: fonts.medium, fontSize: 17 },
  settingsToggle: { minHeight: 54, paddingHorizontal: 4, marginTop: 8, borderBottomWidth: 1, borderBottomColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsToggleTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10.5 },
  settingsToggleMeta: { color: colors.faint, fontFamily: fonts.regular, fontSize: 8.5, marginTop: 3, textTransform: 'capitalize' },
  settingsPanel: { borderRadius: 20, backgroundColor: colors.surface, padding: 14, marginTop: 8, gap: 15 },
  optionBlock: { gap: 8 },
  optionLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: 1.2 },
  optionRow: { flexDirection: 'row', gap: 5 },
  option: { flex: 1, height: 34, borderRadius: 11, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  optionOn: { backgroundColor: colors.ink },
  optionText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8.5 },
  optionTextOn: { color: colors.inverse },
  strengthBlock: { gap: 8 },
  strengthHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ratio: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 15, letterSpacing: -.5 },
  slider: { height: 48, justifyContent: 'flex-end' },
  sliderRail: { position: 'absolute', left: 0, right: 0, top: 11, height: 4, borderRadius: 2, backgroundColor: colors.line },
  sliderFill: { position: 'absolute', left: 0, top: 11, height: 4, borderRadius: 2, backgroundColor: colors.ink },
  sliderThumb: { position: 'absolute', top: -3, width: 32, height: 32, marginLeft: -16, borderRadius: 16, backgroundColor: colors.ink, borderWidth: 6, borderColor: colors.surface },
  sliderLabels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sliderLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 7, letterSpacing: .7 },
  sliderHouse: { position: 'absolute', left: '36%', transform: [{ translateX: -16 }] },
  queue: { height: 64, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  queueText: { flex: 1, marginRight: 12, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13.5 },
  dimmed: { opacity: .45 },

  success: { minHeight: 290, alignItems: 'center', justifyContent: 'center', paddingTop: 28, paddingBottom: 8 },
  successStage: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center' },
  successHalo: { position: 'absolute', width: 82, height: 82, borderRadius: 41, backgroundColor: colors.ink },
  successRay: { position: 'absolute', top: 48, width: 3, height: 13, borderRadius: 2, backgroundColor: colors.ink, transformOrigin: '1.5px 8px' },
  successTick: { width: 76, height: 76, borderRadius: 38, backgroundColor: colors.inverse, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  successName: { maxWidth: 290, color: colors.ink, fontFamily: fonts.medium, fontSize: 27, lineHeight: 33, letterSpacing: -1.2, textAlign: 'center', marginTop: 9 },
  successCaption: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4, textTransform: 'uppercase', marginTop: 6 },
  successUndo: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10.5, textDecorationLine: 'underline', marginTop: 17 },

  loader: { marginVertical: 90 },
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 13 },
});
