import { AppAlert as Alert } from '../lib/dialogs';
import { useState } from 'react';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Entrance, SpringPressable, WiggleIcon, WigglePressable } from './Motion';
import { signInAsGuest } from '../lib/profile';
import { colors, fonts } from '../theme';

type Props = { onSignIn: () => void };

/**
 * The door. A guest scans the QR, types a name, and is in the event — no email, no password.
 * Lives above the navigator so signing in mid-flow cannot pull the screen out from under them.
 */
export function GuestWelcome({ onSignIn }: Props) {
  const [name, setName] = useState('');
  const [joining, setJoining] = useState(false);
  const ready = name.trim().length > 1;

  // The session landing is what dismisses this screen: App watches auth state and routes on.
  const enter = async () => {
    if (!ready || joining) return;
    setJoining(true);
    try {
      await signInAsGuest(name);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert('Could not join', 'Check your connection and try again.');
      setJoining(false);
    }
  };

  return (
    <View style={styles.layer}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.screen}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
            <View style={styles.content}>
              <Entrance delay={40}><Text style={styles.wordmark}>drink2</Text></Entrance>
              <Entrance delay={110} distance={22}>
                <Text accessibilityRole="header" style={styles.title}>You are{`\n`}on the list.</Text>
                <Text style={styles.body}>Tell the bar what to call you and you are in. No password, no email.</Text>
              </Entrance>

              <Entrance delay={190}>
                <Text style={styles.label}>YOUR NAME</Text>
                <TextInput
                  autoCapitalize="words"
                  autoCorrect={false}
                  autoFocus
                  maxLength={50}
                  onChangeText={setName}
                  onSubmitEditing={() => void enter()}
                  placeholder="Alex"
                  placeholderTextColor={colors.faint}
                  returnKeyType="go"
                  selectionColor={colors.ink}
                  style={styles.input}
                  textContentType="givenName"
                  value={name}
                />
              </Entrance>
            </View>

            <Entrance delay={250} style={styles.footer}>
              <SpringPressable disabled={!ready || joining} onPress={() => void enter()} style={[styles.enter, (!ready || joining) && styles.enterOff]}>
                <Text style={styles.enterText}>{joining ? 'Walking in' : 'Join the event'}</Text>
                {joining ? <ActivityIndicator color={colors.inverse} /> : <WiggleIcon color={colors.inverse} name="arrow-forward" size={20} />}
              </SpringPressable>
              <WigglePressable disabled={joining} onPress={onSignIn} style={styles.existing}>
                <Text style={styles.existingText}>I already have an account</Text>
              </WigglePressable>
            </Entrance>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill, zIndex: 20, backgroundColor: colors.canvas },
  screen: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },
  content: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 18 },
  wordmark: { color: colors.ink, fontFamily: fonts.extraBold, fontSize: 21, letterSpacing: -1, marginBottom: 26 },
  title: { color: colors.ink, fontFamily: fonts.regular, fontSize: 42, lineHeight: 58, letterSpacing: -2 },
  body: { color: colors.muted, fontFamily: fonts.regular, fontSize: 12, lineHeight: 20, maxWidth: 290, marginTop: 16 },
  label: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 8, letterSpacing: 1.2, marginTop: 40, marginBottom: 10 },
  input: { minHeight: 62, borderRadius: 20, backgroundColor: colors.surface, paddingHorizontal: 18, color: colors.ink, fontFamily: fonts.medium, fontSize: 17 },
  footer: { paddingHorizontal: 24, paddingBottom: 14 },
  enter: { minHeight: 62, borderRadius: 20, backgroundColor: colors.ink, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  enterOff: { opacity: .4 },
  enterText: { flexShrink: 1, color: colors.inverse, fontFamily: fonts.semibold, fontSize: 15 },
  existing: { minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  existingText: { color: colors.muted, fontFamily: fonts.semibold, fontSize: 11 },
});
