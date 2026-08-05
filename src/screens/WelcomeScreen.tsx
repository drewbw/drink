import { useRef } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type Props = NativeStackScreenProps<RootStackParamList, 'Welcome'>;

export function WelcomeScreen({ navigation }: Props) {
  const open = (screen: 'SignIn' | 'SignUp') => {
    void Haptics.selectionAsync();
    navigation.navigate(screen);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.wordmark}>DRINK</Text>
      </View>

      <View style={styles.hero}>
        <View style={styles.heroRule} />
        <Text style={styles.kicker}>A CLEARER DAILY RHYTHM</Text>
        <Text style={styles.title}>Drink with{`\n`}intention.</Text>
        <Text style={styles.description}>
          A focused place to understand what you drink and the habits behind it.
        </Text>
      </View>

      <View style={styles.actions}>
        <ArrowButton label="Log in" onPress={() => open('SignIn')} variant="primary" />
        <ArrowButton label="Sign up" onPress={() => open('SignUp')} variant="secondary" />
      </View>
    </SafeAreaView>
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
  header: {
    paddingTop: 16,
    flexDirection: 'row',
    alignItems: 'center',
  },
  wordmark: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 14,
    letterSpacing: 4.4,
    marginLeft: 4.4,
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    paddingBottom: 8,
  },
  heroRule: {
    width: 28,
    height: 1,
    backgroundColor: colors.ink,
    marginBottom: 25,
  },
  kicker: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 9,
    letterSpacing: 1.55,
    marginBottom: 18,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 57,
    lineHeight: 60,
    letterSpacing: -3.1,
  },
  description: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 22,
    letterSpacing: -0.1,
    maxWidth: 310,
    marginTop: 24,
  },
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
    fontSize: 15,
    lineHeight: 20,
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
