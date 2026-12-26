import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import { BrandWordmark } from './BootScreen';
import { AppAlert as Alert } from '../lib/dialogs';
import { useReducedMotion } from '../lib/motionPreferences';
import { colors, fonts } from '../theme';

// The donation page is hosted with the website and Stripe, not Supabase, so it still works during an outage.
const DONATE_URL = 'https://drink2.co/donate';
const openDonate = () => void Linking.openURL(DONATE_URL).catch(() => Alert.alert('Could not open donations', 'Please try again.'));

/** Shown in place of the whole app while the backend is gone (lib/serviceStatus). */
export function ServiceUnavailable({ onRetry }: { onRetry: () => Promise<unknown> }) {
  const reducedMotion = useReducedMotion();
  const [checking, setChecking] = useState(false);
  const fade = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;

  useEffect(() => {
    if (reducedMotion) return;
    Animated.timing(fade, { toValue: 1, duration: 400, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [fade, reducedMotion]);

  const retry = () => {
    if (checking) return;
    setChecking(true);
    void onRetry().finally(() => setChecking(false));
  };

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style="dark" />
      <Animated.View style={[styles.fill, { opacity: fade }]}>
        <View style={styles.center}>
          <BrandWordmark height={22} />
          <Text accessibilityRole="header" style={styles.title}>Temporarily unavailable</Text>
          <Text style={styles.message}>Due to unforeseen circumstances, drink2 is{'\n'}currently offline. We’ll be back soon.</Text>
        </View>

        <View style={styles.actions}>
          <Pressable accessibilityRole="button" accessibilityHint="Opens drink2.co/donate" onPress={openDonate}
            style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
            <Ionicons name="heart" size={15} color={colors.inverse} />
            <Text style={styles.primaryText}>Donate</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={retry} disabled={checking}
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}>
            {checking ? <ActivityIndicator size="small" color={colors.muted} /> : <Text style={styles.secondaryText}>Try again</Text>}
          </Pressable>
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  fill: { flex: 1, paddingHorizontal: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.semibold, fontSize: 17, color: colors.ink, marginTop: 36 },
  message: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 21, color: colors.muted, textAlign: 'center', marginTop: 8 },
  actions: { paddingBottom: 12, gap: 4 },
  primary: { height: 56, borderRadius: 28, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.inverse },
  secondary: { height: 52, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: fonts.medium, fontSize: 15, color: colors.ink },
  pressed: { opacity: .6 },
});
