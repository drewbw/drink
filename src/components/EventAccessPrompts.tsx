import { AppAlert as Alert } from '../lib/dialogs';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { acknowledgeEventNotice, getEventPrompts, respondEventRequest, type EventPrompt } from '../lib/eventAccess';
import { createCoalescedRefresh } from '../lib/refresh';
import { errorText } from '../lib/errors';
import { supabase } from '../lib/supabase';

export function EventAccessPrompts({ userId, enabled, onRemoved, onVisibleChange }: { userId: string; enabled: boolean; onRemoved: (eventId: string) => void; onVisibleChange?: (visible: boolean) => void }) {
  const [prompts, setPrompts] = useState<EventPrompt[]>([]);
  const [busy, setBusy] = useState(false);
  const [snoozed, setSnoozed] = useState(new Set<string>());
  const latest = useRef({ enabled, onRemoved });
  latest.current = { enabled, onRemoved };
  const mounted = useRef(true);
  const refresh = useMemo(() => createCoalescedRefresh(async () => {
    if (!latest.current.enabled) return;
    try { const next = await getEventPrompts(); if (mounted.current) setPrompts(next); } catch { /* Retry on foreground or the next poll. */ }
  }, 500), [userId]);
  useEffect(() => {
    mounted.current = true;
    void refresh.run();
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') { setSnoozed(new Set()); refresh.schedule(); }
    });
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh.schedule(); }, 30_000);
    const channel = supabase?.channel(`access-prompts-${userId}-${Math.random().toString(36).slice(2, 10)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_access_notices', filter: `user_id=eq.${userId}` }, () => refresh.schedule())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'event_access_requests' }, () => refresh.schedule()).subscribe();
    return () => { mounted.current = false; refresh.cancelPending(); clearInterval(timer); foreground.remove(); if (channel && supabase) void supabase.removeChannel(channel); };
  }, [refresh, userId]);
  useEffect(() => { if (enabled) refresh.schedule(); }, [enabled, refresh]);
  const prompt = enabled ? prompts.find((item) => !snoozed.has(`${item.id}:${item.created_at}`)) : undefined;
  useEffect(() => { onVisibleChange?.(Boolean(prompt)); }, [Boolean(prompt), onVisibleChange]);
  useEffect(() => () => { onVisibleChange?.(false); }, [onVisibleChange]);
  const busyRef = useRef(false);
  const presented = useRef<string | null>(null);
  const [promptAttempt, setPromptAttempt] = useState(0);
  const dismiss = () => {
    presented.current = null;
    if (prompt) setSnoozed((value) => new Set([...value, `${prompt.id}:${prompt.created_at}`]));
  };
  const respond = async (decision?: 'approve' | 'decline' | 'ban') => {
    if (!prompt || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (prompt.kind === 'notice') {
        await acknowledgeEventNotice(prompt.id);
        if (/kicked|banned/.test(prompt.message)) latest.current.onRemoved(prompt.event_id);
      } else if (decision) await respondEventRequest(prompt.id, prompt.kind, decision);
      if (mounted.current) { setPrompts((rows) => rows.filter((row) => row.id !== prompt.id)); refresh.schedule(); }
    } catch (error) { Alert.alert('Could not save response', errorText(error), [{ text: 'Later', style: 'cancel', onPress: dismiss }, { text: 'Try again', onPress: () => { presented.current = null; setPromptAttempt((value) => value + 1); } }]); }
    finally { busyRef.current = false; if (mounted.current) setBusy(false); }
  };
  useEffect(() => {
    if (!prompt || busy || AppState.currentState !== 'active') return;
    const key = `${prompt.id}:${prompt.created_at}`;
    if (presented.current === key) return;
    presented.current = key;
    let acted = false;
    const run = (decision?: 'approve' | 'decline' | 'ban') => { acted = true; void respond(decision); };
    const later = () => { acted = true; dismiss(); };
    if (prompt.kind === 'notice') {
      Alert.alert(prompt.event_title, prompt.message, [{ text: 'OK', onPress: () => run() }], { cancelable: false });
    } else {
      const buttons = prompt.kind === 'join' ? [
        { text: 'Decline', onPress: () => run('decline') },
        { text: 'Approve', onPress: () => run('approve') },
        { text: 'Ban from event', style: 'destructive' as const, onPress: () => {
          acted = true;
          const back = () => { presented.current = null; setPromptAttempt((value) => value + 1); };
          Alert.alert(`Ban ${prompt.name}?`, 'They will not be able to request this event again.', [
            { text: 'Cancel', style: 'cancel', onPress: back }, { text: 'Ban', style: 'destructive', onPress: () => run('ban') },
          ], { cancelable: false });
        } },
      ] : [
        { text: 'Later', style: 'cancel' as const, onPress: later },
        { text: 'Decline', onPress: () => run('decline') }, { text: 'Approve', onPress: () => run('approve') },
      ];
      Alert.alert(prompt.event_title, `${prompt.name} is requesting ${prompt.kind === 'join' ? 'to join.' : `to become a ${prompt.requested_role}.`}`, buttons, { cancelable: true, onDismiss: () => { if (!acted) dismiss(); } });
    }
  }, [prompt, busy, promptAttempt]);
  return null;
}
