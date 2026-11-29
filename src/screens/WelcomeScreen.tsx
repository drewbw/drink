import { useEffect, useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Reanimated, { Easing as REasing, FadeIn, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ReviewMarquee } from '../components/ReviewMarquee';
import { useReducedMotion } from '../lib/motionPreferences';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Welcome'>;

const LINES = ['Good people.', 'Great nights.', 'Welcome in.'];

export function WelcomeScreen({ navigation }: Props) {
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  // The headline scales with the phone so the longest line always sits just inside the gutters.
  const size = Math.max(38, Math.min(52, Math.round((width - 48) * 0.141)));
  // Each line keeps Manrope's full glyph height (so its reveal mask never clips ascenders or descenders) and the
  // masks overlap to set the visible leading tight.
  const lineBox = Math.round(size * 1.38);
  const leading = Math.round(size * 1.06);
  const type = { fontSize: size, lineHeight: lineBox, letterSpacing: -size * 0.046 };

  const open = (screen: 'SignIn' | 'SignUp') => {
    void Haptics.selectionAsync();
    navigation.navigate(screen);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.header}>
          <Text style={styles.wordmark}>drink2</Text>
        </View>

        <View style={styles.body}>
          <View accessible accessibilityLabel={LINES.join(' ')} accessibilityRole="header" style={styles.headline}>
            {LINES.map((line, index) => (
              <RevealLine key={line} delay={120 + index * 110} height={lineBox} overlap={lineBox - leading} reduced={reduced}>
                <Text style={[styles.title, type, index === LINES.length - 1 && styles.titleQuiet]}>{line}</Text>
              </RevealLine>
            ))}
          </View>

          <Reanimated.View entering={reduced ? undefined : FadeIn.duration(900).delay(620)} style={styles.reviews}>
            <ReviewMarquee />
          </Reanimated.View>
        </View>

        <View style={styles.actions}>
          <ArrowButton label="Log in" onPress={() => open('SignIn')} variant="primary" />
          <ArrowButton label="Sign up" onPress={() => open('SignUp')} variant="secondary" />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** A line of type that rises into view from behind its own baseline, editorial-style. */
function RevealLine({ children, delay, height, overlap, reduced }: { children: React.ReactNode; delay: number; height: number; overlap: number; reduced: boolean }) {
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
    <View style={[styles.lineMask, { height, marginBottom: -overlap }]}>
      <Reanimated.View style={rise}>{children}</Reanimated.View>
    </View>
  );
}

type ArrowButtonProps = {
  label: string;
  onPress: () => void;
  variant: 'primary' | 'secondary';
};

function ArrowButton({ label, onPress, variant }: ArrowButtonProps) {
  const primary = variant === 'primary';
  const arrowRotation = useRef(new Animated.Value(0)).current;

  const handlePress = () => {
    if (!primary) {
      onPress();
      return;
    }

    arrowRotation.setValue(0);
    Animated.timing(arrowRotation, {
      toValue: 1,
      duration: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start(() => onPress());
  };

  const rotate = arrowRotation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '45deg'],
  });

  return (
    <Pressable
      accessibilityRole="button"
      onPress={handlePress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.primaryButton : styles.secondaryButton,
        pressed && styles.pressed,
      ]}
    >
      <Text style={[styles.buttonLabel, primary ? styles.primaryLabel : styles.secondaryLabel]}>{label}</Text>
      {primary && (
        <Animated.View style={[styles.arrow, styles.primaryArrow, { transform: [{ rotate }] }]}>
          <Ionicons color={colors.ink} name="arrow-forward" size={18} />
        </Animated.View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
    paddingHorizontal: 24,
    paddingBottom: 12,
  },
  scroll: { flexGrow: 1 },
  header: {
    paddingTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
  },
  wordmark: {
    color: colors.ink,
    fontFamily: fonts.extraBold,
    fontSize: 22,
    letterSpacing: -1.45,
  },
  body: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingTop: 40,
    paddingBottom: 28,
  },
  headline: { paddingBottom: 18 },
  lineMask: { overflow: 'hidden' },
  title: {
    color: colors.ink,
    fontFamily: fonts.regular,
  },
  titleQuiet: { color: colors.faint },
  reviews: { marginHorizontal: -24, marginTop: 40 },
  actions: { gap: 10 },
  button: {
    minHeight: 62,
    borderRadius: 31,
    paddingLeft: 24,
    paddingRight: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  primaryButton: { backgroundColor: colors.ink },
  secondaryButton: {
    backgroundColor: colors.surface,
    justifyContent: 'center',
    paddingRight: 24,
  },
  buttonLabel: {
    fontFamily: fonts.semibold,
    flexShrink: 1, fontSize: 16,
    lineHeight: 23,
    letterSpacing: -0.15,
  },
  primaryLabel: { color: colors.inverse },
  secondaryLabel: { color: colors.ink },
  arrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryArrow: { backgroundColor: colors.inverse },
  pressed: { opacity: 0.62, transform: [{ scale: 0.992 }] },
});
