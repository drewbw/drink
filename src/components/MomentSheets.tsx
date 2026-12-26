import { MotionSurface } from './MotionSurface';
import { SmoothModal as Modal } from './SmoothModal';
import { useKeyboardInset } from './useKeyboardInset';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, Keyboard, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FriendProfile } from '../lib/friends';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { deleteMomentCircle, getMomentActivity, saveMomentCircle, saveMomentPreferences, setMomentRelation, type Moment, type MomentActivity, type MomentSettings } from '../lib/moments';
import { addMomentWidget } from '../lib/momentWidget';
import { markMomentActivityRead } from '../lib/activity';
import { ProfileAvatar } from './ProfileAvatar';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

export function MomentSheet({ title, children, close, scroll = true }: { title: string; children: ReactNode; close: () => void; scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const { height } = useWindowDimensions();
  const dismiss = () => { Keyboard.dismiss(); close(); };
  return <Modal visible transparent statusBarTranslucent onRequestClose={dismiss}>
    <View style={[s.modal, { paddingBottom: keyboard }]}>
      <Pressable accessibilityLabel="Close sheet" onPress={dismiss} style={StyleSheet.absoluteFill} />
      <MotionSurface accessibilityViewIsModal style={[s.sheet, { marginBottom: sheetGap(insets.bottom, keyboard), maxHeight: Math.max(100, height - keyboard - insets.top - 16 - sheetGap(insets.bottom, keyboard)) }]}>
        <View style={s.handle} /><View style={s.heading}><Text accessibilityRole="header" style={s.title}>{title}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close sheet" onPress={dismiss} style={s.icon}><Ionicons name="close" size={22} color={colors.ink} /></Pressable></View>
        {scroll ? <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" bounces={false} showsVerticalScrollIndicator={false} style={{ flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 6 }}>{children}</ScrollView> : children}
      </MotionSurface>
    </View>
  </Modal>;
}

export function MomentAudience({ friends, settings, selected, audience = 'friends', onAudience, onSelected, onSettings, close, done }: {
  friends: FriendProfile[]; settings: MomentSettings; selected: string[]; onSelected: (value: string[]) => void;
  audience?: 'friends' | 'everyone'; onAudience: (value: 'friends' | 'everyone') => void;
  onSettings: (value: MomentSettings) => void; close: () => void; done: () => void;
}) {
  const [term, setTerm] = useState('');
  const [circleName, setCircleName] = useState('');
  const [naming, setNaming] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const available = friends.filter((friend) => !settings.relations.some((relation) => relation.target_id === friend.profile_id && relation.blocked));
  const ids = new Set(available.map((friend) => friend.profile_id));
  const allowed = selected.filter((id) => ids.has(id));
  const filtered = available.filter((friend) => `${friend.display_name} ${friend.handle}`.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()));
  const all = available.length > 0 && allowed.length === available.length;
  // A circle is "on" when the picked friends are exactly its members (ignoring anyone no longer a friend).
  const membersOf = (circle: { members: string[] }) => circle.members.filter((id) => ids.has(id));
  const matches = (circle: { members: string[] }) => { const members = membersOf(circle); return members.length === allowed.length && members.every((id) => allowed.includes(id)); };
  // The circle last tapped: once its picks are changed, it offers to save the change back into it.
  const [editing, setEditing] = useState<string | null>(() => (allowed.length ? settings.circles.find(matches)?.name ?? null : null));
  const edited = editing ? settings.circles.find((circle) => circle.name === editing) : undefined;
  const changed = Boolean(edited && allowed.length && !matches(edited));
  const store = async (name: string) => {
    if (savingRef.current || !name || !allowed.length) return;
    savingRef.current = true;
    setSaving(true);
    try { onSettings(await saveMomentCircle(name, allowed)); setNaming(false); setCircleName(''); setEditing(name.slice(0, 30)); Keyboard.dismiss(); }
    catch (error) { Alert.alert('Couldn’t save circle', errorText(error)); }
    finally { savingRef.current = false; setSaving(false); }
  };
  const save = () => {
    const name = circleName.trim();
    if (!name || !allowed.length) return;
    // Same name replaces that circle on the server: ask rather than overwrite it by accident.
    if (settings.circles.some((circle) => circle.name === name.slice(0, 30)) && name.slice(0, 30) !== editing) {
      Alert.alert('Replace circle?', `You already have a circle called ${name}.`, [{ text: 'Cancel', style: 'cancel' }, { text: 'Replace', onPress: () => void store(name) }]);
      return;
    }
    void store(name);
  };
  return <MomentSheet title="Share with" close={close} scroll={false}>
    <View style={s.audienceModes}>
      <Pressable accessibilityRole="radio" accessibilityLabel="Selected friends only" accessibilityState={{ checked: audience === 'friends' }} onPress={() => onAudience('friends')} style={[s.audienceMode, audience === 'friends' && s.audienceModeActive]}><Ionicons name="people-outline" size={20} color={audience === 'friends' ? '#FFFFFF' : colors.ink} /><Text style={[s.name, audience === 'friends' && { color: '#FFFFFF' }]}>Friends</Text></Pressable>
      <Pressable accessibilityRole="radio" accessibilityLabel="Everyone on drink2" accessibilityState={{ checked: audience === 'everyone' }} onPress={() => onAudience('everyone')} style={[s.audienceMode, audience === 'everyone' && s.audienceModeActive]}><Ionicons name="globe-outline" size={20} color={audience === 'everyone' ? '#FFFFFF' : colors.ink} /><Text style={[s.name, audience === 'everyone' && { color: '#FFFFFF' }]}>Everyone</Text></Pressable>
    </View>
    {audience === 'everyone' ? <><Text style={s.body}>Visible to everyone on drink2 for 7 days.</Text><Pressable accessibilityRole="button" onPress={done} style={s.primary}><Text style={s.primaryText}>Done</Text><Ionicons name="checkmark" size={18} color="#FFFFFF" /></Pressable></> : <>
    <FlatList data={filtered} keyExtractor={(friend) => friend.profile_id} style={{ flexShrink: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 6 }} ListHeaderComponent={<>
    <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} style={s.circles} contentContainerStyle={{ gap: 8 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ selected: all }} onPress={() => { setEditing(null); onSelected(all ? [] : available.map((friend) => friend.profile_id)); }} style={[s.chip, all && s.chipActive]}><Text style={[s.chipText, all && s.chipTextActive]}>All friends</Text></Pressable>
      {settings.circles.map((circle) => {
        const on = allowed.length > 0 && matches(circle);
        return <Pressable key={circle.name} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Select ${circle.name} circle. Long press to delete.`} onPress={() => { setEditing(circle.name); onSelected(membersOf(circle)); }} onLongPress={() => Alert.alert('Delete circle?', circle.name, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { if (editing === circle.name) setEditing(null); void deleteMomentCircle(circle.name).then(onSettings).catch((error) => Alert.alert('Couldn’t delete circle', errorText(error))); } }])} style={[s.chip, on && s.chipActive]}><Text style={[s.chipText, on && s.chipTextActive]}>{circle.name} · {membersOf(circle).length}</Text></Pressable>;
      })}
      <Pressable accessibilityRole="button" onPress={() => setNaming((value) => !value)} style={s.chip}><Text style={s.chipText}>+ Save circle</Text></Pressable>
    </ScrollView>
    {changed && edited && !naming ? <Pressable accessibilityRole="button" accessibilityLabel={`Update ${edited.name} circle with these ${allowed.length} friends`} disabled={saving} onPress={() => void store(edited.name)} style={[s.inline, s.update]}>
      {saving ? <ActivityIndicator color={colors.ink} /> : <Ionicons name="sync-outline" size={18} color={colors.ink} />}
      <Text numberOfLines={1} style={[s.chipText, { flex: 1 }]}>Update “{edited.name}” to these {allowed.length}</Text>
    </Pressable> : null}
    {naming ? <View style={s.inline}><TextInput accessibilityLabel="Circle name" autoFocus value={circleName} onChangeText={setCircleName} onSubmitEditing={save} returnKeyType="done" submitBehavior="submit" placeholder={allowed.length ? `Name these ${allowed.length} friends` : 'Pick friends below first'} maxLength={30} style={[s.input, { flex: 1 }]} /><Pressable accessibilityRole="button" accessibilityLabel="Save circle" disabled={saving || !circleName.trim() || !allowed.length} onPress={save} style={[s.icon, (!circleName.trim() || !allowed.length) && { opacity: .3 }]}>{saving ? <ActivityIndicator color={colors.ink} /> : <Ionicons name="checkmark" size={23} color={colors.ink} />}</Pressable></View> : null}
    <TextInput accessibilityLabel="Search friends" placeholder="Find a friend" value={term} onChangeText={setTerm} style={s.input} autoCorrect={false} />
    </>} renderItem={({ item }) => {
      const chosen = allowed.includes(item.profile_id);
      return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: chosen }} accessibilityLabel={item.display_name} onPress={() => onSelected(chosen ? allowed.filter((id) => id !== item.profile_id) : [...allowed, item.profile_id])} style={s.person}>
        <ProfileAvatar name={item.display_name} uri={item.avatar_url} size={38} /><View style={{ flex: 1 }}><Text numberOfLines={1} style={s.name}>{item.display_name}</Text></View><View style={[s.checkbox, chosen && s.checked]}>{chosen ? <Ionicons name="checkmark" size={15} color="#FFFFFF" /> : null}</View>
      </Pressable>;
    }} ListEmptyComponent={<Text style={s.empty}>{term ? 'No friends match that name.' : 'Add a friend to share your first moment.'}</Text>} ListFooterComponent={<Pressable accessibilityRole="button" disabled={!allowed.length} onPress={() => { onSelected(allowed); done(); }} style={[s.primary, !allowed.length && { opacity: .35 }, { marginTop: 12 }]}><Text style={s.primaryText}>Done · {allowed.length}</Text><Ionicons name="checkmark" size={18} color="#FFFFFF" /></Pressable>} />
    </>}
  </MomentSheet>;
}

// Reactions first (newest reaction on top), then everyone else who viewed (newest view on top).
function sortActivity(people: MomentActivity[]) {
  const time = (value: string | null) => (value ? Date.parse(value) || 0 : 0);
  return people
    .filter((person) => Boolean(person.seen_at || person.reaction))
    .sort((a, b) => {
      if (Boolean(a.reaction) !== Boolean(b.reaction)) return a.reaction ? -1 : 1;
      if (a.reaction && b.reaction) return time(b.reacted_at ?? b.seen_at) - time(a.reacted_at ?? a.seen_at);
      return time(b.seen_at) - time(a.seen_at);
    });
}

export function MomentActivitySheet({ post, close }: { post: Moment; close: () => void }) {
  const [people, setPeople] = useState<MomentActivity[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void getMomentActivity(post.id).then((result) => {
      if (active) setPeople(result.people);
      // Reactions just looked at here no longer count as unread notifications on Home.
      void markMomentActivityRead(post.id, ['moment-reaction']).catch(() => undefined);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [post.id]);
  return <MomentSheet title="Activity" close={close} scroll={false}>
    {failed ? <Text style={s.empty}>Couldn’t load activity. Close and try again.</Text> : people ? <FlatList keyboardShouldPersistTaps="handled" data={sortActivity(people)} keyExtractor={(person) => person.id} style={{ maxHeight: 380 }} renderItem={({ item }) => <View style={s.person}><ProfileAvatar name={item.name} uri={item.avatar_url} size={38} /><View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}><Text numberOfLines={1} style={[s.name, { flexShrink: 1 }]}>{item.name}</Text>{item.reaction ? <Text accessibilityLabel={`Reaction: ${item.reaction}`} style={s.reaction}>{item.reaction}</Text> : null}</View></View>} ListEmptyComponent={<Text style={s.empty}>No views yet</Text>} /> : <ActivityIndicator color={colors.ink} style={{ margin: 30 }} />}
  </MomentSheet>;
}

export function MomentSettingsSheet({ settings, friends, onSettings, close }: { settings: MomentSettings; friends: FriendProfile[]; onSettings: (value: MomentSettings) => void; close: () => void }) {
  const [busy, setBusy] = useState(false);
  const apply = async (patch: { notify_posts?: boolean; notify_reactions?: boolean }) => {
    if (busy) return; setBusy(true);
    try { onSettings(await saveMomentPreferences(patch)); } catch (error) { Alert.alert('Couldn’t save', errorText(error)); }
    finally { setBusy(false); }
  };
  const clearRelation = async (target: string) => {
    if (busy) return; setBusy(true);
    try { onSettings(await setMomentRelation(target, { hidden: false, muted: false, blocked: false })); }
    catch (error) { Alert.alert('Couldn’t update friend', errorText(error)); } finally { setBusy(false); }
  };
  return <MomentSheet title="Settings" close={close}>
    <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 480 }}>
      <View style={s.settingRow}><Text style={s.name}>New moments</Text><Switch accessibilityLabel="New moment notifications" disabled={busy} value={settings.notify_posts} onValueChange={(value) => void apply({ notify_posts: value })} trackColor={{ true: '#11110F' }} /></View>
      <View style={s.settingRow}><Text style={s.name}>Reactions and comments</Text><Switch accessibilityLabel="Reaction and comment notifications" disabled={busy} value={settings.notify_reactions} onValueChange={(value) => void apply({ notify_reactions: value })} trackColor={{ true: '#11110F' }} /></View>
      <Pressable accessibilityRole="button" onPress={() => { void addMomentWidget().catch((error) => Alert.alert('Your home-screen widget', errorText(error))); }} style={s.settingRow}><Text style={s.name}>Add widget</Text><Ionicons name="add-outline" size={22} color={colors.ink} /></Pressable>
      {settings.relations.filter((relation) => relation.hidden || relation.muted || relation.blocked).map((relation) => <Pressable accessibilityRole="button" disabled={busy} key={relation.target_id} onPress={() => void clearRelation(relation.target_id)} style={s.settingRow}><View style={{ flexShrink: 1, marginRight: 12 }}><Text numberOfLines={1} style={s.name}>{friends.find((friend) => friend.profile_id === relation.target_id)?.display_name ?? 'Friend'}</Text><Text style={s.meta}>{relation.blocked ? 'Blocked' : relation.hidden ? 'Hidden' : 'Muted'} · tap to restore</Text></View><Ionicons name="refresh-outline" size={18} color={colors.muted} /></Pressable>)}
    </ScrollView>
  </MomentSheet>;
}
const s = StyleSheet.create({
  audienceModes: { flexDirection: 'row', gap: 8, marginBottom: 16 }, audienceMode: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 54, borderRadius: 18, backgroundColor: '#F4F4F1' }, audienceModeActive: { backgroundColor: colors.ink },
  modal: { ...FLOATING_HOST, backgroundColor: '#11110F3D' }, sheet: { ...FLOATING_SHEET, backgroundColor: '#FFFFFF', paddingHorizontal: 24, paddingBottom: 18, maxHeight: '88%' },
  handle: { alignSelf: 'center', width: 32, height: 4, backgroundColor: '#DDDDDA', borderRadius: 2, marginTop: 10, marginBottom: 8 }, heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  title: { color: colors.ink, fontFamily: fonts.semibold, flexShrink: 1, fontSize: 25, letterSpacing: -1 }, icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, lineHeight: 19, marginBottom: 12 }, input: { minHeight: 46, borderRadius: 14, paddingHorizontal: 14, backgroundColor: '#F4F4F1', fontFamily: fonts.medium, fontSize: 13, color: colors.ink, marginBottom: 10 },
  circles: { flexGrow: 0, marginBottom: 14 }, update: { minHeight: 46, borderRadius: 14, paddingHorizontal: 14, marginBottom: 10, backgroundColor: '#F4F4F1' }, chip: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 24, backgroundColor: '#F4F4F1' }, chipActive: { backgroundColor: colors.ink }, chipText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 13 }, chipTextActive: { color: '#FFFFFF' },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }, name: { fontFamily: fonts.semibold, fontSize: 15, color: colors.ink }, meta: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, marginTop: 3 },
  reaction: { fontSize: 23, lineHeight: 32 },
  checkbox: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: '#D5D5D0', alignItems: 'center', justifyContent: 'center' }, checked: { backgroundColor: colors.ink, borderColor: colors.ink }, 
  primary: { minHeight: 52, borderRadius: 18, paddingHorizontal: 20, backgroundColor: colors.ink, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 12 }, primaryText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 15 },
  empty: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted, textAlign: 'center', paddingVertical: 30, lineHeight: 20 }, inline: { flexDirection: 'row', alignItems: 'center', gap: 8 }, settingRow: { minHeight: 70, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#EAEAE5' },
});
export const momentSheetStyles = s;
