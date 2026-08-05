import { useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { supabase } from '../lib/supabase';
import { isHandleAvailable, isValidHandle, normalizeHandle } from '../lib/profile';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type SignInProps = NativeStackScreenProps<RootStackParamList, 'SignIn'>;
type SignUpProps = NativeStackScreenProps<RootStackParamList, 'SignUp'>;
type AuthProps = (SignInProps | SignUpProps) & { mode: 'signIn' | 'signUp' };

export function SignInScreen(props: SignInProps) {
  return <AuthScreen {...props} mode="signIn" />;
}

export function SignUpScreen(props: SignUpProps) {
  return <AuthScreen {...props} mode="signUp" />;
}

function AuthScreen({ navigation, mode }: AuthProps) {
  const isSignUp = mode === 'signUp';
  const scrollRef = useRef<ScrollView>(null);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [mode]);

  const submit = async () => {
    setMessage(null);
    const cleanEmail = email.trim().toLowerCase();

    const cleanHandle = normalizeHandle(handle);

    if (!cleanEmail || !password || (isSignUp && (!name.trim() || !cleanHandle))) {
      setMessage('Complete every field to continue.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (password.length < 8) {
      setMessage('Use at least 8 characters for your password.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (isSignUp && !isValidHandle(cleanHandle)) {
      setMessage('Handle must be 3–20 letters, numbers, or underscores.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (!supabase) {
      setMessage('Authentication has not been connected yet.');
      return;
    }

    setLoading(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    if (isSignUp) {
      try {
        if (!(await isHandleAvailable(cleanHandle))) {
          setLoading(false);
          setMessage(`@${cleanHandle} is already taken.`);
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          return;
        }
      } catch {
        setLoading(false);
        setMessage('Could not check that handle. Try again.');
        return;
      }
    }

    const result = isSignUp
      ? await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { display_name: name.trim(), handle: cleanHandle } },
        })
      : await supabase.auth.signInWithPassword({ email: cleanEmail, password });

    setLoading(false);

    if (result.error) {
      const duplicateHandle = isSignUp && /database error|duplicate|unique/i.test(result.error.message);
      setMessage(duplicateHandle ? `@${cleanHandle} is already taken.` : result.error.message);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (isSignUp && !result.data.session) {
      setMessage('Check your email to confirm your account.');
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        style={styles.flex}
      >
        <TouchableWithoutFeedback accessible={false} onPress={Keyboard.dismiss}>
          <ScrollView
            ref={scrollRef}
            automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
            contentContainerStyle={[styles.content, isSignUp && styles.signUpContent]}
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <Pressable
                accessibilityLabel="Go back"
                accessibilityRole="button"
                hitSlop={14}
                onPress={() => navigation.goBack()}
                style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
              >
                <Ionicons color={colors.ink} name="arrow-back" size={21} />
              </Pressable>
              <Text style={styles.wordmark}>DRINK</Text>
              <View style={styles.headerBalance} />
            </View>

            <View style={[styles.heading, isSignUp && styles.signUpHeading]}>
              <Text accessibilityRole="header" style={styles.title}>
                {isSignUp ? 'Create account' : 'Log in'}
              </Text>
              <Text style={styles.subtitle}>
                {isSignUp ? 'A few details to get started.' : 'Enter your account details.'}
              </Text>
            </View>

            <View style={[styles.form, isSignUp && styles.signUpForm]}>
              {isSignUp && (
                <>
                  <Field
                    autoComplete="name"
                    icon="person-outline"
                    label="Display name"
                    onChangeText={setName}
                    placeholder="Your full name"
                    textContentType="name"
                    value={name}
                  />
                  <Field
                    autoCapitalize="none"
                    autoCorrect={false}
                    icon="at-outline"
                    label="Handle"
                    maxLength={20}
                    onChangeText={(value) => setHandle(normalizeHandle(value))}
                    placeholder="your_handle"
                    value={handle}
                  />
                </>
              )}

              <Field
                autoCapitalize="none"
                autoComplete="email"
                icon="mail-outline"
                keyboardType="email-address"
                label="Email"
                onChangeText={setEmail}
                placeholder="name@company.com"
                textContentType="emailAddress"
                value={email}
              />

              <Field
                autoCapitalize="none"
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                icon="lock-closed-outline"
                label="Password"
                onChangeText={setPassword}
                placeholder="Minimum 8 characters"
                rightAction={
                  <Pressable
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    accessibilityRole="button"
                    hitSlop={12}
                    onPress={() => setShowPassword((visible) => !visible)}
                    style={({ pressed }) => pressed && styles.iconPressed}
                  >
                    <Ionicons
                      color={colors.muted}
                      name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                      size={19}
                    />
                  </Pressable>
                }
                secureTextEntry={!showPassword}
                textContentType={isSignUp ? 'newPassword' : 'password'}
                value={password}
              />

              {message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}

              <SubmitButton
                label={isSignUp ? 'Create account' : 'Continue'}
                loading={loading}
                onPress={submit}
              />
            </View>

            <View style={styles.alternateRow}>
              <Text style={styles.alternateText}>
                {isSignUp ? 'Already have an account?' : 'New to DRINK?'}
              </Text>
              <Pressable
                accessibilityRole="button"
                hitSlop={10}
                onPress={() => navigation.replace(isSignUp ? 'SignIn' : 'SignUp')}
              >
                <Text style={styles.alternateLink}>{isSignUp ? 'Log in' : 'Sign up'}</Text>
              </Pressable>
            </View>
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

type FieldProps = React.ComponentProps<typeof TextInput> & {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  rightAction?: React.ReactNode;
};

function Field({ icon, label, rightAction, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const wiggle = useRef(new Animated.Value(0)).current;

  const animateIcon = () => {
    wiggle.stopAnimation();
    wiggle.setValue(0);
    Animated.sequence([
      Animated.timing(wiggle, {
        toValue: 1,
        duration: 55,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(wiggle, {
        toValue: -1,
        duration: 80,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(wiggle, {
        toValue: 0.55,
        duration: 65,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(wiggle, {
        toValue: 0,
        duration: 55,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]).start();
  };

  const iconRotation = wiggle.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: ['-7deg', '0deg', '7deg'],
  });

  return (
    <View style={[styles.field, focused && styles.fieldFocused]}>
      <View style={styles.fieldIconColumn}>
        <Animated.View style={{ transform: [{ rotate: iconRotation }] }}>
          <Ionicons
            color={focused ? colors.ink : colors.muted}
            name={icon}
            size={19}
          />
        </Animated.View>
      </View>
      <View style={styles.fieldBody}>
        <Text style={[styles.fieldLabel, focused && styles.fieldLabelFocused]}>{label}</Text>
        <TextInput
          {...props}
          onBlur={(event) => {
            setFocused(false);
            props.onBlur?.(event);
          }}
          onFocus={(event) => {
            setFocused(true);
            animateIcon();
            props.onFocus?.(event);
          }}
          placeholderTextColor={colors.faint}
          selectionColor={colors.ink}
          style={[styles.input, props.style]}
        />
      </View>
      {rightAction && <View style={styles.rightAction}>{rightAction}</View>}
    </View>
  );
}

type SubmitButtonProps = {
  label: string;
  loading: boolean;
  onPress: () => void;
};

function SubmitButton({ label, loading, onPress }: SubmitButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={loading}
      onPress={onPress}
      style={({ pressed }) => [styles.submit, (pressed || loading) && styles.pressed]}
    >
      <Text style={styles.submitLabel}>{label}</Text>
      <View style={styles.submitArrow}>
        {loading ? (
          <ActivityIndicator color={colors.ink} size="small" />
        ) : (
          <Ionicons color={colors.ink} name="arrow-forward" size={18} />
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.canvas },
  content: {
    flexGrow: 1,
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 12,
  },
  signUpContent: { paddingTop: 12 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    width: 34,
    height: 34,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  wordmark: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 12,
    letterSpacing: 3.7,
    marginLeft: 3.7,
  },
  headerBalance: { width: 34 },
  heading: { marginTop: 54, marginBottom: 38 },
  signUpHeading: { marginTop: 25, marginBottom: 20 },
  title: {
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 44,
    lineHeight: 56,
    letterSpacing: -2.2,
  },
  subtitle: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 13,
  },
  form: { gap: 12 },
  signUpForm: { gap: 8 },
  field: {
    minHeight: 68,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.surface,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  fieldFocused: {
    borderColor: colors.ink,
    backgroundColor: colors.canvas,
  },
  fieldIconColumn: {
    width: 26,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  fieldBody: {
    flex: 1,
    paddingLeft: 7,
  },
  fieldLabel: {
    color: colors.muted,
    fontFamily: fonts.semibold,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.75,
    textTransform: 'uppercase',
  },
  fieldLabelFocused: { color: colors.ink },
  input: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    paddingHorizontal: 0,
    paddingTop: 3,
    paddingBottom: 0,
    minHeight: 25,
  },
  rightAction: { paddingLeft: 12, paddingRight: 1 },
  iconPressed: { opacity: 0.45 },
  message: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 17,
    marginHorizontal: 4,
    marginVertical: 2,
  },
  submit: {
    minHeight: 62,
    borderRadius: 31,
    paddingLeft: 24,
    paddingRight: 9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.ink,
    marginTop: 8,
  },
  submitLabel: {
    color: colors.inverse,
    fontFamily: fonts.semibold,
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: -0.15,
  },
  submitArrow: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inverse,
  },
  alternateRow: {
    marginTop: 'auto',
    paddingTop: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  alternateText: {
    color: colors.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
  },
  alternateLink: {
    color: colors.ink,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 17,
  },
  pressed: { opacity: 0.62, transform: [{ scale: 0.992 }] },
});
