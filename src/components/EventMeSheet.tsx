import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { LiquidSegmentedControl } from './LiquidSegmentedControl';
import { ProfileAvatar } from './ProfileAvatar';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { ROLE_LABELS, type EventRole } from '../lib/events';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  name: string;
  avatarUrl?: string | null;
  role: EventRole;
  eventTitle: string;
  isOwner: boolean;
  /** Roles can only change while the event is running. */
  canChangeRole: boolean;
  onChangeRole: (role: EventRole) => Promise<{ pending: boolean }>;
  onViewProfile: () => void;
  onSettings: () => void;
  onLeave?: () => void;
};

const ROLE_ORDER: EventRole[] = ['guest', 'bartender', 'host'];
const ROLE_ICONS: Record<EventRole, keyof typeof Ionicons.glyphMap> = { guest: 'person-outline', bartender: 'wine-outline', host: 'key-outline' };

/** Hold your own avatar at an event: who you are here, your role, and the things you can do. */
export function EventMeSheet({ visible, onClose, name, avatarUrl, role, eventTitle, isOwner, canChangeRole, onChangeRole, onViewProfile, onSettings, onLeave }: Props) {
  const insets = useSafeAreaInsets();
  const [selected, setSelected] = useState<EventRole>(role);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'pending' | 'error'; text: string } | null>(null);
  useEffect(() => { if (visible) setNote(null); }, [visible]);
  useEffect(() => { setSelected(role); }, [role]);

  const pick = async (next: EventRole) => {
    // While a change is in flight, a second tap must not move the selector to a role nobody asked for.
    if (busy) return;
    if (next === role) { setSelected(next); return; }
    setSelected(next); setBusy(true); setNote(null);
    try {
      const result = await onChangeRole(next);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      if (result.pending) { setSelected(role); setNote({ tone: 'pending', text: `Request sent. The bar team will review you becoming a ${ROLE_LABELS[next].singular.toLowerCase()}.` }); }
      else setNote({ tone: 'ok', text: `You’re now a ${ROLE_LABELS[next].singular.toLowerCase()} at this event.` });
    } catch (error) {
      setSelected(role);
      setNote({ tone: 'error', text: error instanceof Error ? error.message : 'Your role couldn’t be changed. Try again.' });
    } finally { setBusy(false); }
  };

  const hint = role === 'guest' && !isOwner ? 'New to the bar team here? A host approves it. If you were on it before, you go straight back.' : 'Switch any time. Your role changes straight away.';

  return <SmoothModal motion="sheet" scrimColor={colors.scrim} onRequestClose={onClose} statusBarTranslucent visible={visible}>
    <View style={s.host}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { marginBottom: sheetGap(insets.bottom) }]}>
        <SheetGrip style={s.grip} />
        <View style={s.identity}>
          <ProfileAvatar name={name} uri={avatarUrl} size={60} />
          <View style={s.identityCopy}>
            <Text numberOfLines={1} style={s.name}>{name}</Text>
            <View style={s.roleLine}>
              <View style={s.rolePill}><Ionicons name={ROLE_ICONS[role]} size={12} color={colors.inverse} /><Text style={s.rolePillText}>{ROLE_LABELS[role].singular}{isOwner ? ' · Owner' : ''}</Text></View>
              <Text numberOfLines={1} style={s.eventTitle}>{eventTitle}</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={onClose} style={s.close}><Ionicons name="close" size={20} color={colors.ink} /></Pressable>
        </View>

        {canChangeRole ? <View style={s.section}>
          <View style={s.sectionHead}><Text style={s.sectionTitle}>Your role</Text>{busy ? <ActivityIndicator size="small" color={colors.ink} /> : null}</View>
          <LiquidSegmentedControl accessibilityLabel="Your role at this event" disabled={busy} height={52} fontSize={12} iconSize={16}
            options={ROLE_ORDER.map((value) => ({ value, label: ROLE_LABELS[value].singular, icon: ROLE_ICONS[value] }))}
            value={selected} onChange={(next) => void pick(next)} />
          {note ? <Reanimated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(160)} style={[s.note, note.tone === 'error' && s.noteError]}>
            <Ionicons name={note.tone === 'ok' ? 'checkmark-circle' : note.tone === 'pending' ? 'time-outline' : 'alert-circle-outline'} size={16} color={note.tone === 'error' ? '#B3261E' : colors.ink} />
            <Text style={s.noteText}>{note.text}</Text>
          </Reanimated.View> : <Text style={s.hint}>{hint}</Text>}
        </View> : null}

        <View style={s.list}>
          <Row icon="person-circle-outline" title="View your profile" detail="Your stats, rank and badge" onPress={() => { onClose(); onViewProfile(); }} />
          <Row icon="settings-outline" title="Settings" detail="Notifications, sounds and privacy" onPress={() => { onClose(); onSettings(); }} />
          {onLeave ? <Row icon="exit-outline" title="Leave event" detail="You can rejoin with the invite" danger onPress={() => { onClose(); onLeave(); }} /> : null}
        </View>
      </View>
    </View>
  </SmoothModal>;
}

function Row({ icon, title, detail, danger, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; detail: string; danger?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [s.row, pressed && s.rowPressed]}>
    <View style={[s.rowIcon, danger && s.rowIconDanger]}><Ionicons name={icon} size={19} color={danger ? '#B3261E' : colors.ink} /></View>
    <View style={s.rowCopy}><Text style={[s.rowTitle, danger && s.rowTitleDanger]}>{title}</Text><Text style={s.rowDetail}>{detail}</Text></View>
    <Ionicons name="chevron-forward" size={16} color={colors.faint} />
  </Pressable>;
}

const s = StyleSheet.create({
  host: FLOATING_HOST,
  sheet: { ...FLOATING_SHEET, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 16 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  identityCopy: { flex: 1, minWidth: 0 },
  name: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 21, letterSpacing: -.6 },
  roleLine: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  rolePill: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.ink },
  rolePillText: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 11 },
  eventTitle: { flexShrink: 1, color: colors.muted, fontFamily: fonts.regular, fontSize: 12 },
  close: { alignSelf: 'flex-start', width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  section: { marginTop: 22 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  sectionTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13 },
  hint: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 10 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, padding: 12, borderRadius: 14, backgroundColor: colors.surface },
  noteError: { backgroundColor: '#FCECEA' },
  noteText: { flex: 1, color: colors.ink, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17 },
  list: { marginTop: 20, borderRadius: 20, backgroundColor: '#F6F5F0', paddingHorizontal: 6, paddingVertical: 4 },
  row: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, borderRadius: 16 },
  rowPressed: { backgroundColor: '#ECEBE4' },
  rowIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.canvas },
  rowIconDanger: { backgroundColor: '#FCECEA' },
  rowCopy: { flex: 1 },
  rowTitle: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  rowTitleDanger: { color: '#B3261E' },
  rowDetail: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 2 },
});
