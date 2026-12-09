import type { ScrollViewInstance, ViewInstance } from 'react-native';
import { goBackSafely } from '../navigation/actions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import type { Session } from '@supabase/supabase-js';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Keyboard,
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

import { IconButton, SpringPressable, WiggleIcon } from '../components/Motion';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { authRedirectUrl, signInWithGoogle } from '../lib/googleAuth';
import { signInWithPasswordResilient } from '../lib/emailAuth';
import { isNetworkFailure } from '../lib/network';
import { supabase, waitForPersistedSession } from '../lib/supabase';
import { isHandleAvailable, isValidHandle, normalizeHandle } from '../lib/profile';
import { prepareGuestUpgrade } from '../lib/guestUpgrade';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';

type AuthCompletionProps = { onAuthenticated?: (session: Session) => void };
type SignInProps = NativeStackScreenProps<RootStackParamList, 'SignIn'> & AuthCompletionProps;
type SignUpProps = NativeStackScreenProps<RootStackParamList, 'SignUp'> & AuthCompletionProps;
type AuthProps = (SignInProps | SignUpProps) & { mode: 'signIn' | 'signUp' };

export function SignInScreen(props: SignInProps) {
  return <AuthScreen {...props} mode="signIn" />;
}

export function SignUpScreen(props: SignUpProps) {
  return <AuthScreen {...props} mode="signUp" />;
}

function AuthScreen({ navigation, mode, onAuthenticated }: AuthProps) {
  const isSignUp = mode === 'signUp';
  const scrollRef = useRef<ScrollViewInstance>(null);
  const submitInFlight = useRef(false);
  const mounted = useRef(true);
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [mode]);

  // Keyboard avoidance, measured by hand. KeyboardAvoidingView is unreliable here: Android runs
  // edge-to-edge, so "resize" never shrinks the window, and the password field ended up under the
  // keyboard. We pad the scroll content by exactly how far the keyboard overlaps the viewport,
  // then scroll the focused field (plus breathing room) into view.
  const viewportRef = useRef<ViewInstance>(null);
  const viewportHeight = useRef(0);
  const scrollOffset = useRef(0);
  const focusedField = useRef<ViewInstance | null>(null);
  const [keyboardOverlap, setKeyboardOverlap] = useState(0);
  const overlapRef = useRef(0);

  const revealFocusedField = useCallback(() => {
    const field = focusedField.current;
    const scroll = scrollRef.current;
    const content = scroll?.getInnerViewRef?.();
    if (!field || !scroll || !content) return;
    field.measureLayout(
      content,
      (_x, y, _width, height) => {
        const visible = viewportHeight.current - overlapRef.current;
        const top = y - FIELD_REVEAL_MARGIN;
        const bottom = y + height + KEYBOARD_GAP;
        if (bottom > scrollOffset.current + visible) {
          scroll.scrollTo({ y: Math.max(0, bottom - visible), animated: true });
        } else if (top < scrollOffset.current) {
          scroll.scrollTo({ y: Math.max(0, top), animated: true });
        }
      },
      () => {},
    );
  }, []);

  const handleFieldFocus = useCallback(
    (field: ViewInstance | null) => {
      focusedField.current = field;
      // If the keyboard is already up (moving between fields), reveal straight away; otherwise
      // the keyboard-show handler does it once the overlap padding is in place.
      if (overlapRef.current > 0) requestAnimationFrame(revealFocusedField);
    },
    [revealFocusedField],
  );

  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (event) => {
        const keyboardTop = event.endCoordinates.screenY;
        viewportRef.current?.measureInWindow((_x, y, _width, height) => {
          const overlap = Math.max(0, y + height - keyboardTop);
          overlapRef.current = overlap;
          setKeyboardOverlap(overlap);
        });
      },
    );
    const hide = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        overlapRef.current = 0;
        setKeyboardOverlap(0);
      },
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  useEffect(() => {
    if (keyboardOverlap > 0) requestAnimationFrame(revealFocusedField);
  }, [keyboardOverlap, revealFocusedField]);

  useEffect(() => {
    mounted.current = true;
    void supabase?.auth.getSession().then(({ data }) => {
      if (data.session && !data.session.user.is_anonymous && mounted.current) onAuthenticated?.(data.session);
    }).catch(() => undefined);

    const subscription = supabase?.auth.onAuthStateChange((_event, session) => {
      if (!session || session.user.is_anonymous || !mounted.current) return;
      setMessage(null);
      setLoading(false);
      setGoogleLoading(false);
      onAuthenticated?.(session);
    });
    return () => {
      mounted.current = false;
      subscription?.data.subscription.unsubscribe();
    };
  }, [onAuthenticated]);

  const submit = async () => {
    if (submitInFlight.current) return;
    setMessage(null);
    const cleanEmail = email.trim().toLowerCase();

    const cleanHandle = normalizeHandle(handle);

    if (!cleanEmail || !password || (isSignUp && (!name.trim() || !cleanHandle))) {
      setMessage('Complete every field to continue.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (isSignUp && password.length < 8) {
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

    submitInFlight.current = true;
    setLoading(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    let result;
    try {
      const { data: existing } = await supabase.auth.getSession();
      await prepareGuestUpgrade();
      if (isSignUp && existing.session?.user.is_anonymous) {
        // Check the handle before touching auth: a taken handle must not leave an email change pending.
        if (!(await isHandleAvailable(cleanHandle, existing.session.user.id))) {
          submitInFlight.current = false;
          if (mounted.current) { setLoading(false); setMessage(`@${cleanHandle} is already taken.`); }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          return;
        }
        const upgraded = await supabase.auth.updateUser({ email: cleanEmail, password, data: { display_name: name.trim(), handle: cleanHandle } }, { emailRedirectTo: authRedirectUrl });
        result = { error: upgraded.error, data: { user: upgraded.data.user, session: null as Session | null } };
        if (!upgraded.error) {
          const { error } = await supabase.from('profiles').update({ display_name: name.trim(), handle: cleanHandle }).eq('id', existing.session.user.id);
          // A database error (e.g. the handle was claimed meanwhile) is not a network failure: report it as itself.
          if (error) result = { error, data: { user: upgraded.data.user, session: null as Session | null } };
        }
      } else result = isSignUp
        ? await supabase.auth.signUp({
            email: cleanEmail,
            password,
            options: {
              data: { display_name: name.trim(), handle: cleanHandle },
              emailRedirectTo: authRedirectUrl,
            },
          })
        : await signInWithPasswordResilient(cleanEmail, password);
    } catch (error) {
      const persistedSession = isNetworkFailure(error)
        ? await waitForPersistedSession()
        : null;
      submitInFlight.current = false;
      if (mounted.current) setLoading(false);
      if (persistedSession && !persistedSession.user.is_anonymous) {
        onAuthenticated?.(persistedSession);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      if (mounted.current) setMessage('Could not reach the account service. Try again.');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    submitInFlight.current = false;
    if (mounted.current) setLoading(false);

    if (result.error) {
      const persistedSession = isNetworkFailure(result.error)
        ? await waitForPersistedSession()
        : null;
      if (persistedSession && !persistedSession.user.is_anonymous) {
        onAuthenticated?.(persistedSession);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      const duplicateHandle = isSignUp && /database error|duplicate|unique/i.test(result.error.message);
      const networkFailure = isNetworkFailure(result.error);
      if (mounted.current) setMessage(
        duplicateHandle
          ? `@${cleanHandle} is already taken.`
          : networkFailure
            ? 'Could not reach the account service. Check your connection and try again.'
            : result.error.message,
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }

    if (result.data.session) onAuthenticated?.(result.data.session);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    if (isSignUp && !result.data.session) {
      setMessage('Check your email to confirm your account.');
    }
  };

  const submitGoogle = async () => {
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    setMessage(null);
    setGoogleLoading(true);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      await prepareGuestUpgrade();
      const result = await signInWithGoogle();
      if (result.status === 'success') {
        onAuthenticated?.(result.session);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    } catch (error) {
      const networkFailure = isNetworkFailure(error);
      const persistedSession = networkFailure
        ? await waitForPersistedSession()
        : null;
      if (persistedSession && !persistedSession.user.is_anonymous) {
        onAuthenticated?.(persistedSession);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        return;
      }
      const nextMessage = networkFailure
        ? 'Could not reach Google sign-in. Check your connection and try again.'
        : error instanceof Error
          ? error.message
          : 'Could not sign in with Google. Try again.';
      setMessage(nextMessage);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      submitInFlight.current = false;
      if (mounted.current) setGoogleLoading(false);
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
      <View
        ref={viewportRef}
        onLayout={(event) => {
          viewportHeight.current = event.nativeEvent.layout.height;
        }}
        style={styles.flex}
      >
        <TouchableWithoutFeedback accessible={false} onPress={Keyboard.dismiss}>
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={[
              styles.content,
              isSignUp && styles.signUpContent,
              keyboardOverlap > 0 && { paddingBottom: keyboardOverlap + KEYBOARD_GAP },
            ]}
            onScroll={(event) => {
              scrollOffset.current = event.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={16}
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <IconButton
                accessibilityLabel="Go back"
                color={colors.ink}
                hitSlop={14}
                name="arrow-back"
                onPress={() => goBackSafely(navigation)}
                size={21}
                style={styles.backButton}
              />
              <View style={styles.headerBalance} />
            </View>

            <View style={[styles.heading, isSignUp && styles.signUpHeading]}>
              <Text accessibilityRole="header" style={styles.title}>
                {isSignUp ? 'Create account' : 'Log in'}
              </Text>
            </View>

            <View style={[styles.form, isSignUp && styles.signUpForm]}>
              {Platform.OS === 'android' && (
                <>
                  <GoogleSignInButton
                    accessibilityLabel={isSignUp ? 'Sign up with Google' : 'Sign in with Google'}
                    disabled={loading}
                    label={isSignUp ? 'Sign up with Google' : 'Continue with Google'}
                    loading={googleLoading}
                    onPress={submitGoogle}
                  />

                  <View style={styles.dividerRow}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>or</Text>
                    <View style={styles.dividerLine} />
                  </View>
                </>
              )}

              {isSignUp && (
                <>
                  <Field
                    onReveal={handleFieldFocus}
                    autoComplete="name"
                    icon="person-outline"
                    label="Display name"
                    onChangeText={setName}
                    placeholder="Your full name"
                    textContentType="name"
                    value={name}
                  />
                  <Field
                    onReveal={handleFieldFocus}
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
                onReveal={handleFieldFocus}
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
                onReveal={handleFieldFocus}
                autoCapitalize="none"
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                icon="lock-closed-outline"
                label="Password"
                onChangeText={setPassword}
                placeholder={isSignUp ? 'Minimum 8 characters' : 'Your password'}
                rightAction={
                  <IconButton
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    color={colors.muted}
                    hitSlop={12}
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    onPress={() => setShowPassword((visible) => !visible)}
                    size={19}
                  />
                }
                secureTextEntry={!showPassword}
                textContentType={isSignUp ? 'newPassword' : 'password'}
                value={password}
              />

              {message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}

              <SubmitButton
                label={isSignUp ? 'Create account' : 'Continue'}
                loading={loading || googleLoading}
                onPress={submit}
              />
            </View>

            <View style={styles.alternateRow}>
              <Text style={styles.alternateText}>
                {isSignUp ? 'Already have an account?' : 'New to drink2?'}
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
      </View>
    </SafeAreaView>
  );
}

type FieldProps = React.ComponentProps<typeof TextInput> & {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  rightAction?: React.ReactNode;
  /** Called with the field's container when it gains focus, so the screen can keep it above the keyboard. */
  onReveal?: (field: ViewInstance | null) => void;
};

function Field({ icon, label, rightAction, onReveal, ...props }: FieldProps) {
  const [focused, setFocused] = useState(false);
  const containerRef = useRef<ViewInstance>(null);
  const wiggle = useRef(new Animated.Value(0)).current;
  // 0 = resting, 1 = active. Drives the fill, outline and label colour together.
  const focus = useRef(new Animated.Value(0)).current;

  const animateFocus = (toValue: 0 | 1) => {
    focus.stopAnimation();
    Animated.timing(focus, {
      toValue,
      duration: toValue ? 180 : 140,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  };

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

  const fieldBackground = focus.interpolate({ inputRange: [0, 1], outputRange: [colors.surface, colors.canvas] });
  // Soft grey rather than full ink, so the active outline reads clearly without feeling harsh.
  const fieldBorder = focus.interpolate({ inputRange: [0, 1], outputRange: [colors.surface, colors.faint] });
  const labelColor = focus.interpolate({ inputRange: [0, 1], outputRange: [colors.muted, colors.ink] });

  return (
    <View ref={containerRef}>
      <Animated.View style={[styles.field, { backgroundColor: fieldBackground, borderColor: fieldBorder }]}>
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
        <Animated.Text style={[styles.fieldLabel, { color: labelColor }]}>{label}</Animated.Text>
        <TextInput
          {...props}
          onBlur={(event) => {
            setFocused(false);
            animateFocus(0);
            props.onBlur?.(event);
          }}
          onFocus={(event) => {
            setFocused(true);
            animateFocus(1);
            animateIcon();
            onReveal?.(containerRef.current);
            props.onFocus?.(event);
          }}
          placeholderTextColor={colors.faint}
          selectionColor={colors.ink}
          style={[styles.input, props.style]}
        />
      </View>
        {rightAction && <View style={styles.rightAction}>{rightAction}</View>}
      </Animated.View>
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
    <SpringPressable
      accessibilityRole="button"
      disabled={loading}
      onPress={onPress}
      style={[styles.submit, loading && styles.pressed]}
    >
      <Text style={styles.submitLabel}>{label}</Text>
      <View style={styles.submitArrow}>
        {loading ? (
          <ActivityIndicator color={colors.ink} size="small" />
        ) : (
          <WiggleIcon color={colors.ink} name="arrow-forward" size={18} />
        )}
      </View>
    </SpringPressable>
  );
}

const FIELD_REVEAL_MARGIN = 24;
// Clear space kept between the focused field and the top of the keyboard.
const KEYBOARD_GAP = 56;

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
  headerBalance: { width: 34 },
  heading: { marginTop: 54, marginBottom: 38 },
  signUpHeading: { marginTop: 24, marginBottom: 20 },
  title: {
    color: colors.ink,
    fontFamily: fonts.regular,
    fontSize: 44,
    lineHeight: 61,
    letterSpacing: -2.2,
  },
  form: { gap: 12 },
  signUpForm: { gap: 8 },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: 3,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.surface },
  dividerText: {
    color: colors.muted,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 16,
  },
  field: {
    minHeight: 68,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.surface,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  fieldIconColumn: {
    width: 26,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  fieldBody: {
    flex: 1,
    paddingLeft: 8,
  },
  fieldLabel: {
    color: colors.muted,
    fontFamily: fonts.semibold,
    fontSize: 9,
    lineHeight: 13,
    letterSpacing: 0.75,
    textTransform: 'uppercase',
  },
  input: {
    color: colors.ink,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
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
    paddingRight: 8,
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
    lineHeight: 21,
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
