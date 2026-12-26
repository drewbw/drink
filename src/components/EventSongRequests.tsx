import { Ionicons } from '@expo/vector-icons';
import { useRef, useState, type MutableRefObject } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated from 'react-native-reanimated';
import { PaperPlaneGlyph, PaperPlaneRipple, usePaperPlane } from './PaperPlane';
import { AppAlert as Alert } from '../lib/dialogs';
import { handleSongRequest, openSongInSpotify, requestSong, useSongRequests, withdrawSongRequest, type SongRequest } from '../lib/eventMusic';
import { FLOATING_HOST, FLOATING_SHEET, sheetGap } from '../lib/floatingSheet';
import { colors, fonts } from '../theme';
import { Entrance, SpringPressable } from './Motion';
import { ProfileAvatar } from './ProfileAvatar';
import { SheetGrip, SmoothModal } from './SmoothModal';
import { useKeyboardInset } from './useKeyboardInset';

type Person = { user_id: string | null; name: string; avatar_url?: string | null };

type Props = {
  eventId: string;
  people: Person[];
  viewerId: string | null;
  /** This phone is playing the event's music: it works through the requests. */
  dj: boolean;
  djName: string | null;
  sourcePackage: string | null;
};

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
const ago = (iso: string) => {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
};

/** "Request a song": a small pill under the music card, and the sheet it opens. */
export function SongRequestPill({ eventId, people, viewerId, dj, djName, sourcePackage }: Props) {
  const { requests, setRequests } = useSongRequests(eventId);
  const [open, setOpen] = useState(false);
  const waiting = requests.filter((request) => request.status === 'pending').length;
  const loud = dj && waiting > 0;
  return <>
    <SpringPressable accessibilityLabel={loud ? `${waiting} song ${waiting === 1 ? 'request' : 'requests'}` : 'Request a song'} accessibilityRole="button" containerStyle={s.pillWrap} onPress={() => setOpen(true)} scaleTo={.94} style={[s.pill, loud && s.pillLoud]}>
      <View style={[s.pillIcon, loud && s.pillIconLoud]}><Ionicons color={loud ? colors.ink : colors.inverse} name={loud ? 'list' : 'add'} size={14} /></View>
      <Text style={[s.pillText, loud && s.pillTextLoud]}>{loud ? `${waiting} song ${waiting === 1 ? 'request' : 'requests'}` : 'Request a song'}</Text>
      {!loud && waiting ? <View style={s.count}><Text style={s.countText}>{waiting}</Text></View> : null}
    </SpringPressable>
    <SongRequestSheet
      dj={dj} djName={djName} eventId={eventId} onClose={() => setOpen(false)} people={people} requests={requests}
      setRequests={setRequests} sourcePackage={sourcePackage} viewerId={viewerId} visible={open}
    />
  </>;
}

function SongRequestSheet({ visible, onClose, eventId, people, viewerId, dj, djName, requests, setRequests }: Props & {
  visible: boolean; onClose: () => void; requests: SongRequest[]; setRequests: (update: (current: SongRequest[]) => SongRequest[]) => void;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const [song, setSong] = useState('');
  const valid = song.trim().length > 0;
  const plane = useRef<(() => void) | null>(null);

  const send = async () => {
    try { await requestSong(eventId, song); setSong(''); return true; }
    catch (error) { Alert.alert('Song request', error instanceof Error ? error.message : 'Couldn’t send that request.'); return false; }
  };
  // Handled straight away on screen; the live update confirms it (or puts it back if it failed).
  const mark = (request: SongRequest, status: 'queued' | 'skipped') => {
    setRequests((current) => current.map((item) => item.id === request.id ? { ...item, status, handled_at: new Date().toISOString() } : item));
    void handleSongRequest(request.id, status).catch((error: unknown) => {
      setRequests((current) => current.map((item) => item.id === request.id ? request : item));
      Alert.alert('Song request', error instanceof Error ? error.message : 'Couldn’t update that request.');
    });
  };
  const withdraw = (request: SongRequest) => {
    setRequests((current) => current.filter((item) => item.id !== request.id));
    void withdrawSongRequest(request.id).catch(() => setRequests((current) => [...current, request]));
  };

  const recent = requests.filter((request) => request.status === 'pending' || Date.now() - new Date(request.handled_at ?? request.created_at).getTime() < 3 * 3_600_000);
  return <SmoothModal motion="sheet" onRequestClose={onClose} scrimColor={colors.scrim} statusBarTranslucent visible={visible}>
    <View style={[s.host, { paddingBottom: keyboard }]}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={StyleSheet.absoluteFill} />
      <View accessibilityViewIsModal style={[s.sheet, { marginBottom: sheetGap(insets.bottom, keyboard) }]}>
        <SheetGrip style={s.grip} />
        <Text accessibilityRole="header" style={s.title}>Request a song</Text>
        <Text style={s.sub}>{dj ? 'Tap a song to open it in Spotify and add it to your queue, then tick it off.' : djName ? `Your request goes to ${djName}, who’s playing the music.` : 'Your request goes to whoever’s playing the music.'}</Text>

        <View style={s.inputRow}>
          <TextInput
            accessibilityLabel="Song and artist" autoCapitalize="words" autoCorrect={false} maxLength={160}
            onChangeText={setSong} onSubmitEditing={() => { plane.current?.(); }} placeholder="Song and artist" placeholderTextColor={colors.faint}
            returnKeyType="send" style={s.input} submitBehavior="submit" value={song}
          />
          <PaperPlaneSend enabled={valid} launch={plane} onSend={send} />
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" style={s.list} contentContainerStyle={s.listContent}>
          {recent.length ? recent.map((request, index) => {
            const person = people.find((item) => item.user_id === request.requester_id);
            const mine = request.requester_id === viewerId;
            const handled = request.status !== 'pending';
            return <Entrance delay={Math.min(index * 35, 210)} distance={8} key={request.id}>
              <View style={[s.row, request.status === 'skipped' && s.rowSkipped]}>
                <Pressable accessibilityHint="Opens it in Spotify" accessibilityLabel={request.song} accessibilityRole="button" onPress={() => { void openSongInSpotify(request.song); }} style={({ pressed }) => [s.rowTap, pressed && s.rowPressed]}>
                <ProfileAvatar name={person?.name ?? 'Guest'} round size={34} uri={person?.avatar_url ?? null} />
                <View style={s.rowCopy}>
                  <Text numberOfLines={2} style={s.song}>{request.song}</Text>
                  <Text numberOfLines={1} style={s.meta}>
                    {mine ? 'You' : firstName(person?.name ?? 'Someone')} · {request.status === 'queued' ? 'Queued' : request.status === 'skipped' ? 'Passed' : ago(request.created_at)}
                  </Text>
                </View>
                </Pressable>
                {handled ? <Ionicons color={request.status === 'queued' ? '#1E9E55' : colors.faint} name={request.status === 'queued' ? 'checkmark-circle' : 'remove-circle-outline'} size={22} />
                  : dj ? <View style={s.actions}>
                    <SpringPressable accessibilityLabel={`Mark ${request.song} as queued`} accessibilityRole="button" hitSlop={4} onPress={() => mark(request, 'queued')} scaleTo={.88} style={[s.action, s.actionGo]}>
                      <Ionicons color={colors.inverse} name="checkmark" size={17} />
                    </SpringPressable>
                    <SpringPressable accessibilityLabel={`Pass on ${request.song}`} accessibilityRole="button" hitSlop={4} onPress={() => mark(request, 'skipped')} scaleTo={.88} style={s.action}>
                      <Ionicons color={colors.muted} name="close" size={17} />
                    </SpringPressable>
                  </View>
                  : mine ? <Pressable accessibilityRole="button" hitSlop={8} onPress={() => withdraw(request)} style={s.undo}><Text style={s.undoText}>Undo</Text></Pressable>
                  : null}
              </View>
            </Entrance>;
          }) : <View style={s.empty}>
            <Ionicons color={colors.faint} name="musical-notes-outline" size={26} />
            <Text style={s.emptyText}>No requests yet. Be the first.</Text>
          </View>}
        </ScrollView>
      </View>
    </View>
  </SmoothModal>;
}

/** The send button: the shared paper plane, which takes off when a song is requested. */
function PaperPlaneSend({ enabled, onSend, launch }: { enabled: boolean; onSend: () => Promise<boolean>; launch: MutableRefObject<(() => void) | null> }) {
  const plane = usePaperPlane();
  const [flying, setFlying] = useState(false);
  const busy = useRef(false);
  const go = async () => {
    if (busy.current || !enabled) return;
    busy.current = true;
    setFlying(true);
    plane.takeOff();
    const ok = await onSend();
    await plane.land(ok);
    busy.current = false;
    setFlying(false);
  };
  launch.current = () => { void go(); };
  return <View style={s.sendWrap}>
    <PaperPlaneRipple color={colors.ink} diameter={52} plane={plane} />
    <Reanimated.View style={plane.styles.squash}>
      <Pressable accessibilityLabel="Send request" accessibilityRole="button" accessibilityState={{ disabled: !enabled && !flying, busy: flying }}
        disabled={(!enabled && !flying) || flying} onPress={() => { void go(); }} style={[s.send, !enabled && !flying && s.sendOff]}>
        <PaperPlaneGlyph color={colors.inverse} plane={plane} />
      </Pressable>
    </Reanimated.View>
  </View>;
}

const s = StyleSheet.create({
  pillWrap: { alignSelf: 'flex-start', marginTop: 10 },
  pill: { height: 38, borderRadius: 19, paddingLeft: 6, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface },
  pillLoud: { backgroundColor: colors.ink },
  pillIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  pillIconLoud: { backgroundColor: colors.inverse },
  pillText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  pillTextLoud: { color: colors.inverse },
  count: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  countText: { color: colors.inverse, fontFamily: fonts.bold, fontSize: 10 },
  host: FLOATING_HOST,
  sheet: { ...FLOATING_SHEET, paddingHorizontal: 22, paddingTop: 10, paddingBottom: 20, backgroundColor: colors.canvas },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#D9D9D3', marginBottom: 18 },
  title: { color: colors.ink, fontFamily: fonts.medium, fontSize: 27, letterSpacing: -.9 },
  sub: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 18, marginTop: 6 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  input: { flex: 1, height: 52, borderRadius: 26, paddingHorizontal: 20, backgroundColor: colors.surface, color: colors.ink, fontFamily: fonts.medium, fontSize: 15 },
  send: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: .3 },
  sendWrap: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  list: { maxHeight: 340, marginTop: 14 },
  listContent: { paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 12 },
  rowSkipped: { opacity: .45 },
  rowTap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowPressed: { opacity: .6 },
  rowCopy: { flex: 1 },
  song: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 14 },
  meta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 11, marginTop: 2 },
  actions: { flexDirection: 'row', gap: 6 },
  action: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  actionGo: { backgroundColor: colors.ink },
  undo: { paddingHorizontal: 12, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  undoText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 12 },
  empty: { alignItems: 'center', paddingVertical: 26, gap: 8 },
  emptyText: { color: colors.muted, fontFamily: fonts.medium, fontSize: 13 },
});
