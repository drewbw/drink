import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { localMotionAuditUrl } from '../lib/motionFrameReport';

/** Temporary local-preview marker: proves which bundle and driver are actually running. */
export function MotionAuditStatus({ nativeDriver, reduced }: { nativeDriver: boolean; reduced: boolean }) {
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState('Checking');
  useEffect(() => {
    let live = true;
    const explicitHost = typeof process !== 'undefined' ? process.env.EXPO_PUBLIC_MOTION_AUDIT_HOST : undefined;
    const endpoint = localMotionAuditUrl(explicitHost || Constants.expoConfig?.hostUri);
    if (!endpoint) { setStatus('Offline'); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    void fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ type: 'connection', driver: nativeDriver ? 'ui-thread' : 'compatibility', reduced, revision: 's25-check-2' }) })
      .then(response => { if (live) setStatus(response.ok ? 'Live' : 'Offline'); })
      .catch(() => { if (live) setStatus('Offline'); })
      .finally(() => clearTimeout(timer));
    return () => { live = false; clearTimeout(timer); controller.abort(); };
  }, [nativeDriver, reduced]);
  return <View pointerEvents="none" style={[styles.badge, { top: insets.top + 8 }]}>
    <Text accessibilityLabel={`S25 check 2. ${nativeDriver ? 'UI thread' : 'Compatibility'} driver. ${status}. ${reduced ? 'Reduced motion enabled.' : ''}`} style={styles.text}>S25 check 2 · {nativeDriver ? 'UI thread' : 'Compatibility'} · {status}{reduced ? ' · Reduced' : ''}</Text>
  </View>;
}
const styles = StyleSheet.create({ badge: { position: 'absolute', right: 12, maxWidth: '94%', paddingHorizontal: 11, paddingVertical: 7, backgroundColor: '#18241F', borderRadius: 14, zIndex: 100, elevation: 100 }, text: { color: '#D4F4DF', fontSize: 11, fontWeight: '600' } });
