import { AppAlert as Alert } from '../lib/dialogs';
import { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

const INTERVAL = 12 * 60 * 60 * 1000;
export function AccountPrompt({ userId, enabled, onSignIn, onSignUp, onVisibleChange }: { userId: string; enabled: boolean; onSignIn: () => void; onSignUp: () => void; onVisibleChange?: (visible: boolean) => void }) {
  const [nextAt, setNextAt] = useState<number | null>(null);
  const [due, setDue] = useState(false);
  const shown = useRef(false);
  const latest = useRef({ onSignIn, onSignUp, onVisibleChange });
  latest.current = { onSignIn, onSignUp, onVisibleChange };
  const key = `drink2:account-prompt:v1:${userId}`;
  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(key).then((value) => { if (active) setNextAt(Number(value) || 0); }).catch(() => { if (active) setNextAt(0); });
    return () => { active = false; latest.current.onVisibleChange?.(false); };
  }, [key]);
  useEffect(() => {
    const check = () => { if (nextAt !== null && Date.now() >= nextAt && AppState.currentState === 'active') setDue(true); };
    const timer = setTimeout(check, 1500);
    const interval = setInterval(check, 60_000);
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
    return () => { clearTimeout(timer); clearInterval(interval); listener.remove(); };
  }, [nextAt]);
  useEffect(() => {
    if (!enabled || !due || shown.current) return;
    shown.current = true;
    latest.current.onVisibleChange?.(true);
    let finished = false;
    const close = (action?: () => void) => {
      if (finished) return;
      finished = true; shown.current = false;
      const next = Date.now() + INTERVAL;
      setDue(false); setNextAt(next);
      void AsyncStorage.setItem(key, String(next)).catch(() => undefined);
      latest.current.onVisibleChange?.(false);
      action?.();
    };
    Alert.alert('Keep your nights', 'Create an account to save your profile, drink history and friends.', [
      { text: 'Not now', style: 'cancel', onPress: () => close() },
      { text: 'Sign in', onPress: () => close(latest.current.onSignIn) },
      { text: 'Create account', onPress: () => close(latest.current.onSignUp) },
    ], { cancelable: true, onDismiss: () => close() });
  }, [due, enabled, key]);
  return null;
}