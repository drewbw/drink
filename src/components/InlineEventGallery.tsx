import { SmoothModal as Modal } from './SmoothModal';
import { useCallback, useEffect, useRef, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppAlert as Alert } from '../lib/dialogs';
import { deleteEventPhotos, exportEventGallery, getEventPhotos, uploadEventPhoto, type EventPhoto } from '../lib/gallery';
import { errorText } from '../lib/errors';
import { GalleryImage } from './GalleryImage';
import { SelectablePhoto } from './SelectablePhoto';
import Reanimated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { IconButton, SpringPressable, WiggleIcon } from './Motion';
import { colors, fonts } from '../theme';

type Props = { eventId: string; title: string; initialPhotos: EventPhoto[]; userId: string | null; manage: boolean; canUpload: boolean; onCamera: () => void; onUpload?: () => void };
export function InlineEventGallery({ eventId, title, initialPhotos, userId, manage, canUpload, onCamera, onUpload }: Props) {
  const [photos, setPhotos] = useState(initialPhotos);
  const [selected, setSelected] = useState(new Set<string>());
  const [selecting, setSelecting] = useState(false);
  const [preview, setPreview] = useState<EventPhoto | null>(null);
  const [shown, setShown] = useState(18);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [progress, setProgress] = useState('');
  const working = useRef(false);
  const active = useRef(true);
  const version = useRef(0);
  const reload = useCallback(async () => {
    const current = ++version.current;
    try {
      const next = await getEventPhotos(eventId);
      if (!active.current || current !== version.current) return;
      setPhotos(next); setFailed(false);
      setSelected((ids) => new Set([...ids].filter((id) => next.some((photo) => photo.id === id))));
      setPreview((current) => current ? next.find((photo) => photo.id === current.id) ?? null : null);
    } catch { if (active.current && current === version.current) setFailed(true); }
  }, [eventId]);
  const previewIds = initialPhotos.map((photo) => photo.id).join(',');
  useEffect(() => { active.current = true; void reload(); return () => { active.current = false; version.current++; }; }, [reload, previewIds]);
  const toggle = (id: string) => {
    if (working.current) return;
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
    // Selection mode only lasts while something is picked.
    if (!next.size) setSelecting(false);
  };
  const begin = (id: string) => { if (working.current || selecting) return; setSelecting(true); setSelected(new Set([id])); };
  const picked = photos.filter((photo) => selected.has(photo.id));
  const canDelete = picked.length > 0 && picked.every((photo) => manage || photo.uploader_id === userId);
  const save = async (ids?: Set<string>) => {
    if (working.current || (ids && !ids.size)) return;
    working.current = true; setBusy(true);
    try {
      const current = await getEventPhotos(eventId);
      const fresh = ids ? current.filter((photo) => ids.has(photo.id)) : current;
      if (!fresh.length) throw new Error(ids ? 'These photos are no longer available.' : 'No photos are available to download.');
      const total = await exportEventGallery(fresh, title, (done, count) => { if (active.current) setProgress(`Saving ${done} of ${count}`); });
      if (active.current) Alert.alert('Photos saved', `${total} ${total === 1 ? 'photo saved' : 'photos saved'} to your library.`);
    } catch (error) { if (active.current) Alert.alert('Could not save photos', errorText(error)); }
    finally { working.current = false; if (active.current) { setBusy(false); setProgress(''); } }
  };
  const pickPhoto = async () => {
    if (working.current || !canUpload) return;
    working.current = true;
    setBusy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (result.canceled || !active.current) return;
      setProgress('Uploading photo…');
      await uploadEventPhoto(eventId, result.assets[0].uri);
      if (active.current) await reload();
    } catch (error) {
      if (active.current) Alert.alert('Could not upload photo', errorText(error));
    } finally {
      working.current = false;
      if (active.current) { setBusy(false); setProgress(''); }
    }
  };
  const erase = async (targets: EventPhoto[]) => {
    if (working.current) return;
    working.current = true; setBusy(true);
    try { await deleteEventPhotos(eventId, targets); if (active.current) { setSelecting(false); setSelected(new Set()); } }
    catch (error) { if (active.current) Alert.alert('Could not finish deleting', errorText(error)); }
    finally { working.current = false; if (active.current) { setBusy(false); void reload(); } }
  };
  const confirmDelete = (targets: EventPhoto[]) => Alert.alert(`Delete ${targets.length === 1 ? 'photo' : `${targets.length} photos`}?`, 'This removes the originals from the event for everyone.', [{ text: 'Keep photos', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => { void erase(targets); } }]);
  const pendingPreviewAction = useRef<(() => void) | null>(null);
  const afterPreview = (action: () => void) => { pendingPreviewAction.current = action; setPreview(null); };
  return <View>
    <View style={styles.head}><Text style={styles.title}>{selecting ? `${selected.size} selected` : onUpload ? 'Photos' : 'Tonight'}</Text><View style={styles.actions}>
      {canUpload && onUpload && !selecting ? <IconButton accessibilityLabel="Upload photos" name="cloud-upload-outline" color={colors.ink} onPress={onUpload} style={styles.icon} /> : null}
      {photos.length ? selecting ? <IconButton name="close" color={colors.ink} accessibilityLabel="Cancel photo selection" onPress={() => { if (busy) return; setSelecting(false); setSelected(new Set()); }} style={styles.icon} /> : <Pressable accessibilityRole="button" accessibilityLabel="Download all photos" accessibilityState={{ disabled: busy, busy }} disabled={busy} onPress={() => { void save(); }} style={[styles.icon, busy && styles.disabled]}>{busy ? <ActivityIndicator size="small" color={colors.ink} /> : <WiggleIcon name="download-outline" color={colors.ink} size={20} />}</Pressable> : null}
      {canUpload && !selecting ? <SpringPressable accessibilityRole="button" accessibilityLabel="Take photo" accessibilityHint="Hold to choose from your photos"
        accessibilityActions={[{ name: 'pickPhoto', label: 'Choose from photos' }]}
        onAccessibilityAction={({ nativeEvent }) => { if (nativeEvent.actionName === 'pickPhoto') void pickPhoto(); }}
        containerStyle={styles.cameraWrap} disabled={busy} delayLongPress={550} onLongPress={() => {
          void Haptics.selectionAsync().catch(() => undefined);
          void pickPhoto();
        }} onPress={onCamera} scaleTo={.9} style={styles.camera}><WiggleIcon color={colors.inverse} name="camera" size={18} /></SpringPressable> : null}
      {selecting ? <Pressable accessibilityRole="button" accessibilityLabel="Select all photos" disabled={busy} onPress={() => setSelected(new Set(photos.map((photo) => photo.id)))} style={styles.textButton}><Text style={styles.actionText}>Select all</Text></Pressable> : null}
    </View></View>
    {busy && !selecting ? <Text accessibilityLiveRegion="polite" style={styles.meta}>{progress || 'Preparing photos…'}</Text> : null}
    {failed ? <Pressable accessibilityRole="button" onPress={() => { void reload(); }} style={styles.retry}><Text style={styles.meta}>Photos couldn’t refresh. Tap to retry.</Text></Pressable> : null}
    <View style={styles.grid}>{photos.slice(0, shown).map((photo, index) => <SelectablePhoto key={photo.id} photo={photo} index={index} label={`Event photo ${index + 1}`} selecting={selecting} selected={selected.has(photo.id)} disabled={busy} onLongPress={() => begin(photo.id)} onPress={() => selecting ? toggle(photo.id) : setPreview(photo)} style={styles.photoTarget} />)}</View>
    {!photos.length && !failed ? <View style={styles.empty}><WiggleIcon name="images-outline" size={25} color={colors.muted} /><Text style={styles.meta}>No moments yet</Text></View> : null}
    {photos.length > shown ? <Pressable accessibilityRole="button" onPress={() => setShown((value) => value + 18)} style={styles.more}><Text style={styles.actionText}>Show more photos</Text></Pressable> : null}
    {selecting ? <Reanimated.View entering={FadeInDown.springify().damping(18)} exiting={FadeOutDown.duration(180)} style={styles.footer}><Pressable accessibilityRole="button" accessibilityLabel="Save selected photos" disabled={busy || !picked.length} onPress={() => { void save(new Set(selected)); }} style={[styles.save, (!picked.length || busy) && styles.disabled]}><Text style={styles.saveText}>{busy ? progress || 'Working…' : `Save ${picked.length || ''} ${picked.length === 1 ? 'photo' : 'photos'}`}</Text></Pressable>{canDelete ? <IconButton name="trash-outline" color="#A44137" accessibilityLabel="Delete selected photos" onPress={() => { if (!busy) confirmDelete(picked); }} style={styles.icon} /> : null}</Reanimated.View> : null}
    <Modal motion="popup" onDismiss={() => { const action = pendingPreviewAction.current; pendingPreviewAction.current = null; if (active.current) action?.(); }} visible={Boolean(preview)} transparent animationType="fade" onRequestClose={() => setPreview(null)}><SafeAreaView style={styles.viewer}><View style={[styles.head, styles.viewerBar]}><Text style={styles.viewerTitle}>{title}{preview && photos.length > 1 ? `  ·  ${photos.findIndex((photo) => photo.id === preview.id) + 1} of ${photos.length}` : ''}</Text><IconButton name="close" color="#FFFFFF" accessibilityLabel="Close photo" onPress={() => setPreview(null)} style={styles.icon} /></View>{preview ? <PhotoPager photos={photos} startId={preview.id} onChange={setPreview} /> : null}<View style={[styles.footer, styles.viewerBar]}><Pressable accessibilityRole="button" onPress={() => { const photo = preview; if (photo) afterPreview(() => { void save(new Set([photo.id])); }); }} style={styles.save}><Text style={styles.saveText}>Save photo</Text></Pressable>{preview && (manage || preview.uploader_id === userId) ? <IconButton name="trash-outline" color="#FFFFFF" accessibilityLabel="Delete photo" onPress={() => { const photo = preview; afterPreview(() => confirmDelete([photo])); }} style={styles.icon} /> : null}</View></SafeAreaView></Modal>
  </View>;
}
// Full-bleed, edge-to-edge photo pager: swipe left/right through every photo in the gallery.
function PhotoPager({ photos, startId, onChange }: { photos: EventPhoto[]; startId: string; onChange: (photo: EventPhoto) => void }) {
  const { width } = useWindowDimensions();
  const [start] = useState(() => Math.max(0, photos.findIndex((photo) => photo.id === startId)));
  return <FlatList
    style={styles.pager}
    data={photos}
    keyExtractor={(photo) => photo.id}
    horizontal
    pagingEnabled
    showsHorizontalScrollIndicator={false}
    initialScrollIndex={start}
    getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
    initialNumToRender={3}
    windowSize={3}
    maxToRenderPerBatch={2}
    onMomentumScrollEnd={(event) => { const photo = photos[Math.round(event.nativeEvent.contentOffset.x / width)]; if (photo && photo.id !== startId) onChange(photo); }}
    renderItem={({ item }) => <View style={{ width, flex: 1 }}><GalleryImage photo={item} contain style={styles.large} /></View>}
  />;
}
const styles = StyleSheet.create({
  upload:{minHeight:38,paddingHorizontal:10,borderRadius:12,backgroundColor:colors.surface,flexDirection:'row',alignItems:'center',gap:5},uploadText:{fontFamily:fonts.medium,fontSize:10,color:colors.ink},
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 12, gap: 8 }, title: { flexShrink: 1, color: colors.ink, fontFamily: fonts.semibold, fontSize: 17 }, actions: { flexDirection: 'row', alignItems: 'center', gap: 4 }, icon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, textButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 }, actionText: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 11 },
  cameraWrap: { alignSelf: 'auto' }, camera: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 }, photoTarget: { width: '49%', aspectRatio: .88 }, photo: { width: '100%', height: '100%' }, meta: { fontFamily: fonts.regular, color: colors.muted, fontSize: 11 }, retry: { paddingVertical: 16 }, empty: { minHeight: 140, justifyContent: 'center', alignItems: 'center', gap: 10 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 }, save: { flex: 1, minHeight: 48, borderRadius: 15, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, saveText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 12 }, disabled: { opacity: .4 }, more: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  viewer: { flex: 1, backgroundColor: '#000000' }, viewerBar: { paddingHorizontal: 18 }, viewerTitle: { flex: 1, color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 12 }, pager: { flex: 1 }, large: { flex: 1, borderRadius: 0, backgroundColor: '#000000' },
});
