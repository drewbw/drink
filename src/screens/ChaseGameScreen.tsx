import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { ActivityIndicator, AppState, BackHandler, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Entrance, IconButton, SpringPressable } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { NativeActionSheet } from '../components/NativeActionSheet';
import { LiquidSegmented } from '../components/LiquidSegmented';
import { LiquidSwitch } from '../components/LiquidSwitch';
import { ChaseRadar } from '../components/ChaseRadar';
import { AppAlert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { createCoalescedRefresh } from '../lib/refresh';
import { supabase } from '../lib/supabase';
import { playSound } from '../lib/sounds';
import { chaseAction, getChaseSnapshot } from '../lib/chaseApi';
import { useChaseLocation, type ChaseFix, type LocationAccess } from '../lib/chaseLocation';
import {
  CHASE_DEFAULTS, CHASE_RULES, CHASE_TINT, DURATIONS, HEAD_STARTS, PING_INTERVALS, bearingDegrees, chaseResults, chaseStage, clock, compassPoint, copCount,
  distanceMetres, formatDistance, freeRobbers, isHunter, minutesLabel, nextPingAt, secondsUntil, type ChasePlayer, type ChaseRoom, type ChaseSettings, type ChaseSnapshot,
} from '../lib/chase';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { partyGameStyles as s } from '../components/partyGameStyles';

type Props = NativeStackScreenProps<RootStackParamList, 'ChaseGame'>;
const KEEP_AWAKE = 'chase';
const REPORT_EVERY_MS = 15000;
const tap = () => { void Haptics.selectionAsync().catch(() => undefined); };
const buzz = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); };
const listNames = (people: { name: string }[]) => people.length < 3 ? people.map(p => p.name).join(' & ') : `${people.slice(0, -1).map(p => p.name).join(', ')} & ${people[people.length - 1].name}`;

function Button({ label, onPress, disabled = false, secondary = false }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return <SpringPressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => { tap(); onPress(); }} style={[s.button, secondary && s.secondary, disabled && { opacity: .4 }]}><Text style={[s.buttonText, secondary && { color: colors.ink }]}>{label}</Text></SpringPressable>;
}
function Waiting({ text }: { text: string }) { return <View accessibilityLiveRegion="polite" style={s.waiting}><View style={s.waitDot} /><Text style={s.waitText}>{text}</Text></View>; }

export function ChaseGameScreen({ navigation, route }: Props) {
  const eventId = route.params.eventId;
  const focused = useIsFocused();
  const [snapshot, setSnapshot] = useState<ChaseSnapshot | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ChaseSettings>(CHASE_DEFAULTS);
  const [setupOpen, setSetupOpen] = useState(false);
  const [options, setOptions] = useState(false);
  const [now, setNow] = useState(Date.now());
  const alive = useRef(true), lock = useRef(false), offset = useRef(0);
  const refresh = useRef<ReturnType<typeof createCoalescedRefresh> | null>(null);

  const apply = useCallback((next: ChaseSnapshot) => {
    if (!alive.current) return;
    if (next.server_now && Number.isFinite(Date.parse(next.server_now))) offset.current = Date.parse(next.server_now) - Date.now();
    setSnapshot(current => current?.room && next.room && current.room.id === next.room.id && current.room.version > next.room.version ? current : next);
    setLoaded(true);
  }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const room = snapshot?.room ?? null;
  const me = snapshot?.user_id ?? '';
  const serverNow = now + offset.current;
  const stage = room ? chaseStage(room, serverNow) : null;
  const mine = room?.players.find(p => p.id === me) ?? null;
  const live = room?.phase === 'live' && stage !== 'finished';
  const playing = !!mine && live;
  const hunting = playing && room!.role === 'cop';
  const running = playing && room!.role === 'robber';

  useEffect(() => {
    if (!focused) return;
    const loader = createCoalescedRefresh(async () => {
      try { const next = await getChaseSnapshot(eventId); apply(next); if (alive.current) setError(''); }
      catch (cause) { if (alive.current) { setError(errorText(cause)); setLoaded(true); } }
    }, 180);
    refresh.current = loader;
    void loader.run();
    const channel = supabase?.channel(`chase-${eventId}-${Math.random().toString(36).slice(2, 10)}`).on('postgres_changes', { event: '*', schema: 'public', table: 'party_game_signals', filter: 'event_id=eq.' + eventId }, () => loader.schedule()).subscribe() ?? null;
    const poll = setInterval(() => { if (AppState.currentState === 'active') loader.schedule(); }, live ? 5000 : 12000);
    const state = AppState.addEventListener('change', value => { if (value === 'active') loader.schedule(); });
    return () => { loader.cancelPending(); clearInterval(poll); state.remove(); if (channel) void supabase?.removeChannel(channel); };
  }, [eventId, focused, live, apply]);

  // One clock for every countdown on the screen.
  useEffect(() => { if (room?.phase !== 'live') return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [room?.phase]);
  // The moment a ping or the final whistle is due, ask the server instead of waiting for the next poll.
  const dueAt = room && live ? (stage === 'headstart' ? Date.parse(room.hunt_at!) : nextPingAt(room, serverNow)) : null;
  useEffect(() => {
    if (!dueAt) return;
    const timer = setTimeout(() => refresh.current?.schedule(), Math.max(0, dueAt - (Date.now() + offset.current)) + 900);
    return () => clearTimeout(timer);
  }, [dueAt]);
  useEffect(() => { if (room?.phase === 'live' && stage === 'finished') refresh.current?.schedule(); }, [room?.phase, stage]);

  // Keep the phone awake for anyone in a running chase: a sleeping phone sends no pings.
  useEffect(() => {
    if (!playing || !focused) return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    return () => { void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined); };
  }, [playing, focused]);

  const location = useChaseLocation(playing && focused, hunting);
  // Robbers report their newest fix on a steady beat. The server decides what the cops get to see, and when.
  const fixRef = useRef<ChaseFix | null>(null), sentAt = useRef(0), roomId = room?.id;
  fixRef.current = location.fix;
  const report = useCallback(async () => {
    const fix = fixRef.current;
    // A robber hiding in one spot still checks in on every beat; a fix that has gone stale is not passed off as current.
    if (!fix || !roomId || Date.now() - fix.at > 60000 || Date.now() - sentAt.current < 5000) return;
    sentAt.current = Date.now();
    try { apply(await chaseAction(eventId, 'report', { id: roomId, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy })); } catch { sentAt.current = 0; }
  }, [apply, eventId, roomId]);
  useEffect(() => {
    if (!running || !focused) return;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void report(); }, REPORT_EVERY_MS);
    return () => clearInterval(timer);
  }, [running, focused, report]);
  const hasFix = !!location.fix;
  useEffect(() => { if (running && focused && hasFix) void report(); }, [running, focused, hasFix, report]);

  // Cues: the cops are released, a ping lands, the chase ends.
  const cue = useRef('');
  useEffect(() => {
    if (!room || !mine) return;
    const key = `${room.id}:${stage}:${stage === 'hunt' ? room.ping_no : ''}`;
    if (cue.current === key) return;
    const first = cue.current === '' || !cue.current.startsWith(room.id);
    cue.current = key;
    if (first) return;
    if (stage === 'finished') { playSound('success'); buzz(); }
    else if (stage === 'headstart' || stage === 'hunt') { playSound('transition'); buzz(); }
  }, [room, mine, stage]);

  const act = async (operation: string, payload: Record<string, unknown> = {}) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { const next = await chaseAction(eventId, operation, { id: room?.id, ...payload }); apply(next); if (operation === 'create') setSetupOpen(false); }
    catch (cause) { if (alive.current) { setError(errorText(cause)); refresh.current?.schedule(); } }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  /** Ask for location before someone commits to a chase, so the prompt never lands mid-run. */
  const withLocation = async (then: () => void) => {
    const ok = await location.request();
    if (ok) { then(); return; }
    AppAlert.alert('Location is off', 'Cops & Robbers needs your location while a chase is running. You can still join, but the cops will see you as “no signal” and your radar will be blank.', [
      { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } },
      { text: 'Join anyway', onPress: then },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const leavePage = useCallback(() => {
    if (setupOpen) { setSetupOpen(false); return; }
    if (running) {
      AppAlert.alert('Step away from the chase?', 'You stay in the game, but your pings stop while this screen is closed. The cops will see you as “no signal”.', [{ text: 'Stay', style: 'cancel' }, { text: 'Step away', style: 'destructive', onPress: () => goBackSafely(navigation) }]);
      return;
    }
    goBackSafely(navigation);
  }, [navigation, running, setupOpen]);
  useEffect(() => {
    if (!focused) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { leavePage(); return true; });
    return () => listener.remove();
  }, [focused, leavePage]);

  const host = !!room && room.host === me;
  const confirmEnd = () => AppAlert.alert('End the chase for everyone?', 'Nobody wins. You can set up another straight away.', [{ text: 'Keep playing', style: 'cancel' }, { text: 'End chase', style: 'destructive', onPress: () => void act('end') }]);
  const showSetup = loaded && (setupOpen || !room);

  let body: ReactNode;
  if (!loaded) body = <View style={s.privacy}><ActivityIndicator color={colors.muted} /></View>;
  else if (showSetup) body = <Setup value={draft} onChange={setDraft} busy={busy} open={!!snapshot?.event_open} onCreate={() => void withLocation(() => void act('create', { ...draft }))} />;
  else if (room!.phase === 'lobby') body = <Lobby room={room!} me={me} busy={busy} onJoin={() => void withLocation(() => void act('join'))} onAct={(operation, payload) => void act(operation, payload)} />;
  else if (stage === 'finished' || room!.phase === 'finished') body = <Finished room={room!} me={me} settling={room!.phase === 'live'} busy={busy} onAgain={() => { setDraft({ head_start: room!.head_start, ping_every: room!.ping_every, duration: room!.duration, cops: room!.cops, recruit: room!.recruit }); setSetupOpen(true); }} onBack={() => goBackSafely(navigation)} />;
  else if (!mine) body = <Watching room={room!} now={serverNow} />;
  else if (stage === 'headstart') body = <HeadStart room={room!} me={mine} now={serverNow} access={location.access} onFixLocation={() => void location.request().then(ok => { if (!ok) void Linking.openSettings(); })} />;
  else if (room!.role === 'cop') body = <Hunt room={room!} me={mine} now={serverNow} fix={location.fix} heading={location.heading} access={location.access} host={host} busy={busy} onFixLocation={() => void location.request().then(ok => { if (!ok) void Linking.openSettings(); })} onAct={(operation, payload) => void act(operation, payload)} />;
  else if (room!.role === 'robber') body = <Run room={room!} now={serverNow} fix={location.fix} access={location.access} busy={busy} onFixLocation={() => void location.request().then(ok => { if (!ok) void Linking.openSettings(); })} onCaught={by => void act('caught', by ? { player: by } : {})} />;
  else body = <Cells room={room!} now={serverNow} />;

  return <SafeAreaView edges={['top', 'bottom']} style={s.screen}>
    <View style={s.header}><IconButton accessibilityLabel="Back from Cops & Robbers" color={colors.ink} name="arrow-back" onPress={leavePage} style={s.headerIcon} /><Text style={s.wordmark}>Cops & Robbers</Text><IconButton accessibilityLabel="Chase options and rules" color={colors.ink} name="ellipsis-horizontal" onPress={() => setOptions(true)} style={s.headerIcon} /></View>
    {error ? <Pressable accessibilityRole="button" onPress={() => refresh.current?.schedule()} style={s.error}><Text style={s.errorText}>{error} Tap to refresh.</Text></Pressable> : null}
    {body}
    <NativeActionSheet visible={options} title="Cops & Robbers" message={CHASE_RULES} onClose={() => setOptions(false)} actions={[
      ...(room && room.phase !== 'finished' && room.can_takeover && mine && !host ? [{ label: 'Take over as host', detail: 'The previous host has been away for 90 seconds', icon: 'swap-horizontal-outline' as const, onPress: () => void act('takeover') }] : []),
      ...(room && room.phase !== 'finished' && (host || snapshot?.can_manage) ? [{ label: 'End this chase', icon: 'stop-circle-outline' as const, destructive: true, onPress: confirmEnd }] : []),
      { label: 'Got it', icon: 'checkmark-outline' as const, onPress: () => undefined },
    ]} />
  </SafeAreaView>;
}

/** A flat two-tone panel: the badge on one side, the getaway on the other. */
export function ChaseHero({ compact = false }: { compact?: boolean }) {
  return <View accessible={false} style={[c.hero, compact && { height: 96 }]}>
    <View style={[c.heroHalf, { backgroundColor: CHASE_TINT.cop }]}><Ionicons name="shield-half-outline" size={compact ? 34 : 50} color={colors.ink} /></View>
    <View style={[c.heroHalf, { backgroundColor: CHASE_TINT.robber }]}><Ionicons name="walk-outline" size={compact ? 34 : 50} color={colors.ink} /></View>
    <View style={c.heroPin}><Ionicons name="locate-outline" size={compact ? 16 : 20} color="white" /></View>
  </View>;
}

function Stepper({ value, min, max, onChange, disabled }: { value: number; min: number; max: number; onChange: (value: number) => void; disabled?: boolean }) {
  const step = (delta: number, label: string, icon: 'remove' | 'add') => {
    const off = disabled || value + delta < min || value + delta > max;
    return <SpringPressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }} disabled={off} onPress={() => { tap(); onChange(value + delta); }} style={[c.step, off && { opacity: .35 }]}><Ionicons name={icon} size={18} color={colors.ink} /></SpringPressable>;
  };
  return <View style={c.stepper}>{step(-1, 'Fewer cops', 'remove')}<Text accessibilityLabel={`${value} ${value === 1 ? 'cop' : 'cops'}`} style={c.stepValue}>{value}</Text>{step(1, 'More cops', 'add')}</View>;
}

function Rules({ value, onChange, disabled = false }: { value: ChaseSettings; onChange: (next: ChaseSettings) => void; disabled?: boolean }) {
  const segment = (label: string, hint: string, key: 'head_start' | 'ping_every' | 'duration', choices: number[]) => <View style={s.field}>
    <Text style={s.label}>{label}</Text>
    <LiquidSegmented accessibilityLabel={label} disabled={disabled} height={50} inset={3} radius={12} fontSize={12} thumbColor="white" activeColor={colors.ink} inactiveColor={colors.muted} options={choices.map(seconds => ({ value: String(seconds), label: minutesLabel(seconds) }))} value={String(value[key])} onChange={next => onChange({ ...value, [key]: Number(next) })} />
    <Text style={s.hint}>{hint}</Text>
  </View>;
  return <View>
    {segment('Head start', 'How long the robbers get to run before the cops are released.', 'head_start', HEAD_STARTS)}
    {segment('Location ping every', 'How often the cops see where each free robber is.', 'ping_every', PING_INTERVALS)}
    {segment('The hunt lasts', 'Any robber still free at the end wins it for the robbers.', 'duration', DURATIONS)}
    <View style={[s.field, s.rowBetween]}><View style={{ flex: 1 }}><Text style={s.label}>Cops</Text><Text style={s.hint}>Dealt at random. There’s always at least one robber.</Text></View><Stepper value={value.cops} min={1} max={8} disabled={disabled} onChange={cops => onChange({ ...value, cops })} /></View>
    <View style={s.field}><LiquidSwitch label="Caught robbers join the cops" icon="people-outline" value={value.recruit} onChange={recruit => { if (!disabled) onChange({ ...value, recruit }); }} /></View>
  </View>;
}

const STEPS: [keyof typeof Ionicons.glyphMap, string, string][] = [
  ['people-outline', 'Everyone joins the lobby', 'Open Games in this event on your own phone. Badges are dealt at random.'],
  ['walk-outline', 'Robbers get a head start', 'Run, hide, keep moving. The cops stay put until the timer ends.'],
  ['locate-outline', 'Cops get a ping', 'On a timer, every cop sees where each free robber was at that moment.'],
  ['hand-left-outline', 'Don’t get caught', 'A tag is a catch. Last the whole hunt and the robbers win.'],
];
function Setup({ value, onChange, busy, open, onCreate }: { value: ChaseSettings; onChange: (next: ChaseSettings) => void; busy: boolean; open: boolean; onCreate: () => void }) {
  return <><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.setup}>
    <ChaseHero />
    <Entrance distance={8}><Text style={s.setupTitle}>Cops & Robbers</Text><Text style={s.body}>A real chase, out in the world. Robbers run, cops hunt, and a location ping keeps it close.</Text></Entrance>
    <View style={c.steps}>{STEPS.map(([icon, title, detail], index) => <View key={title} style={c.stepRow}><View style={[s.mark, s.markSmall]}><Ionicons name={icon} size={19} color={colors.ink} /></View><View style={{ flex: 1 }}><Text style={c.stepTitle}>{index + 1}. {title}</Text><Text style={s.hint}>{detail}</Text></View></View>)}</View>
    <Rules value={value} onChange={onChange} />
    <Text style={s.footnote}>Play on foot. Stay off roads and private property. Location is only used while a chase is running and is deleted when it ends.</Text>
  </ScrollView><View style={s.footer}><Button label={busy ? 'Opening the lobby…' : 'Open the lobby'} disabled={busy || !open} onPress={onCreate} /></View></>;
}

function Lobby({ room, me, busy, onJoin, onAct }: { room: ChaseRoom; me: string; busy: boolean; onJoin: () => void; onAct: (operation: string, payload?: Record<string, unknown>) => void }) {
  const host = room.host === me, joined = room.players.some(p => p.id === me), n = room.players.length;
  const cops = copCount(room, Math.max(2, n));
  return <ScrollView contentContainerStyle={s.roundScroll} showsVerticalScrollIndicator={false}>
    <ChaseHero compact />
    <View><Text style={s.label}>Lobby · {n} in</Text><Text style={s.stageTitle}>Waiting for the crew</Text><Text style={s.body}>Everyone opens Games in this event and joins. You need at least 2 players, each on their own phone.</Text></View>
    <View style={s.playerList}>{room.players.map(p => <View key={p.id} style={s.playerRow}><ProfileAvatar name={p.name} uri={p.avatar} size={38} /><Text style={s.playerName}>{p.name}{p.id === me ? ' (you)' : ''}</Text>{p.id === room.host ? <Text style={s.pill}>HOST</Text> : host ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name} from the lobby`} onPress={() => onAct('remove', { player: p.id })} disabled={busy} style={s.headerIcon}><Ionicons name="close-outline" size={19} /></Pressable> : null}</View>)}</View>
    {host ? <Rules value={room} disabled={busy} onChange={next => onAct('settings', { head_start: next.head_start, ping_every: next.ping_every, duration: next.duration, cops: next.cops, recruit: next.recruit })} />
      : <View style={c.summary}><Text style={s.label}>The rules</Text><Text style={[s.body, { color: colors.ink }]}>{minutesLabel(room.head_start)} head start · ping every {minutesLabel(room.ping_every)} · {minutesLabel(room.duration)} hunt</Text><Text style={s.hint}>{cops} {cops === 1 ? 'cop' : 'cops'}, dealt at random.{room.recruit ? ' Caught robbers join the cops.' : ''}</Text></View>}
    {!joined ? <Button label="I’m in" disabled={busy} onPress={onJoin} />
      : host ? <Button label={n < 2 ? '1 more to get started' : `Start the chase · ${cops} ${cops === 1 ? 'cop' : 'cops'}, ${n - cops} ${n - cops === 1 ? 'robber' : 'robbers'}`} disabled={busy || n < 2} onPress={() => onAct('start')} />
      : <><Waiting text="The host starts the chase when everyone’s here." /><Button secondary label="Leave lobby" disabled={busy} onPress={() => onAct('leave')} /></>}
    {room.can_takeover && joined && !host ? <Button secondary label="Host away? Take over" disabled={busy} onPress={() => onAct('takeover')} /> : null}
    <Text style={s.footnote}>Keep drink2 open while you play so your pings go through.</Text>
  </ScrollView>;
}

function LocationNote({ access, fix, onFix, forCop = false }: { access: LocationAccess; fix?: ChaseFix | null; onFix: () => void; forCop?: boolean }) {
  if (access === 'granted' || access === 'checking') {
    if (fix === undefined || fix || access === 'checking') return null;
    return <View style={c.note}><Ionicons name="navigate-outline" size={16} color={colors.muted} /><Text style={[s.hint, { flex: 1 }]}>Finding your location. Step into the open if it takes a while.</Text></View>;
  }
  return <Pressable accessibilityRole="button" onPress={onFix} style={c.note}><Ionicons name="alert-circle-outline" size={17} color={colors.ink} /><Text style={[s.hint, { flex: 1, color: colors.ink }]}>{access === 'off' ? 'Location services are off on this phone.' : 'drink2 can’t see your location.'} {forCop ? 'Your radar can’t place anyone.' : 'The cops see you as “no signal”.'} Tap to fix.</Text></Pressable>;
}

function Roster({ room, title }: { room: ChaseRoom; title: string }) {
  const cops = room.players.filter(p => p.role === 'cop'), robbers = room.players.filter(p => p.role === 'robber');
  const row = (p: ChasePlayer) => <View key={p.id} style={[s.playerRow, { minHeight: 46 }]}><ProfileAvatar name={p.name} uri={p.avatar} size={32} /><Text style={[s.playerName, p.caught_at ? { color: colors.muted } : null]}>{p.name}</Text><Text style={s.resultCount}>{p.role === 'cop' ? 'Cop' : p.caught_at ? 'Caught' : 'Free'}</Text></View>;
  return <View><Text style={s.label}>{title}</Text><View style={s.playerList}>{cops.map(row)}{robbers.map(row)}</View></View>;
}

function HeadStart({ room, me, now, access, onFixLocation }: { room: ChaseRoom; me: ChasePlayer; now: number; access: LocationAccess; onFixLocation: () => void }) {
  const cop = me.role === 'cop', left = secondsUntil(room.hunt_at, now);
  const cops = room.players.filter(p => p.role === 'cop');
  return <ScrollView contentContainerStyle={s.roundScroll} showsVerticalScrollIndicator={false}>
    <Entrance distance={10}><View style={[c.reveal, { backgroundColor: cop ? CHASE_TINT.cop : CHASE_TINT.robber }]}>
      <Ionicons name={cop ? 'shield-half-outline' : 'walk-outline'} size={44} color={colors.ink} />
      <View><Text style={c.revealLabel}>You’re</Text><Text style={c.revealRole}>{cop ? 'A cop' : 'A robber'}</Text></View>
      <View><Text accessibilityLiveRegion="none" style={c.bigClock}>{clock(left)}</Text><Text style={c.revealLabel}>{cop ? 'until you’re released' : 'until the cops are released'}</Text></View>
      <Text style={c.revealCopy}>{cop ? `Stay where you are. When the timer ends you’ll see where every robber is, then again every ${minutesLabel(room.ping_every)}.` : `Run. The cops get your location the moment they’re released, then every ${minutesLabel(room.ping_every)}. Last ${minutesLabel(room.duration)} and you win.`}</Text>
    </View></Entrance>
    <LocationNote access={access} onFix={onFixLocation} forCop={cop} />
    <View style={c.note}><Ionicons name="shield-half-outline" size={16} color={colors.muted} /><Text style={[s.hint, { flex: 1 }]}>{`${cops.length === 1 ? 'The cop' : 'The cops'}: ${listNames(cops)}`}</Text></View>
    <Text style={s.footnote}>Play on foot. Stay off roads and private property.</Text>
  </ScrollView>;
}

function HuntClock({ room, now }: { room: ChaseRoom; now: number }) {
  const next = nextPingAt(room, now), toPing = next ? Math.max(0, Math.ceil((next - now) / 1000)) : 0;
  const fraction = Math.min(1, Math.max(0, 1 - toPing / room.ping_every));
  return <View style={{ gap: 9 }}>
    <View style={s.rowBetween}><Text style={s.label}>Next ping in {clock(toPing)}</Text><Text style={s.label}>Hunt ends in {clock(secondsUntil(room.ends_at, now))}</Text></View>
    <View style={[s.progress, { height: 3 }]}><View style={[s.progressFill, { width: `${fraction * 100}%`, backgroundColor: colors.ink }]} /></View>
  </View>;
}

type HuntProps = { room: ChaseRoom; me: ChasePlayer; now: number; fix: ChaseFix | null; heading: number | null; access: LocationAccess; host: boolean; busy: boolean; onFixLocation: () => void; onAct: (operation: string, payload?: Record<string, unknown>) => void };
function Hunt({ room, me, now, fix, heading, access, host, busy, onFixLocation, onAct }: HuntProps) {
  const { width } = useWindowDimensions();
  const free = freeRobbers(room), caught = room.players.filter(p => p.role === 'robber' && p.caught_at);
  const pingAt = room.ping_at ? Date.parse(room.ping_at) : now;
  const name = (id: string | null) => room.players.find(p => p.id === id)?.name;
  const confirm = (p: ChasePlayer) => AppAlert.alert(`Caught ${p.name}?`, free.length === 1 ? 'That’s the last robber. The cops win.' : room.recruit ? `${p.name} joins the cops.` : `${p.name} is out of the chase.`, [{ text: 'Not yet', style: 'cancel' }, { text: 'Caught', onPress: () => onAct('caught', { player: p.id }) }]);
  return <ScrollView contentContainerStyle={s.roundScroll} showsVerticalScrollIndicator={false}>
    <View><Text style={s.label}>{me.role === 'robber' ? 'You were caught. You’re a cop now.' : 'You’re a cop'}</Text><Text style={s.stageTitle}>{free.length} {free.length === 1 ? 'robber' : 'robbers'} on the run</Text></View>
    <ChaseRadar size={Math.min(width - 56, 340)} me={fix} heading={heading} pings={room.pings} players={room.players} pingNo={room.ping_no} />
    <HuntClock room={room} now={now} />
    <LocationNote access={access} fix={fix} onFix={onFixLocation} forCop />
    <View style={s.playerList}>{free.map(p => {
      const ping = room.pings.find(x => x.id === p.id), placed = ping && ping.lat !== null && ping.lng !== null;
      const stale = ping?.seen_at ? Math.round((pingAt - Date.parse(ping.seen_at)) / 1000) : 0;
      const where = !placed ? 'No signal. Their phone hasn’t reported in.' : fix ? `${formatDistance(distanceMetres(fix, { lat: ping.lat!, lng: ping.lng! }))} · ${compassPoint(bearingDegrees(fix, { lat: ping.lat!, lng: ping.lng! }))}` : 'Pinged. Waiting for your location.';
      return <View key={p.id} style={c.suspect}>
        <ProfileAvatar name={p.name} uri={p.avatar} size={38} />
        <View style={{ flex: 1 }}><Text numberOfLines={1} style={s.playerName}>{p.name}</Text><Text style={s.hint}>{where}{placed && stale > 60 ? ` · last seen ${clock(stale)} before the ping` : ''}</Text></View>
        <SpringPressable accessibilityRole="button" accessibilityLabel={`Mark ${p.name} as caught`} disabled={busy} onPress={() => { tap(); confirm(p); }} style={[c.catch, busy && { opacity: .4 }]}><Text style={c.catchText}>Caught</Text></SpringPressable>
      </View>;
    })}</View>
    {caught.length ? <View><Text style={s.label}>Caught</Text><View style={s.playerList}>{caught.map(p => <View key={p.id} style={[s.playerRow, { minHeight: 46 }]}><ProfileAvatar name={p.name} uri={p.avatar} size={32} /><View style={{ flex: 1 }}><Text style={[s.playerName, { flex: 0, color: colors.muted }]}>{p.name}</Text>{name(p.caught_by) ? <Text style={s.hint}>by {name(p.caught_by)}</Text> : null}</View>{host ? <Pressable accessibilityRole="button" accessibilityLabel={`Undo the catch of ${p.name}`} disabled={busy} onPress={() => onAct('release', { player: p.id })} style={s.textAction}><Text style={s.link}>Undo</Text></Pressable> : null}</View>)}</View></View> : null}
    <Text style={s.footnote}>The radar shows where robbers were at the last ping, not where they are now. Up is the way your phone points.</Text>
  </ScrollView>;
}

type RunProps = { room: ChaseRoom; now: number; fix: ChaseFix | null; access: LocationAccess; busy: boolean; onFixLocation: () => void; onCaught: (by?: string) => void };
function Run({ room, now, fix, access, busy, onFixLocation, onCaught }: RunProps) {
  const [picking, setPicking] = useState(false);
  const next = nextPingAt(room, now), toPing = next ? Math.max(0, Math.ceil((next - now) / 1000)) : 0;
  const robbers = room.players.filter(p => p.role === 'robber'), free = freeRobbers(room), hunters = room.players.filter(p => isHunter(room, p));
  const live = access === 'granted' && !!fix && Date.now() - fix.at < 45000;
  return <ScrollView contentContainerStyle={s.roundScroll} showsVerticalScrollIndicator={false}>
    <View style={[c.reveal, { backgroundColor: CHASE_TINT.robber, minHeight: 0 }]}>
      <View style={s.rowBetween}><Text style={c.revealLabel}>You’re on the run</Text><View style={c.signal}><View style={[c.signalDot, !live && { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: colors.ink }]} /><Text style={c.revealLabel}>{live ? 'Location live' : 'No signal'}</Text></View></View>
      <View><Text style={c.bigClock}>{clock(toPing)}</Text><Text style={c.revealLabel}>until the cops see where you are</Text></View>
      <Text style={c.revealCopy}>{toPing <= 20 ? 'Ping incoming. Wherever you are now is what they’ll get.' : 'Keep moving. They only know where you were at the last ping.'}</Text>
    </View>
    <LocationNote access={access} fix={fix} onFix={onFixLocation} />
    <View style={c.facts}>
      <View style={c.fact}><Text style={c.factValue}>{clock(secondsUntil(room.ends_at, now))}</Text><Text style={s.hint}>until you’ve won</Text></View>
      <View style={c.fact}><Text style={c.factValue}>{`${free.length} of ${robbers.length}`}</Text><Text style={s.hint}>robbers still free</Text></View>
      <View style={c.fact}><Text style={c.factValue}>{hunters.length}</Text><Text style={s.hint}>{hunters.length === 1 ? 'cop hunting' : 'cops hunting'}</Text></View>
    </View>
    <Roster room={room} title="Who’s who" />
    <Button secondary label="I’ve been caught" disabled={busy} onPress={() => setPicking(true)} />
    <Text style={s.footnote}>Keep this screen open. If drink2 is closed the cops see you as “no signal”.</Text>
    <NativeActionSheet visible={picking} title="Who caught you?" message={free.length === 1 ? 'You’re the last robber. This ends the chase.' : room.recruit ? 'You’ll join the cops for the rest of the hunt.' : 'You’ll be out for the rest of the hunt.'} onClose={() => setPicking(false)} actions={[
      ...hunters.slice(0, 8).map(p => ({ label: p.name, icon: 'shield-half-outline' as const, onPress: () => onCaught(p.id) })),
      { label: hunters.length > 8 ? 'Someone else' : 'Not sure who', icon: 'help-outline' as const, onPress: () => onCaught() },
      { label: 'I’m still free', icon: 'close-outline' as const, onPress: () => undefined },
    ]} />
  </ScrollView>;
}

function Cells({ room, now }: { room: ChaseRoom; now: number }) {
  return <ScrollView contentContainerStyle={s.roundScroll} showsVerticalScrollIndicator={false}>
    <View style={[s.mark, { marginTop: 12 }]}><Ionicons name="lock-closed-outline" size={22} color={colors.ink} /></View>
    <View><Text style={s.label}>You were caught</Text><Text style={s.stageTitle}>In the cells</Text><Text style={s.body}>You’re out for the rest of this hunt. {freeRobbers(room).length} still on the run, {clock(secondsUntil(room.ends_at, now))} to go.</Text></View>
    <Roster room={room} title="Who’s who" />
  </ScrollView>;
}

function Watching({ room, now }: { room: ChaseRoom; now: number }) {
  const head = chaseStage(room, now) === 'headstart';
  return <ScrollView contentContainerStyle={s.roundScroll} showsVerticalScrollIndicator={false}>
    <ChaseHero compact />
    <View><Text style={s.label}>A chase is on</Text><Text style={s.stageTitle}>{head ? 'Robbers are running' : `${freeRobbers(room).length} still on the run`}</Text><Text style={s.body}>{head ? `The cops are released in ${clock(secondsUntil(room.hunt_at, now))}.` : `The hunt ends in ${clock(secondsUntil(room.ends_at, now))}.`} This one started without you. Join the next chase from here.</Text></View>
    <Roster room={room} title="Who’s who" />
  </ScrollView>;
}

function Finished({ room, me, settling, busy, onAgain, onBack }: { room: ChaseRoom; me: string; settling: boolean; busy: boolean; onAgain: () => void; onBack: () => void }) {
  const { robbers, cops } = chaseResults(room);
  const escaped = robbers.filter(line => line.escaped);
  const outcome = settling ? 'robbers' : room.outcome;
  const name = (id: string | null) => room.players.find(p => p.id === id)?.name;
  const title = outcome === 'cops' ? 'Cops win.' : outcome === 'robbers' ? 'Robbers win.' : 'Chase called off.';
  const detail = !room.hunt_at ? 'The lobby closed before the chase began.' : outcome === 'cops' ? `Every robber caught with ${clock(Math.max(0, (Date.parse(room.ends_at!) - Date.parse(room.ended_at ?? room.ends_at!)) / 1000))} to spare.` : outcome === 'robbers' ? `${listNames(escaped.map(line => line.player))} got away.` : 'The host ended it early. Nobody takes the win.';
  const won = outcome === 'cops' ? cops.some(line => line.player.id === me) : outcome === 'robbers' && escaped.some(line => line.player.id === me);
  return <ScrollView contentContainerStyle={s.roundScroll} showsVerticalScrollIndicator={false}>
    <Entrance distance={8}><View style={[c.reveal, { minHeight: 0, backgroundColor: outcome === 'cops' ? CHASE_TINT.cop : outcome === 'robbers' ? CHASE_TINT.robber : colors.surface }]}>
      <Ionicons name={outcome === 'cops' ? 'shield-half-outline' : outcome === 'robbers' ? 'walk-outline' : 'flag-outline'} size={38} color={colors.ink} />
      <View><Text style={c.revealLabel}>{won ? 'You won' : 'Chase over'}</Text><Text accessibilityRole="header" style={c.revealRole}>{title}</Text></View>
      <Text style={c.revealCopy}>{detail}</Text>
    </View></Entrance>
    {robbers.length ? <View><Text style={s.label}>Robbers</Text><View style={s.playerList}>{robbers.map((line, index) => <View key={line.player.id} style={s.playerRow}><Text style={s.rank}>{String(index + 1).padStart(2, '0')}</Text><ProfileAvatar name={line.player.name} uri={line.player.avatar} size={34} /><View style={{ flex: 1 }}><Text style={[s.playerName, { flex: 0 }]}>{line.player.name}{line.player.id === me ? ' (you)' : ''}</Text><Text style={s.hint}>{line.escaped ? outcome === 'ended' ? 'Still free' : 'Got away' : `Caught${name(line.player.caught_by) ? ` by ${name(line.player.caught_by)}` : ''}`}</Text></View><Text style={c.time}>{clock(line.survived ?? 0)}</Text></View>)}</View></View> : null}
    {cops.length ? <View><Text style={s.label}>Cops</Text><View style={s.playerList}>{cops.map(line => <View key={line.player.id} style={s.playerRow}><ProfileAvatar name={line.player.name} uri={line.player.avatar} size={34} /><Text style={s.playerName}>{line.player.name}{line.player.id === me ? ' (you)' : ''}</Text><Text style={s.resultCount}>{`${line.catches} ${line.catches === 1 ? 'catch' : 'catches'}`}</Text></View>)}</View></View> : null}
    {settling ? <Waiting text="Confirming the result…" /> : <><Button label="Set up another chase" disabled={busy} onPress={onAgain} /><Button secondary label="Back to games" onPress={onBack} /></>}
  </ScrollView>;
}

const c = StyleSheet.create({
  hero: { height: 172, borderRadius: 20, overflow: 'hidden', flexDirection: 'row', marginBottom: 22 },
  heroHalf: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heroPin: { position: 'absolute', alignSelf: 'center', left: '50%', top: '50%', width: 40, height: 40, marginLeft: -20, marginTop: -20, borderRadius: 20, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  steps: { gap: 16, marginTop: 24 },
  stepRow: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  stepTitle: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 21, color: colors.ink },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  step: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  stepValue: { fontFamily: fonts.semibold, fontSize: 17, color: colors.ink, minWidth: 30, textAlign: 'center', fontVariant: ['tabular-nums'] },
  summary: { gap: 6, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  reveal: { minHeight: 380, borderRadius: 20, padding: 24, gap: 22, justifyContent: 'space-between' },
  revealLabel: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 19, color: colors.ink, opacity: .7 },
  revealRole: { fontFamily: fonts.semibold, fontSize: 34, lineHeight: 44, color: colors.ink },
  revealCopy: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 23, color: colors.ink },
  bigClock: { fontFamily: fonts.semibold, fontSize: 64, lineHeight: 72, color: colors.ink, fontVariant: ['tabular-nums'] },
  note: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  signal: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  signalDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ink },
  facts: { flexDirection: 'row', gap: 10 },
  fact: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, padding: 14, gap: 2 },
  factValue: { fontFamily: fonts.semibold, fontSize: 19, lineHeight: 27, color: colors.ink, fontVariant: ['tabular-nums'] },
  suspect: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12 },
  catch: { minHeight: 40, paddingHorizontal: 16, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  catchText: { fontFamily: fonts.semibold, fontSize: 12, color: 'white' },
  time: { fontFamily: fonts.semibold, fontSize: 17, color: colors.ink, fontVariant: ['tabular-nums'] },
});
