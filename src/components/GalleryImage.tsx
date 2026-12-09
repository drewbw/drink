import { useCallback, useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { refreshEventPhotoUrl, type EventPhoto } from '../lib/gallery';
import { colors, fonts } from '../theme';

export function GalleryImage({ photo, style, contain = false }: { photo: EventPhoto; style?: StyleProp<ViewStyle>; contain?: boolean }) {
  const [uri, setUri] = useState(photo.signed_url);
  const [failed, setFailed] = useState(!photo.signed_url);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const automatic = useRef(false);
  const busy = useRef(false);
  const epoch = useRef(0);
  useEffect(() => { epoch.current++; automatic.current = false; busy.current = false; setRetrying(false); setAttempt(0); setUri(photo.signed_url); setFailed(!photo.signed_url); return () => { epoch.current++; }; }, [photo.id, photo.signed_url]);
  const retry = useCallback(async () => {
    if (busy.current) return;
    busy.current = true; setRetrying(true);
    const version = epoch.current;
    try { const next = await refreshEventPhotoUrl(photo); if (epoch.current === version) { setUri(next); setFailed(false); setAttempt((value) => value + 1); } }
    catch { if (epoch.current === version) setFailed(true); }
    finally { if (epoch.current === version) { busy.current = false; setRetrying(false); } }
  }, [photo]);
  // Cached by photo id, so a fresh signed URL on refresh reuses the decoded image instead of blanking it.
  return <View style={[styles.frame, style]}>
    {uri && !failed ? <Image key={`${photo.id}:${attempt}`} source={{ uri, cacheKey: attempt ? undefined : `event-photo-${photo.id}` }} recyclingKey={photo.id} contentFit={contain ? 'contain' : 'cover'} cachePolicy="memory-disk" style={StyleSheet.absoluteFill} onError={() => { if (!automatic.current) { automatic.current = true; void retry(); } else setFailed(true); }} /> : null}
    {failed ? <Pressable accessibilityRole="button" accessibilityLabel="Retry photo" onPress={() => { automatic.current = true; void retry(); }} style={styles.failure}><Ionicons name="image-outline" size={22} color={colors.muted} /><Text style={styles.label}>Retry photo</Text></Pressable> : null}
    {retrying ? <View style={styles.loading}><ActivityIndicator color={colors.ink} /></View> : null}
  </View>;
}
export function PhotoSelectionMark({ selected }: { selected: boolean }) {
  return <View pointerEvents="none" style={[styles.mark, selected && styles.markOn]}>{selected ? <Ionicons name="checkmark" size={18} color="#FFFFFF" /> : null}</View>;
}
const styles = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: colors.surface, borderRadius: 14 }, failure: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8 }, label: { color: colors.muted, fontFamily: fonts.medium, fontSize: 10 }, loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF44' },
  mark: { position: 'absolute', right: 10, top: 10, width: 27, height: 27, borderRadius: 14, backgroundColor: '#11110F33', borderColor: '#FFFFFF', borderWidth: 2, alignItems: 'center', justifyContent: 'center' }, markOn: { backgroundColor: colors.ink, shadowColor: '#11110F', shadowOffset: { width: 0, height: 2 }, shadowOpacity: .2, shadowRadius: 4, elevation: 3 },
});
