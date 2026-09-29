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
        <Text accessibilityRole="header" style={styles.wordmark}>DRINK2</Text>
      </View>

      <View style={styles.hero}>
        <View style={styles.statement}>
          <Text accessibilityRole="header" style={styles.title}>The whole{`\n`}night,{`\n`}together.</Text>
        </View>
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
    paddingTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
  },
  wordmark: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 16,
    letterSpacing: 4.8,
    marginLeft: 4.8,
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    paddingBottom: 18,
  },
  statement: {
    borderBottomWidth: 1,
    borderBottomColor: colors.ink,
    paddingHorizontal: 5,
    paddingTop: 8,
    paddingBottom: 28,
    marginHorizontal: -5,
  },
  title: {
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 46,
    lineHeight: 60,
    letterSpacing: -2.1,
    paddingVertical: 4,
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
    fontSize: 16,
    lineHeight: 21,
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
