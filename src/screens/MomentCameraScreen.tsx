import { ModalPresence } from '../components/SmoothModal';
import { MomentCameraZoom } from '../components/MomentCameraZoom';
import { MomentFilmPhoto } from '../components/MomentFilmPhoto';
import { MomentUploadProgress } from '../components/MomentUploadProgress';
import { DraftPollLayer, PollEditor, StickerStage } from '../components/MomentPollSticker';
import { isStickerArt } from '../components/MomentStickerArt';
import { DraftStickerLayer, StickerPicker, TextStickerEditor, nextStickerStyle, type StickerChoice } from '../components/MomentStickers';
import { MAX_STICKERS, designKind, newStickerId, timeStickerValue, type MomentSticker } from '../lib/momentStickers';
import { setNavigationBarContrast } from '../lib/systemBars';
import { captureRef } from 'react-native-view-shot';
import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, AppState, BackHandler, Keyboard, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import { randomUUID } from 'expo-crypto';
import { StatusBar } from 'expo-status-bar';
import { File } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { MomentAudience } from '../components/MomentSheets';
import { useKeyboardInset } from '../components/useKeyboardInset';
import { MomentSendCelebration } from '../components/MomentSendCelebration';
import { MomentMedia } from '../components/MomentMedia';
import { PaperPlaneGlyph, PaperPlaneRipple, PaperPlaneStreak, usePaperPlane } from '../components/PaperPlane';
import Reanimated from 'react-native-reanimated';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { AppAlert as Alert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { getFriends, type FriendProfile } from '../lib/friends';
import { getMomentSettings, getMomentSummary, momentLocalKey, publishMoment, rememberMomentDraft, releaseMomentDraftFiles, saveMomentPreferences, type MomentDraft, type MomentSettings } from '../lib/moments';
import { prepareMomentDraft, prepareMomentPhoto, prepareMomentVideo } from '../lib/momentMedia';
import { MOMENT_CAPTIONS } from '../lib/momentDesign';
import { useReducedMotion } from '../lib/motionPreferences';
import { syncMomentWidget } from '../lib/momentWidget';
import { getSessionUser } from '../lib/supabase';
import { withTimeout } from '../lib/network';
import { momentPhotoCrop } from '../lib/momentFraming';
import { boundedMomentSize, momentCameraPictureSize } from '../lib/momentImageBudget';
import { fonts } from '../theme';
import type { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'MomentCamera'>;
export function MomentCameraScreen({ navigation, route }: Props) {
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  // Android resizes the app window for the keyboard. Keep the photograph on its original
  // canvas while the controls move, including when Send is tapped with the keyboard open.
  const fullFrame = useRef({ width: screenWidth, height: screenHeight });
  if (screenWidth !== fullFrame.current.width || screenHeight > fullFrame.current.height) fullFrame.current = { width: screenWidth, height: screenHeight };
  const frameWidth = fullFrame.current.width, frameHeight = fullFrame.current.height;
  const exportSurface = useRef<import('react-native').ViewInstance>(null);
  const [exportPhoto, setExportPhoto] = useState<{ uri: string; width: number; height: number } | null>(null);
  const exportWaiter = useRef<{ resolve: () => void; reject: (error: Error) => void } | null>(null);
  const exportReady = useCallback(() => exportWaiter.current?.resolve(), []);
  const exportFailed = useCallback(() => exportWaiter.current?.reject(new Error('The film photo could not be rendered. Please try again.')), []);
  useEffect(() => () => { exportWaiter.current?.reject(new Error('Camera closed.')); }, []);
  const [photoReady, setPhotoReady] = useState(false);
  const [film, setFilm] = useState(false);
  const imageReady = useCallback(() => setPhotoReady(true), []);
  const imageFailed = useCallback(() => { setPhotoReady(false); Alert.alert('Photo unavailable', 'Retake the photo or choose it again.'); }, []);
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [pictureSize, setPictureSize] = useState<string>();
  const sizeRequest = useRef(0);
  const cameraReady = async () => {
    const request = ++sizeRequest.current;
    const activeCamera = camera.current;
    try {
      const sizes = activeCamera ? await withTimeout(activeCamera.getAvailablePictureSizesAsync(), 5000, 'Camera size selection timed out.') : [];
      const largest = momentCameraPictureSize(sizes ?? []);
      if (mounted.current && request === sizeRequest.current && activeCamera === camera.current) setPictureSize(largest);
    } catch { /* Some cameras do not enumerate sizes; retain their native default. */ }
    finally { if (mounted.current && request === sizeRequest.current && activeCamera === camera.current) setReady(true); }
  };
  const [torch, setTorch] = useState(false);
  const [ready, setReady] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  const [draft, setDraft] = useState<MomentDraft | null>(null);
  const draftRef = useRef<MomentDraft | null>(null);
  const [friends, setFriends] = useState<FriendProfile[]>([]);
  const [settings, setSettings] = useState<MomentSettings | null>(null);
  /** The usual audience (last friends shared with, still eligible), read by drafts made from stale closures. */
  const defaultRecipients = useRef<string[]>([]);
  const [metadataFailed, setMetadataFailed] = useState(false);
  const [restored, setRestored] = useState(false);
  const pickerIntent = useRef(false);
  const sentRef = useRef(false);
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const [sent, setSent] = useState(false);
  const plane = usePaperPlane();
  // Android adds a see-through contrast strip behind 3-button navigation on edge-to-edge apps; over the
  // camera it reads as a tinted gap, so it's switched off while this screen is in front.
  useFocusEffect(useCallback(() => {
    setNavigationBarContrast(false);
    return () => setNavigationBarContrast(true);
  }, []));
  const [sentStreak, setSentStreak] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [captionFocused, setCaptionFocused] = useState(false);
  const flash = useRef(new Animated.Value(0)).current;
  const lastTap = useRef(0);
  const leaving = useRef(false);

  const updateDraft = useCallback((next: MomentDraft | null) => { draftRef.current = next; setDraft(next); }, []);
  // Same rules as the Moments viewer: phone-shaped media (9:16 and taller) fills the screen; anything else is
  // shown whole on ink, between the top bar and the composer. The film filter never changes the framing.
  const [draftAspect, setDraftAspect] = useState<number | null>(null);
  // The poll sticker editor (over the draft).
  const [pollEditing, setPollEditing] = useState(false);
  // While the poll is being dragged, pinched or twisted the controls step aside (and the bin shows).
  const [pollDragging, setPollDragging] = useState(false);
  // The sticker tray, and the text sticker being typed (id null: a new one).
  const [stickerTray, setStickerTray] = useState(false);
  const [textEditing, setTextEditing] = useState<{ id: string | null } | null>(null);
  const setStickers = (change: (items: MomentSticker[]) => MomentSticker[]) => {
    const current = draftRef.current;
    if (current) updateDraft({ ...current, stickers: change(current.stickers ?? []) });
  };
  const addSticker = (sticker: Omit<MomentSticker, 'id' | 'x' | 'y' | 'scale' | 'rotation'>) => {
    if ((draftRef.current?.stickers?.length ?? 0) >= MAX_STICKERS) { Alert.alert('Sticker limit', `You can add up to ${MAX_STICKERS} stickers.`); return; }
    // New stickers land near the middle, nudged a little so a few in a row don't stack exactly.
    const nudge = () => (Math.random() - .5) * .12;
    setStickers((items) => [...items, { ...sticker, id: newStickerId(), x: .5 + nudge(), y: .42 + nudge(), scale: 1, rotation: 0 }]);
  };
  const pickSticker = (choice: StickerChoice) => {
    setStickerTray(false);
    if (choice.kind === 'poll') setPollEditing(true);
    else if (choice.kind === 'text') setTextEditing({ id: null });
    else if (choice.kind === 'time') addSticker({ kind: 'time', value: timeStickerValue(), style: 'light' });
    else if (choice.kind === 'label') addSticker({ kind: 'label', value: choice.value, style: choice.style });
    else addSticker({ kind: 'emoji', value: choice.value, style: '' });
  };
  useEffect(() => { setDraftAspect(draft?.width && draft?.height ? draft.width / draft.height : null); }, [draft?.id, draft?.uri, draft?.width, draft?.height]);
  const [mediaBox, setMediaBox] = useState<{ top: number; height: number } | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hidden = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => { shown.remove(); hidden.remove(); };
  }, []);
  const keyboardInset = useKeyboardInset();
  // Only pad when the system has not already shrunk the window for the keyboard.
  const keyboardPad = Platform.OS === 'android' && screenHeight > frameHeight - 80 ? keyboardInset : 0;
  // The draft composer (and its shade) reaches down over the navigation-bar strip the safe area leaves empty,
  // so no un-tinted band of photo shows below it.
  const bottomInset = useSafeAreaInsets().bottom;
  const fullBleed = !draft || (draftAspect !== null && draftAspect >= .4 && draftAspect <= .62);
  const load = useCallback(async () => {
    setMetadataFailed(false);
    try {
      const [nextFriends, loadedSettings] = await Promise.all([getFriends(), getMomentSettings()]);
      const nextSettings = loadedSettings.timezone_set ? loadedSettings : await saveMomentPreferences({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      if (!mounted.current) return;
      const eligible = nextSettings.eligible_friends ? nextFriends.filter((friend) => nextSettings.eligible_friends!.includes(friend.profile_id)) : nextFriends;
      setFriends(eligible); setSettings(nextSettings);
      const defaults = nextSettings.audience.filter((id) => eligible.some((friend) => friend.profile_id === id));
      defaultRecipients.current = defaults;
      // A draft made before these loaded (Upload from the empty Moments screen, or a share from another app) got
      // nobody and showed "Choose friends": give it the usual audience. Nobody could have been picked by hand yet,
      // since choosing friends waits for these settings.
      const pending = draftRef.current;
      if (pending && pending.audience !== 'everyone' && !pending.recipients.length && defaults.length && !sentRef.current) updateDraft({ ...pending, recipients: defaults });
    } catch { if (mounted.current) setMetadataFailed(true); }
  }, []);
  useEffect(() => {
    let live = true;
    void (async () => {
      const key = await momentLocalKey('draft');
      const cached = await AsyncStorage.getItem(key);
      if (!cached || !live || draftRef.current || busyRef.current) return;
      try {
        const previous = JSON.parse(cached) as MomentDraft;
        if (new File(previous.uri).exists && new File(previous.thumbnail).exists) {
          try {
            const safe = await prepareMomentDraft(previous);
            if (safe !== previous) await rememberMomentDraft(safe);
            if (live && !draftRef.current && !busyRef.current) updateDraft(safe);
          } catch (error) { if (live) Alert.alert('Draft kept', errorText(error)); }
        }
        else await AsyncStorage.removeItem(key);
      } catch { await AsyncStorage.removeItem(key); }
    })().catch(() => undefined).finally(() => { if (live) setRestored(true); });
    return () => { live = false; };
  }, [updateDraft]);
  useEffect(() => {
    mounted.current = true; void load();
    const subscription = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active'); setReady(false);
      // Back from phone Settings: pick up camera access granted there, instead of still asking for it.
      if (state === 'active') void getPermission().catch(() => undefined);
      if (state !== 'active' && draftRef.current && !sentRef.current) void rememberMomentDraft(draftRef.current).catch(() => undefined);
    });
    return () => { mounted.current = false; subscription.remove(); };
  }, [load]);
  useEffect(() => {
    if (!draft || busy || sent) return;
    const timer = setTimeout(() => { void rememberMomentDraft(draft).catch(() => undefined); }, 300);
    return () => clearTimeout(timer);
  }, [draft, busy, sent]);
  useEffect(() => navigation.addListener('beforeRemove', (event) => {
    if (busyRef.current) { event.preventDefault(); return; }
  }), [navigation]);
  const close = useCallback(() => {
    if (busyRef.current || sentRef.current || leaving.current) return;
    const current = draftRef.current;
    if (!current) { navigation.goBack(); return; }
    leaving.current = true;
    void rememberMomentDraft(current).then(() => { if (mounted.current) navigation.goBack(); })
      .catch((error) => { if (mounted.current) Alert.alert('Couldn’t save draft', errorText(error)); })
      .finally(() => { leaving.current = false; });
  }, [navigation]);
  useFocusEffect(useCallback(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (busyRef.current || sentRef.current) return true;
      if (audienceOpen) { setAudienceOpen(false); return true; }
      close(); return true;
    });
    return () => back.remove();
  }, [audienceOpen, close]));
  const lock = () => { if (busyRef.current) return false; busyRef.current = true; setBusy(true); return true; };
  const unlock = () => { busyRef.current = false; if (mounted.current) setBusy(false); };
  const prepare = async (uri: string, video = false, mime?: string, frame?: { width: number; height: number; aspect: number }) => {
    setPhotoReady(false);
    const media = video ? await prepareMomentVideo(uri, mime) : await prepareMomentPhoto(uri, frame);
    if (!mounted.current) return;
    const ownerId = (await getSessionUser()).data.user?.id;
    if (!mounted.current) return;
    if (!ownerId) throw new Error('Sign in again to upload a moment. Your current draft has been kept.');
    const next: MomentDraft = { ...media, ownerId, id: randomUUID(), preset: 'custom', caption: '', audience: 'friends', film: !video && film, recipients: defaultRecipients.current };
    updateDraft(next);
    const saved = await rememberMomentDraft(next);
    // Saving only pins the files; keep anything set on the draft meanwhile (the audience, once settings load).
    const latest = draftRef.current;
    if (saved && mounted.current) updateDraft(latest?.id === saved.id ? { ...latest, uri: saved.uri, thumbnail: saved.thumbnail, sourceUri: saved.sourceUri, sourceThumbnail: saved.sourceThumbnail } : saved);
  };
  const capture = async () => {
    if (!ready || !camera.current || !lock()) return;
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      if (!reduced) { flash.setValue(.75); Animated.timing(flash, { toValue: 0, duration: 140, useNativeDriver: true }).start(); }
      const photo = await withTimeout(camera.current.takePictureAsync({ quality: .9, exif: false, shutterSound: true }), 20000, 'The camera took too long. Please try again.');
      if (!photo?.uri) throw new Error('The camera didn’t capture a photo. Try again.');
      await prepare(photo.uri, false, undefined, { width: photo.width, height: photo.height, aspect: frameWidth / frameHeight });
    } catch (error) { if (mounted.current) Alert.alert('Couldn’t capture', errorText(error)); }
    finally { unlock(); }
  };
  const pick = async () => {
    if (!lock()) return;
    setProgress(0);
    try {
      const response = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images', 'videos'], quality: .9, allowsMultipleSelection: false, videoMaxDuration: 30, exif: false });
      if (!response.canceled && response.assets[0]) { const asset = response.assets[0]; await prepare(asset.uri, asset.type === 'video', asset.mimeType ?? undefined); }
    } catch (error) { if (mounted.current) Alert.alert('Couldn’t open media', errorText(error)); }
    finally { unlock(); }
  };
  const pickerAction = useRef(pick); pickerAction.current = pick;
  // Something shared from another app: open it straight into the draft, waiting for send.
  const sharedHandled = useRef<string | null>(null);
  const shared = route?.params?.shared;
  useEffect(() => {
    if (!shared || !restored || sharedHandled.current === shared.uri) return;
    sharedHandled.current = shared.uri;
    let cancelled = false;
    const open = async () => {
      // Busy (e.g. uploading): try again shortly rather than dropping the share.
      if (!lock()) { setTimeout(() => { if (!cancelled && mounted.current) void open(); }, 700); return; }
      try { await prepare(shared.uri, shared.kind === 'video', shared.mimeType); }
      catch (error) { if (mounted.current) Alert.alert('Couldn’t open what you shared', errorText(error)); }
      finally { unlock(); }
    };
    // Never silently overwrite an unsent moment.
    if (draftRef.current) Alert.alert('Replace your draft?', 'You have an unsent moment. Replace it with what you shared?', [
      { text: 'Keep draft', style: 'cancel' },
      { text: 'Replace', style: 'destructive', onPress: () => void open() },
    ]);
    else void open();
    return () => { cancelled = true; };
    // prepare/lock are stable enough per render; the share is handled exactly once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared?.uri, restored]);
  useEffect(() => {
    if (!route?.params?.pick || !focused || !restored || pickerIntent.current) return;
    let canceled = false;
    const open = () => {
      if (canceled || pickerIntent.current || busyRef.current) return;
      pickerIntent.current = true;
      void pickerAction.current();
    };
    // Present the system picker after the native screen transition. A restored draft
    // remains safe when the user cancels, and account settings cannot block picking.
    const remove = navigation.addListener?.('transitionEnd', (event) => { if (!event.data.closing) open(); });
    const timer = setTimeout(open, 350);
    return () => { canceled = true; clearTimeout(timer); remove?.(); };
  }, [route?.params?.pick, focused, restored, navigation]);
  const retake = async () => {
    if (busyRef.current) return;
    const discarded = draftRef.current;
    updateDraft(null); setReady(false); setTorch(false);
    await rememberMomentDraft(null, discarded?.ownerId).catch(() => undefined);
    if (discarded) {
      const { deleteMoment } = await import('../lib/moments');
      // The server may already know this upload after a network interruption.
      void deleteMoment(discarded.id).catch(() => undefined);
    }
  };
  const send = async () => {
    let current = draftRef.current;
    if (!current || !settings) return;
    if (current.audience !== 'everyone' && !current.recipients.length) { setAudienceOpen(true); return; }
    if (current.kind === 'photo' && !photoReady) return;
    if (!lock()) return;
    plane.takeOff('swipe');
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setProgress(.03);
    try {
      current = await prepareMomentDraft(current);
      updateDraft(current);
      if (current.kind === 'photo' && current.film && !current.filterApplied) {
        // Export the photo-only filter at the bounded upload resolution.
        // Huge sensor images never become full-size SVG render targets.
        const dimensions = current.width && current.height ? { width: current.width, height: current.height } : await new Promise<{ width: number; height: number }>((resolve, reject) => {
          import('react-native').then(({ Image }) => Image.getSize(current!.uri, (width, height) => resolve({ width, height }), reject)).catch(reject);
        });
        if (!mounted.current) throw new Error('Camera closed.');
        const bounded = boundedMomentSize(dimensions.width, dimensions.height);
        // Export exactly what the preview shows: phone-shaped photos at the screen's crop, anything else whole.
        const photoAspect = dimensions.width / dimensions.height;
        const exportAspect = photoAspect >= .4 && photoAspect <= .62 ? frameWidth / frameHeight : photoAspect;
        const crop = momentPhotoCrop(bounded.width, bounded.height, exportAspect);
        let timer: ReturnType<typeof setTimeout> | undefined;
        let uri: string;
        try {
          const rendered = new Promise<void>((resolve, reject) => {
            exportWaiter.current = { resolve, reject };
            timer = setTimeout(() => reject(new Error('The film photo took too long to load. Please retry.')), 20000);
          });
          setExportPhoto({ uri: current.sourceUri ?? current.uri, width: crop.width, height: crop.height });
          await rendered;
          // onLoad marks decoded resources; allow the native drawing pass to finish.
          await withTimeout(new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))), 3000, 'Bring drink2 to the foreground and retry.');
          uri = await withTimeout(captureRef(exportSurface, { format: 'jpg', quality: .9, width: crop.width, height: crop.height, result: 'tmpfile' }), 15000, 'The film photo took too long to render. Please retry.');
        } finally {
          clearTimeout(timer); exportWaiter.current = null;
          if (mounted.current) setExportPhoto(null);
        }
        try {
          const filtered = await prepareMomentPhoto(uri);
          current = { ...current, ...filtered, sourceUri: current.uri, sourceThumbnail: current.thumbnail, filterApplied: true };
          updateDraft(current);
        } finally { try { const temporary = new File(uri); if (temporary.exists) temporary.delete(); } catch { /* The OS also clears capture cache. */ } }
      }
      current = await rememberMomentDraft(current) ?? current;
      updateDraft(current);
      await publishMoment(current, (value) => { if (mounted.current) setProgress(value); });
      sentRef.current = true;
      await rememberMomentDraft(null, current.ownerId, true).catch(() => undefined);
      if (!mounted.current) return;
      void plane.land(true, { holdTick: true });
      sentRef.current = true; setSent(true); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      void getMomentSummary().then((value) => { if (mounted.current) setSentStreak(value.streak); }).catch(() => undefined);
      void syncMomentWidget().catch(() => undefined);
      busyRef.current = false; setBusy(false);
    } catch (error) {
      void plane.land(false);
      if (mounted.current) Alert.alert('Your draft is safe', `${errorText(error)}\n\nTap send to retry. It won’t create a duplicate post.`);
      unlock();
    }
  };
  const finishSend = useCallback(() => { if (draftRef.current) releaseMomentDraftFiles(draftRef.current); if (mounted.current) navigation.popTo('Moments', { mode: 'feed', refreshKey: Date.now() }); }, [navigation]);
  const toggleFilm = () => {
    if (busy || sent) return;
    const current = draftRef.current;
    const next = !(current?.film ?? film);
    setFilm(next);
    void Haptics.selectionAsync().catch(() => undefined);
    if (current?.kind === 'photo') {
      setPhotoReady(false);
      updateDraft({ ...current, film: next, uri: current.sourceUri ?? current.uri, thumbnail: current.sourceThumbnail ?? current.thumbnail, filterApplied: false, sourceUri: undefined, sourceThumbnail: undefined });
    }
  };
  const names = draft?.recipients.map((id) => friends.find((friend) => friend.profile_id === id)?.display_name.split(' ')[0]).filter(Boolean) ?? [];
  const controls = (
    <KeyboardAvoidingView pointerEvents={pollDragging ? 'none' : 'box-none'} style={[s.controlsOverlay, { paddingBottom: keyboardPad }, pollDragging && { opacity: 0 }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <SafeAreaView pointerEvents="box-none" edges={keyboardOpen ? ['top'] : ['top', 'bottom']} style={s.layout}>
        {fullBleed && draft ? <LinearGradient pointerEvents="none" colors={['#00000059', '#00000000']} style={[StyleSheet.absoluteFill, { bottom: '74%' }]} /> : null}
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close camera. Your draft will be kept." disabled={busy || sent} onPress={close} style={s.icon}><Ionicons name="close" size={25} color="#FFFFFF" /></Pressable>
          {(!draft || draft.kind === 'photo') ? <Pressable accessibilityRole="switch" accessibilityLabel="Disposable film filter" accessibilityState={{ checked: draft?.film ?? film }} disabled={busy || sent} onPress={toggleFilm} style={[s.filmToggle, (draft?.film ?? film) && s.filmToggleOn]}><Ionicons name="film-outline" size={18} color={(draft?.film ?? film) ? '#28221C' : '#FFFFFF'} /><Text style={[s.filmToggleText, (draft?.film ?? film) && { color: '#28221C' }]}>Film {(draft?.film ?? film) ? 'on' : 'off'}</Text></Pressable> : null}
          <View style={s.topRight}>
            {draft ? <Pressable accessibilityLabel="Stickers" accessibilityRole="button" disabled={busy || sent} onPress={() => { Keyboard.dismiss(); setCaptionFocused(false); setStickerTray(true); }} style={[s.icon, s.stickerButton, draft.poll || draft.stickers?.length ? s.stickerButtonOn : null]}>
              <MaterialCommunityIcons color={draft.poll || draft.stickers?.length ? '#11110F' : '#FFFFFF'} name="sticker-emoji" size={22} />
            </Pressable> : null}
            <Pressable accessibilityRole="button" accessibilityLabel={draft ? 'Retake photo' : 'Toggle camera flash'} accessibilityState={!draft ? { selected: torch } : undefined} disabled={busy || sent || (!draft && facing === 'front')} onPress={() => { if (draft) void retake(); else setTorch((value) => !value); }} style={[s.icon, !draft && facing === 'front' && { opacity: .35 }]}><Ionicons name={draft ? 'refresh-outline' : torch ? 'flash' : 'flash-off-outline'} size={22} color="#FFFFFF" /></Pressable>
          </View>
        </View>
        <View pointerEvents="box-none" style={s.captionArea} onLayout={(event) => { const { y, height } = event.nativeEvent.layout; setMediaBox((box) => box && box.top === y && box.height === height ? box : { top: y, height }); }} />
        {draft ? <View style={[s.composer, keyboardOpen && s.composerKeyboard, !fullBleed && s.composerSolid, !keyboardOpen && bottomInset ? { marginBottom: -bottomInset, paddingBottom: 18 + bottomInset } : null]}>{fullBleed ? <LinearGradient pointerEvents="none" colors={['#00000000', '#0000008C']} style={[StyleSheet.absoluteFill, { top: -60 }]} /> : null}
          {metadataFailed && !settings ? <Pressable accessibilityRole="button" accessibilityLabel="Retry moment sharing options" onPress={() => void load()} style={s.retrySharing}><Ionicons name="refresh-outline" size={16} color="#FFFFFF" /><Text style={s.retrySharingText}>Retry sharing options</Text></Pressable> : null}
          <View style={s.captionField}>
            <TextInput accessibilityLabel="Moment caption" value={draft.caption} maxLength={120} placeholder="Add a caption…" placeholderTextColor="#FFFFFF80" selectionColor="#FFFFFF" onFocus={() => setCaptionFocused(true)} onBlur={() => setCaptionFocused(false)} onChangeText={(caption) => updateDraft({ ...draft, caption })} style={s.captionInput} editable={!busy && !sent} multiline />
            {captionFocused ? <Pressable accessibilityRole="button" accessibilityLabel="Finish caption" onPress={() => { Keyboard.dismiss(); setCaptionFocused(false); }} style={s.captionDone}><Ionicons name="checkmark" size={18} color="#11110F" /></Pressable> : null}
          </View>
          {!captionFocused ? <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.presetRow} style={s.presetScroll}>
            {MOMENT_CAPTIONS.map((item) => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`Caption preset: ${item.label}`} accessibilityState={{ selected: draft.preset === item.id }} disabled={busy || sent} onPress={() => { void Haptics.selectionAsync().catch(() => undefined); updateDraft({ ...draft, preset: item.id, caption: item.id === 'custom' ? '' : item.label }); }} style={[s.preset, { backgroundColor: item.color, borderColor: draft.preset === item.id ? '#FFFFFF' : '#FFFFFF00' }]}><Text style={[s.presetText, { color: item.ink }]}>{item.label}</Text></Pressable>)}
          </ScrollView> : null}
          <View style={s.sendRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Choose friends" disabled={busy || sent || !settings} onPress={() => { Keyboard.dismiss(); setCaptionFocused(false); setAudienceOpen(true); }} style={s.audience}>
              {draft.audience === 'everyone' ? <Ionicons name="globe-outline" size={23} color="#FFFFFF" /> : names.length ? <View style={s.audienceAvatars}>{draft.recipients.slice(0, 3).map((id, index) => { const friend = friends.find((value) => value.profile_id === id); return <View key={id} style={[s.audienceAvatar, { marginLeft: index ? -10 : 0, zIndex: 3 - index }]}><ProfileAvatar name={friend?.display_name ?? 'Friend'} uri={friend?.avatar_url} size={30} inverse /></View>; })}</View> : <Ionicons name="people-outline" size={22} color="#FFFFFF" />}
              <Text numberOfLines={1} style={s.audienceText}>{draft.audience === 'everyone' ? 'Everyone' : names.length ? names.length <= 2 ? names.join(' & ') : `${names[0]} +${names.length - 1}` : 'Choose friends'}</Text>
              <Ionicons name="chevron-down" size={15} color="#FFFFFF88" />
            </Pressable>
            <View style={s.sendWrap}><PaperPlaneRipple color="#FFFFFF" diameter={58} plane={plane} /><Reanimated.View style={plane.styles.squash}><Pressable accessibilityRole="button" accessibilityLabel={draft.audience === 'everyone' ? 'Send moment to everyone' : `Send moment to ${draft.recipients.length} ${draft.recipients.length === 1 ? 'friend' : 'friends'}`} disabled={busy || sent || !settings || (draft.kind === 'photo' && !photoReady)} onPress={() => { Keyboard.dismiss(); void send(); }} style={({ pressed }) => [s.send, pressed && { transform: [{ scale: .94 }] }, !settings && { opacity: .4 }]}>
              <Reanimated.View pointerEvents="none" style={[s.sendUnder, plane.styles.under]}>{busy ? <ActivityIndicator color="#11110F" /> : null}</Reanimated.View>
              <PaperPlaneStreak color="#11110F" plane={plane} />
              <PaperPlaneGlyph color="#11110F" outline plane={plane} size={28} tickSize={30} />
            </Pressable></Reanimated.View></View>
          </View>
          {(busy && progress > 0) || sent ? <MomentUploadProgress progress={progress} /> : null}
        </View> : <View style={s.cameraBottom}>
          <Pressable accessibilityRole="button" accessibilityLabel="Upload photo or video" disabled={busy} onPress={() => void pick()} style={s.galleryButton}><Ionicons name="images-outline" size={24} color="#FFFFFF" /></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Take a moment photo" disabled={busy || !ready} onPress={() => void capture()} style={({ pressed }) => [s.shutter, pressed && { transform: [{ scale: .92 }] }, !ready && { opacity: .5 }]}><View style={s.shutterCore}>{busy ? <ActivityIndicator color="#11110F" /> : null}</View></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Switch camera" disabled={busy} onPress={() => { const now = Date.now(); if (now - lastTap.current < 350) return; lastTap.current = now; setReady(false); setTorch(false); sizeRequest.current++; setPictureSize(undefined); setFacing((value) => value === 'back' ? 'front' : 'back'); void Haptics.selectionAsync().catch(() => undefined); }} style={s.flipButton}><Ionicons name="camera-reverse-outline" size={27} color="#FFFFFF" /></Pressable>
        </View>}
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
  return <View style={s.screen}>
    <StatusBar style="light" />
    {/* Down to the very bottom of the screen, behind the navigation bar (some Androids leave that strip out of
        the window height); never shorter than the original frame, so the keyboard doesn't squash the photo. */}
    <View collapsable={false} style={[s.viewfinder, { width: frameWidth, minHeight: frameHeight }]}>
      {draft ? <View collapsable={false} style={fullBleed || !mediaBox ? StyleSheet.absoluteFill : [s.draftBox, { top: mediaBox.top, height: mediaBox.height }]}>
        {draft.kind === 'photo' ? <MomentFilmPhoto uri={draft.sourceUri ?? draft.uri} film={draft.film === true} fit={fullBleed ? 'cover' : 'contain'} onAspect={setDraftAspect} onReady={imageReady} onError={imageFailed} />
          : <MomentMedia uri={draft.uri} thumbnail={draft.thumbnail} kind={draft.kind} fit={fullBleed ? 'cover' : 'contain'} onAspect={setDraftAspect} controlsTop={fullBleed ? 76 : 8} active={focused && foreground && !busy && !audienceOpen} />}
      </View> : permission?.granted && focused && foreground ? <MomentCameraZoom zoomDisabled={busy || !ready} key={facing} ref={camera} style={StyleSheet.absoluteFill} facing={facing} enableTorch={torch && facing === 'back'} mode="picture" pictureSize={pictureSize} onCameraReady={() => void cameraReady()} onMountError={({ message }) => { setReady(false); Alert.alert('Camera unavailable', message); }} /> : <View style={s.permission}>
        <Ionicons name="camera-outline" size={38} color="#FFFFFF" /><Text style={s.permissionTitle}>Camera access</Text>
        {permission ? <Pressable accessibilityRole="button" onPress={() => { if (permission.canAskAgain) void requestPermission().catch(() => undefined); else void Linking.openSettings().catch(() => undefined); }} style={s.allow}><Text style={s.allowText}>{permission.canAskAgain ? 'Open camera' : 'Camera settings'}</Text></Pressable> : <ActivityIndicator color="#FFFFFF" />}
        <Pressable accessibilityRole="button" onPress={() => void pick()} style={s.galleryFallback}><Text style={s.permissionBody}>Choose photo or video</Text></Pressable>
      </View>}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#FFFFFF', opacity: flash }]} />
    </View>
    {draft && (draft.poll || draft.stickers?.length) && !pollEditing && !textEditing && !stickerTray ? <StickerStage>
    {draft.stickers?.map((sticker) => <DraftStickerLayer
      box={fullBleed || !mediaBox ? { top: 0, left: 0, width: frameWidth, height: frameHeight } : { top: mediaBox.top, left: 0, width: frameWidth, height: mediaBox.height }}
      key={sticker.id}
      onChange={(next) => setStickers((items) => items.map((item) => item.id === next.id ? next : item))}
      onDragging={setPollDragging}
      onRemove={() => setStickers((items) => items.filter((item) => item.id !== sticker.id))}
      onTap={() => {
        if (sticker.kind === 'text' || (sticker.kind === 'label' && !isStickerArt(sticker.style))) setTextEditing({ id: sticker.id });
        else if (sticker.kind === 'time') setStickers((items) => items.map((item) => item.id === sticker.id ? { ...item, style: nextStickerStyle(item) } : item));
      }}
      sticker={sticker}
    />)}
    {draft.poll ? <DraftPollLayer
      box={fullBleed || !mediaBox ? { top: 0, left: 0, width: frameWidth, height: frameHeight } : { top: mediaBox.top, left: 0, width: frameWidth, height: mediaBox.height }}
      onEdit={() => { Keyboard.dismiss(); setPollEditing(true); }}
      onChange={(patch) => { const current = draftRef.current; if (current?.poll) updateDraft({ ...current, poll: { ...current.poll, ...patch } }); }}
      onDragging={setPollDragging}
      onRemove={() => { const current = draftRef.current; if (current) updateDraft({ ...current, poll: null }); }}
      poll={draft.poll}
    /> : null}
    </StickerStage> : null}
    {exportPhoto ? <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: 0, top: 0, width: frameWidth, height: frameWidth * exportPhoto.height / exportPhoto.width }}>
      <View ref={exportSurface} collapsable={false} style={StyleSheet.absoluteFill}><MomentFilmPhoto uri={exportPhoto.uri} film onReady={exportReady} onError={exportFailed} /></View>
    </View> : null}
    {controls}
    {stickerTray && draft ? <StickerPicker hasPoll={Boolean(draft.poll)} onClose={() => setStickerTray(false)} onPick={pickSticker} /> : null}
    {textEditing && draft ? <TextStickerEditor
      initial={textEditing.id ? draft.stickers?.find((item) => item.id === textEditing.id) ?? null : null}
      onCancel={() => setTextEditing(null)}
      onDone={(value, style) => {
        const id = textEditing.id;
        const kind = designKind(style);
        if (id) setStickers((items) => items.map((item) => item.id === id ? { ...item, kind, value, style } : item));
        else addSticker({ kind, value, style });
        setTextEditing(null);
      }}
    /> : null}
    {pollEditing && draft ? <PollEditor
      initial={draft.poll ?? null}
      onCancel={() => setPollEditing(false)}
      onDone={(poll) => { const current = draftRef.current; if (current) updateDraft({ ...current, poll }); setPollEditing(false); }}
      onRemove={draft.poll ? () => { const current = draftRef.current; if (current) updateDraft({ ...current, poll: null }); setPollEditing(false); } : undefined}
    /> : null}
    {sent && draft ? <MomentSendCelebration thumbnail={draft.thumbnail} streak={sentStreak} onFinished={finishSend} /> : null}
    <ModalPresence>{audienceOpen && draft && settings ? <MomentAudience friends={friends} settings={settings} selected={draft.recipients} audience={draft.audience ?? 'friends'} onAudience={(audience) => updateDraft({ ...draft, audience })} onSelected={(recipients) => updateDraft({ ...draft, recipients })} onSettings={setSettings} close={() => setAudienceOpen(false)} done={() => setAudienceOpen(false)} /> : null}</ModalPresence>
  </View>;
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#11110F' }, layout: { flex: 1 }, controlsOverlay: { ...StyleSheet.absoluteFill, zIndex: 10, elevation: 10 },
  top: { height: 60, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14 },
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stickerButton: { backgroundColor: '#00000055' }, stickerButtonOn: { backgroundColor: '#FFFFFF' },
  viewfinder: { ...StyleSheet.absoluteFill, overflow: 'hidden', backgroundColor: '#11110F' }, draftBox: { position: 'absolute', left: 0, right: 0 }, captionArea: { flex: 1, minHeight: 100 }, filmToggle: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, borderRadius: 20, backgroundColor: '#00000055' }, filmToggleOn: { backgroundColor: '#F6E6CD' }, filmToggleText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 12 },
  permission: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 20 },
  permissionTitle: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 23, letterSpacing: -.7 },
  permissionBody: { color: '#FFFFFFAA', fontFamily: fonts.medium, fontSize: 14, textAlign: 'center' },
  allow: { backgroundColor: '#FFFFFF', minHeight: 50, paddingHorizontal: 26, borderRadius: 25, justifyContent: 'center' },
  allowText: { color: '#11110F', fontFamily: fonts.semibold, fontSize: 15 }, galleryFallback: { minHeight: 44, justifyContent: 'center' },
  cameraBottom: { height: 144, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly' },
  shutter: { width: 88, height: 88, borderRadius: 44, borderColor: '#FFFFFFCC', borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  shutterCore: { width: 74, height: 74, borderRadius: 37, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  galleryButton: { width: 50, height: 50, borderRadius: 16, borderWidth: 1, borderColor: '#FFFFFF33', backgroundColor: '#FFFFFF0A', justifyContent: 'center', alignItems: 'center' },
  flipButton: { width: 50, height: 50, borderRadius: 25, backgroundColor: '#FFFFFF0A', justifyContent: 'center', alignItems: 'center' },
  captionPlace: { position: 'absolute', bottom: 22, left: 20, right: 20, paddingHorizontal: 44, alignItems: 'center' },
  caption: { maxWidth: '100%', flexShrink: 1, minWidth: 90, minHeight: 36, maxHeight: 120, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20, letterSpacing: -.2, textAlignVertical: 'center' },
  captionDone: { width: 36, height: 36, borderRadius: 18, marginLeft: 8, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  composer: { paddingTop: 14, paddingBottom: 18 },
  composerKeyboard: { paddingBottom: 10 },
  composerSolid: { backgroundColor: '#11110F' },
  captionField: { marginHorizontal: 20, marginBottom: 12, minHeight: 50, borderRadius: 25, paddingLeft: 18, paddingRight: 8, flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF1A' },
  captionInput: { flex: 1, maxHeight: 110, paddingVertical: 12, color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 15, lineHeight: 20 },
  retrySharing: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, borderRadius: 22, backgroundColor: '#252525' }, retrySharingText: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 13 },
  presetScroll: { flexGrow: 0 }, presetRow: { paddingHorizontal: 20, gap: 8, paddingBottom: 18 },
  preset: { minHeight: 42, borderRadius: 21, paddingVertical: 8, paddingHorizontal: 14, borderWidth: 2, justifyContent: 'center' },
  presetText: { fontFamily: fonts.semibold, fontSize: 13 },
  sendRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, gap: 14 },
  audience: { flex: 1, flexDirection: 'row', gap: 10, alignItems: 'center', minHeight: 58, paddingHorizontal: 14, borderRadius: 29, backgroundColor: '#212121' },
  audienceAvatars: { flexDirection: 'row', alignItems: 'center' }, audienceAvatar: { borderWidth: 2, borderColor: '#212121', borderRadius: 18 },
  audienceText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: '#FFFFFF' },
  sendWrap: { alignItems: 'center', justifyContent: 'center' },
  sendUnder: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  send: { backgroundColor: '#FFFFFF', width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },

});
