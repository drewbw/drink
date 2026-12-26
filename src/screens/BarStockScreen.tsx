import { MotionSurface } from '../components/MotionSurface';
import { SmoothModal as Modal } from '../components/SmoothModal';
import { AppAlert as Alert } from '../lib/dialogs';
import { goBackSafely } from '../navigation/actions';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createCoalescedRefresh } from '../lib/refresh';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Bottle, GhostBottle } from '../components/Bottle';
import { StockPresets } from '../components/StockPresets';
import { Entrance, IconButton, SpringPressable, WiggleIcon, WigglePressable } from '../components/Motion';
import { LiquidToggle } from '../components/LiquidSwitch';
import { VoiceStockSheet } from '../components/VoiceOrder';
import { isDictationAvailable } from '../lib/dictation';
import { usePlatinum } from '../lib/platinum';
import {
  buildBarMenu,
  CATALOGS,
  clearBarKind,
  getEventBar,
  ICE,
  isFizzy,
  makeableCocktails,
  removeBarItem,
  setBarItem,
  setBarItems,
  slugify,
  TOP_POUR_KEYS,
  tintFor,
  type BarItem,
  type BarKind,
} from '../lib/bar';
import { getGuestFullMenu, setGuestFullMenu } from '../lib/events';
import { supabase } from '../lib/supabase';
import type { RootStackParamList } from '../navigation/types';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import { LoadFailure } from '../components/LoadFailure';
import { withTimeout } from '../lib/network';
import { errorText } from '../lib/errors';

type Props = NativeStackScreenProps<RootStackParamList, 'BarStock'>;
type Shelf = { kind: BarKind; label: string; unit: string; placeholder: string };
type Line = { key: string; name: string; detail: string | null; tint: string; group: string; on: boolean; custom: boolean; id?: string };

const SHELVES: Shelf[] = [
  { kind: 'alcohol', label: 'Pours', unit: 'spirits', placeholder: 'Sloe gin' },
  { kind: 'mixer', label: 'Mixers', unit: 'mixers', placeholder: 'Passionfruit' },
  { kind: 'water', label: 'Water', unit: 'waters', placeholder: 'Coconut water' },
  { kind: 'coffee', label: 'Coffee', unit: 'coffee lines', placeholder: 'Brown sugar' },
  { kind: 'cocktail', label: 'Cocktails', unit: 'cocktails', placeholder: 'House spritz' },
];
const CUSTOM_POSITION = 900;
const MINE = 'Yours';

export function BarStockScreen({ navigation, route }: Props) {
  const insets = useSafeAreaInsets();
  const { eventId } = route.params;
  const [items, setItems] = useState<BarItem[]>([]);
  // Voice to stock (Platinum): a quiet mic in the header. Development builds without a recognizer get a preview.
  const { platinum } = usePlatinum();
  const voiceReady = platinum?.active === true && (isDictationAvailable() || __DEV__);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [fullMenu, setFullMenu] = useState(false);
  const [savingFullMenu, setSavingFullMenu] = useState(false);
  const [shelf, setShelf] = useState<BarKind>('alcohol');
  const [adding, setAdding] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftDetail, setDraftDetail] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadVersion = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; loadVersion.current++; }; }, []);
  const loadNow = useCallback(async () => {
    const version = ++loadVersion.current;
    setLoadError(false);
    try {
      const [nextItems, unrestricted] = await withTimeout(Promise.all([
        getEventBar(eventId, true),
        getGuestFullMenu(eventId),
      ]));
      if (!mounted.current || version !== loadVersion.current) return;
      setItems(nextItems);
      setFullMenu(unrestricted);
    } catch {
      if (mounted.current && version === loadVersion.current) setLoadError(true);
    } finally {
      if (mounted.current && version === loadVersion.current) setLoading(false);
    }
  }, [eventId]);

  const refresh = useMemo(() => createCoalescedRefresh(loadNow, 300), [loadNow]);
  const load = refresh.run;
  useFocusEffect(useCallback(() => { void load(); return () => refresh.cancelPending(); }, [load, refresh]));
  // Two people often stock the bar at once. Whoever moves second still sees the first one's work.
  useEffect(() => {
    if (!supabase) return;
    const client = supabase;
    const channel = client
      .channel(`bar-stock-${eventId}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_bar_items', filter: `event_id=eq.${eventId}` },
        () => refresh.schedule())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'events', filter: `id=eq.${eventId}` },
        () => refresh.schedule())
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [eventId, refresh]);

  const menu = useMemo(() => buildBarMenu(items, fullMenu), [fullMenu, items]);
  const active = SHELVES.find((item) => item.kind === shelf) ?? SHELVES[0];
  const counts: Record<BarKind, number> = {
    alcohol: menu.pours.length,
    mixer: menu.mixers.length,
    water: menu.waters.length,
    cocktail: menu.cocktails.length,
    coffee: items.filter((item) => item.kind === 'coffee' && item.available).length,
  };

  /** Optimistic on purpose: a bottle that waits on the network feels like a broken shelf. */
  const persist = async (input: { kind: BarKind; itemKey: string; name: string; detail?: string | null; available: boolean; guestDisabled?: boolean; custom?: boolean; position?: number }) => {
    setItems((current) => {
      const index = current.findIndex((item) => item.kind === input.kind && item.item_key === input.itemKey);
      const row: BarItem = {
        id: index >= 0 ? current[index].id : `pending-${input.kind}-${input.itemKey}`,
        event_id: eventId,
        kind: input.kind,
        item_key: input.itemKey,
        name: input.name,
        detail: input.detail ?? null,
        available: input.available,
        guest_disabled: input.guestDisabled ?? current[index]?.guest_disabled ?? false,
        custom: input.custom ?? current[index]?.custom ?? false,
        position: input.position ?? current[index]?.position ?? 0,
        quantity: current[index]?.quantity ?? null,
      };
      return index >= 0 ? current.map((item, at) => (at === index ? row : item)) : [...current, row];
    });
    try {
      const saved = await setBarItem(eventId, input);
      setItems((current) => current.map((item) => (item.kind === saved.kind && item.item_key === saved.item_key ? saved : item)));
      return true;
    } catch (error) {
      Alert.alert('Could not update the bar', errorText(error, 'Check your connection and try again.'));
      void load();
      return false;
    }
  };

  const groups = useMemo<Array<{ name: string; lines: Line[] }>>(() => {
    if (shelf === 'cocktail') {
      const poured = makeableCocktails(items, fullMenu).map<Line>((drink) => ({
        key: drink.key,
        name: drink.name,
        detail: [drink.alcohol, drink.detail].filter(Boolean).join(' · '),
        tint: drink.tint,
        group: fullMenu ? 'Full menu' : 'Ready to pour',
        on: drink.on,
        custom: false,
      }));
      const house = items.filter((item) => item.kind === 'cocktail' && item.custom).map<Line>((item) => ({
        key: item.item_key,
        name: item.name,
        detail: item.detail,
        tint: tintFor(item.item_key),
        group: MINE,
        on: item.available,
        custom: true,
        id: item.id,
      }));
      return [{ name: fullMenu ? 'Full menu' : 'Ready to pour', lines: poured }, { name: MINE, lines: house }];
    }

    // Ice is permanent and lives on the stock tab, so it is never offered as a bottle to switch on.
    const catalog = CATALOGS[shelf]
      .filter((entry) => entry.key !== ICE)
      .sort((a, b) => {
        if (shelf !== 'alcohol') return 0;
        const aPriority = TOP_POUR_KEYS.indexOf(a.key as typeof TOP_POUR_KEYS[number]);
        const bPriority = TOP_POUR_KEYS.indexOf(b.key as typeof TOP_POUR_KEYS[number]);
        if (aPriority >= 0 && bPriority >= 0) return aPriority - bPriority;
        if (aPriority >= 0) return -1;
        if (bPriority >= 0) return 1;
        return 0;
      });
    const known = new Set([...catalog.map((entry) => entry.key), ICE]);
    const ordered: Array<{ name: string; lines: Line[] }> = [];
    for (const entry of catalog) {
      const saved = items.find((item) => item.kind === shelf && item.item_key === entry.key);
      const groupName = shelf === 'alcohol'
        ? (TOP_POUR_KEYS.includes(entry.key as typeof TOP_POUR_KEYS[number]) ? 'Top pours' : 'More pours')
        : entry.group;
      const line: Line = {
        key: entry.key,
        name: entry.name,
        detail: null,
        tint: entry.tint,
        group: groupName,
        on: fullMenu ? saved?.guest_disabled !== true : (saved?.available ?? false),
        custom: false,
      };
      const group = ordered.find((candidate) => candidate.name === groupName);
      if (group) group.lines.push(line);
      else ordered.push({ name: groupName, lines: [line] });
    }
    const mine = items
      .filter((item) => item.kind === shelf && !known.has(item.item_key))
      .map<Line>((item) => ({ key: item.item_key, name: item.name, detail: item.detail, tint: tintFor(item.item_key), group: MINE, on: item.available, custom: true, id: item.id }));
    return [...ordered, { name: MINE, lines: mine }];
  }, [fullMenu, items, menu.cocktails, shelf]);

  const total = groups.reduce((sum, group) => sum + group.lines.length, 0);

  const toggleFullMenu = async (enabled: boolean) => {
    setFullMenu(enabled);
    setSavingFullMenu(true);
    try {
      await setGuestFullMenu(eventId, enabled);
      void Haptics.selectionAsync();
    } catch (error) {
      setFullMenu(!enabled);
      Alert.alert('Could not change guest ordering', errorText(error, 'Check your connection and try again.'));
    } finally {
      setSavingFullMenu(false);
    }
  };

  const toggle = (line: Line) => {
    void Haptics.impactAsync(line.on ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium);
    const catalog = shelf === 'cocktail' ? [] : CATALOGS[shelf];
    const saved = items.find((item) => item.kind === shelf && item.item_key === line.key);
    void persist({
      kind: shelf,
      itemKey: line.key,
      name: line.name,
      detail: line.detail,
      available: fullMenu ? (saved?.available ?? false) : !line.on,
      guestDisabled: fullMenu ? line.on : undefined,
      custom: line.custom,
      position: line.custom ? CUSTOM_POSITION : Math.max(0, catalog.findIndex((entry) => entry.key === line.key)),
    });
  };

  const add = async () => {
    const name = draftName.trim();
    if (!name) return;
    setSaving(true);
    try {
      // A name already in the catalog simply switches that bottle on — never two vodkas on a shelf.
      const done = await persist({
        kind: shelf,
        itemKey: slugify(name) || `item-${Date.now()}`,
        name,
        detail: shelf === 'cocktail' ? draftDetail.trim() || null : null,
        available: true,
        custom: true,
        position: CUSTOM_POSITION,
      });
      if (!done) return;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setDraftName('');
      setDraftDetail('');
      setAdding(false);
    } finally {
      setSaving(false);
    }
  };

  const drop = (line: Line) => {
    if (!line.id) return;
    Alert.alert(`Remove ${line.name}?`, 'It disappears from the bar entirely. You can always add it back.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => {
        setItems((current) => current.filter((item) => item.id !== line.id));
        void removeBarItem(line.id!).catch((error) => {
          Alert.alert('Could not remove the item', errorText(error, 'Check your connection and try again.'));
          void load();
        });
      } },
    ]);
  };

  const clear = () => Alert.alert(`Clear the ${active.label.toLowerCase()}?`, 'Every line here comes off the guest menu at once.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Clear', style: 'destructive', onPress: () => {
      setItems((current) => current.map((item) => (item.kind === shelf && item.item_key !== ICE
        ? (fullMenu ? { ...item, guest_disabled: true } : { ...item, available: false })
        : item)));
      // A makeable cocktail is on the menu without a row of its own, so clearing that shelf means
      // writing the refusal down rather than flipping rows that do not exist yet.
      const work = fullMenu
        ? setBarItems(eventId, groups.flatMap((group) => group.lines).filter((line) => line.on).map((line) => ({
            kind: shelf,
            itemKey: line.key,
            name: line.name,
            detail: line.detail,
            available: items.find((item) => item.kind === shelf && item.item_key === line.key)?.available ?? false,
            guestDisabled: true,
            custom: line.custom,
            position: line.custom ? CUSTOM_POSITION : 0,
          })))
        : shelf === 'cocktail'
          ? setBarItems(eventId, groups.flatMap((group) => group.lines).filter((line) => line.on).map((line) => ({
              kind: 'cocktail' as const,
              itemKey: line.key,
              name: line.name,
              detail: line.detail,
              available: false,
              custom: line.custom,
              position: line.custom ? CUSTOM_POSITION : 0,
            })))
          : clearBarKind(eventId, shelf);
      void work.catch((error) => {
        Alert.alert('Could not clear the shelf', errorText(error, 'Check your connection and try again.'));
      }).finally(() => { void load(); });
    } },
  ]);

  // A background refresh (realtime, refocus) that fails must not swap a loaded shelf for the error page.
  if (loadError && !items.length) return <LoadFailure onBack={() => goBackSafely(navigation)} onRetry={() => { setLoading(true); void load(); }} />;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <IconButton accessibilityLabel="Go back" color={colors.ink} name="arrow-back" onPress={() => goBackSafely(navigation)} size={21} style={styles.headerButton} />
        <Text style={styles.wordmark}>THE BAR</Text>
        {voiceReady ? <IconButton accessibilityLabel="Update stock by voice" color={colors.muted} name="mic-outline" onPress={() => setVoiceOpen(true)} size={20} style={styles.headerButton} /> : <View style={styles.headerButton} />}
      </View>
      {voiceReady ? <VoiceStockSheet visible={voiceOpen} onClose={() => setVoiceOpen(false)} eventId={eventId} stock={items} onSaved={() => void load()} /> : null}

      {/* The header holds still while stock loads; the shelves then arrive as one reveal. */}
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.ink} /></View> : <Entrance distance={8} style={styles.body}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={styles.title}>Stock the bar.</Text>
        <StockPresets eventId={eventId} stock={items} onApplied={() => { void load(); }} />

        <View style={styles.fullMenuRow}>
          <Text style={styles.fullMenuLabel}>Let guests order anything</Text>
          <LiquidToggle
            accessibilityLabel="Let guests order anything"
            disabled={savingFullMenu}
            onChange={(enabled) => void toggleFullMenu(enabled)}
            offColor={colors.line}
            value={fullMenu}
          />
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.switchTrack} horizontal showsHorizontalScrollIndicator={false} style={styles.switchRail}>
          {SHELVES.map((item) => {
            const on = item.kind === shelf;
            return <WigglePressable
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              key={item.kind}
              onPress={() => { void Haptics.selectionAsync(); setShelf(item.kind); }}
              style={[styles.switchPill, on && styles.switchPillOn]}
            >
              <Text style={[styles.switchText, on && styles.switchTextOn]}>{item.label}</Text>
              <View style={[styles.switchCount, on && styles.switchCountOn]}><Text style={[styles.switchCountText, on && styles.switchCountTextOn]}>{counts[item.kind]}</Text></View>
            </WigglePressable>;
          })}
        </ScrollView>

        <View style={styles.tally}>
          <Text style={styles.tallyText}>
            <Text style={styles.tallyNumber}>{counts[shelf]}</Text>
            <Text> of {total} {active.unit} on the menu</Text>
          </Text>
          {counts[shelf] ? <WigglePressable hitSlop={8} onPress={clear} style={styles.clear}><Text style={styles.clearText}>Clear</Text></WigglePressable> : null}
        </View>

        {shelf === 'cocktail'
          ? <CocktailShelf groups={groups} onAdd={() => setAdding(true)} onDrop={drop} onToggle={toggle} />
          : groups.map((group, groupIndex) => (
            <View key={group.name} style={styles.group}>
              <View style={styles.groupHead}>
                <Text style={styles.groupLabel}>{group.name.toUpperCase()}</Text>
                <View style={styles.groupRule} />
              </View>
              {chunk(group.lines, 3, group.name === MINE).map((row, rowIndex) => (
                <View key={rowIndex} style={styles.shelfRow}>
                  <View style={styles.shelfPlank} />
                  {row.map((line, at) => line ? (
                    <Entrance delay={Math.min(groupIndex * 40 + rowIndex * 30 + at * 12, 260)} key={line.key} style={styles.slotWrap}>
                      <Pressable
                        accessibilityLabel={line.name}
                        accessibilityRole="button"
                        accessibilityState={{ selected: line.on }}
                        onLongPress={() => drop(line)}
                        onPress={() => toggle(line)}
                        style={styles.slot}
                      >
                        <Bottle level={line.on ? 1 : 0} tint={line.tint} fizzy={isFizzy(line.key)} />
                        <Text style={[styles.slotName, line.on && styles.slotNameOn]}>{line.name}</Text>
                      </Pressable>
                    </Entrance>
                  ) : (
                    <Pressable accessibilityLabel="Add your own" key="add" onPress={() => setAdding(true)} style={[styles.slot, styles.slotWrap]}>
                      <GhostBottle />
                      <Text style={styles.slotAdd}>+ Add your own</Text>
                    </Pressable>
                  ))}
                  {row.length < 3 ? Array.from({ length: 3 - row.length }, (_, gap) => <View key={`gap-${gap}`} style={styles.slotWrap} />) : null}
                </View>
              ))}
            </View>
          ))}
      </ScrollView>
      </Entrance>}

      <Modal animationType="fade" onRequestClose={() => setAdding(false)} transparent visible={adding}>
        <Pressable onPress={() => setAdding(false)} style={styles.sheetBackdrop}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <MotionSurface pressable style={[styles.sheet, { marginBottom: sheetGap(insets.bottom) }]}>
              <Text style={styles.sheetTitle}>Add your own</Text>
              <Text style={styles.sheetCaption}>Anything the list missed. It goes straight on the menu.</Text>
              <TextInput
                autoCapitalize="sentences"
                autoFocus
                maxLength={60}
                onChangeText={setDraftName}
                placeholder={active.placeholder}
                placeholderTextColor={colors.faint}
                selectionColor={colors.ink}
                style={styles.input}
                value={draftName}
              />
              {shelf === 'cocktail' ? <TextInput
                autoCapitalize="sentences"
                maxLength={90}
                onChangeText={setDraftDetail}
                placeholder="What is in it — e.g. Vodka, elderflower, lime"
                placeholderTextColor={colors.faint}
                selectionColor={colors.ink}
                style={[styles.input, styles.inputStacked]}
                value={draftDetail}
              /> : null}
              <SpringPressable disabled={!draftName.trim() || saving} onPress={() => void add()} style={[styles.addAction, (!draftName.trim() || saving) && styles.dimmed]}>
                <Text style={styles.addActionText}>{saving ? 'Adding' : 'Put it on the shelf'}</Text>
                {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={19} />}
              </SpringPressable>
            </MotionSurface>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

/** Cocktails are recipes, not bottles, so they get a list — same ink-fills-in language though. */
function CocktailShelf({ groups, onAdd, onDrop, onToggle }: { groups: Array<{ name: string; lines: Line[] }>; onAdd: () => void; onDrop: (line: Line) => void; onToggle: (line: Line) => void }) {
  return <>
    {groups.map((group) => (
      <View key={group.name} style={styles.group}>
        <View style={styles.groupHead}>
          <Text style={styles.groupLabel}>{group.name.toUpperCase()}</Text>
          <View style={styles.groupRule} />
        </View>
        {group.lines.length ? <View style={styles.recipeList}>{group.lines.map((line, index) => (
          <Entrance delay={Math.min(index * 18, 200)} key={line.key}>
            <Pressable onLongPress={() => onDrop(line)} onPress={() => onToggle(line)} style={[styles.recipe, line.on && styles.recipeOn]}>
              <View style={[styles.recipeTint, { backgroundColor: line.tint }, !line.on && styles.recipeTintOff]} />
              <View style={styles.recipeCopy}>
                <Text style={[styles.recipeName, line.on && styles.recipeNameOn]}>{line.name}</Text>
                {line.detail ? <Text style={[styles.recipeDetail, line.on && styles.recipeDetailOn]}>{line.detail}</Text> : null}
              </View>
              <WiggleIcon color={line.on ? colors.inverse : colors.faint} name={line.on ? 'checkmark-circle' : 'ellipse-outline'} size={20} />
            </Pressable>
          </Entrance>
        ))}</View> : <Text style={styles.recipeEmpty}>Stock a spirit and a mixer and the cocktails you can pour turn up here on their own.</Text>}
        {group.name === MINE ? <Pressable onPress={onAdd} style={styles.recipeAdd}>
          <WiggleIcon color={colors.ink} name="add" size={17} />
          <Text style={styles.recipeAddText}>Add a house cocktail</Text>
        </Pressable> : null}
      </View>
    ))}
  </>;
}

/** Rows of three. The shelf the bar team owns gets a trailing empty slot to add into. */
function chunk(lines: Line[], size: number, withAddSlot: boolean) {
  const padded: Array<Line | null> = withAddSlot ? [...lines, null] : [...lines];
  const rows: Array<Array<Line | null>> = [];
  for (let at = 0; at < padded.length; at += size) rows.push(padded.slice(at, at + size));
  return rows;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas }, body: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.canvas },
  header: { minHeight: 58, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  wordmark: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 10, letterSpacing: 1.8 },
  content: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 48 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 36, lineHeight: 50, letterSpacing: -1.7 },
  fullMenuRow: { minHeight: 58, borderRadius: 19, backgroundColor: colors.surface, paddingHorizontal: 16, marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  fullMenuLabel: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },

  switchRail: { flexGrow: 0, marginHorizontal: -24, marginTop: 18 },
  switchTrack: { gap: 8, paddingHorizontal: 24 },
  switchPill: { minHeight: 42, paddingLeft: 16, paddingRight: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', gap: 8 },
  switchPillOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  switchText: { color: colors.muted, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 11.5 },
  switchTextOn: { color: colors.inverse },
  switchCount: { minWidth: 24, minHeight: 22, borderRadius: 8, paddingHorizontal: 6, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  switchCountOn: { backgroundColor: colors.onInkLine },
  switchCountText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 10 },
  switchCountTextOn: { color: colors.inverse },

  tally: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24 },
  tallyText: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12 },
  tallyNumber: { color: colors.ink, fontFamily: fonts.medium, fontSize: 20, letterSpacing: -.7 },
  clear: { minHeight: 30, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  clearText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: .6 },

  group: { marginTop: 26 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  groupLabel: { color: colors.faint, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.4 },
  groupRule: { flex: 1, height: 1, backgroundColor: colors.line },

  // Bottles stand on a plank and their names hang below it, the way a real shelf is labelled.
  shelfRow: { flexDirection: 'row', alignItems: 'flex-end', marginTop: 20 },
  shelfPlank: { position: 'absolute', left: -6, right: -6, bottom: 34, height: 2, borderRadius: 1, backgroundColor: colors.line },
  slotWrap: { flex: 1 },
  slot: { alignItems: 'center' },
  slotName: { minHeight: 28, color: colors.faint, fontFamily: fonts.medium, fontSize: 10, lineHeight: 14, textAlign: 'center', marginTop: 8, paddingHorizontal: 2 },
  slotNameOn: { color: colors.ink, fontFamily: fonts.semibold },
  slotAdd: { minHeight: 28, color: colors.muted, fontFamily: fonts.semibold, fontSize: 9.5, lineHeight: 13, textAlign: 'center', marginTop: 8 },

  recipeList: { gap: 6, marginTop: 14 },
  recipe: { minHeight: 64, borderRadius: 20, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' },
  recipeOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  recipeTint: { width: 34, height: 34, borderRadius: 17 },
  recipeTintOff: { opacity: .4 },
  recipeCopy: { flex: 1, marginHorizontal: 12 },
  recipeName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, letterSpacing: -.3 },
  recipeNameOn: { color: colors.inverse },
  recipeDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 9.5, marginTop: 3 },
  recipeDetailOn: { color: colors.onInk },
  recipeEmpty: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 18, marginTop: 14 },
  recipeAdd: { minHeight: 56, paddingVertical: 8, borderRadius: 19, borderWidth: 1, borderColor: colors.line, borderStyle: 'dashed', marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  recipeAddText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },

  sheetBackdrop: { ...FLOATING_HOST, backgroundColor: colors.scrim },
  sheet: { ...FLOATING_SHEET, backgroundColor: colors.canvas, paddingHorizontal: 22, paddingTop: 26, paddingBottom: 22 },
  sheetTitle: { color: colors.ink, fontFamily: fonts.regular, fontSize: 27, lineHeight: 38, letterSpacing: -1.2 },
  sheetCaption: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 8, marginBottom: 20 },
  input: { minHeight: 54, borderRadius: 17, backgroundColor: colors.surface, paddingHorizontal: 16, color: colors.ink, fontFamily: fonts.medium, fontSize: 13 },
  inputStacked: { marginTop: 8 },
  addAction: { minHeight: 58, borderRadius: 19, backgroundColor: colors.ink, paddingHorizontal: 20, marginTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  addActionText: { flex: 1, marginRight: 12, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  dimmed: { opacity: .45 },
});
