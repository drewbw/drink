import { useEffect } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Reanimated, { Easing as REasing, FadeIn, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { GlassLineup } from '../components/GlassLineup';
import { SpringPressable } from '../components/Motion';
import { ReviewMarquee } from '../components/ReviewMarquee';
import { useReducedMotion } from '../lib/motionPreferences';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Welcome'>;

const LINE = 'Good people. Great nights.';

export function WelcomeScreen({ navigation }: Props) {
  const reduced = useReducedMotion();
  const { width, height } = useWindowDimensions();
  // Short phones get a smaller toast, so both buttons are always on screen.
  const short = height < 740;
  // The name scales with the phone. Its line box is taller than the type so the reveal never clips the k or the d.
  const size = Math.max(56, Math.min(80, Math.round(width * 0.185)));
  const lineBox = Math.round(size * 1.3);

  const open = (screen: 'SignIn' | 'SignUp') => {
    void Haptics.selectionAsync();
    navigation.navigate(screen);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={[styles.hero, short && styles.heroShort]}>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.art, short && styles.artShort]}>
            <GlassLineup width={Math.min(380, Math.round(width * (short ? 0.54 : 0.8)))} />
          </View>
          <RevealLine delay={80} height={lineBox} reduced={reduced}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={1.1} style={[styles.wordmark, { fontSize: size, lineHeight: lineBox, letterSpacing: -size * 0.055 }]}>drink2</Text>
          </RevealLine>
          <Reanimated.View entering={reduced ? undefined : FadeIn.duration(700).delay(380)}>
            <Text style={styles.line}>{LINE}</Text>
          </Reanimated.View>
        </View>

        <Reanimated.View entering={reduced ? undefined : FadeIn.duration(900).delay(620)}>
          <ReviewMarquee />
        </Reanimated.View>

        <View style={styles.actions}>
          <SpringPressable accessibilityRole="button" onPress={() => open('SignIn')} style={[styles.button, styles.primaryButton]}>
            <Text style={[styles.buttonLabel, styles.primaryLabel]}>Log in</Text>
          </SpringPressable>
          <SpringPressable accessibilityRole="button" onPress={() => open('SignUp')} style={[styles.button, styles.secondaryButton]}>
            <Text style={styles.buttonLabel}>Sign up</Text>
          </SpringPressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** A line of type that rises into view from behind its own baseline, editorial-style. */
function RevealLine({ children, delay, height, reduced }: { children: React.ReactNode; delay: number; height: number; reduced: boolean }) {
  const progress = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) { progress.value = 1; return; }
    progress.value = withDelay(delay, withTiming(1, { duration: 900, easing: REasing.bezier(0.16, 1, 0.3, 1) }));
  }, [delay, progress, reduced]);
  const rise = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: (1 - progress.value) * height }],
  }));
  return (
    <View style={[styles.lineMask, { height }]}>
      <Reanimated.View style={rise}>{children}</Reanimated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas, paddingBottom: 12 },
  scroll: { flexGrow: 1 },
  hero: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 28 },
  heroShort: { paddingVertical: 10 },
  art: { marginBottom: 36 },
  artShort: { marginBottom: 14 },
  wordmark: { color: colors.ink, fontFamily: fonts.extraBold, textAlign: 'center', paddingHorizontal: 8 },
  line: { color: colors.muted, fontFamily: fonts.medium, fontSize: 18, lineHeight: 26, letterSpacing: -0.35, textAlign: 'center' },
  lineMask: { overflow: 'hidden' },
  actions: { gap: 10, paddingHorizontal: 24, paddingTop: 28 },
  button: {
    minHeight: 60,
    borderRadius: 30,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButton: { backgroundColor: colors.ink },
  secondaryButton: { backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.line },
  buttonLabel: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
    lineHeight: 23,
    letterSpacing: -0.15,
  },
  primaryLabel: { color: colors.inverse },
});
