import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Updates from 'expo-updates';
import { recordOtaUpdateFailure, useAvailableUpdate } from '../lib/updateAvailability';
import { AppAlert } from '../lib/dialogs';
import { colors, fonts } from '../theme';
import { WiggleIcon } from './Motion';
import { openPlayStore, PLAY_STORE_URL } from '../lib/playUpdates';
export function HomeUpdateBanner() {
  const update = useAvailableUpdate();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const { isUpdatePending } = Updates.useUpdates();
  if (!update) return null;
  const install = async () => {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try {
      if (update.kind === 'store' && update.url) { if (update.url === PLAY_STORE_URL) await openPlayStore(); else await Linking.openURL(update.url); }
      else {
        if (!isUpdatePending) {
          try { const downloaded = await Updates.fetchUpdateAsync(); if (!downloaded.isNew && !downloaded.isRollBackToEmbedded) throw new Error('Update unavailable'); }
          catch (error) {
            // After repeated download failures this update is withdrawn on this phone (the banner hides itself).
            if (await recordOtaUpdateFailure(update.key)) return;
            throw error;
          }
        }
        await Updates.reloadAsync();
      }
    } catch { AppAlert.alert('Could not update', 'Check your connection and try again.'); }
    finally { lock.current = false; setBusy(false); }
  };
  return <Pressable accessibilityRole="button" accessibilityLabel="Update drink2" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={() => void install()} style={styles.banner}><View style={{ flex: 1 }}><Text style={styles.title}>A fresh drink2 is ready{update.version ? ` · ${update.version}` : ''}</Text><Text style={styles.detail}>Update for the latest improvements</Text></View>{busy ? <ActivityIndicator size="small" color={colors.ink} /> : <WiggleIcon name="arrow-up-circle-outline" size={24} color={colors.ink} />}</Pressable>;
}
const styles = StyleSheet.create({ banner: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 17, padding: 14, marginTop: 16, backgroundColor: colors.surface }, title: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink }, detail: { fontFamily: fonts.regular, fontSize: 10, color: colors.muted, marginTop: 4 } });
