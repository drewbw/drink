import { AppAlert as Alert } from '../lib/dialogs';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { availableStoreUpdate, releaseNotesOf, type ReleasePolicy } from '../lib/appUpdates';
import { supabase } from '../lib/supabase';
import { withTimeout } from '../lib/network';
import { isOtaUpdateSuppressed, publishAvailableUpdate, recordOtaUpdateFailure, type AvailableUpdate } from '../lib/updateAvailability';
import { showUpdateNotification } from '../lib/notifications';
import { checkPlayUpdate, openPlayStore, PLAY_STORE_URL } from '../lib/playUpdates';
import { ReleaseNotesSheet } from './ReleaseNotesSheet';

/**
 * Development only: shows the release-notes pop-up with placeholder text once per Metro session,
 * a few seconds after launch. Set to false to turn the preview off. It is ignored outside __DEV__.
 */
const DEV_RELEASE_NOTES_PREVIEW = false;

type Available = AvailableUpdate;
const hasNotes = (update: Available | null): update is Available & { notes: string[] } => Boolean(update && update.kind === 'store' && update.notes?.length);
export function AppUpdatePrompt({ enabled, onVisibleChange }: { enabled: boolean; onVisibleChange?: (visible: boolean) => void }) {
  const updates = Updates.useUpdates();
  const pending = useRef(updates.isUpdatePending);
  pending.current = updates.isUpdatePending;
  const pendingId = useRef<string | undefined>(updates.downloadedUpdate?.updateId);
  pendingId.current = updates.downloadedUpdate?.updateId;
  const [available, setAvailable] = useState<Available | null>(null);
  const [busy, setBusy] = useState(false);
  const [installError, setInstallError] = useState(false);
  const [promptAttempt, setPromptAttempt] = useState(0);
  // Store updates with published notes use the pop-up instead of the generic alert; only one is ever shown.
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetContent = useRef<(Available & { notes: string[] }) | null>(null);
  const presented = useRef<string | null>(null);
  const visibleCallback = useRef(onVisibleChange);
  visibleCallback.current = onVisibleChange;
  const mounted = useRef(true);
  const checking = useRef(false);
  const lastChecked = useRef(0);
  const retryAfter = useRef(0);
  const allow = useRef(enabled);
  allow.current = enabled;
  const check = useCallback(async (force = false) => {
    if (__DEV__ || !allow.current || checking.current || (!force && (Date.now() < retryAfter.current || Date.now() - lastChecked.current < 60 * 60 * 1000))) return;
    checking.current = true;
    retryAfter.current = Date.now() + 60_000;
    try {
      let next: Available | null = null;
      let checked = false;
      // Play knows staged-rollout eligibility. An empty policy table must not disable updates.
      const play = await checkPlayUpdate().catch(() => null);
      if (play) {
        checked = true;
        if (play.available) next = { key: `store-android-${play.build}`, kind: 'store', critical: false, message: 'A new drink2 is available on Google Play.', url: PLAY_STORE_URL };
      }
      if (supabase) {
        const { data, error } = await withTimeout(supabase.from('app_release_policy').select('*').eq('platform', Platform.OS).maybeSingle(), 8_000).catch(() => ({ data: null, error: true }));
        if (!error) {
          checked = true;
          // select('*') so the release-notes columns are read when present and simply absent before that migration.
          const store = availableStoreUpdate(data as ReleasePolicy | null, Application.nativeBuildVersion, Platform.OS);
          if (store && (!play || (play.available && store.latest_build <= play.build))) {
            const release = releaseNotesOf(store);
            next = { key: `store-${Platform.OS}-${store.latest_build}`, kind: 'store', critical: store.critical, message: store.message, version: store.version, url: store.store_url, ...(release ? { title: release.title, notes: release.notes } : {}) };
          }
        }
      }
      if (!next && Updates.isEnabled) {
        if (pending.current) { next = { key: `ota-${pendingId.current ?? 'downloaded'}`, kind: 'ota', critical: false, message: 'A new drink2 is downloaded and ready. Restart to apply it.' }; checked = true; }
        else {
          const update = await withTimeout(Updates.checkForUpdateAsync(), 12_000);
          checked = true;
          if (update.isAvailable) next = { key: `ota-${update.manifest.id}`, kind: 'ota', critical: false, message: 'A new update is ready. Update now to get the latest improvements.' };
          else if (update.isRollBackToEmbedded) next = { key: `rollback-${Updates.updateId}`, kind: 'ota', critical: false, message: 'A stable version of drink2 is ready to install.' };
        }
      }
      if (!checked) return;
      // An OTA update that has already failed to download repeatedly on this phone is never offered again.
      if (next && await isOtaUpdateSuppressed(next)) next = null;
      lastChecked.current = Date.now();
      publishAvailableUpdate(next);
      // Over-the-air and Play updates never reach the server's release push, so ring the bell here (once per update).
      if (next) void showUpdateNotification(next.key, next.message).catch(() => undefined);
      if (!next) { if (mounted.current) { setAvailable(null); setSheetOpen(false); } return; }
      const dismissed = Number(await AsyncStorage.getItem(`drink2:update-dismissed:${next.key}`).catch(() => '0'));
      if (mounted.current && (next.critical || Date.now() - dismissed > 24 * 60 * 60 * 1000)) setAvailable(next);
    } catch { /* Opening the app must still work when the update service is offline. */ }
    finally { checking.current = false; }
  }, []);
  useEffect(() => {
    mounted.current = true;
    const foreground = AppState.addEventListener('change', (state) => { if (state === 'active') { void check(); setPromptAttempt((value) => value + 1); } });
    const retry = setInterval(() => { if (AppState.currentState === 'active') void check(); }, 60_000);
    return () => { mounted.current = false; clearInterval(retry); foreground.remove(); visibleCallback.current?.(false); };
  }, [check]);
  useEffect(() => { if (enabled) void check(); }, [check, enabled]);
  useEffect(() => { if (enabled && updates.isUpdatePending) void check(true); }, [check, enabled, updates.isUpdatePending]);
  useEffect(() => {
    if (!__DEV__ || !DEV_RELEASE_NOTES_PREVIEW || !enabled) return;
    const session = globalThis as { __drink2ReleaseNotesPreviewShown?: boolean };
    if (session.__drink2ReleaseNotesPreviewShown) return;
    const timer = setTimeout(() => {
      if (!__DEV__ || !mounted.current) return;
      session.__drink2ReleaseNotesPreviewShown = true;
      setAvailable({ key: 'dev-release-notes-preview', kind: 'store', critical: false, preview: true, message: 'Test of the update pop-up.', title: 'New update', notes: ['This is a test of the update pop-up.', 'Your real release notes will appear here.'] });
    }, 2_500);
    return () => clearTimeout(timer);
  }, [enabled]);
  const dismiss = () => {
    if (!available || available.critical || busy) return;
    // Snoozes this build (the key carries the build number) for 24 hours.
    if (!available.preview) void AsyncStorage.setItem(`drink2:update-dismissed:${available.key}`, String(Date.now())).catch(() => undefined);
    setAvailable(null);
    setSheetOpen(false);
    setInstallError(false);
    presented.current = null;
    visibleCallback.current?.(false);
  };
  const install = async () => {
    if (!available || busy) return;
    if (__DEV__ && available.preview) { setAvailable(null); setSheetOpen(false); presented.current = null; visibleCallback.current?.(false); return; }
    setBusy(true);
    presented.current = null;
    setInstallError(false);
    try {
      if (available.kind === 'store' && available.url) { if (Platform.OS === 'android' && available.url === PLAY_STORE_URL) await openPlayStore(); else await Linking.openURL(available.url); lastChecked.current = 0; if (!available.critical) { setAvailable(null); setSheetOpen(false); visibleCallback.current?.(false); } }
      else {
        if (pending.current) { await Updates.reloadAsync(); return; }
        let fetched: Updates.UpdateFetchResult;
        try {
          fetched = await Updates.fetchUpdateAsync();
          if (!fetched.isNew && !fetched.isRollBackToEmbedded) throw new Error('No update was downloaded.');
        } catch (error) {
          // Phones that can never reach the update CDN stop seeing this update after repeated failures.
          if (await recordOtaUpdateFailure(available.key)) {
            if (mounted.current) { setAvailable(null); setInstallError(false); }
            visibleCallback.current?.(false);
            return;
          }
          throw error;
        }
        await Updates.reloadAsync();
      }
    } catch { if (mounted.current) setInstallError(true); }
    finally { if (mounted.current) setBusy(false); }
  };
  useEffect(() => {
    if (!enabled || !available || busy || AppState.currentState !== 'active' || presented.current === available.key) return;
    presented.current = available.key;
    visibleCallback.current?.(true);
    if (hasNotes(available)) { setSheetOpen(true); return; }
    let acted = false;
    Alert.alert(installError ? 'Could not update' : available.critical ? 'Update required' : 'Update drink2', installError ? 'Check your connection and try again.' : available.message, [
      ...(!available.critical ? [{ text: 'Later', style: 'cancel' as const, onPress: () => { acted = true; dismiss(); } }] : []),
      { text: installError ? 'Try again' : 'Update now', onPress: () => { acted = true; void install(); } },
    ], { cancelable: !available.critical, onDismiss: () => { if (!acted) dismiss(); } });
  }, [available, busy, enabled, installError, promptAttempt]);
  // Keep the last notes mounted so the pop-up can play its exit after Later / Update clears the update.
  if (hasNotes(available)) sheetContent.current = available;
  const sheet = sheetContent.current;
  if (!sheet) return null;
  return <ReleaseNotesSheet visible={sheetOpen && enabled && hasNotes(available)} title={sheet.title} notes={sheet.notes} critical={sheet.critical} busy={busy} error={installError} onUpdate={() => void install()} onLater={dismiss} />;
}
