import { useCallback, useEffect, useRef, useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useIsFocused } from '@react-navigation/native';
import { ActivityIndicator, Animated, AppState, BackHandler, Easing, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Entrance, IconButton, SpringPressable } from '../components/Motion';
import { ProfileAvatar } from '../components/ProfileAvatar';
import { NativeActionSheet } from '../components/NativeActionSheet';
import { AppAlert } from '../lib/dialogs';
import { errorText } from '../lib/errors';
import { createCoalescedRefresh } from '../lib/refresh';
import { getPartySnapshot, partyAction, type PartySnapshot } from '../lib/partyGames';
import { GAME_INFO, createLocalParty, localRole, nextLocalRound, openLocalVote, performLocalAction, readyLocalPlayer, submitLocalVote, type GameKind, type LocalParty, type PartyRoom } from '../lib/partyEngine';
import { gameRulesFor, isBinaryGame, isPerformanceGame } from '../lib/partyLibrary';
import { sipInstruction } from '../lib/partySipRules';
import { GameCover, PartyGameLibrary } from '../components/PartyGameLibrary';
import { PartyPerformanceRound } from '../components/PartyPerformanceRound';
import { HeistPick, HeistReveal } from '../components/PartyHeistRound';
import { ChaseEntryCard } from '../components/ChaseEntryCard';
import { LiquidSegmented } from '../components/LiquidSegmented';
import { supabase } from '../lib/supabase';
import { playSound } from '../lib/sounds';
import { useReducedMotion } from '../lib/motionPreferences';
import { getPreferences } from '../lib/preferences';
import { goBackSafely } from '../navigation/actions';
import type { RootStackParamList } from '../navigation/types';
import { colors } from '../theme';
import { partyGameStyles as s } from '../components/partyGameStyles';

type Props = NativeStackScreenProps<RootStackParamList, 'PartyGames'>;
type Mode = 'local' | 'live';
const tap = () => { void Haptics.selectionAsync().catch(() => undefined); };
function Button({ label, onPress, disabled = false, secondary = false }: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return <SpringPressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={() => { tap(); onPress(); }} style={[s.button, secondary && s.secondary, disabled && { opacity: .4 }]}><Text style={[s.buttonText, secondary && { color: colors.ink }]}>{label}</Text></SpringPressable>;
}
function Label({ children }: { children: React.ReactNode }) { return <Text style={s.label}>{children}</Text>; }
function GameMark({ kind, small = false }: { kind: GameKind; small?: boolean }) {
  const info = GAME_INFO[kind];
  return <View accessible={false} style={[s.mark, small && s.markSmall]}><Ionicons name={info.icon} size={small ? 19 : 23} color={colors.ink}/></View>;
}

export function PartyGamesScreen({ navigation, route }: Props) {
  const eventId = route.params.eventId;
  const focused = useIsFocused();
  const [snapshot, setSnapshot] = useState<PartySnapshot | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<GameKind | null>(null);
  const [mode, setMode] = useState<Mode>('local');
  const [rounds, setRounds] = useState(5);
  const [names, setNames] = useState(['', '', '']);
  const [local, setLocal] = useState<LocalParty | null>(null);
  const [inLive, setInLive] = useState(false);
  const [options, setOptions] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [privateScreen, setPrivateScreen] = useState(false);
  const alive = useRef(true), lock = useRef(false), generation = useRef(0), clockOffset = useRef(0), allowLeave = useRef(false);
  const refresh = useRef<ReturnType<typeof createCoalescedRefresh> | null>(null);
  const applySnapshot = useCallback((next: PartySnapshot) => {
    if (!alive.current) return;
    if (next.server_now && Number.isFinite(Date.parse(next.server_now))) clockOffset.current = Date.parse(next.server_now) - Date.now();
    setSnapshot(current => {
      if (current?.server_now && next.server_now && Date.parse(current.server_now) > Date.parse(next.server_now)) return current;
      return current?.room?.id === next.room?.id && (current?.room?.version ?? 0) > (next.room?.version ?? 0) ? current : next;
    });
  }, []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    if (!focused) { setPrivateScreen(true); return; }
    // Never automatically uncover a role after app switching.
    const epoch = ++generation.current;
    const loader = createCoalescedRefresh(async () => {
      try { const next = await getPartySnapshot(eventId); if (generation.current === epoch) { applySnapshot(next); setError(''); } }
      catch (cause) { if (alive.current && generation.current === epoch) setError(errorText(cause)); }
    }, 180);
    refresh.current = loader;
    if (!local) void loader.run();
    // A fresh topic per subscription: this effect re-runs on every lobby toggle, and realtime-js returns the
    // still-leaving channel for a reused topic, which would leave the live game deaf until the next poll.
    const channel = !local ? supabase?.channel(`party-${eventId}-${Math.random().toString(36).slice(2, 10)}`).on('postgres_changes', { event: '*', schema: 'public', table: 'party_game_signals', filter: 'event_id=eq.' + eventId }, () => loader.schedule()).subscribe() : null;
    const poll = setInterval(() => { if (!local && AppState.currentState === 'active') loader.schedule(); }, inLive ? 5000 : 20000);
    const state = AppState.addEventListener('change', value => { if (value !== 'active') setPrivateScreen(true); else if (!local) loader.schedule(); });
    return () => { generation.current++; loader.cancelPending(); clearInterval(poll); state.remove(); if (channel) void supabase?.removeChannel(channel); };
  }, [eventId, focused, Boolean(local), inLive, applySnapshot]);
  const act = async (operation: string, payload: Record<string, unknown> = {}) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const next = await partyAction(eventId, operation, { id: snapshot?.room?.id, round: snapshot?.room?.round, ...payload });
      if (alive.current) { applySnapshot(next); if (operation === 'create' || operation === 'join') { setKind(null); setInLive(true); } }
    } catch (cause) { if (alive.current) { setError(errorText(cause)); refresh.current?.schedule(); } }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  };
  const leavePage = useCallback(() => {
    if (local && local.phase !== 'finished') {
      AppAlert.alert('End this game?', 'This phone’s game will end. Your event stays open.', [{ text: 'Keep playing', style: 'cancel' }, { text: 'End game', style: 'destructive', onPress: () => { setLocal(null); setKind(null); } }]); return;
    }
    if (local) { setLocal(null); return; }
    if (inLive) { setInLive(false); return; }
    if (kind) { setKind(null); return; }
    goBackSafely(navigation);
  }, [local, inLive, kind, navigation]);
  useEffect(() => {
    if (!focused) return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => { leavePage(); return true; });
    const remove = navigation.addListener('beforeRemove', event => {
      if (allowLeave.current || !local || local.phase === 'finished') return;
      event.preventDefault();
      AppAlert.alert('End this game?', 'Leaving ends the game on this phone.', [{ text: 'Keep playing', style: 'cancel' }, { text: 'End game', style: 'destructive', onPress: () => { allowLeave.current = true; setLocal(null); navigation.dispatch(event.data.action); } }]);
    });
    return () => { listener.remove(); remove(); };
  }, [focused, leavePage, local, navigation]);
  const pick = (next: GameKind) => { tap(); setKind(next); setRounds(isPerformanceGame(next)?1:5); setRulesOpen(false); setError(''); setNames([snapshot?.members.find(p => p.id === snapshot.user_id)?.name ?? '', ...Array.from({length:GAME_INFO[next].min-1},()=> '')]); };
  const start = () => {
    if (!kind || busy) return;
    if (mode === 'live') { void act('create', { kind, pack: 'light', rounds }); return; }
    try { const next = createLocalParty(kind, 'light', names, rounds); setLocal(next); setKind(null); setError(''); playSound('transition'); }
    catch (cause) { setError(errorText(cause)); }
  };
  const localAction = (operation: string, value?: string) => {
    setLocal(current => {
      if (!current) return current;
      try {
        if (operation === 'next') return nextLocalRound(current);
        if (operation === 'ready') return readyLocalPlayer(current, value!);
        if (operation === 'vote-open') return openLocalVote(current);
        if (operation === 'answer') { const player = current.players.find(p => !current.submitted.includes(p.id)); return player ? submitLocalVote(current, player.id, value!) : current; }
        if (operation.startsWith('perform-')) return performLocalAction(current,operation,Number(value));
      } catch { /* A rapid second tap cannot advance another player's turn. */ }
      return current;
    });
  };
  const room = local ?? (inLive ? snapshot?.room : null);
  const meta = room ? GAME_INFO[room.kind] : kind ? GAME_INFO[kind] : null;
  const rules = room ? gameRulesFor(room.kind) : kind ? gameRulesFor(kind) : '';
  const host = room && (local || room.host === snapshot?.user_id);
  const exitGame = () => {
    if (local) { leavePage(); return; }
    AppAlert.alert('End the game for everyone?', 'Everyone will return to the games room. You can start another game straight away.', [{ text: 'Keep playing', style: 'cancel' }, { text: 'End game', style: 'destructive', onPress: () => void act('end') }]);
  };
  return <SafeAreaView edges={['top','bottom']} style={s.screen}>
    <View style={s.header}><IconButton accessibilityLabel="Back from games" color={colors.ink} name="arrow-back" onPress={leavePage} style={s.headerIcon} /><Text style={s.wordmark}>{room ? meta?.title : 'Games'}</Text><IconButton accessibilityLabel="Game options and rules" color={colors.ink} name="ellipsis-horizontal" onPress={() => setOptions(true)} style={s.headerIcon} /></View>
    {error ? <Pressable accessibilityRole="button" onPress={() => refresh.current?.schedule()} style={s.error}><Text style={s.errorText}>{error} Tap to refresh.</Text></Pressable> : null}
    {privateScreen ? <View style={s.privacy}><Ionicons name="lock-closed-outline" size={34} color={colors.ink} /><Text style={s.stageTitle}>Back with the group?</Text><Text style={s.body}>Your game is covered while you’re away.</Text><Button label="Continue playing" onPress={() => setPrivateScreen(false)} /></View>
      : room ? <GameRound key={`${room.id}:${room.round}`} room={room} local={local} me={snapshot?.user_id ?? ''} clockOffset={local ? 0 : clockOffset.current} busy={busy} onAction={(operation, value) => local ? localAction(operation, value) : void act(operation, value === undefined ? {} : operation.startsWith('perform-') ? {cursor:Number(value)} : { answer: value })} onLobbyAction={(op, player) => void act(op, player ? { player } : {})} onAgain={() => { if (local) setLocal(null); else setInLive(false); }} />
      : kind ? <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={s.setup}>
        <GameCover kind={kind} compact/><Entrance distance={8}><Text style={s.setupTitle}>{meta?.title}</Text><Text style={s.body}>{meta?.description}</Text><Pressable accessibilityRole="button" accessibilityState={{ expanded: rulesOpen }} onPress={() => setRulesOpen(value => !value)} style={s.textAction}><Text style={s.link}>{rulesOpen ? "Hide rules" : "How to play"}</Text></Pressable>{rulesOpen ? <Text style={s.body}>{rules}</Text> : null}</Entrance>
        <View style={s.field}><Label>Play on</Label><LiquidSegmented accessibilityLabel="Play on" height={50} inset={3} radius={12} fontSize={12} iconSize={16} thumbColor="white" activeColor={colors.ink} inactiveColor={colors.muted} options={[{ value: 'local', label: 'One phone', icon: 'phone-portrait-outline' }, { value: 'live', label: 'Our phones', icon: 'people-outline' }] as const} value={mode} onChange={(value: Mode) => setMode(value)} /><Text style={s.hint}>{mode === 'local' ? 'Pass the phone. No connection needed once you start.' : 'Everyone opens Games in this event, then joins your lobby.'}</Text></View>
        <View style={s.field}><Label>{isPerformanceGame(kind)?'Turns per player':'Rounds'}</Label><LiquidSegmented accessibilityLabel={isPerformanceGame(kind)?'Turns per player':'Rounds'} height={50} inset={3} radius={12} fontSize={12} thumbColor="white" activeColor={colors.ink} inactiveColor={colors.muted} options={(isPerformanceGame(kind)?[1,2,3]:[5,10,15]).map(value => ({ value: String(value), label: `${value} ${isPerformanceGame(kind)?value===1?'turn each':'turns each':'rounds'}` }))} value={String(rounds)} onChange={(value) => setRounds(Number(value))} /></View>
        {mode === 'local' ? <View style={s.field}><View style={s.rowBetween}><Label>Players · {names.length}/16</Label>{(snapshot?.members.length ?? 0) >= GAME_INFO[kind].min ? <Pressable accessibilityRole="button" onPress={() => setNames(snapshot!.members.map(p => p.name).slice(0, 16))} style={s.textAction}><Text style={s.link}>Use event names</Text></Pressable> : null}</View>{names.map((name, i) => <View key={i} style={s.nameRow}><Text style={s.nameNumber}>{String(i+1).padStart(2,'0')}</Text><TextInput accessibilityLabel={`Player ${i+1} name`} value={name} onChangeText={text => setNames(previous => previous.map((v,j) => j === i ? text : v))} maxLength={24} placeholder={i === 0 ? 'Your name' : 'Friend’s name'} placeholderTextColor={colors.faint} style={s.input} autoCorrect={false} returnKeyType="done" />{names.length > GAME_INFO[kind].min ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove player ${i+1}`} hitSlop={6} style={s.headerIcon} onPress={() => setNames(previous => previous.filter((_,j) => j !== i))}><Ionicons name="close" size={18} color={colors.muted}/></Pressable> : null}</View>)}{names.length < 16 ? <Pressable accessibilityRole="button" onPress={() => setNames(previous => [...previous,''])} style={s.addPlayer}><Ionicons name="add" size={17} color={colors.ink}/><Text style={s.link}>Add a friend</Text></Pressable> : null}</View> : null}
        <Text style={s.footnote}>No equipment needed. Skip any question.</Text>
      </ScrollView><View style={s.footer}><Button label={busy ? 'Opening the room…' : mode === 'local' ? 'Let’s play' : 'Open the lobby'} disabled={busy || (mode === 'live' && (!snapshot || !snapshot.event_open))} onPress={start} /></View></KeyboardAvoidingView>
      : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.hub} showsVerticalScrollIndicator={false}>
        {snapshot?.room && snapshot.room.phase !== 'finished' ? <SpringPressable accessibilityRole="button" onPress={() => { setInLive(true); setError(''); }} style={s.liveBanner}><View style={s.liveDot}/><View style={{ flex: 1 }}><Text style={s.liveTitle}>{GAME_INFO[snapshot.room.kind].title} is on</Text><Text style={s.hint}>{snapshot.room.players.length} playing · {snapshot.room.phase === 'lobby' ? 'Join the lobby' : 'Round '+snapshot.room.round+' of '+snapshot.room.rounds}</Text></View><Ionicons name="chevron-forward" size={16} color={colors.muted}/></SpringPressable> : null}
        <ChaseEntryCard eventId={eventId} focused={focused} onPress={() => navigation.navigate('ChaseGame', { eventId, eventTitle: route.params.eventTitle })}/>
        <PartyGameLibrary onPick={pick}/>
      </ScrollView>}
    <NativeActionSheet visible={options} title={meta?.title ?? 'Games'} message={rules || 'Pick a game. Sip rules are optional; any drink works.'} onClose={() => setOptions(false)} actions={[
      ...(!local && room?.can_takeover && room.players.some(p => p.id === snapshot?.user_id) && !host ? [{ label: 'Take over as host', detail: 'The previous host has been away for 90 seconds', icon: 'swap-horizontal-outline' as const, onPress: () => void act('takeover') }] : []),
      ...((host || snapshot?.can_manage) && room && room.phase !== 'finished' ? [{ label: 'End this game', icon: 'stop-circle-outline' as const, destructive: true, onPress: exitGame }] : []),
      ...(inLive && room && room.phase !== 'lobby' ? [{ label: 'Back to games', detail: 'Your online game stays available to rejoin', icon: 'grid-outline' as const, onPress: () => setInLive(false) }] : []),
      { label: 'Got it', icon: 'checkmark-outline', onPress: () => undefined },
    ]}/>
  </SafeAreaView>;
}

/** The reveal chime plays once per round: GameRound remounts behind the privacy cover and on refocus. */
let celebratedRound = '';
type RoundProps = { room: PartyRoom; local: LocalParty | null; me: string; clockOffset: number; busy: boolean; onAction: (operation: string, value?: string) => void; onLobbyAction: (operation: string, player?: string) => void; onAgain: () => void };
function GameRound({ room, local, me, clockOffset, busy, onAction, onLobbyAction, onAgain }: RoundProps) {
  const [uncovered, setUncovered] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [typed,setTyped]=useState('');
  const [now, setNow] = useState(Date.now());
  const lastSeal = useRef('');
  const info = GAME_INFO[room.kind];
  const host = !!local || room.host === me;
  const player = local ? room.players.find(p => !(room.phase === 'roles' ? local.ready : room.submitted).includes(p.id)) : room.players.find(p => p.id === me);
  const turnKey = `${room.id}:${room.round}:${room.phase}:${player?.id}`;
  const [visibleKey, setVisibleKey] = useState('');
  const visible = uncovered && visibleKey === turnKey;
  const mine = local ? false : !!room.mine || room.submitted.includes(me);
  const ownRole = local && player ? localRole(local, player.id) : { role: room.role, word: room.word };
  const seconds = room.deadline ? Math.max(0, Math.ceil((Date.parse(room.deadline) - now - clockOffset) / 1000)) : 0;
  useEffect(() => { if (!room.deadline) return; const timer = setInterval(() => setNow(Date.now()),1000); return () => clearInterval(timer); }, [room.deadline]);
  useEffect(() => {
    if (room.phase !== 'reveal' && room.phase !== 'finished') return;
    const key = `${room.id}:${room.round}:${room.phase}`;
    if (celebratedRound === key) return;
    celebratedRound = key;
    playSound('success'); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  }, [room.phase]);
  // Cover roles on app switching, including after the outer privacy screen is dismissed.
  useEffect(() => { const sub = AppState.addEventListener('change', () => { setUncovered(false); setVisibleKey(''); }); return () => sub.remove(); }, []);
  const seal = (value: string) => {
    if (busy || lastSeal.current === turnKey) return;
    lastSeal.current = turnKey; tap(); setUncovered(false); setSelection(null);
    onAction('answer',value);
  };
  useEffect(() => { if (!busy && !mine && !local) lastSeal.current = ''; }, [busy, mine, local]);
  const progress = room.phase === 'finished' ? 1 : Math.max(0,(room.round-1)/room.rounds);
  const heading = <View style={s.roundHeader}><Label>{room.phase === 'lobby' ? 'Lobby' : room.phase === 'finished' ? 'Game complete' : `Round ${room.round} of ${room.rounds}`}</Label><View style={s.progress}><View style={[s.progressFill,{width:`${progress*100}%`,backgroundColor:info.color}]}/></View></View>;
  if (room.phase === 'lobby') return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>
    {heading}<GameMark kind={room.kind}/><Text style={s.stageTitle}>Waiting for the group</Text><Text style={s.body}>Ask everyone to open Games in this event and join. You need at least {info.min} players.</Text>
    <View style={s.playerList}>{room.players.map(p => <View key={p.id} style={s.playerRow}><ProfileAvatar name={p.name} uri={p.avatar} size={38}/><Text style={s.playerName}>{p.name}{p.id === me ? ' (you)' : ''}</Text>{p.id === room.host ? <Text style={s.pill}>HOST</Text> : host ? <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${p.name} from the lobby`} onPress={() => onLobbyAction('remove',p.id)} disabled={busy} style={s.headerIcon}><Ionicons name="close-outline" size={19}/></Pressable> : null}</View>)}</View>
    {!player ? <Button label="I’m in" disabled={busy} onPress={() => onLobbyAction('join')}/> : host ? <Button label={room.players.length<info.min ? `${info.min-room.players.length} more to get started` : 'Everyone’s here. Let’s go'} disabled={busy || room.players.length<info.min} onPress={() => onAction('start')}/> : <><View style={s.waiting}><ActivityIndicator size="small" color={colors.muted}/><Text style={s.body}>The host will start when everyone’s here.</Text></View><Button secondary label="Leave lobby" disabled={busy} onPress={() => onLobbyAction('leave')}/></>}
    {room.can_takeover && player && !host ? <Button secondary label="Host away? Take over" onPress={() => onAction('takeover')} disabled={busy}/> : null}
    <Text style={s.footnote}>You can step away and rejoin from this event.</Text>
  </ScrollView>;
  if (room.phase === 'finished') {
    const ranked = [...room.players].sort((a,b) => b.score-a.score);
    return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<GameMark kind={room.kind}/><Text style={s.stageTitle}>{(room.kind === 'never'||isBinaryGame(room.kind)) ? 'Game complete' : 'Final scores'}</Text><Text style={s.body}>{(room.kind === 'never'||isBinaryGame(room.kind)) ? 'Good choices. Better conversations.' : room.kind==='heist' ? `${room.round} ${room.round===1?'night':'nights'} of crime. Most loot wins.` : `${room.round} ${room.round===1?'round':'rounds'} played.`}</Text>{room.kind !== 'never' && !isBinaryGame(room.kind) ? <View style={s.playerList}>{ranked.map((p,i) => <View key={p.id} style={s.playerRow}><Text style={s.rank}>{String(ranked.findIndex(other=>other.score===p.score)+1).padStart(2,'0')}</Text><ProfileAvatar name={p.name} uri={p.avatar} size={34}/><Text style={s.playerName}>{p.name}</Text><Text style={s.score}>{p.score}</Text></View>)}</View> : null}<Button label="Find the next game" onPress={onAgain}/></ScrollView>;
  }
  if (room.phase === 'reveal') return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<RoundReveal room={room}/><SipRule room={room}/>{host ? <Button label={room.round === room.rounds ? 'See how we finished' : 'Next round'} onPress={() => onAction('next')} disabled={busy}/> : <Waiting text="Enjoy the reveal. The host will start the next round."/>}{!host && room.can_takeover && player ? <Button secondary label="Host away? Take over" disabled={busy} onPress={() => onAction('takeover')}/> : null}</ScrollView>;
  if (isPerformanceGame(room.kind)) return <PartyPerformanceRound room={room} local={!!local} me={me} busy={busy} clockOffset={clockOffset} onAction={onAction}/>;
  if (!player) return <View style={s.privacy}><GameMark kind={room.kind}/><Text style={s.stageTitle}>A game’s in motion.</Text><Text style={s.body}>This one has already started. Watch along with the group and join the next game.</Text><Button secondary label="Back to games" onPress={onAgain}/></View>;
  if (room.phase === 'clues') return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<Label>{room.category}</Label><Text style={s.stageTitle}>{'Give your clues.'}</Text><Text style={s.body}>Go around the group. Each person gives a short clue, then everyone can ask questions. Don’t say the secret word.</Text><View style={s.timerCard}><Text style={s.timer}>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</Text><Text style={s.timerLabel}>{seconds ? 'Discussion time' : 'Ready to vote'}</Text></View><View style={s.clueOrder}>{room.players.map((p,i) => <View key={p.id} style={s.cluePerson}><Text style={s.clueIndex}>{i+1}</Text><ProfileAvatar name={p.name} uri={p.avatar} size={34}/><Text style={s.clueName}>{p.name}</Text></View>)}</View>{!local ? <Pressable accessibilityRole="button" accessibilityLabel={visible ? 'Hide my role' : 'Peek at my role'} onPress={() => { tap(); setVisibleKey(turnKey); setUncovered(!visible); }} style={s.peek}><Ionicons name={visible ? 'eye-off-outline' : 'eye-outline'} size={17}/><Text style={s.link}>{visible ? ownRole.role === 'imposter' ? 'You are the imposter' : `Your word: ${ownRole.word}` : 'Peek at my role'}</Text></Pressable> : null}{host ? <Button label="We’re ready to vote" onPress={() => onAction('vote-open')} disabled={busy}/> : <Waiting text="The host will open voting when the group is ready."/>}</ScrollView>;
  if (room.phase === 'roles' && mine) return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<GameMark kind="imposter"/><Text style={s.stageTitle}>Your role is ready</Text><Text style={s.body}>Your role is tucked away. Wait for everyone to read theirs.</Text><Waiting text={`${room.submitted.length} of ${room.players.length} ready`}/>{host && seconds === 0 ? <Button secondary label="Continue with the group" onPress={() => onAction('vote-open')} disabled={busy}/> : null}</ScrollView>;
  if (room.phase === 'vote' && mine) return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<View style={[s.sealed,{backgroundColor:colors.surface}]}><Ionicons name="checkmark" size={25}/></View><Text style={s.stageTitle}>{'Answer submitted'}</Text><Text style={s.body}>{room.kind === 'never' ? 'Your answer stays anonymous. Nobody sees who said what.' : 'Your pick stays secret until the group is done.'}</Text><Waiting text={`${room.submitted.length} of ${room.players.length} answers in`}/>{host && seconds===0 ? <Button secondary label="Reveal available answers" onPress={() => onAction('reveal')} disabled={busy}/> : null}{!host && room.can_takeover ? <Button secondary label="Host away? Take over" onPress={() => onAction('takeover')} disabled={busy}/> : null}</ScrollView>;
  if ((local || room.phase === 'roles') && !visible) return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={[s.roundScroll,s.passScroll]}>{heading}<View style={s.passIllustration}><ProfileAvatar name={player.name} uri={player.avatar} size={64}/></View><Label>{local ? 'Pass the phone to' : 'Only you should see this'}</Label><Text style={s.passName}>{player.name}</Text><Text style={s.body}>{room.phase === 'roles' ? 'Keep the screen to yourself. Your role is about to be revealed.' : 'Make your choice privately, then pass the phone.'}</Text><Button label={room.phase === 'roles' ? 'Show my role' : 'I’m ready'} onPress={() => { setSelection(null); setTyped(''); setVisibleKey(turnKey); setUncovered(true); }}/><Text style={s.footnote}>{room.phase === 'roles' ? (local ? local.ready.length : room.submitted.length)+1 : room.submitted.length+1} of {room.players.length} · {room.phase === 'roles' ? 'secret roles' : 'private answers'}</Text></ScrollView>;
  if (room.phase === 'roles') return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<View style={[s.roleCard,ownRole.role==='imposter' && s.imposterCard]}><Ionicons name={ownRole.role==='imposter' ? 'scan-outline' : 'key-outline'} size={39} color={colors.ink}/><Text style={[s.roleLabel,{}]}>{ownRole.role==='imposter' ? 'You are the imposter' : 'Your secret word'}</Text><Text style={[s.secretWord,{}]}>{ownRole.role==='imposter' ? 'Keep it convincing.' : ownRole.word}</Text><Text style={[s.roleCopy,{}]}>{ownRole.role==='imposter' ? `The category is ${room.category}. Listen carefully, give a convincing clue, and stay undetected.` : 'Give a clue that makes sense to the crew without handing the word to the imposter.'}</Text></View><Button label={local ? 'Hide & pass the phone' : 'Got it. Hide my role'} onPress={() => { if(lastSeal.current===turnKey)return;lastSeal.current=turnKey;setUncovered(false);onAction('ready',local ? player.id : undefined); }} disabled={busy}/></ScrollView>;
  if(room.kind==='heist')return <HeistPick room={room} player={player} heading={heading} passAndPlay={!!local} canReveal={!local&&host&&seconds===0} busy={busy} onSeal={seal} onReveal={()=>onAction('reveal')}/>;
  if(isBinaryGame(room.kind)||room.kind==='mindmeld')return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<Label>{room.kind==='rather'?'Would you rather…':room.kind==='takes'?'The take':'Think alike. Answer privately.'}</Label><Text style={s.prompt}>{room.kind==='rather'?'You can only pick one.':room.prompt}</Text>{room.kind==='mindmeld'?<><Text style={s.hint}>One short answer. No hints, no discussing it yet.</Text><TextInput accessibilityLabel="Your Mind Meld answer" value={typed} onChangeText={setTyped} maxLength={40} autoCorrect={false} autoCapitalize="none" placeholder="First thing that comes to mind…" placeholderTextColor={colors.faint} style={[s.input,{flex:0,borderBottomWidth:1,borderColor:colors.line,marginVertical:10}]} returnKeyType="done"/><Button label="Seal my answer" disabled={busy||!typed.trim()||typed.trim().toLowerCase()==='skip'} onPress={()=>seal(typed)}/></>:<><View style={s.answers}>{(room.kind==='takes'?['Agree','Disagree']:room.choices??[]).map((text,index)=>{const value=index===0?'a':'b';return <Pressable key={value} accessibilityRole="button" accessibilityState={{selected:selection===value}} onPress={()=>{tap();setSelection(value);}} style={[s.answer,{padding:22,minHeight:95},selection===value&&{borderColor:colors.ink,backgroundColor:info.color}]}><Text style={s.label}>{index===0?'A':'B'}</Text><Text style={s.answerTitle}>{text}</Text></Pressable>;})}</View><Button label="Lock in my choice" disabled={busy||!selection} onPress={()=>selection&&seal(selection)}/></>}<Pressable accessibilityRole="button" disabled={busy} onPress={()=>seal('skip')} style={s.skip}><Text style={s.hint}>Skip this one</Text></Pressable>{!local&&host&&seconds===0?<Button secondary label="Reveal available answers" disabled={busy} onPress={()=>onAction('reveal')}/>:null}</ScrollView>;
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>{heading}<Label>{room.kind==='likely' ? 'Who is most likely to…' : room.kind==='never' ? 'Never have I ever…' : 'Who is the imposter?'}</Label><Text style={s.prompt}>{room.kind==='imposter' ? 'Choose who you think was bluffing.' : room.prompt + '.'}</Text>{room.kind==='never' ? <><Text style={s.hint}>Only the totals are revealed. Your name never is.</Text><View style={s.answers}>{[['yes','I have',''],['no','I haven’t','']].map(([value,title,detail]) => <Pressable key={value} accessibilityRole="button" accessibilityState={{selected:selection===value}} onPress={() => {tap();setSelection(value);}} style={[s.answer, selection===value && {borderColor:colors.ink,backgroundColor:info.color}]}><Text style={s.answerTitle}>{title}</Text>{detail ? <Text style={s.hint}>{detail}</Text> : null}<Ionicons name={selection===value ? 'radio-button-on' : 'radio-button-off'} size={20} color={colors.ink}/></Pressable>)}</View></> : <View style={s.voteGrid}>{room.players.filter(p => room.kind!=='imposter'||p.id!==player.id).map(p => <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Vote for ${p.name}`} accessibilityState={{ selected:selection===p.id }} onPress={() => {tap();setSelection(p.id);}} style={[s.votePerson,selection===p.id && {backgroundColor:colors.surface,borderColor:colors.ink}]}><ProfileAvatar name={p.name} uri={p.avatar} size={42}/><Text style={s.voteName}>{p.name}{p.id===player.id ? '\n(you)' : ''}</Text>{selection===p.id ? <View style={s.selectedDot}><Ionicons name="checkmark" size={12} color="white"/></View> : null}</Pressable>)}</View>}
    <Button label={busy ? 'Sealing…' : room.kind==='never' ? 'Seal my answer' : 'Lock in my vote'} disabled={busy || !selection} onPress={() => selection && seal(selection)}/><Pressable accessibilityRole="button" onPress={() => seal('skip')} disabled={busy} style={s.skip}><Text style={s.hint}>Skip this one</Text></Pressable>{!local && host && seconds===0 ? <Button secondary label="Reveal available answers" disabled={busy} onPress={() => onAction('reveal')}/> : null}
  </ScrollView>;
}
function SipRule({room}:{room:PartyRoom}) { const instruction=sipInstruction(room); return instruction?<View style={{gap:7,paddingVertical:14}}><Text style={s.label}>Optional sip rule</Text><Text style={[s.body,{color:colors.ink}]}>{instruction}</Text></View>:null; }
function Waiting({text}:{text:string}) { return <View accessibilityLiveRegion="polite" style={s.waiting}><View style={s.waitDot}/><Text style={s.waitText}>{text}</Text></View>; }
function ResultBar({ fraction, color }: { fraction: number; color: string }) {
  const progress = useRef(new Animated.Value(0)).current;
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced || getPreferences().quiet_entrances) { progress.setValue(fraction); return; }
    const animation = Animated.timing(progress, { toValue: fraction, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    animation.start(); return () => animation.stop();
  }, [fraction, progress, reduced]);
  return <View style={s.resultTrack}><Animated.View style={[s.resultBar, { width: '100%', backgroundColor: color, transformOrigin: 'left center', transform: [{ scaleX: progress }] }]} /></View>;
}
function RoundReveal({ room }: { room: PartyRoom }) {
  const result = room.result;
  if (!result) return <Text style={s.body}>This round has finished.</Text>;
  const info = GAME_INFO[room.kind];
  const winners = room.players.filter(p => result.winners.includes(p.id));
  const imposter = room.players.find(p => p.id===result.imposter);
  const total = (result.yes ?? 0)+(result.no ?? 0);
  const sorted = [...room.players].sort((a,b) => (result.counts[b.id]??0)-(result.counts[a.id]??0));
  if(room.kind==='heist')return <HeistReveal room={room}/>;
  if(isPerformanceGame(room.kind))return <Entrance distance={8}><GameMark kind={room.kind}/><Text style={s.revealTitle}>{result.points??0} {(result.points??0)===1?'point':'points'} on the board.</Text><Text style={s.revealPrompt}>{room.players.find(p=>p.id===result.performer)?.name}’s turn is done.{result.passed?` ${result.passed} passed.`:''}</Text><Text style={s.body}>{room.round<room.rounds?`Up next: ${room.players[room.round%room.players.length].name}.`:'Everyone has had their turns. Time for the final scores.'}</Text></Entrance>;
  if(isBinaryGame(room.kind)){
    const options=room.kind==='takes'?['Agree','Disagree']:room.choices??[];
    const a=result.counts.a??0,b=result.counts.b??0,total=a+b;
    return <Entrance distance={8}><Label>The split</Label><Text style={s.revealTitle}>{total===0?'Everyone passed.':a===b?'A divided table.':a===0||b===0?'Same wavelength.':'There’s a debate here.'}</Text><Text style={s.revealPrompt}>{room.kind==='takes'?room.prompt:'Would you rather…'}</Text><View style={s.confessionResults}>{options.map((option,index)=>{const count=index===0?a:b;return <View key={option} style={{gap:12}}><View style={s.rowBetween}><Text style={[s.answerTitle,{flex:1,lineHeight:24}]}>{option}</Text><Text style={s.resultNumber}>{total?Math.round(count/total*100):0}%</Text></View><ResultBar fraction={total?count/total:0} color={info.color}/><Text style={s.hint}>{count} {count===1?'person':'people'}</Text></View>;})}</View><Text style={s.body}>{room.kind==='takes'?'Give each side 20 seconds. Who can make the better case?':'Hear from each side. What made you choose?'}</Text>{result.skipped?<Text style={s.footnote}>{result.skipped} skipped or did not answer.</Text>:null}</Entrance>;
  }
  if(room.kind==='mindmeld')return <Entrance distance={8}><Label>The reveal</Label><Text style={s.revealTitle}>{result.matches?.some(group=>group.players.length>1)?'Great minds.':'A room full of originals.'}</Text><Text style={s.revealPrompt}>{room.prompt}</Text><View style={s.results}>{result.matches?.map((group,index)=><View key={index} style={[s.answer,{gap:10,marginBottom:10,backgroundColor:group.players.length>1?info.color:colors.surface,borderWidth:0}]}><View style={s.rowBetween}><Text style={[s.answerTitle,{flex:1}]}>{group.answer}</Text><Text style={s.score}>{group.players.length>1?`+${group.players.length-1}`:'0'}</Text></View><Text style={s.hint}>{group.players.map(id=>room.players.find(p=>p.id===id)?.name).join(' · ')}</Text></View>)}</View><Text style={s.footnote}>One point for every other person with your answer.{result.skipped?` ${result.skipped} skipped.`:''}</Text></Entrance>;
  return <Entrance distance={8} duration={300}><Label>Results</Label><Text accessibilityRole="header" style={s.revealTitle}>{room.kind==='never' ? total === 0 ? 'Everyone skipped' : `${result.yes ?? 0} ${(result.yes ?? 0) === 1 ? 'has' : 'have'}. ${result.no ?? 0} ${(result.no ?? 0) === 1 ? 'hasn’t' : 'haven’t'}.` : room.kind==='imposter' ? result.caught ? 'Imposter caught' : 'Imposter escaped' : winners.length === 0 ? 'No votes this round' : winners.map(player => player.name).join(' & ')}</Text>
    {room.kind==='likely' ? <Text style={s.revealPrompt}>Most likely to {room.prompt}.</Text> : room.kind==='never' ? <Text style={s.revealPrompt}>Never have I ever {room.prompt}.</Text> : <View style={s.wordReveal}><Text style={s.label}>{imposter?.name ?? 'The imposter'} was the imposter</Text><Text style={s.wordRevealText}>{result.word}</Text><Text style={s.hint}>{result.caught ? 'Crew +1 each' : 'Imposter +2'} · A strict majority catches the imposter.</Text></View>}
    {room.kind==='never' ? <View style={s.confessionResults}><View style={s.rowBetween}><Text style={s.answerTitle}>I have</Text><Text style={s.resultNumber}>{result.yes}</Text></View><ResultBar fraction={total ? (result.yes??0)/total : 0} color={info.color}/><View style={s.rowBetween}><Text style={s.answerTitle}>I haven’t</Text><Text style={s.resultNumber}>{result.no}</Text></View><Text style={s.footnote}>Names stay private. Stories are yours to share.</Text></View> : <View style={s.results}>{sorted.map((p,i) => {const count=result.counts[p.id]??0;return <Entrance key={p.id} delay={Math.min(i*45,350)} distance={8}><View style={s.resultRow}><ProfileAvatar name={p.name} uri={p.avatar} size={34}/><View style={{flex:1,gap:7}}><View style={s.rowBetween}><Text style={s.resultName}>{p.name}{p.id===result.imposter ? ' · imposter' : ''}</Text><Text style={s.resultCount}>{count} {count===1?'vote':'votes'}</Text></View><ResultBar fraction={count/room.players.length} color={info.color}/></View></View></Entrance>;})}</View>}
    {result.skipped ? <Text style={s.footnote}>{result.skipped} {result.skipped===1?'person skipped or did not answer':'people skipped or did not answer'}.</Text> : null}
  </Entrance>;
}

