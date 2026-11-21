import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { localMotionAuditUrl } from '../lib/motionFrameReport';

/** Opt-in Expo Go recovery screen. Excluded from release behaviour. */
export function PreviewLaunchGate({ revision, children }: { revision: string; children: ReactNode }) {
  const [continued, setContinued] = useState(false);
  useEffect(() => {
    const host = process.env.EXPO_PUBLIC_PREVIEW_HOST || Constants.expoConfig?.hostUri;
    const local = localMotionAuditUrl(host);
    if (!local) return;
    const endpoint = local.replace('/motion-frames', '/preview-ready');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    void fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ revision, phase: continued ? 'continued' : 'opened' }) })
      .catch(() => undefined).finally(() => clearTimeout(timer));
    return () => { clearTimeout(timer); controller.abort(); };
  }, [revision, continued]);
  if (continued) return children;
  return <View style={styles.screen}>
    <Text style={styles.eyebrow}>DRINK2</Text>
    <Text accessibilityRole="header" style={styles.title}>LIVE PREVIEW B</Text>
    <Text style={styles.copy}>The latest app code is loaded.</Text>
    <Pressable accessibilityRole="button" onPress={() => setContinued(true)} style={styles.button}><Text style={styles.buttonText}>Open DRINK2</Text></Pressable>
  </View>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#102C22', justifyContent: 'center', paddingHorizontal: 30, paddingVertical: 70 },
  eyebrow: { color: '#A7CCB6', fontSize: 15, letterSpacing: 4, marginBottom: 24 },
  title: { color: '#FFFFFF', fontSize: 38, fontWeight: '700', letterSpacing: -1.5 },
  copy: { color: '#D0E4D8', fontSize: 18, lineHeight: 26, marginTop: 18, marginBottom: 44 },
  button: { minHeight: 58, paddingHorizontal: 22, borderRadius: 18, backgroundColor: '#E4F3E9', alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#102C22', fontSize: 17, fontWeight: '600' },
});
