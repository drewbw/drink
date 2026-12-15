import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Entrance, SpringPressable } from './Motion';
import { ProfileAvatar } from './ProfileAvatar';
import { GAME_INFO, type PartyPlayer, type PartyRoom } from '../lib/partyEngine';
import { HEIST_LOOT, heistCops } from '../lib/partyHeist';
import { colors, fonts } from '../theme';
import { partyGameStyles as s } from './partyGameStyles';

const tint = GAME_INFO.heist.color;
const tap = () => { void Haptics.selectionAsync().catch(() => undefined); };
const names = (people: PartyPlayer[]) => people.length < 3 ? people.map(p => p.name).join(' & ') : `${people.slice(0, -1).map(p => p.name).join(', ')} & ${people[people.length - 1].name}`;

function Loot({ value }: { value: number }) {
  return <View accessible={false} style={h.loot}>{Array.from({ length: value }, (_, i) => <Ionicons key={i} name="diamond" size={11} color={colors.ink} />)}</View>;
}

type PickProps = { room: PartyRoom; player: PartyPlayer; heading: ReactNode; passAndPlay: boolean; canReveal: boolean; busy: boolean; onSeal: (value: string) => void; onReveal: () => void };
/** A private choice: robbers pick a target to hit, cops pick one to stake out. */
export function HeistPick({ room, player, heading, passAndPlay, canReveal, busy, onSeal, onReveal }: PickProps) {
  const [selection, setSelection] = useState<string | null>(null);
  const copIds = heistCops(room.players, room.round);
  const cops = room.players.filter(p => copIds.includes(p.id));
  const cop = copIds.includes(player.id);
  const targets = room.choices ?? [];
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.roundScroll}>
    {heading}
    <View style={h.role}>
      <View style={[h.badge, { backgroundColor: cop ? tint : colors.surface }]}><Ionicons name={cop ? 'shield-half-outline' : 'glasses-outline'} size={24} color={colors.ink} /></View>
      <View style={{ flex: 1 }}><Text style={s.label}>{passAndPlay ? `${player.name}, tonight you’re` : 'Tonight you’re'}</Text><Text style={h.roleTitle}>{cop ? 'A cop' : 'A robber'}</Text></View>
    </View>
    <Text style={s.body}>{cop ? 'Pick one target to stake out. You bank its loot for every robber you bust there.' : 'Pick one target to hit. Unguarded, the loot is yours. Staked out, you’re busted.'} Bluff out loud all you like.</Text>
    <View style={h.beat}><Ionicons name="shield-half-outline" size={15} color={colors.muted} /><Text style={[s.hint, { flex: 1 }]}>{`On the beat: ${names(cops)}`}</Text></View>
    <View><Text style={s.label}>{room.prompt}</Text>
      <View style={h.grid}>{targets.map((target, index) => {
        const value = String(index), selected = selection === value;
        return <SpringPressable key={value} accessibilityRole="button" accessibilityLabel={`${target}, ${HEIST_LOOT[index]} loot`} accessibilityState={{ selected }} onPress={() => { tap(); setSelection(value); }} containerStyle={h.cell} style={[h.target, selected && { borderColor: colors.ink, backgroundColor: tint }]}>
          <View style={s.rowBetween}><Loot value={HEIST_LOOT[index]} />{selected ? <View style={h.tick}><Ionicons name="checkmark" size={12} color="white" /></View> : null}</View>
          <Text style={h.targetName}>{target}</Text>
          <Text style={s.hint}>{HEIST_LOOT[index]} loot</Text>
        </SpringPressable>;
      })}</View>
    </View>
    <SpringPressable accessibilityRole="button" accessibilityState={{ disabled: busy || !selection }} disabled={busy || !selection} onPress={() => selection && onSeal(selection)} style={[s.button, (busy || !selection) && { opacity: .4 }]}><Text style={s.buttonText}>{busy ? 'Sealing…' : cop ? 'Lock in my stakeout' : 'Lock in my target'}</Text></SpringPressable>
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => onSeal('skip')} style={s.skip}><Text style={s.hint}>{cop ? 'Stay at the station this round' : 'Lie low this round'}</Text></Pressable>
    {canReveal ? <SpringPressable accessibilityRole="button" disabled={busy} onPress={() => { tap(); onReveal(); }} style={[s.button, s.secondary, busy && { opacity: .4 }]}><Text style={[s.buttonText, { color: colors.ink }]}>Reveal available answers</Text></SpringPressable> : null}
  </ScrollView>;
}

/** The night’s report: every target, who was there and what they banked. */
export function HeistReveal({ room }: { room: PartyRoom }) {
  const result = room.result;
  if (!result) return <Text style={s.body}>This round has finished.</Text>;
  const cops = result.cops ?? [], picks = result.picks ?? {}, guarded = result.guarded ?? [], gains = result.gains ?? {};
  const robbers = room.players.filter(p => !cops.includes(p.id) && picks[p.id]);
  const busted = robbers.filter(p => guarded.includes(picks[p.id])).length, away = robbers.length - busted;
  const resting = room.players.filter(p => !picks[p.id]);
  const title = !robbers.length ? 'A quiet night.' : !away ? (busted === 1 ? 'Busted.' : 'Everybody’s busted.') : !busted ? 'Clean getaway.' : `${busted} busted. ${away} got away.`;
  return <Entrance distance={8}>
    <Text style={s.label}>The night’s report</Text>
    <Text accessibilityRole="header" style={s.revealTitle}>{title}</Text>
    <Text style={s.revealPrompt}>{room.prompt}</Text>
    <View style={s.results}>{(room.choices ?? []).map((target, index) => {
      const value = String(index), staked = guarded.includes(value);
      const here = room.players.filter(p => picks[p.id] === value).sort((a, b) => Number(cops.includes(b.id)) - Number(cops.includes(a.id)));
      const hits = here.filter(p => !cops.includes(p.id)).length;
      const status = staked ? hits ? `Staked out · ${hits} busted` : 'Staked out · nobody showed' : hits ? hits > 1 ? 'Clean getaway · crew bonus +1' : 'Clean getaway' : 'Untouched';
      return <Entrance key={value} delay={Math.min(index * 70, 350)} distance={8}>
        <View style={[h.report, staked && hits ? { backgroundColor: tint, borderColor: tint } : hits ? { backgroundColor: colors.surface, borderColor: colors.surface } : null]}>
          <View style={s.rowBetween}><Text style={[s.answerTitle, { flex: 1 }]}>{target}</Text><Loot value={HEIST_LOOT[index]} /></View>
          <Text style={[s.hint, (staked || hits > 0) && { color: colors.ink }]}>{status}</Text>
          {here.length ? <View style={h.people}>{here.map(p => {
            const cop = cops.includes(p.id), gain = gains[p.id] ?? 0;
            return <View key={p.id} accessible accessibilityLabel={`${p.name}, ${cop ? 'cop' : staked ? 'busted' : 'got away'}, ${gain} loot`} style={h.person}>
              <ProfileAvatar name={p.name} uri={p.avatar} size={30} />
              <View style={{ flex: 1 }}><Text numberOfLines={1} style={s.resultName}>{p.name}</Text><View style={h.tag}>{cop ? <Ionicons name="shield-half-outline" size={12} color={colors.muted} /> : null}<Text style={s.resultCount}>{cop ? 'Cop' : staked ? 'Busted' : 'Got away'}</Text></View></View>
              <Text style={[h.gain, !gain && { color: colors.faint }]}>{gain ? `+${gain}` : '0'}</Text>
            </View>;
          })}</View> : null}
        </View>
      </Entrance>;
    })}</View>
    {resting.length ? <Text style={s.footnote}>{names(resting)} sat this one out.</Text> : null}
  </Entrance>;
}

const h = StyleSheet.create({
  role: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  badge: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  roleTitle: { fontFamily: fonts.semibold, fontSize: 28, lineHeight: 39, color: colors.ink },
  beat: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, marginTop: 10 },
  cell: { width: '48.5%' },
  target: { minHeight: 118, borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 14, gap: 6 },
  targetName: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.ink, marginTop: 'auto' },
  loot: { flexDirection: 'row', gap: 3, minHeight: 17, alignItems: 'center' },
  tick: { width: 17, height: 17, borderRadius: 9, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  report: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 16, gap: 6 },
  people: { gap: 10, marginTop: 8 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  gain: { fontFamily: fonts.semibold, fontSize: 17, color: colors.ink, fontVariant: ['tabular-nums'] },
});
