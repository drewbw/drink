import { useCallback, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { SpringPressable, WiggleIcon } from './Motion';
import { cachedRead } from '../lib/dataCache';
import { getMyBartenderRank } from '../lib/leaderboard';
import { colors, fonts } from '../theme';

const FRESH_MS = 60_000;

/** Home's way into the leaderboard: your own place on it, at the end of the date line. Platinum only. */
export function HomeRankChip({ member, onPress }: { member: boolean; onPress: () => void }) {
  const [rank, setRank] = useState<number | null>(null);
  useFocusEffect(useCallback(() => {
    if (!member) return;
    let active = true;
    void cachedRead('home:rank', getMyBartenderRank, FRESH_MS).then((mine) => { if (active) setRank(mine?.rank ?? null); }).catch(() => undefined);
    return () => { active = false; };
  }, [member]));
  if (!member) return null;
  return <SpringPressable accessibilityLabel={rank ? `Leaderboard. You are number ${rank}` : 'Leaderboard'} accessibilityRole="button" containerStyle={s.slot} hitSlop={10} onPress={onPress} style={s.chip}>
    <WiggleIcon color={colors.ink} name="podium-outline" size={16} />
    {/* Not poured yet, or still loading: the word holds the number's place. */}
    <Text maxFontSizeMultiplier={1.2} numberOfLines={1} style={s.text}>{rank ? `#${rank.toLocaleString('en-US')}` : 'Rank'}</Text>
  </SpringPressable>;
}

const s = StyleSheet.create({
  slot: { alignSelf: 'center' },
  // Plain on the page, like the date it sits beside; the height is for the finger.
  chip: { height: 30, flexDirection: 'row', alignItems: 'center', gap: 6 },
  text: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 13, letterSpacing: -.2 },
});
