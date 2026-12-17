import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { ActivityIndicator, Animated, AppState, BackHandler, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { ChaseMap, chaseMapAvailable } from '../components/ChaseMap';
import { ChaseReveal } from '../components/ChaseReveal';
import { ConfettiRain } from '../components/ConfettiRain';
import { AppAlert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { createCoalescedRefresh } from '../lib/refresh';
import { supabase } from '../lib/supabase';
import { playSound } from '../lib/sounds';
import { useReducedMotion } from '../lib/motionPreferences';
import { chaseAction, getChaseSnapshot } from '../lib/chaseApi';
import { useChaseLocation, type ChaseFix, type LocationAccess } from '../lib/chaseLocation';
import { setChaseScreenReporting, startChaseTracking, stopChaseTracking } from '../lib/chaseBackground';
import { RADIO_MAX_SECONDS, useChaseRadio } from '../lib/chaseRadio';
import {
  BOUNDARY_RADII, CHASE_DEFAULTS, CHASE_RULES, CHASE_TINT, DEFAULT_BOUNDARY_RADIUS, DURATIONS, HEAD_STARTS, MAX_CORNERS, MIN_CORNERS, OUT_GRACE_SECONDS, PING_INTERVALS, ZONE_SPEEDS, ZONE_STYLES, activeBoundary, boundaryLabel, bearingDegrees, chaseResults, chaseStage, clock, compassPoint, copCount,
  distanceMetres, formatDistance, freeRobbers, graceLeft, isHunter, metresOutside, minutesLabel, nextPingAt, pingStale, radiusLabel, roomZone, secondsUntil, settingsOf,
  type ChaseBoundary, type ChasePlayer, type Fix, type ChaseRoom, type ChaseSettings, type ChaseSnapshot, type ZoneSpeed, type ZoneStyle,
} from '../lib/chase';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors, fonts } from '../theme';
import { partyGameStyles as s } from '../components/partyGameStyles';

type Props = NativeStackScreenProps<RootStackParamList, 'ChaseGame'>;
const KEEP_AWAKE = 'chase';
const REPORT_EVERY_MS = 5000, REPORT_OUT_EVERY_MS = 3000;
const tap = () => { void Haptics.selectionAsync().catch(() => undefined); };
const buzz = () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined); };
const alarm = () => { playSound('bell'); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined); };
const listNames = (people: { name: string }[]) => people.length < 3 ? people.map(p => p.name).join(' & ') : `${people.slice(0, -1).map(p => p.name).join(', ')} & ${people[people.length - 1].name}`;

function Button({ label, onPress, disabled = false, secondary = false, pill = false }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; pill?: boolean }) {
  return <SpringPressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => { tap(); onPress(); }} style={[s.button, secondary && s.secondary, pill && g.pill, disabled && { opacity: .4 }]}><Text style={[s.buttonText, secondary && { color: colors.ink }]}>{label}</Text></SpringPressable>;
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
  // Cops report too: their position is never shown to anyone, it only lets the server warn a robber that one is close.
  const reporting = hunting || running;
  const inLobby = !!mine && room?.phase === 'lobby';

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

  // The lobby wants a fix too: the boundary is drawn around where the host is standing.
  const location = useChaseLocation((playing || inLobby) && focused, hunting);
  // The play area. Only free robbers are held to it; the server makes the call, this screen counts it down.
  const boundary = room ? activeBoundary(room) : null;
  const boundaryRef = useRef<ChaseBoundary | null>(null);
  boundaryRef.current = boundary;
  const huntAt = room?.hunt_at ? Date.parse(room.hunt_at) : 0, zoned = !!room?.zone, pathKey = JSON.stringify(room?.zone_path ?? null), zoneSpeed = room?.zone_speed ?? 'normal', zoneStyle = room?.zone_style ?? 'stages';
  const boundaryKey = boundary ? `${boundary.lat},${boundary.lng},${boundary.radius}` : '';
  // With the zone on, the line that counts is wherever it has closed to by now.
  const line = (room ? roomZone(room, serverNow)?.current : null) ?? boundary;
  const beyond = playing && !!line && !!location.fix && metresOutside(line, location.fix) > 0;
  const outside = running && beyond;
  // Players report their newest fix on a steady beat. The server decides what the cops get to see, and when.
  const fixRef = useRef<ChaseFix | null>(null), sentAt = useRef(0), roomId = room?.id;
  fixRef.current = location.fix;
  const report = useCallback(async (force = false) => {
    const fix = fixRef.current;
    // A robber hiding in one spot still checks in on every beat; a fix that has gone stale is not passed off as current.
    if (!fix || !roomId || Date.now() - fix.at > 20000 || (!force && Date.now() - sentAt.current < 2500)) return;
    sentAt.current = Date.now();
    try { apply(await chaseAction(eventId, 'report', { id: roomId, lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy })); } catch { sentAt.current = 0; }
  }, [apply, eventId, roomId]);
  useEffect(() => {
    if (!reporting || !focused) return;
    // Out of bounds, the server hears every few seconds so its 20 seconds match the ones on screen.
    const timer = setInterval(() => { if (AppState.currentState === 'active') void report(); }, outside ? REPORT_OUT_EVERY_MS : REPORT_EVERY_MS);
    return () => clearInterval(timer);
  }, [reporting, focused, report, outside]);
  const hasFix = !!location.fix;
  useEffect(() => { if (reporting && focused && hasFix) void report(); }, [reporting, focused, hasFix, report]);

  // Out of bounds: a beep every second and 20 seconds to get back in.
  const [outAt, setOutAt] = useState<number | null>(null);
  useEffect(() => { setOutAt(outside ? Date.now() : null); if (outside) void report(true); }, [outside, report]);
  const outSince = !outside ? null : room!.out_since ? Date.parse(room!.out_since) - offset.current : outAt;
  const outLeft = outSince === null ? null : graceLeft(outSince, now);
  useEffect(() => {
    if (outLeft === null) return;
    alarm();
    if (outLeft === 0) void report(true);
  }, [outLeft, report]);
  // Being caught by the line rather than by a cop deserves an explanation.
  const wasFree = useRef(false);
  useEffect(() => {
    if (!mine || room?.phase === 'lobby') { wasFree.current = false; return; }
    const free = mine.role === 'robber' && !mine.caught_at;
    if (wasFree.current && !free && mine.out) AppAlert.alert('Out of bounds', `You were outside the boundary for ${OUT_GRACE_SECONDS} seconds. You’re caught.`);
    wasFree.current = free;
  }, [mine, room?.phase]);

  // With the phone locked or drink2 behind another app, the background task keeps the reports going.
  const [background, setBackground] = useState(false);
  const endsAt = room?.ends_at ? Date.parse(room.ends_at) : 0;
  useEffect(() => {
    if (!reporting || !focused || !roomId || location.access !== 'granted') return;
    let current = true;
    void startChaseTracking({ eventId, roomId, endsAt, boundary: boundaryRef.current, robber: running, huntAt, zone: zoned, path: room?.zone_path ?? null, speed: zoneSpeed, style: zoneStyle }).then(ok => { if (current && alive.current) setBackground(ok); });
    return () => { current = false; };
  }, [reporting, running, focused, roomId, endsAt, huntAt, zoned, pathKey, zoneSpeed, zoneStyle, boundaryKey, location.access, eventId]);
  // It stops when the chase is over for this player, not when the screen closes.
  const known = !!snapshot;
  useEffect(() => { if (known && !reporting) { setBackground(false); void stopChaseTracking(); } }, [known, reporting]);
  useEffect(() => { setChaseScreenReporting(reporting && focused); return () => setChaseScreenReporting(false); }, [reporting, focused]);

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
    AppAlert.alert('Location is off', 'Cops & Robbers needs your location while a chase is running. You can still join, but the cops will see you as “no signal”, your map will be blank and the boundary can’t warn you.', [
      { text: 'Open Settings', onPress: () => { void Linking.openSettings(); } },
      { text: 'Join anyway', onPress: then },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };
  const leavePage = useCallback(() => {
    if (setupOpen) { setSetupOpen(false); return; }
    if (running && !background) {
      AppAlert.alert('Step away from the chase?', 'You stay in the game, but your pings stop while this screen is closed. The cops will see you as “no signal”.', [{ text: 'Stay', style: 'cancel' }, { text: 'Step away', style: 'destructive', onPress: () => goBackSafely(navigation) }]);
      return;
    }
    goBackSafely(navigation);
  }, [navigation, running, background, setupOpen]);
  useEffect(() => {
    if (!focused) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { leavePage(); return true; });
    return () => listener.remove();
  }, [focused, leavePage]);

  const host = !!room && room.host === me;
  const confirmEnd = () => AppAlert.alert('End the chase for everyone?', 'Nobody wins. You can set up another straight away.', [{ text: 'Keep playing', style: 'cancel' }, { text: 'End chase', style: 'destructive', onPress: () => void act('end') }]);
  const showSetup = loaded && (setupOpen || !room);
  // "Set up another chase" keeps the play area the last one used.
  const again = useRef<ChaseBoundary | null>(null);
  const fixLocation = () => void location.request().then(ok => { if (!ok || !location.precise) void Linking.openSettings(); });

  let body: ReactNode;
  if (!loaded) body = <View style={s.privacy}><ActivityIndicator color={colors.muted} /></View>;
  else if (showSetup) body = <Setup value={draft} onChange={setDraft} busy={busy} open={!!snapshot?.event_open} onCreate={() => void withLocation(() => void act('create', { ...draft, ...(again.current ? { boundary: again.current } : {}) }))} onRules={() => setOptions(true)} />;
  else if (room!.phase === 'lobby') body = <Lobby room={room!} me={me} busy={busy} fix={location.fix} onJoin={() => void withLocation(() => void act('join'))} onAct={(operation, payload) => void act(operation, payload)} />;
  else if (stage === 'finished' || room!.phase === 'finished') body = <Finished room={room!} me={me} settling={room!.phase === 'live'} busy={busy} onAgain={() => { again.current = room!.boundary ?? null; setDraft(settingsOf(room!)); setSetupOpen(true); }} onBack={() => goBackSafely(navigation)} />;
  else if (!mine) body = <Watching room={room!} now={serverNow} />;
  else if (stage === 'headstart') body = <HeadStart room={room!} me={mine} now={serverNow} fix={location.fix} outLeft={outLeft} access={location.access} precise={location.precise} onFixLocation={fixLocation} />;
  else if (room!.role === 'cop') body = <Hunt eventId={eventId} room={room!} me={mine} now={serverNow} fix={location.fix} heading={location.heading} beyond={beyond} access={location.access} precise={location.precise} host={host} busy={busy} onFixLocation={fixLocation} onAct={(operation, payload) => void act(operation, payload)} />;
  else if (room!.role === 'robber') body = <Run eventId={eventId} me={me} room={room!} now={serverNow} fix={location.fix} outLeft={outLeft} background={background} access={location.access} precise={location.precise} busy={busy} onFixLocation={fixLocation} onCaught={by => void act('caught', by ? { player: by } : {})} />;
  else body = <Cells room={room!} now={serverNow} out={!!mine.out} />;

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
  return <View accessible={false} style={[c.hero, compact && { height: 96, marginBottom: 0 }]}>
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

function Rules({ value, onChange, disabled = false, boundary = true }: { value: ChaseSettings; onChange: (next: ChaseSettings) => void; disabled?: boolean; /** False in a lobby that has no boundary: the zone has nothing to close in on. */ boundary?: boolean }) {
  const segment = (label: string, key: 'head_start' | 'ping_every' | 'duration' | 'cop_ping_every', choices: number[]) => <View style={g.setting}>
    <Text style={g.settingTitle}>{label}</Text>
    <LiquidSegmented accessibilityLabel={label} disabled={disabled} height={52} fontSize={14} options={choices.map(seconds => ({ value: String(seconds), label: minutesLabel(seconds) }))} value={String(value[key])} onChange={next => onChange({ ...value, [key]: Number(next) })} />
  </View>;
  return <View style={g.settings}>
    {segment('Head start', 'head_start', HEAD_STARTS)}
    {segment('Robbers pinged every', 'ping_every', PING_INTERVALS)}
    {segment('Hunt length', 'duration', DURATIONS)}
    <View style={g.copsRow}><Text style={g.settingTitle}>Cops</Text><Stepper value={value.cops} min={1} max={8} disabled={disabled} onChange={cops => onChange({ ...value, cops })} /></View>
    <View>
      <LiquidSwitch label="Shrinking zone" icon="contract-outline" value={value.zone && boundary} onChange={zone => {
        if (disabled) return;
        if (zone && !boundary) { AppAlert.alert('Draw a boundary first', 'The zone closes in on the boundary. Set one on the map, then switch the zone on.'); return; }
        onChange({ ...value, zone });
      }} />
      {value.zone && boundary ? <View style={[g.setting, { paddingTop: 4, paddingBottom: 10 }]}>
        <Text style={g.settingTitle}>Zone speed</Text>
        <LiquidSegmented accessibilityLabel="Zone speed" disabled={disabled} height={52} fontSize={14} options={ZONE_SPEEDS.map(speed => ({ value: speed, label: speed === 'slow' ? 'Slow' : speed === 'fast' ? 'Fast' : 'Normal' }))} value={value.zone_speed} onChange={next => onChange({ ...value, zone_speed: next as ZoneSpeed })} />
        <Text style={g.settingTitle}>Zone closes</Text>
        <LiquidSegmented accessibilityLabel="How the zone closes" disabled={disabled} height={52} fontSize={14} options={ZONE_STYLES.map(style => ({ value: style, label: style === 'smooth' ? 'Smoothly' : 'In stages' }))} value={value.zone_style} onChange={next => onChange({ ...value, zone_style: next as ZoneStyle })} />
      </View> : null}
      <LiquidSwitch label="Caught robbers join the cops" icon="people-outline" value={value.recruit} onChange={recruit => { if (!disabled) onChange({ ...value, recruit }); }} />
      <LiquidSwitch label="Robbers see each other" icon="locate-outline" value={value.robber_mates} onChange={robber_mates => { if (!disabled) onChange({ ...value, robber_mates }); }} />
      <LiquidSwitch label="Robbers see where the cops are" icon="eye-outline" value={value.cop_pings} onChange={cop_pings => { if (!disabled) onChange({ ...value, cop_pings }); }} />
    </View>
    {value.cop_pings ? segment('Cops shown every', 'cop_ping_every', PING_INTERVALS) : null}
  </View>;
}

function Setup({ value, onChange, busy, open, onCreate, onRules }: { value: ChaseSettings; onChange: (next: ChaseSettings) => void; busy: boolean; open: boolean; onCreate: () => void; onRules: () => void }) {
  return <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[g.panel, g.page]}>
    <ChaseHero />
    <Entrance distance={12} style={g.inset}>
      <Text accessibilityRole="header" adjustsFontSizeToFit numberOfLines={1} style={g.cellsTitle}>Scram</Text>
      <Text style={g.lead}>A real chase on a live map. Robbers run, cops hunt.</Text>
    </Entrance>
    <SpringPressable accessibilityRole="button" onPress={() => { tap(); onRules(); }} style={g.rowButton}>
      <View style={g.rowIcon}><Ionicons name="book-outline" size={20} color={colors.ink} /></View>
      <Text style={g.rowButtonText}>How to play</Text>
      <Ionicons name="chevron-forward" size={20} color={colors.muted} />
    </SpringPressable>
    <View style={g.inset}><Rules value={value} onChange={onChange} /></View>
    <View style={g.finaleActions}><Button pill label={busy ? 'Opening the lobby…' : 'Open the lobby'} disabled={busy || !open} onPress={onCreate} /></View>
  </ScrollView>;
}

/** The play area: a circle, or a shape drawn corner by corner, set in the lobby by the host or whoever they hand the pen to. */
function BoundaryField({ room, me, fix, busy, onAct, onTouching }: { room: ChaseRoom; me: string; fix: ChaseFix | null; busy: boolean; onAct: (operation: string, payload?: Record<string, unknown>) => void; onTouching: (touching: boolean) => void }) {
  const host = room.host === me, editor = host || room.drawer === me;
  const boundary = activeBoundary(room), drawn = !!boundary?.points?.length, centre = boundary ?? fix;
  const [draft, setDraft] = useState<Fix[] | null>(null);
  const [handing, setHanding] = useState(false);
  const drawer = room.players.find(p => p.id === room.drawer) ?? null;
  const circle = (lat: number, lng: number, radius: number) => onAct('boundary', { boundary: { lat, lng, radius } });
  // The first fix in a new lobby draws a circle around the host. After that the boundary only moves when someone moves it.
  const seeded = useRef('');
  useEffect(() => {
    if (!host || busy || room.boundary || !fix || seeded.current === room.id) return;
    seeded.current = room.id;
    onAct('settings', { boundary: { lat: fix.lat, lng: fix.lng, radius: DEFAULT_BOUNDARY_RADIUS } });
  }, [host, busy, room.boundary, room.id, fix, onAct]);
  // Losing the pen puts the pencil down.
  useEffect(() => { if (!editor) setDraft(null); }, [editor]);
  const choose = (value: string) => {
    if (value === 'draw') { setDraft([]); return; }
    setDraft(null);
    const radius = Number(value);
    if (radius > 0 && !centre) { AppAlert.alert('Finding your location', 'The boundary is drawn around where you’re standing. Try again in a moment.'); return; }
    circle(centre?.lat ?? 0, centre?.lng ?? 0, radius);
  };
  const pick = !editor || busy ? undefined
    : draft ? (at: Fix) => setDraft(current => current && current.length < MAX_CORNERS ? [...current, { lat: at.lat, lng: at.lng }] : current)
    : boundary && !drawn ? (at: Fix) => circle(at.lat, at.lng, boundary.radius) : undefined;
  const save = () => { if (draft && draft.length >= MIN_CORNERS) { onAct('boundary', { boundary: { points: draft } }); setDraft(null); } };
  const sizes = [...BOUNDARY_RADII.map(metres => ({ value: String(metres), label: radiusLabel(metres) })), { value: 'draw', label: 'Draw' }];
  const status = draft ? `${draft.length} ${draft.length === 1 ? 'corner' : 'corners'}` : drawn ? 'Drawn area' : boundary ? `Within ${radiusLabel(boundary.radius)}` : room.boundary ? 'No boundary' : host ? 'Finding you…' : 'Being set…';
  const action = (label: string, icon: keyof typeof Ionicons.glyphMap, onPress: () => void) => <SpringPressable key={label} accessibilityRole="button" disabled={busy} onPress={() => { tap(); onPress(); }} style={c.drawButton}><Ionicons name={icon} size={17} color={colors.ink} /><Text style={c.drawText}>{label}</Text></SpringPressable>;
  return <View style={g.block}>
    <View style={[s.rowBetween, g.inset]}><Text accessibilityRole="header" style={g.heading}>Boundary</Text><Text style={g.status}>{status}</Text></View>
    {chaseMapAvailable() ? <ChaseMap height={draft ? 360 : 280} me={fix} boundary={boundary} draft={draft} onPick={pick} onTouching={onTouching} /> : null}
    {draft ? <View style={[c.drawRow, g.inset]}>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Remove the last corner" disabled={!draft.length} onPress={() => { tap(); setDraft(current => current?.slice(0, -1) ?? null); }} style={[c.drawButton, !draft.length && { opacity: .4 }]}><Ionicons name="arrow-undo-outline" size={17} color={colors.ink} /><Text style={c.drawText}>Undo</Text></SpringPressable>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Stop drawing" onPress={() => { tap(); setDraft(null); }} style={c.drawButton}><Text style={c.drawText}>Cancel</Text></SpringPressable>
      <SpringPressable accessibilityRole="button" accessibilityLabel="Use this boundary" accessibilityState={{ disabled: draft.length < MIN_CORNERS || busy }} disabled={draft.length < MIN_CORNERS || busy} onPress={() => { tap(); save(); }} style={[c.drawButton, c.drawPrimary, (draft.length < MIN_CORNERS || busy) && { opacity: .4 }]}><Text style={[c.drawText, { color: 'white' }]}>Use this boundary</Text></SpringPressable>
    </View> : editor ? <View style={g.inset}><LiquidSegmented accessibilityLabel="Boundary size" disabled={busy} height={52} fontSize={13} options={sizes} value={drawn ? 'draw' : String(room.boundary?.radius ?? 0)} onChange={choose} /></View> : null}
    {draft ? null : <View style={[c.drawRow, g.inset]}>
      {editor && boundary && !drawn && fix ? action('Centre on me', 'locate-outline', () => circle(fix.lat, fix.lng, boundary.radius)) : null}
      {editor && drawn ? action('Redraw it', 'pencil-outline', () => setDraft([])) : null}
      {host && room.players.length > 1 ? action(drawer ? 'Change who draws it' : 'Let someone else draw it', 'people-outline', () => setHanding(true)) : null}
      {drawer && !host ? <View style={[c.drawButton, { backgroundColor: CHASE_TINT.cop }]}><Ionicons name="pencil" size={15} color={colors.ink} /><Text style={c.drawText}>{drawer.id === me ? 'You’re drawing it' : `${drawer.name} is drawing it`}</Text></View> : null}
    </View>}
    <NativeActionSheet visible={handing} title="Who draws the boundary?" message="You can always change it yourself. One other player can hold the pen at a time." onClose={() => setHanding(false)} actions={[
      ...room.players.filter(p => p.id !== room.host).slice(0, 10).map(p => ({ label: p.name, detail: p.id === room.drawer ? 'Drawing now' : undefined, icon: 'pencil-outline' as const, onPress: () => onAct('settings', { drawer: p.id }) })),
      ...(room.drawer ? [{ label: 'Only me', icon: 'person-outline' as const, onPress: () => onAct('settings', { drawer: null }) }] : []),
      { label: 'Cancel', icon: 'close-outline' as const, onPress: () => undefined },
    ]} />
  </View>;
}

function Lobby({ room, me, busy, fix, onJoin, onAct }: { room: ChaseRoom; me: string; busy: boolean; fix: ChaseFix | null; onJoin: () => void; onAct: (operation: string, payload?: Record<string, unknown>) => void }) {
  const host = room.host === me, joined = room.players.some(p => p.id === me), n = room.players.length;
  const cops = copCount(room, Math.max(2, n));
  const [touching, setTouching] = useState(false);
  return <ScrollView scrollEnabled={!touching} contentContainerStyle={[g.panel, g.page]} showsVerticalScrollIndicator={false}>
    <View style={[g.inset, { paddingTop: 10 }]}>
      <Text style={g.kicker}>Waiting for the crew</Text>
      <Text accessibilityRole="header" style={g.cellsTitle}>{n} in the lobby</Text>
    </View>
    <View style={{ gap: 8 }}>{room.players.map(p => <View key={p.id} style={g.suspect}>
      <View style={[g.ring, { borderColor: colors.line }]}><ProfileAvatar name={p.name} uri={p.avatar} size={44} round /></View>
      <Text numberOfLines={1} style={[g.suspectName, { flex: 1 }]}>{p.name}{p.id === me ? ' (you)' : ''}</Text>
      {p.id === room.host ? <View style={[g.free, { backgroundColor: 'white' }]}><Text style={g.freeText}>Host</Text></View>
        : host ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name} from the lobby`} hitSlop={6} onPress={() => onAct('remove', { player: p.id })} disabled={busy} style={g.remove}><Ionicons name="close" size={18} color={colors.ink} /></Pressable> : null}
    </View>)}</View>
    {joined ? <BoundaryField room={room} me={me} fix={fix} busy={busy} onAct={onAct} onTouching={setTouching} /> : null}
    {host ? <View style={g.inset}><Rules value={settingsOf(room)} disabled={busy} boundary={!!activeBoundary(room)} onChange={next => onAct('settings', { head_start: next.head_start, ping_every: next.ping_every, duration: next.duration, cops: next.cops, recruit: next.recruit, cop_pings: next.cop_pings, cop_ping_every: next.cop_ping_every, zone: next.zone, robber_mates: next.robber_mates, zone_speed: next.zone_speed, zone_style: next.zone_style })} /></View>
      : <View style={g.board}>
        <View style={[g.stats, { borderTopWidth: 0, paddingTop: 14, paddingBottom: 14 }]}>{([[minutesLabel(room.head_start), 'Head start'], [minutesLabel(room.ping_every), 'Ping every'], [minutesLabel(room.duration), 'Hunt']] as const).map(([value, label], index) => <View key={label} style={[g.stat, index > 0 && g.statDivided, index > 0 && { borderColor: colors.line }]}><Text style={g.statValue}>{value}</Text><Text style={[g.statLabel, { color: colors.muted }]}>{label}</Text></View>)}</View>
        <View style={g.boardRow}><Text style={g.boardName}>{[`${cops} ${cops === 1 ? 'cop' : 'cops'}`, room.recruit ? 'caught robbers join them' : null, room.zone && activeBoundary(room) ? 'shrinking zone' : null, room.cop_pings ? `cops shown every ${minutesLabel(room.cop_ping_every ?? 300)}` : null].filter(Boolean).join(' · ')}</Text></View>
      </View>}
    <View style={g.finaleActions}>
      {!joined ? <Button pill label="I’m in" disabled={busy} onPress={onJoin} />
        : host && n < 2 && __DEV__ ? <Button pill label="Start solo (testing)" disabled={busy} onPress={() => onAct('start', { solo: true })} />
        : host ? <Button pill label={n < 2 ? '1 more to get started' : `Start the chase · ${cops} ${cops === 1 ? 'cop' : 'cops'}, ${n - cops} ${n - cops === 1 ? 'robber' : 'robbers'}`} disabled={busy || n < 2} onPress={() => onAct('start')} />
        : <><Waiting text="The host starts the chase when everyone’s here." /><Button pill secondary label="Leave lobby" disabled={busy} onPress={() => onAct('leave')} /></>}
      {room.can_takeover && joined && !host ? <Button pill secondary label="Host away? Take over" disabled={busy} onPress={() => onAct('takeover')} /> : null}
    </View>
  </ScrollView>;
}

function LocationNote({ access, precise, fix, onFix, forCop = false }: { access: LocationAccess; precise: boolean; fix?: ChaseFix | null; onFix: () => void; forCop?: boolean }) {
  if (access === 'granted' && !precise) return <Pressable accessibilityRole="button" onPress={onFix} style={c.note}><Ionicons name="alert-circle-outline" size={17} color={colors.ink} /><Text style={[s.hint, { flex: 1, color: colors.ink }]}>Precise location is off, so the map only knows roughly where you are. Tap to turn it on.</Text></Pressable>;
  if (access === 'granted' || access === 'checking') {
    if (fix === undefined || fix || access === 'checking') return null;
    return <View style={c.note}><Ionicons name="navigate-outline" size={16} color={colors.muted} /><Text style={[s.hint, { flex: 1 }]}>Finding your location. Step into the open if it takes a while.</Text></View>;
  }
  return <Pressable accessibilityRole="button" onPress={onFix} style={c.note}><Ionicons name="alert-circle-outline" size={17} color={colors.ink} /><Text style={[s.hint, { flex: 1, color: colors.ink }]}>{access === 'off' ? 'Location services are off on this phone.' : 'drink2 can’t see your location.'} {forCop ? 'Your radar can’t place anyone.' : 'The cops see you as “no signal”.'} Tap to fix.</Text></Pressable>;
}

/** Who's who, as cards: free robbers first, then the caught, then the cops. `group` narrows it to one side. */
function Roster({ room, title, group, flush = false }: { room: ChaseRoom; title: string; group?: 'robber' | 'cop'; flush?: boolean }) {
  const robbers = room.players.filter(p => p.role === 'robber').sort((a, b) => Number(!!a.caught_at) - Number(!!b.caught_at));
  const people = [...(group === 'cop' ? [] : robbers), ...(group === 'robber' ? [] : room.players.filter(p => p.role === 'cop'))];
  return <View>{title ? <Text style={s.label}>{title}</Text> : null}<View style={[g.cards, !flush && { marginHorizontal: 0 }]}>{people.map(p => {
    const cop = p.role === 'cop', caught = !!p.caught_at;
    return <View key={p.id} style={g.suspect}>
      <View style={[g.ring, cop && { borderColor: CHASE_TINT.cop }, caught && g.ringOld]}><ProfileAvatar name={p.name} uri={p.avatar} size={44} round /></View>
      <View style={g.suspectText}>
        <Text numberOfLines={1} style={[g.suspectName, caught && { color: colors.muted }]}>{p.name}</Text>
        <Text numberOfLines={1} style={g.suspectWhere}>{cop ? 'Cop' : !caught ? 'On the run' : `${p.out ? 'Out of bounds' : 'Caught'}${room.recruit ? ' · now a cop' : ''}`}</Text>
      </View>
      {cop || caught ? null : <View style={g.free}><Text style={g.freeText}>Free</Text></View>}
    </View>;
  })}</View></View>;
}

function OutOfBounds({ left }: { left: number }) {
  return <View accessibilityLiveRegion="assertive" style={c.alarm}>
    <Text style={c.alarmLabel}>Out of bounds</Text>
    <Text style={c.alarmClock}>{clock(left)}</Text>
    <Text style={c.alarmCopy}>{left > 0 ? 'Get back inside the boundary or you’re caught.' : 'Time’s up.'}</Text>
  </View>;
}

/** The head start: the role reveal owns the whole screen until the cops are released. */
function HeadStart({ room, me, now, fix, outLeft, access, precise, onFixLocation }: { room: ChaseRoom; me: ChasePlayer; now: number; fix: ChaseFix | null; outLeft: number | null; access: LocationAccess; precise: boolean; onFixLocation: () => void }) {
  const cop = me.role === 'cop', left = secondsUntil(room.hunt_at, now);
  // The last five seconds tick in the hand.
  useEffect(() => { if (left > 0 && left <= 5) tap(); }, [left]);
  return <View style={{ flex: 1 }}>
    {outLeft !== null ? <View style={{ paddingHorizontal: 12, paddingBottom: 8 }}><OutOfBounds left={outLeft} /></View> : null}
    <ChaseReveal cop={cop} left={left} total={room.head_start}
      boundary={activeBoundary(room)} fix={fix} blocked={access === 'denied' || access === 'off' ? access : access === 'granted' && !precise ? 'rough' : null} onFixLocation={onFixLocation} />
  </View>;
}

/** The in-game card: the two clocks that matter, side by side, and the ping bar under them. */
function GameCard({ cop, room, now, endLabel }: { cop: boolean; room: ChaseRoom; now: number; endLabel: string }) {
  const next = nextPingAt(room, now), toPing = next ? Math.max(0, Math.ceil((next - now) / 1000)) : 0;
  const fraction = Math.min(1, Math.max(0, 1 - toPing / room.ping_every));
  const zone = roomZone(room, now);
  return <View style={[g.card, { backgroundColor: cop ? CHASE_TINT.cop : CHASE_TINT.robber }]}>
    <View style={g.clocks}>
      <View style={g.clockCell}><Text style={g.kicker}>Next ping</Text><Text adjustsFontSizeToFit numberOfLines={1} style={g.clock}>{clock(toPing)}</Text></View>
      <View style={g.clockCell}><Text style={g.kicker}>{endLabel}</Text><Text adjustsFontSizeToFit numberOfLines={1} style={g.clock}>{clock(secondsUntil(room.ends_at, now))}</Text></View>
    </View>
    <View style={g.track}><View style={[g.trackFill, { width: `${fraction * 100}%` }]} /></View>
    {zone ? <View accessible style={g.zoneRow}>
      <Ionicons name="contract-outline" size={18} color={colors.ink} />
      <Text style={g.zoneText}>{!zone.next ? 'Final zone' : zone.closing ? 'Zone is closing' : 'Zone closes in'}</Text>
      {zone.next ? <Text style={g.zoneTime}>{clock(Math.max(0, Math.ceil((zone.changeAt - now) / 1000)))}</Text> : null}
    </View> : null}
  </View>;
}

type HuntProps = { eventId: string; room: ChaseRoom; me: ChasePlayer; now: number; fix: ChaseFix | null; heading: number | null; beyond: boolean; access: LocationAccess; precise: boolean; host: boolean; busy: boolean; onFixLocation: () => void; onAct: (operation: string, payload?: Record<string, unknown>) => void };
function Hunt({ eventId, room, me, now, fix, heading, beyond, access, precise, host, busy, onFixLocation, onAct }: HuntProps) {
  const { width, height } = useWindowDimensions();
  // The map scrolls with the page; a finger on it pans the map, not the page.
  const zone = roomZone(room, now);
  const [touching, setTouching] = useState(false);
  const mapped = chaseMapAvailable();
  const free = freeRobbers(room), caught = room.players.filter(p => p.role === 'robber' && p.caught_at);
  // Nearest first; robbers nobody can place go last.
  const suspects = free.map(p => {
    const at = room.pings.find(x => x.id === p.id), ping = at && at.lat !== null && at.lng !== null ? { lat: at.lat, lng: at.lng, seen_at: at.seen_at } : null;
    return { p, ping, metres: ping && fix ? distanceMetres(fix, ping) : null, bearing: ping && fix ? bearingDegrees(fix, ping) : null, old: !!ping && pingStale(ping, now) };
  }).sort((a, b) => Number(!a.ping) - Number(!b.ping) || (a.metres ?? Infinity) - (b.metres ?? Infinity));
  const name = (id: string | null) => room.players.find(p => p.id === id)?.name;
  const confirm = (p: ChasePlayer) => AppAlert.alert(`Caught ${p.name}?`, free.length === 1 ? 'That’s the last robber. The cops win.' : room.recruit ? `${p.name} joins the cops.` : `${p.name} is out of the chase.`, [{ text: 'Not yet', style: 'cancel' }, { text: 'Caught', onPress: () => onAct('caught', { player: p.id }) }]);
  return <ScrollView scrollEnabled={!touching} contentContainerStyle={g.panel} showsVerticalScrollIndicator={false}>
    {mapped ? <ChaseMap height={Math.round(Math.min(460, Math.max(250, height * .42)))} me={fix} boundary={activeBoundary(room)} zone={zone?.current} nextZone={zone?.next} pings={room.pings} mates={room.mates} players={room.players} now={now} onTouching={setTouching} /> : null}
    <GameCard cop room={room} now={now} endLabel="Hunt ends" />
    {mapped ? null : <ChaseRadar size={Math.min(width - 56, 340)} me={fix} heading={heading} pings={room.pings} players={room.players} pingNo={room.ping_no} />}
    <LocationNote access={access} precise={precise} fix={fix} onFix={onFixLocation} forCop />
    {beyond ? <View style={c.note}><Ionicons name="scan-outline" size={16} color={colors.ink} /><Text style={[s.hint, { flex: 1, color: colors.ink }]}>You’re outside the boundary. The robbers can’t be out here.</Text></View> : null}
    <Radio eventId={eventId} room={room} me={me.id} police />
    <View style={g.section}><Text accessibilityRole="header" style={g.heading}>{free.length} on the run</Text>
    <View style={g.cards}>{suspects.map(({ p, ping, metres, bearing, old }) => <View key={p.id} style={g.suspect}>
      <View style={[g.ring, (old || metres === null) && g.ringOld]}><ProfileAvatar name={p.name} uri={p.avatar} size={44} round /></View>
      <View style={g.suspectText}>
        <Text numberOfLines={1} style={g.suspectName}>{p.name}</Text>
        {!ping ? <Text numberOfLines={1} style={g.suspectWhere}>No signal</Text>
          : metres === null || bearing === null ? <Text numberOfLines={1} style={g.suspectWhere}>Finding you…</Text>
          : <View style={g.whereRow}>
            <View style={{ transform: [{ rotate: `${bearing - 45}deg` }] }}><Ionicons name="navigate" size={13} color={old ? colors.muted : colors.ink} /></View>
            <Text numberOfLines={1} style={[g.suspectWhere, !old && { color: colors.ink }]}>{`${formatDistance(metres)} · ${compassPoint(bearing)}`}{old ? ' · out of date' : ''}</Text>
          </View>}
      </View>
      <SpringPressable accessibilityRole="button" accessibilityLabel={`Mark ${p.name} as caught`} disabled={busy} onPress={() => { tap(); confirm(p); }} style={[g.catch, busy && { opacity: .4 }]}><Text style={g.catchText}>Caught</Text></SpringPressable>
    </View>)}</View></View>
    {caught.length ? <View style={g.section}><Text accessibilityRole="header" style={g.heading}>{caught.length} caught</Text><View style={s.playerList}>{caught.map(p => <View key={p.id} style={[s.playerRow, { minHeight: 46 }]}><ProfileAvatar name={p.name} uri={p.avatar} size={32} /><View style={{ flex: 1 }}><Text style={[s.playerName, { flex: 0, color: colors.muted }]}>{p.name}</Text>{name(p.caught_by) ? <Text style={s.hint}>by {name(p.caught_by)}</Text> : null}</View>{host ? <Pressable accessibilityRole="button" accessibilityLabel={`Undo the catch of ${p.name}`} disabled={busy} onPress={() => onAct('release', { player: p.id })} style={s.textAction}><Text style={s.link}>Undo</Text></Pressable> : null}</View>)}</View></View> : null}
  </ScrollView>;
}

type RunProps = { eventId: string; me: string; room: ChaseRoom; now: number; fix: ChaseFix | null; outLeft: number | null; background: boolean; access: LocationAccess; precise: boolean; busy: boolean; onFixLocation: () => void; onCaught: (by?: string) => void };
/** Push to talk: hold, speak, let go. Everyone else on your side hears it; the other side never gets it. */
function Radio({ eventId, room, me, police = false }: { eventId: string; room: ChaseRoom; me: string; police?: boolean }) {
  const others = (police ? room.players.filter(p => isHunter(room, p)) : freeRobbers(room)).filter(p => p.id !== me);
  const radio = useChaseRadio(eventId, room.id, others.length > 0, police ? 'cop' : 'robber');
  const [elapsed, setElapsed] = useState(0);
  const recording = radio.state === 'recording';
  useEffect(() => {
    if (!recording) { setElapsed(0); return; }
    const from = Date.now(), timer = setInterval(() => setElapsed(Math.floor((Date.now() - from) / 1000)), 250);
    return () => clearInterval(timer);
  }, [recording]);
  const speaker = room.players.find(p => p.id === radio.speaker);
  const label = !others.length ? (police ? 'No other cops on the radio' : 'No other robbers on the radio') : recording ? 'On air' : radio.state === 'starting' ? 'Hold…' : radio.state === 'sending' ? 'Sending' : speaker ? `${speaker.name} is talking` : 'Hold to talk';
  return <View style={{ gap: 8 }}>
    <Pressable accessibilityRole="button" accessibilityLabel={police ? 'Police radio. Hold to talk to the other cops' : 'Robber radio. Hold to talk to the other robbers'} accessibilityState={{ disabled: !others.length, busy: radio.state !== 'idle' }} disabled={!others.length}
      onPressIn={() => { tap(); void radio.start(); }} onPressOut={() => { void radio.stop(); }} delayLongPress={60000}
      style={[c.talk, recording && { backgroundColor: police ? CHASE_TINT.cop : CHASE_TINT.robber }, !others.length && { opacity: .4 }]}>
      <View style={[c.talkIcon, recording && { backgroundColor: colors.ink }]}><Ionicons name={recording ? 'radio' : speaker ? 'volume-high' : 'mic'} size={22} color={recording ? 'white' : colors.ink} /></View>
      <Text accessibilityLiveRegion="polite" numberOfLines={1} style={[c.talkText, recording && { color: colors.ink }]}>{label}</Text>
      {recording ? <Text style={[c.talkTime, { color: colors.ink }]}>{clock(Math.max(0, RADIO_MAX_SECONDS - elapsed))}</Text> : null}
    </Pressable>
    {radio.error ? <Text style={[s.hint, { color: colors.ink }]}>{radio.error}</Text> : null}
  </View>;
}

function Run({ eventId, me, room, now, fix, outLeft, background, access, precise, busy, onFixLocation, onCaught }: RunProps) {
  const [picking, setPicking] = useState(false), [touching, setTouching] = useState(false);
  const { height } = useWindowDimensions();
  const zone = roomZone(room, now);
  const robbers = room.players.filter(p => p.role === 'robber'), free = freeRobbers(room), hunters = room.players.filter(p => isHunter(room, p));
  return <ScrollView scrollEnabled={!touching} contentContainerStyle={g.panel} showsVerticalScrollIndicator={false}>
    {outLeft !== null ? <OutOfBounds left={outLeft} /> : null}
    {chaseMapAvailable() ? <ChaseMap height={Math.round(Math.min(460, Math.max(250, height * .42)))} me={fix} boundary={activeBoundary(room)} zone={zone?.current} nextZone={zone?.next} pings={room.cop_pings ? room.cop_fixes : undefined} mates={room.mates} players={room.players} now={now} cops onTouching={setTouching} /> : null}
    <GameCard cop={false} room={room} now={now} endLabel="You win in" />
    <LocationNote access={access} precise={precise} fix={fix} onFix={onFixLocation} />
    {background ? null : <View style={c.note}><Ionicons name="phone-portrait-outline" size={16} color={colors.ink} /><Text style={[s.hint, { flex: 1, color: colors.ink }]}>Keep this screen open or the cops see you as “no signal”.</Text></View>}
    <Radio eventId={eventId} room={room} me={me} />
    <Button pill secondary label="I’ve been caught" disabled={busy} onPress={() => setPicking(true)} />
    <View style={g.section}><Text accessibilityRole="header" style={g.heading}>{free.length} of {robbers.length} still free</Text><Roster room={room} title="" group="robber" flush /></View>
    <View style={g.section}><Text accessibilityRole="header" style={g.heading}>{hunters.length} {hunters.length === 1 ? 'cop' : 'cops'} hunting</Text><Roster room={room} title="" group="cop" flush /></View>
    <NativeActionSheet visible={picking} title="Who caught you?" message={free.length === 1 ? 'You’re the last robber. This ends the chase.' : room.recruit ? 'You’ll join the cops for the rest of the hunt.' : 'You’ll be out for the rest of the hunt.'} onClose={() => setPicking(false)} actions={[
      ...hunters.slice(0, 8).map(p => ({ label: p.name, icon: 'shield-half-outline' as const, onPress: () => onCaught(p.id) })),
      { label: hunters.length > 8 ? 'Someone else' : 'Not sure who', icon: 'help-outline' as const, onPress: () => onCaught() },
      { label: 'I’m still free', icon: 'close-outline' as const, onPress: () => undefined },
    ]} />
  </ScrollView>;
}

function Cells({ room, now, out }: { room: ChaseRoom; now: number; out: boolean }) {
  const free = freeRobbers(room).length;
  return <ScrollView contentContainerStyle={g.panel} showsVerticalScrollIndicator={false}>
    <View style={[g.card, { backgroundColor: colors.surface }]}>
      <View><Text style={g.kicker}>{out ? 'You left the boundary' : 'You were caught'}</Text><Text adjustsFontSizeToFit numberOfLines={1} style={g.cellsTitle}>In the cells</Text></View>
      <View style={g.clocks}>
        <View style={g.clockCell}><Text style={g.kicker}>Hunt ends</Text><Text adjustsFontSizeToFit numberOfLines={1} style={g.clock}>{clock(secondsUntil(room.ends_at, now))}</Text></View>
        <View style={g.clockCell}><Text style={g.kicker}>Still free</Text><Text adjustsFontSizeToFit numberOfLines={1} style={g.clock}>{free}</Text></View>
      </View>
    </View>
    <View style={g.section}><Text accessibilityRole="header" style={g.heading}>Who’s who</Text><Roster room={room} title="" flush /></View>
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

const CONFETTI = {
  cops: ['#A9BCDD', '#5C7FC2', '#1F3F82', '#11110F', '#F2C94C', '#E9B8A6'],
  robbers: ['#E9B8A6', '#D9805F', '#A8452A', '#11110F', '#F2C94C', '#A9BCDD'],
};

/** Confetti that keeps coming for as long as the result is on screen. */
function Cheer({ palette }: { palette: string[] }) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  return <ConfettiRain width={width} height={height} reduced={reduced} palette={palette} count={140} delay={0} />;
}

/** Springs its child in from nothing, a beat after the one before it. */
function Pop({ delay, children, style }: { delay: number; children: ReactNode; style?: object | (object | false)[] }) {
  const reduced = useReducedMotion();
  const scale = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) return;
    const run = Animated.sequence([Animated.delay(delay), Animated.spring(scale, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true })]);
    run.start(); return () => run.stop();
  }, [delay, reduced, scale]);
  return <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>;
}

function Finished({ room, me, settling, busy, onAgain, onBack }: { room: ChaseRoom; me: string; settling: boolean; busy: boolean; onAgain: () => void; onBack: () => void }) {
  const { robbers, cops } = chaseResults(room);
  const escaped = robbers.filter(line => line.escaped);
  const outcome = settling ? 'robbers' : room.outcome;
  const side = outcome === 'cops' || outcome === 'robbers' ? outcome : null;
  const name = (id: string | null) => room.players.find(p => p.id === id)?.name;
  const winners = side === 'cops' ? cops : side === 'robbers' ? escaped : [];
  const won = winners.some(line => line.player.id === me);
  const played = [...robbers, ...cops].some(line => line.player.id === me);
  const end = Date.parse(room.ended_at ?? room.ends_at ?? ''), start = Date.parse(room.hunt_at ?? '');
  const lasted = Math.max(0, Math.round((end - start) / 1000)) || 0;
  const spare = Math.max(0, Math.round((Date.parse(room.ends_at ?? '') - end) / 1000)) || 0;
  const stats: [string, string][] = !room.hunt_at ? [] : [
    [`${robbers.length - escaped.length}/${robbers.length}`, 'Caught'],
    [clock(lasted), 'Hunt time'],
    side === 'cops' ? [clock(spare), 'To spare'] : [String(escaped.length), side ? 'Got away' : 'Still free'],
  ];
  const cheered = useRef(false);
  useEffect(() => { if (!side || cheered.current) return; cheered.current = true; playSound('success'); buzz(); }, [side]);
  return <View style={g.screen}>
    <ScrollView contentContainerStyle={g.panel} showsVerticalScrollIndicator={false}>
      <Entrance distance={16}><View style={[g.card, g.finale, { backgroundColor: side === 'cops' ? CHASE_TINT.cop : side === 'robbers' ? CHASE_TINT.robber : colors.surface }]}>
        <View>
          <View style={g.finaleTop}><Text style={g.finaleKicker}>{won ? 'You won' : side && played ? 'You lost' : 'Chase over'}</Text>{side ? <Pop delay={200} style={g.trophy}><Ionicons name="trophy" size={22} color="white" /></Pop> : null}</View>
          <Text accessibilityRole="header" adjustsFontSizeToFit numberOfLines={1} style={g.finaleTitle}>{side === 'cops' ? 'Cops win' : side === 'robbers' ? 'Robbers win' : 'Called off'}</Text>
        </View>
        {winners.length ? <View accessible accessibilityLabel={`Winners: ${listNames(winners.map(line => line.player))}`} style={g.winners}>
          {winners.slice(0, 5).map((line, index) => <Pop key={line.player.id} delay={350 + index * 110} style={[g.winner, index > 0 && { marginLeft: -16 }, { zIndex: 10 - index }]}><ProfileAvatar name={line.player.name} uri={line.player.avatar} size={62} round /></Pop>)}
          {winners.length > 5 ? <Pop delay={350 + 5 * 110} style={[g.winner, g.winnerMore, { marginLeft: -16 }]}><Text style={g.winnerMoreText}>{`+${winners.length - 5}`}</Text></Pop> : null}
        </View> : !room.hunt_at ? <Text style={g.finaleNote}>The lobby closed before the chase began.</Text> : null}
        {stats.length ? <View style={g.stats}>{stats.map(([value, label], index) => <View key={label} style={[g.stat, index > 0 && g.statDivided]}><Text style={g.statValue}>{value}</Text><Text style={g.statLabel}>{label}</Text></View>)}</View> : null}
      </View></Entrance>

      {robbers.length ? <Entrance delay={100} distance={12}><View style={g.board}>
        <View style={g.boardHead}><Text style={g.boardTitle}>Robbers</Text><Text style={g.boardColumn}>Time free</Text></View>
        {robbers.map(line => {
          const p = line.player;
          return <View key={p.id} style={g.boardRow}>
            <View style={!line.escaped && { opacity: .45 }}><ProfileAvatar name={p.name} uri={p.avatar} size={40} round /></View>
            <View style={g.suspectText}>
              <Text numberOfLines={1} style={g.boardName}>{p.name}{p.id === me ? ' (you)' : ''}</Text>
              <Text numberOfLines={1} style={g.boardNote}>{line.escaped ? side ? 'Got away' : 'Still free' : p.out ? 'Left the boundary' : `Caught${name(p.caught_by) ? ` by ${name(p.caught_by)}` : ''}`}</Text>
            </View>
            <Text style={[g.boardValue, !line.escaped && { color: colors.muted }]}>{clock(line.survived ?? 0)}</Text>
          </View>;
        })}
      </View></Entrance> : null}

      {cops.length ? <Entrance delay={180} distance={12}><View style={g.board}>
        <View style={g.boardHead}><Text style={g.boardTitle}>Cops</Text><Text style={g.boardColumn}>Catches</Text></View>
        {cops.map(line => <View key={line.player.id} style={g.boardRow}>
          <ProfileAvatar name={line.player.name} uri={line.player.avatar} size={40} round />
          <Text numberOfLines={1} style={[g.boardName, { flex: 1 }]}>{line.player.name}{line.player.id === me ? ' (you)' : ''}</Text>
          <Text style={[g.boardValue, !line.catches && { color: colors.muted }]}>{String(line.catches)}</Text>
        </View>)}
      </View></Entrance> : null}

      <View style={g.finaleActions}>{settling ? <Waiting text="Confirming the result…" /> : <><Button pill label="Set up another chase" disabled={busy} onPress={onAgain} /><Button pill secondary label="Back to games" onPress={onBack} /></>}</View>
    </ScrollView>
    {side ? <Cheer palette={CONFETTI[side]} /> : null}
  </View>;
}

const INK = (alpha: number) => `rgba(17,17,15,${alpha})`;
const g = StyleSheet.create({
  screen: { flex: 1 },
  map: { paddingHorizontal: 12, paddingTop: 2, paddingBottom: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
  panel: { paddingHorizontal: 12, paddingTop: 2, paddingBottom: 32, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
  card: { borderRadius: 28, paddingHorizontal: 24, paddingTop: 22, paddingBottom: 24, gap: 18 },
  clocks: { flexDirection: 'row', gap: 20 },
  clockCell: { flex: 1, gap: 2 },
  kicker: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: INK(.6) },
  clock: { fontFamily: fonts.bold, fontSize: 46, lineHeight: 52, letterSpacing: -1.5, color: colors.ink, fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, backgroundColor: INK(.12), overflow: 'hidden' },
  trackFill: { height: 6, borderRadius: 3, backgroundColor: colors.ink },
  section: { paddingHorizontal: 12, paddingTop: 16, gap: 6 },
  cards: { gap: 8, paddingTop: 6, marginHorizontal: -12 },
  suspect: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, paddingRight: 14, borderRadius: 24, backgroundColor: colors.surface },
  ring: { width: 54, height: 54, borderRadius: 27, borderWidth: 3, borderColor: CHASE_TINT.robber, alignItems: 'center', justifyContent: 'center', backgroundColor: 'white' },
  ringOld: { borderColor: colors.line },
  suspectText: { flex: 1, gap: 3 },
  suspectName: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 23, letterSpacing: -.2, color: colors.ink },
  whereRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  suspectWhere: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.muted },
  free: { height: 34, paddingHorizontal: 14, borderRadius: 17, backgroundColor: CHASE_TINT.robber, alignItems: 'center', justifyContent: 'center' },
  freeText: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink },
  catch: { height: 46, paddingHorizontal: 20, borderRadius: 23, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  catchText: { fontFamily: fonts.bold, fontSize: 14, color: 'white' },
  cellsTitle: { fontFamily: fonts.extraBold, fontSize: 44, lineHeight: 52, letterSpacing: -1.5, color: colors.ink },
  finale: { gap: 28, paddingTop: 26, paddingBottom: 22 },
  finaleKicker: { fontFamily: fonts.semibold, fontSize: 22, lineHeight: 30, letterSpacing: -.3, color: INK(.7) },
  finaleTitle: { fontFamily: fonts.extraBold, fontSize: 84, lineHeight: 88, letterSpacing: -3, color: colors.ink },
  finaleTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  trophy: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  winners: { flexDirection: 'row', alignItems: 'center' },
  winner: { width: 70, height: 70, borderRadius: 35, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' },
  winnerMore: { backgroundColor: colors.ink },
  winnerMoreText: { fontFamily: fonts.bold, fontSize: 18, color: 'white' },
  finaleNote: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  pill: { minHeight: 58, borderRadius: 29 },
  stats: { flexDirection: 'row', paddingTop: 20, borderTopWidth: StyleSheet.hairlineWidth, borderColor: INK(.2) },
  stat: { flex: 1, gap: 2 },
  statDivided: { paddingLeft: 16, borderLeftWidth: StyleSheet.hairlineWidth, borderColor: INK(.2) },
  statValue: { fontFamily: fonts.bold, fontSize: 26, lineHeight: 32, letterSpacing: -.6, color: colors.ink, fontVariant: ['tabular-nums'] },
  statLabel: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: INK(.6) },
  board: { borderRadius: 28, backgroundColor: colors.surface, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 8 },
  boardHead: { height: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  boardTitle: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 23, letterSpacing: -.2, color: colors.ink },
  boardColumn: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.muted },
  boardRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  boardName: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.ink },
  boardNote: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, color: colors.muted },
  boardValue: { fontFamily: fonts.bold, fontSize: 17, color: colors.ink, fontVariant: ['tabular-nums'], minWidth: 48, textAlign: 'right' },
  finaleActions: { paddingTop: 8, gap: 10 },
  page: { gap: 28, paddingTop: 8 },
  inset: { paddingHorizontal: 12 },
  block: { gap: 14 },
  lead: { fontFamily: fonts.medium, fontSize: 17, lineHeight: 25, color: colors.muted, paddingTop: 6 },
  rowButton: { minHeight: 68, borderRadius: 34, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', gap: 14, paddingLeft: 12, paddingRight: 20 },
  rowIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' },
  rowButtonText: { flex: 1, fontFamily: fonts.bold, fontSize: 17, color: colors.ink },
  settings: { gap: 26 },
  setting: { gap: 12 },
  settingTitle: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 23, letterSpacing: -.2, color: colors.ink },
  copsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  status: { fontFamily: fonts.semibold, fontSize: 15, color: colors.muted },
  remove: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' },
  footer: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
  zoneRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  zoneText: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 22, color: colors.ink },
  zoneTime: { fontFamily: fonts.bold, fontSize: 17, color: colors.ink, fontVariant: ['tabular-nums'] },
  heading: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 30, letterSpacing: -.4, color: colors.ink },
});
const c = StyleSheet.create({
  hero: { height: 210, borderRadius: 28, overflow: 'hidden', flexDirection: 'row', marginBottom: 0 },
  heroHalf: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  heroPin: { position: 'absolute', alignSelf: 'center', left: '50%', top: '50%', width: 40, height: 40, marginLeft: -20, marginTop: -20, borderRadius: 20, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  steps: { gap: 16, marginTop: 24 },
  stepRow: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  stepTitle: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 21, color: colors.ink },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  step: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  stepValue: { fontFamily: fonts.semibold, fontSize: 17, color: colors.ink, minWidth: 30, textAlign: 'center', fontVariant: ['tabular-nums'] },
  summary: { gap: 6, paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  reveal: { minHeight: 380, borderRadius: 20, padding: 24, gap: 22, justifyContent: 'space-between' },
  revealLabel: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 19, color: colors.ink, opacity: .7 },
  revealRole: { fontFamily: fonts.semibold, fontSize: 34, lineHeight: 44, color: colors.ink },
  revealCopy: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 23, color: colors.ink },
  bigClock: { fontFamily: fonts.semibold, fontSize: 64, lineHeight: 72, color: colors.ink, fontVariant: ['tabular-nums'] },
  drawRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  drawButton: { minHeight: 46, paddingHorizontal: 18, borderRadius: 23, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  drawPrimary: { flexGrow: 1, backgroundColor: colors.ink },
  drawText: { fontFamily: fonts.bold, fontSize: 14, color: colors.ink },
  talk: { minHeight: 72, borderRadius: 24, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.ink },
  talkIcon: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' },
  talkText: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: 'white' },
  talkTime: { fontFamily: fonts.bold, fontSize: 16, fontVariant: ['tabular-nums'], paddingRight: 8 },
  alarm: { borderRadius: 20, padding: 22, gap: 2, backgroundColor: colors.ink },
  alarmLabel: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 19, color: 'white', opacity: .75 },
  alarmClock: { fontFamily: fonts.semibold, fontSize: 56, lineHeight: 64, color: 'white', fontVariant: ['tabular-nums'] },
  alarmCopy: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 23, color: 'white' },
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
