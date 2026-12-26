import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { getSessionUser, supabase } from '../lib/supabase';
import { sendFriendRequest, respondFriendRequest } from '../lib/friends';
import { withTimeout } from '../lib/network';
import { AppAlert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { colors, fonts } from '../theme';
import { WiggleIcon } from './Motion';

type Relationship = { id: string; status: string; requested_by: string };
/** `wide`: the main button of a sheet, dark and full width until there is nothing left to do. */
export function ProfileFriendButton({ profileId, onSignIn, wide = false }: { profileId: string; onSignIn: () => void; wide?: boolean }) {
  const [relationship, setRelationship] = useState<Relationship | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [guest, setGuest] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const epoch = useRef(0);
  const load = useCallback(async () => {
    const version = ++epoch.current;
    setLoading(true); setFailed(false);
    try {
      const { data, error } = await withTimeout(getSessionUser());
      if (error || !data.user || !supabase) throw error ?? new Error('Please sign in again.');
      const user = data.user;
      const result = user.id === profileId || user.is_anonymous ? null : await withTimeout(supabase.from('friendships').select('id,status,requested_by').eq('user_one', [user.id, profileId].sort()[0]).eq('user_two', [user.id, profileId].sort()[1]).maybeSingle());
      if (result?.error) throw result.error;
      if (version === epoch.current) { setViewer(user.id); setGuest(Boolean(user.is_anonymous)); setRelationship(result?.data ?? null); }
    } catch { if (version === epoch.current) setFailed(true); }
    finally { if (version === epoch.current) setLoading(false); }
  }, [profileId]);
  useFocusEffect(useCallback(() => { void load(); return () => { epoch.current++; }; }, [load]));
  const incoming = relationship?.status === 'pending' && relationship.requested_by !== viewer;
  const done = relationship?.status === 'accepted' || (relationship?.status === 'pending' && !incoming);
  const act = async () => {
    if (lock.current) return;
    if (failed) { void load(); return; }
    if (guest) { onSignIn(); return; }
    lock.current = true; setBusy(true);
    const version = epoch.current;
    try {
      const result = await withTimeout(incoming ? respondFriendRequest(relationship!.id, true) : sendFriendRequest(profileId));
      if (version === epoch.current) setRelationship({ id: result.friendship_id, status: result.friendship_status, requested_by: viewer! });
    } catch (error) { AppAlert.alert('Could not update friendship', errorText(error)); }
    // Always release the spinner: a blur mid-request bumps the epoch, and the refocus load never clears `busy`.
    finally { lock.current = false; setBusy(false); }
  };
  if (viewer === profileId) return null;
  const quiet = loading || done;
  const tint = !wide ? colors.muted : quiet ? colors.ink : colors.inverse;
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: loading || busy || done, busy }} disabled={loading || busy || done} onPress={() => void act()} style={({ pressed }) => [styles.button, wide && styles.wide, wide && quiet && styles.wideQuiet, pressed && styles.pressed]}>{loading || busy ? <ActivityIndicator size="small" color={tint} /> : <WiggleIcon name={done ? 'checkmark' : 'person-add-outline'} size={wide ? 17 : 14} color={tint} />}<Text style={[styles.text, wide && styles.wideText, wide && { color: tint }]}>{failed ? 'Retry friend status' : relationship?.status === 'accepted' ? 'Friends' : done ? 'Request sent' : incoming ? 'Accept friend request' : 'Request friend'}</Text></Pressable>;
}
const styles = StyleSheet.create({ button: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 42, paddingHorizontal: 14, borderRadius: 21, borderWidth: 1, borderColor: colors.line, marginTop: 12 }, text: { fontFamily: fonts.medium, fontSize: 10, color: colors.muted }, pressed: { opacity: .6 },
  wide: { alignSelf: 'stretch', justifyContent: 'center', minHeight: 54, borderRadius: 27, borderWidth: 0, backgroundColor: colors.ink, marginTop: 14 }, wideQuiet: { backgroundColor: '#F3F3F3' }, wideText: { fontFamily: fonts.semibold, fontSize: 14 } });
