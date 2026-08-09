import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, SpringPressable, WiggleIcon } from './Motion';
import { useKeyboardInset } from './useKeyboardInset';
import { buildBarMenu, getEventBar, ICE, nameBuiltDrink, tintFor, type BarItem, type MenuDrink } from '../lib/bar';
import { createDrinkRequest, type DrinkRequest, type DrinkStrength } from '../lib/drinks';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';

type Props = {
  eventId: string;
  onClose: () => void;
  onCreated: () => void;
  /** Tonight's tickets, so the lists sort by what this room is actually drinking. */
  requests: DrinkRequest[];
  visible: boolean;
};

type Mode = 'booze' | 'cocktails';
type Pending = { name: string; alcohol: string | null; mixer: string | null; strength: DrinkStrength; tint: string };
const NEAT = 'neat';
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
export function ManualOrderSheet({ eventId, onClose, onCreated, requests, visible }: Props) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [stock, setStock] = useState<BarItem[]>([]);
  const [mode, setMode] = useState<Mode>(lastMode);
  const [baseKey, setBaseKey] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [guestName, setGuestName] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    try {
      setStock(await getEventBar(eventId));
    } catch {
      Alert.alert('Menu unavailable', 'Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    if (!visible) return;
    busy.current = false;
    setSending(false);
    setBaseKey(null);
    setPending(null);
    setGuestName('');
    void load();
  }, [load, visible]);

  const menu = useMemo(() => buildBarMenu(stock), [stock]);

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
    void Haptics.selectionAsync();
    lastMode = next;
    setMode(next);
    setBaseKey(null);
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
      strength: base ? 'standard' : 'none',
      tint: base ? tintFor(base.item_key) : item ? tintFor(item.item_key) : colors.line,
    });
  };
  const pickCocktail = (drink: MenuDrink) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setPending({ name: drink.name, alcohol: drink.alcohol, mixer: drink.mixer, strength: drink.strength, tint: drink.tint });
  };

  const send = async () => {
    if (!pending || busy.current) return;
    busy.current = true;
    setSending(true);
    try {
      await createDrinkRequest(eventId, { ...pending, forName: guestName.trim() || null, unassigned: true });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onCreated();
      onClose();
    } catch (error) {
      busy.current = false;
      setSending(false);
      Alert.alert('Could not add the order', errorText(error));
    }
  };

  const nothing = !menu.pours.length && !menu.mixers.length && !menu.waters.length && !menu.cocktails.length;

  return (
    <Modal animationType="slide" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <Pressable onPress={onClose} style={styles.backdrop}>
        {/* The sheet lifts itself: KeyboardAvoidingView is inert inside an Android Modal. */}
        <Pressable style={[styles.sheet, { paddingBottom: 14 + (keyboard ? 0 : insets.bottom), marginBottom: keyboard }]}>
            <View style={styles.grip} />

            {pending ? <>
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
                placeholder="Name, or leave it blank"
                placeholderTextColor={colors.faint}
                returnKeyType="done"
                selectionColor={colors.ink}
                style={styles.input}
                value={guestName}
              />
              <SpringPressable disabled={sending} onPress={() => void send()} style={[styles.queue, sending && styles.dimmed]}>
                <Text style={styles.queueText}>{sending ? 'Adding' : guestName.trim() ? `Queue it for ${guestName.trim()}` : 'Queue it'}</Text>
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
                {(['booze', 'cocktails'] as Mode[]).map((item) => {
                  const on = mode === item;
                  return <Pressable key={item} onPress={() => swap(item)} style={[styles.mode, on && styles.modeOn]}>
                    <Text style={[styles.modeText, on && styles.modeTextOn]}>{item === 'booze' ? 'Booze' : 'Cocktails'}</Text>
                  </Pressable>;
                })}
              </View>

              {loading ? <ActivityIndicator color={colors.ink} style={styles.loader} /> : nothing ? <View style={styles.emptyState}>
                <WiggleIcon color={colors.muted} name="wine-outline" size={24} />
                <Text style={styles.emptyTitle}>Nothing stocked yet</Text>
                <Text style={styles.emptyText}>Open the bar and add what is on site, then walk-ups can go on the queue.</Text>
              </View> : mode === 'booze' ? <View style={styles.columns}>
                <View style={styles.column}>
                  <Text style={styles.columnLabel}>BASE</Text>
                  <ScrollView contentContainerStyle={styles.columnList} showsVerticalScrollIndicator={false} style={styles.columnScroll}>
                    {bases.length ? bases.map((item) => (
                      <Chip key={item.item_key} label={item.name} on={baseKey === item.item_key} onPress={() => pickBase(item)} tint={tintFor(item.item_key)} />
                    )) : <Text style={styles.columnEmpty}>No spirits on the shelf.</Text>}
                  </ScrollView>
                </View>

                <View style={styles.column}>
                  <Text style={styles.columnLabel}>TOP</Text>
                  <ScrollView contentContainerStyle={styles.columnList} showsVerticalScrollIndicator={false} style={styles.columnScroll}>
                    {/* Neat and ice are always in place, just inert until there is a base under them,
                        so the list never shifts beneath the thumb that is already moving. */}
                    <Chip label="Neat" muted={!base} onPress={() => pickTop(null)} tint={null} />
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
              </View> : <ScrollView contentContainerStyle={styles.grid} showsVerticalScrollIndicator={false} style={styles.gridWrap}>
                {cocktails.length ? cocktails.map((drink) => (
                  <Pressable key={drink.key} onPress={() => pickCocktail(drink)} style={styles.tile}>
                    {/* A pool of the drink's own colour spilling out of the corner. */}
                    <View style={[styles.tileBlob, { backgroundColor: drink.tint }]} />
                    <View style={[styles.tileWash, { backgroundColor: drink.tint }]} />
                    <Text numberOfLines={2} style={styles.tileName}>{drink.name}</Text>
                  </Pressable>
                )) : <Text style={styles.columnEmpty}>No cocktails are makeable from what is stocked.</Text>}
              </ScrollView>}
            </>}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function Chip({ label, muted = false, on = false, onPress, tint }: { label: string; muted?: boolean; on?: boolean; onPress: () => void; tint: string | null }) {
  return <Pressable disabled={muted} onPress={onPress} style={[styles.chip, on && styles.chipOn, muted && styles.chipMuted]}>
    <View style={[styles.chipTint, tint ? { backgroundColor: tint } : styles.chipTintBare]} />
    <Text numberOfLines={1} style={[styles.chipName, on && styles.chipNameOn]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  // No percentage max-height: the sheet is exactly as tall as its content, so a short bar does not
  // open a half-screen slab with a flat empty bottom.
  sheet: { borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.canvas, paddingHorizontal: 20, paddingTop: 11 },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.line },

  head: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginTop: 17 },
  headCopy: { flex: 1, marginRight: 12 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 31, lineHeight: 38, letterSpacing: -1.5 },
  caption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 6 },
  close: { width: 42, height: 42, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },

  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pendingDot: { width: 30, height: 30, borderRadius: 15 },
  pendingName: { flex: 1, color: colors.ink, fontFamily: fonts.regular, fontSize: 29, lineHeight: 34, letterSpacing: -1.3 },

  modes: { height: 46, borderRadius: 15, backgroundColor: colors.surface, padding: 4, flexDirection: 'row', marginTop: 18 },
  mode: { flex: 1, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  modeOn: { backgroundColor: colors.ink },
  modeText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11.5 },
  modeTextOn: { color: colors.inverse },

  columns: { flexDirection: 'row', gap: 9, marginTop: 18 },
  column: { flex: 1 },
  columnLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4, marginBottom: 10 },
  columnScroll: { maxHeight: 264 },
  columnList: { gap: 5, paddingBottom: 2 },
  columnEmpty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 17 },

  chip: { height: 56, borderRadius: 17, borderWidth: 1, borderColor: colors.line, paddingLeft: 10, paddingRight: 13, flexDirection: 'row', alignItems: 'center', gap: 11, overflow: 'hidden' },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipMuted: { opacity: .3 },
  chipTint: { width: 8, height: 34, borderRadius: 4 },
  chipTintBare: { borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed' },
  chipName: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, letterSpacing: -.3 },
  chipNameOn: { color: colors.inverse },

  gridWrap: { maxHeight: 300, marginHorizontal: -3, marginTop: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, paddingHorizontal: 3, paddingBottom: 3 },
  tile: { width: '48.5%', height: 96, borderRadius: 22, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingBottom: 13, justifyContent: 'flex-end', overflow: 'hidden' },
  tileBlob: { position: 'absolute', top: -26, right: -20, width: 78, height: 78, borderRadius: 39 },
  tileWash: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: .07 },
  tileName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 17, letterSpacing: -.3 },

  input: { height: 64, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 19, marginTop: 24, color: colors.ink, fontFamily: fonts.medium, fontSize: 17 },
  queue: { height: 64, borderRadius: 21, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  queueText: { flex: 1, marginRight: 12, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13.5 },
  dimmed: { opacity: .45 },

  loader: { marginVertical: 40 },
  emptyState: { alignItems: 'center', paddingHorizontal: 22, paddingTop: 24, paddingBottom: 12 },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14, marginTop: 13 },
  emptyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 7 },
});
