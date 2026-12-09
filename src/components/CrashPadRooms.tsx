import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import Reanimated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { CrashPadSheet } from './CrashPadSheet';
import { SpringPressable, WiggleIcon } from './Motion';
import {
  BED_TYPES, bedCapacity, bedSummary, deleteRoom, emptyRoomDraft, listMyRooms, plural, roomDraftFrom, saveRoom,
  type Bed, type HostRoom, type RoomDraft, type RoomPhotoChange,
} from '../lib/crashPadRooms';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';

/** A room's photo, or a quiet bed illustration when there isn't one. */
export function RoomPhoto({ room, size, radius = 14, style }: { room: Pick<HostRoom, 'photo_url' | 'name'>; size?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const box = size ? { width: size, height: size } : null;
  return <View style={[{ borderRadius: radius, overflow: 'hidden', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }, box, style]}>
    <Ionicons color={colors.faint} name="bed-outline" size={size ? Math.max(16, size * .38) : 30} />
    {room.photo_url ? <Image accessibilityLabel={`${room.name} photo`} cachePolicy="memory-disk" contentFit="cover" recyclingKey={room.photo_url} source={{ uri: room.photo_url }} style={StyleSheet.absoluteFill} transition={180} /> : null}
  </View>;
}

/** "1 queen · 2 singles · Sleeps 4" */
export function roomLine(room: HostRoom) {
  return [bedSummary(room.beds), `Sleeps ${room.sleeps}`].filter(Boolean).join(' · ');
}

// ---------------------------------------------------------------------------------------------------
// Room editor

export function RoomEditorSheet({ visible, room, onClose, onSaved, onDeleted }: {
  visible: boolean; room: HostRoom | null; onClose: () => void; onSaved: (room: HostRoom) => void; onDeleted?: (room: HostRoom) => void;
}) {
  const [draft, setDraft] = useState<RoomDraft>(emptyRoomDraft);
  const [photo, setPhoto] = useState<RoomPhotoChange>(undefined);
  const [sleepsTouched, setSleepsTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  // A double tap lands before `saving` re-renders; without this a new room was created twice.
  const savingRef = useRef(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (!visible) return;
    setDraft(room ? roomDraftFrom(room) : emptyRoomDraft());
    setPhoto(undefined); setSleepsTouched(Boolean(room)); setSaving(false); setDeleting(false);
    // Reset only when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const previewUri = photo ? photo.uri : photo === null ? null : room?.photo_url ?? null;
  const setBeds = (beds: Bed[]) => setDraft((current) => ({ ...current, beds, sleeps: sleepsTouched ? current.sleeps : Math.max(1, bedCapacity(beds) || 1) }));
  const changeBed = (kind: Bed['kind'], delta: number) => {
    void Haptics.selectionAsync();
    const existing = draft.beds.find((bed) => bed.kind === kind);
    if (!existing) { setBeds([...draft.beds, { kind, count: 1 }]); return; }
    const count = Math.min(10, existing.count + delta);
    setBeds(count <= 0 ? draft.beds.filter((bed) => bed.kind !== kind) : draft.beds.map((bed) => bed.kind === kind ? { ...bed, count } : bed));
  };

  const pick = async (source: 'camera' | 'library') => {
    try {
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) { Alert.alert('Camera access needed', 'Allow camera access to snap the room, or choose a photo instead.'); return; }
      }
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [4, 3], quality: .85 };
      const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const asset = result.canceled ? null : result.assets[0];
      if (asset?.uri) { setPhoto({ uri: asset.uri, width: asset.width, height: asset.height }); void Haptics.selectionAsync(); }
    } catch (error) { Alert.alert('Couldn’t open photos', errorText(error)); }
  };

  const save = async () => {
    if (saving || savingRef.current) return;
    if (!draft.name.trim()) { Alert.alert('Name the room', 'Something guests will recognise, like “Guest room” or “Lounge”.'); return; }
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await saveRoom(room?.id ?? null, draft, photo);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      onSaved(saved);
    } catch (error) { Alert.alert('Couldn’t save the room', errorText(error)); }
    finally { savingRef.current = false; setSaving(false); }
  };

  const remove = () => {
    if (!room) return;
    Alert.alert(`Delete ${room.name}?`, 'It’s removed from your rooms and every Stayover, and anyone in it is unallocated.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete room', style: 'destructive', onPress: () => void (async () => {
        setDeleting(true);
        try { await deleteRoom(room); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); onDeleted?.(room); }
        catch (error) { Alert.alert('Couldn’t delete the room', errorText(error)); }
        finally { setDeleting(false); }
      })() },
    ]);
  };

  const missing = BED_TYPES.filter((type) => !draft.beds.some((bed) => bed.kind === type.kind));

  return <CrashPadSheet footer={<SpringPressable disabled={saving || deleting} onPress={() => void save()} style={[st.save, (saving || deleting) && st.dim]}>
    <Text style={st.saveText}>{saving ? 'Saving room' : room ? 'Save room' : 'Add room'}</Text>
    {saving ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="checkmark" size={19} />}
  </SpringPressable>} kicker={room ? 'EDIT ROOM' : 'NEW ROOM'} onClose={onClose} title={room ? room.name : 'Add a room'} visible={visible}>
    <View style={st.photoWrap}>
      {previewUri ? <>
        <Image contentFit="cover" source={{ uri: previewUri }} style={StyleSheet.absoluteFill} transition={160} />
        <LinearGradient colors={['transparent', 'rgba(17,17,15,0.55)']} style={st.photoShade} />
        <View style={st.photoActions}>
          <PhotoButton icon="camera-outline" label="Retake" onPress={() => void pick('camera')} />
          <PhotoButton icon="images-outline" label="Replace" onPress={() => void pick('library')} />
          <PhotoButton icon="trash-outline" label="Remove" onPress={() => { void Haptics.selectionAsync(); setPhoto(null); }} />
        </View>
      </> : <View style={st.photoEmpty}>
        <View style={st.photoEmptyIcon}><Ionicons color={colors.inverse} name="camera-outline" size={20} /></View>
        <Text style={st.photoEmptyTitle}>Add a photo</Text>
        <Text style={st.photoEmptyBody}>Guests find their room faster when they can see it.</Text>
        <View style={st.photoEmptyActions}>
          <SpringPressable onPress={() => void pick('camera')} style={st.photoChip}><Ionicons color={colors.ink} name="camera-outline" size={15} /><Text style={st.photoChipText}>Take photo</Text></SpringPressable>
          <SpringPressable onPress={() => void pick('library')} style={st.photoChip}><Ionicons color={colors.ink} name="images-outline" size={15} /><Text style={st.photoChipText}>Choose</Text></SpringPressable>
        </View>
      </View>}
    </View>

    <Text style={st.label}>NAME</Text>
    <TextInput autoCapitalize="words" maxLength={60} onChangeText={(name) => setDraft((current) => ({ ...current, name }))} placeholder="Guest room" placeholderTextColor={colors.faint} style={st.nameInput} value={draft.name} />

    <Text style={st.label}>BEDS</Text>
    <View style={st.beds}>
      {draft.beds.map((bed) => {
        const type = BED_TYPES.find((item) => item.kind === bed.kind)!;
        return <Reanimated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} key={bed.kind} layout={LinearTransition.springify().damping(18)} style={st.bedRow}>
          <View style={st.bedIcon}><Ionicons color={colors.ink} name={type.icon} size={16} /></View>
          <Text numberOfLines={1} style={st.bedName}>{bed.count === 1 ? type.label : type.plural}</Text>
          <Stepper label={type.label} onChange={(delta) => changeBed(bed.kind, delta)} value={bed.count} />
        </Reanimated.View>;
      })}
      {!draft.beds.length ? <Text style={st.hint}>No beds yet. Add one below.</Text> : null}
    </View>
    {missing.length ? <ScrollView contentContainerStyle={st.addBeds} horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false} style={st.addBedsTrack}>
      {missing.map((type) => <SpringPressable key={type.kind} onPress={() => changeBed(type.kind, 1)} style={st.addBed}><Ionicons color={colors.ink} name="add" size={14} /><Text style={st.addBedText}>{type.label}</Text></SpringPressable>)}
    </ScrollView> : null}

    <View style={st.sleepsRow}>
      <View style={{ flex: 1 }}><Text style={st.sleepsTitle}>Sleeps</Text><Text style={st.hint}>{sleepsTouched ? 'Set by you' : 'Worked out from the beds'}</Text></View>
      <Stepper label="sleeps" large onChange={(delta) => { void Haptics.selectionAsync(); setSleepsTouched(true); setDraft((current) => ({ ...current, sleeps: Math.min(30, Math.max(1, current.sleeps + delta)) })); }} value={draft.sleeps} />
    </View>

    <Text style={st.label}>WHERE IT IS</Text>
    <Field icon="navigate-outline" maxLength={80} onChangeText={(location) => setDraft((current) => ({ ...current, location }))} placeholder="Upstairs, second door on the left" value={draft.location} />
    <Text style={st.label}>NOTES FOR GUESTS</Text>
    <Field icon="document-text-outline" maxLength={600} multiline onChangeText={(notes) => setDraft((current) => ({ ...current, notes }))} placeholder="Bathroom next door. Towels in the hall cupboard. Blinds stick a little." value={draft.notes} />

    {room ? <Pressable accessibilityRole="button" disabled={deleting} onPress={remove} style={st.delete}>{deleting ? <ActivityIndicator color="#B3261E" /> : <Ionicons color="#B3261E" name="trash-outline" size={15} />}<Text style={st.deleteText}>Delete room</Text></Pressable> : null}
  </CrashPadSheet>;
}

function PhotoButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <SpringPressable accessibilityLabel={label} onPress={onPress} style={st.photoButton}><Ionicons color={colors.ink} name={icon} size={14} /><Text style={st.photoButtonText}>{label}</Text></SpringPressable>;
}

export function Stepper({ label, large = false, onChange, value, min = 0 }: { label: string; large?: boolean; onChange: (delta: number) => void; value: number; min?: number }) {
  return <View style={[st.stepper, large && st.stepperLarge]}>
    <Pressable accessibilityLabel={`Fewer ${label}`} accessibilityRole="button" disabled={value <= min} hitSlop={6} onPress={() => onChange(-1)} style={({ pressed }) => [st.stepButton, pressed && st.stepPressed, value <= min && st.dim]}><Ionicons color={colors.ink} name="remove" size={16} /></Pressable>
    <Text style={[st.stepValue, large && st.stepValueLarge]}>{value}</Text>
    <Pressable accessibilityLabel={`More ${label}`} accessibilityRole="button" hitSlop={6} onPress={() => onChange(1)} style={({ pressed }) => [st.stepButton, pressed && st.stepPressed]}><Ionicons color={colors.ink} name="add" size={16} /></Pressable>
  </View>;
}

function Field({ icon, maxLength, multiline = false, onChangeText, placeholder, value }: { icon: keyof typeof Ionicons.glyphMap; maxLength: number; multiline?: boolean; onChangeText: (value: string) => void; placeholder: string; value: string }) {
  return <View style={[st.field, multiline && st.fieldMulti]}>
    <Ionicons color={colors.muted} name={icon} size={17} style={multiline ? { marginTop: 12 } : undefined} />
    <TextInput maxLength={maxLength} multiline={multiline} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={colors.faint} style={[st.fieldText, multiline && st.fieldTextMulti]} value={value} />
  </View>;
}

// ---------------------------------------------------------------------------------------------------
// Picker: choose which saved rooms a Stayover offers (used when creating and editing).

export function RoomPicker({ rooms, selected, loading, onToggle, onAdd, onEdit }: {
  rooms: HostRoom[]; selected: string[]; loading?: boolean; onToggle: (room: HostRoom) => void; onAdd: () => void; onEdit?: (room: HostRoom) => void;
}) {
  if (loading && !rooms.length) return <View style={st.pickerLoading}><ActivityIndicator color={colors.ink} /></View>;
  if (!rooms.length) return <EmptyRooms onAdd={onAdd} />;
  return <View style={st.picker}>
    {rooms.map((room) => {
      const on = selected.includes(room.id);
      return <SpringPressable accessibilityHint={on ? 'Guests can be put in this room' : 'Offer this room to guests'} accessibilityLabel={room.name} accessibilityRole="checkbox" accessibilityState={{ checked: on }} key={room.id} onPress={() => { void Haptics.selectionAsync(); onToggle(room); }} style={[st.pickRow, on && st.pickRowOn]}>
        <RoomPhoto room={room} size={48} radius={13} />
        <View style={st.pickCopy}><Text numberOfLines={1} style={st.pickName}>{room.name}</Text><Text numberOfLines={1} style={st.pickMeta}>{roomLine(room)}</Text></View>
        {onEdit ? <Pressable accessibilityLabel={`Edit ${room.name}`} hitSlop={6} onPress={() => onEdit(room)} style={({ pressed }) => [st.pickEdit, pressed && st.stepPressed]}><Ionicons color={colors.muted} name="create-outline" size={16} /></Pressable> : null}
        <View style={[st.check, on && st.checkOn]}>{on ? <Ionicons color={colors.inverse} name="checkmark" size={14} /> : null}</View>
      </SpringPressable>;
    })}
    <SpringPressable onPress={onAdd} style={st.addRoom}><Ionicons color={colors.ink} name="add" size={17} /><Text style={st.addRoomText}>New room</Text></SpringPressable>
  </View>;
}

export function EmptyRooms({ onAdd, compact = false }: { onAdd: () => void; compact?: boolean }) {
  return <SpringPressable accessibilityRole="button" onPress={onAdd} style={[st.empty, compact && st.emptyCompact]}>
    <View style={st.emptyIcon}><Ionicons color={colors.inverse} name="bed-outline" size={20} /></View>
    <View style={{ flex: 1 }}>
      <Text style={st.emptyTitle}>Add your first room</Text>
      <Text style={st.emptyBody}>Name it, snap a photo and set the beds. It’s saved to your account for every Stayover.</Text>
    </View>
    <Ionicons color={colors.muted} name="add-circle-outline" size={22} />
  </SpringPressable>;
}

/** Loads the host's saved rooms and keeps a local copy fresh as rooms are added or edited. */
export function useMyRooms(enabled: boolean) {
  const [rooms, setRooms] = useState<HostRoom[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const reload = async () => {
    setLoading(true); setFailed(false);
    try { setRooms(await listMyRooms()); } catch { setFailed(true); } finally { setLoading(false); }
  };
  useEffect(() => { if (enabled) void reload(); }, [enabled]);
  const upsert = (room: HostRoom) => setRooms((current) => current.some((item) => item.id === room.id) ? current.map((item) => item.id === room.id ? room : item) : [...current, room]);
  const remove = (room: HostRoom) => setRooms((current) => current.filter((item) => item.id !== room.id));
  return { rooms, loading, failed, reload, upsert, remove };
}

// ---------------------------------------------------------------------------------------------------
// Library: the host's saved rooms, with "offer in this Stayover" ticks.

export function RoomsLibrarySheet({ visible, onClose, offered, occupancy, onToggleOffered, onRoomsChanged }: {
  visible: boolean; onClose: () => void;
  /** Present when opened from a Stayover: which rooms it offers. */
  offered?: string[];
  occupancy?: (roomId: string) => number;
  onToggleOffered?: (room: HostRoom, on: boolean) => Promise<void> | void;
  onRoomsChanged?: () => void;
}) {
  const library = useMyRooms(visible);
  const [editing, setEditing] = useState<HostRoom | 'new' | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const toggle = async (room: HostRoom) => {
    if (!offered || !onToggleOffered || pending) return;
    const on = !offered.includes(room.id);
    setPending(room.id);
    try { await onToggleOffered(room, on); } finally { setPending(null); }
  };
  return <CrashPadSheet kicker="SAVED TO YOUR ACCOUNT" onClose={onClose} title="My rooms" visible={visible}>
    <Text style={st.intro}>{offered ? 'Tick the rooms guests can use in this Stayover. Your rooms are reused every time you host.' : 'Set them up once, reuse them every time you host.'}</Text>
    {library.failed ? <Pressable accessibilityRole="button" onPress={() => void library.reload()} style={st.failed}><Ionicons color={colors.muted} name="refresh" size={16} /><Text style={st.hint}>Rooms couldn’t load. Tap to retry.</Text></Pressable> : null}
    {library.loading && !library.rooms.length ? <View style={st.pickerLoading}><ActivityIndicator color={colors.ink} /></View>
      : !library.rooms.length && !library.failed ? <EmptyRooms onAdd={() => setEditing('new')} />
      : <View style={st.library}>
        {library.rooms.map((room) => {
          const on = offered?.includes(room.id) ?? false;
          const used = occupancy?.(room.id) ?? 0;
          return <Reanimated.View entering={FadeIn.duration(200)} key={room.id} layout={LinearTransition.springify().damping(18)}>
            <SpringPressable accessibilityLabel={`Edit ${room.name}`} onPress={() => setEditing(room)} style={st.libraryRow}>
              <RoomPhoto room={room} size={60} radius={16} />
              <View style={st.pickCopy}>
                <Text numberOfLines={1} style={st.pickName}>{room.name}</Text>
                <Text numberOfLines={1} style={st.pickMeta}>{roomLine(room)}</Text>
                {room.location ? <Text numberOfLines={1} style={st.pickFaint}>{room.location}</Text> : null}
                {offered && on && used ? <Text style={st.pickFaint}>{plural(used, 'person', 'people')} in it now</Text> : null}
              </View>
              {offered ? <Pressable accessibilityLabel={on ? `Stop offering ${room.name}` : `Offer ${room.name} in this Stayover`} accessibilityRole="switch" accessibilityState={{ checked: on }} disabled={Boolean(pending)} hitSlop={8} onPress={() => { void Haptics.selectionAsync(); void toggle(room); }} style={[st.offer, on && st.offerOn]}>
                {pending === room.id ? <ActivityIndicator color={on ? colors.inverse : colors.ink} size="small" /> : <Ionicons color={on ? colors.inverse : colors.ink} name={on ? 'checkmark' : 'add'} size={15} />}
                <Text style={[st.offerText, on && st.offerTextOn]}>{on ? 'Offered' : 'Offer'}</Text>
              </Pressable> : <Ionicons color={colors.faint} name="chevron-forward" size={17} />}
            </SpringPressable>
          </Reanimated.View>;
        })}
        <SpringPressable onPress={() => setEditing('new')} style={st.addRoom}><Ionicons color={colors.ink} name="add" size={17} /><Text style={st.addRoomText}>Add a room</Text></SpringPressable>
      </View>}
    <RoomEditorSheet
      onClose={() => setEditing(null)}
      onDeleted={(room) => { library.remove(room); setEditing(null); onRoomsChanged?.(); }}
      onSaved={(room) => {
        const isNew = editing === 'new';
        library.upsert(room); setEditing(null); onRoomsChanged?.();
        // A room made from inside a Stayover is almost always meant for it.
        // Through toggle() so the busy guard covers it: a concurrent Offer tap would rebuild the set without this room.
        if (isNew && offered && !offered.includes(room.id)) void toggle(room);
      }}
      room={editing === 'new' ? null : editing}
      visible={editing !== null}
    />
  </CrashPadSheet>;
}

const st = StyleSheet.create({
  dim: { opacity: .4 },
  intro: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, lineHeight: 17, marginTop: 4, marginBottom: 14 },
  hint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10, lineHeight: 15 },
  failed: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 9, letterSpacing: 1.4, marginTop: 20, marginBottom: 8 },
  photoWrap: { aspectRatio: 4 / 3, maxHeight: 260, borderRadius: 22, overflow: 'hidden', backgroundColor: colors.surface, marginTop: 10 },
  photoShade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '45%' },
  photoActions: { position: 'absolute', left: 10, right: 10, bottom: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  photoButton: { minHeight: 34, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.94)', paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  photoButtonText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10.5 },
  photoEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, borderRadius: 22, borderWidth: 1, borderStyle: 'dashed', borderColor: '#D5D5D0' },
  photoEmptyIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  photoEmptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, marginTop: 10 },
  photoEmptyBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, textAlign: 'center', marginTop: 3 },
  photoEmptyActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  photoChip: { minHeight: 38, borderRadius: 13, backgroundColor: colors.canvas, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  photoChipText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  nameInput: { minHeight: 50, borderBottomWidth: 1, borderBottomColor: colors.ink, color: colors.ink, fontFamily: fonts.medium, fontSize: 17, paddingVertical: 8 },
  beds: { gap: 6 },
  bedRow: { minHeight: 54, borderRadius: 16, backgroundColor: colors.surface, paddingLeft: 8, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 10 },
  bedIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.canvas, alignItems: 'center', justifyContent: 'center' },
  bedName: { flex: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 12.5 },
  addBedsTrack: { marginTop: 8, marginHorizontal: -22 },
  addBeds: { paddingHorizontal: 22, gap: 6 },
  addBed: { minHeight: 36, borderRadius: 12, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  addBedText: { color: colors.ink, fontFamily: fonts.medium, fontSize: 11 },
  sleepsRow: { minHeight: 64, borderRadius: 18, borderWidth: 1, borderColor: colors.line, paddingLeft: 16, paddingRight: 8, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  sleepsTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 13, backgroundColor: colors.canvas, padding: 3 },
  stepperLarge: { backgroundColor: colors.surface },
  stepButton: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  stepPressed: { backgroundColor: colors.surfacePressed },
  stepValue: { minWidth: 24, textAlign: 'center', color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  stepValueLarge: { minWidth: 30, fontSize: 16 },
  field: { minHeight: 52, borderRadius: 16, backgroundColor: colors.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  fieldMulti: { alignItems: 'flex-start', paddingVertical: 4 },
  fieldText: { flex: 1, minHeight: 50, color: colors.ink, fontFamily: fonts.medium, fontSize: 13, paddingVertical: 12 },
  fieldTextMulti: { minHeight: 64, maxHeight: 150, textAlignVertical: 'top' },
  delete: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 16 },
  deleteText: { color: '#B3261E', fontFamily: fonts.semibold, fontSize: 12 },
  save: { minHeight: 56, borderRadius: 19, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  saveText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 13 },
  picker: { gap: 8 },
  pickerLoading: { minHeight: 80, alignItems: 'center', justifyContent: 'center' },
  pickRow: { minHeight: 64, borderRadius: 18, borderWidth: 1, borderColor: colors.line, paddingLeft: 8, paddingRight: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pickRowOn: { borderColor: colors.ink, backgroundColor: colors.surface },
  pickCopy: { flex: 1, minWidth: 0 },
  pickName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  pickMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, marginTop: 2 },
  pickFaint: { color: colors.faint, fontFamily: fonts.regular, fontSize: 10, marginTop: 2 },
  pickEdit: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: '#D5D5D0', alignItems: 'center', justifyContent: 'center' },
  checkOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  addRoom: { minHeight: 50, borderRadius: 17, borderWidth: 1, borderStyle: 'dashed', borderColor: '#CFCFC9', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addRoomText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  empty: { minHeight: 92, borderRadius: 22, borderWidth: 1, borderStyle: 'dashed', borderColor: '#CFCFC9', paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  emptyCompact: { minHeight: 76 },
  emptyIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  emptyBody: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10.5, lineHeight: 15, marginTop: 3 },
  library: { gap: 8 },
  libraryRow: { minHeight: 76, borderRadius: 20, backgroundColor: colors.surface, paddingLeft: 8, paddingRight: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 12 },
  offer: { minHeight: 34, borderRadius: 12, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.canvas, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 4 },
  offerOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  offerText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 10.5 },
  offerTextOn: { color: colors.inverse },
});
