import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable } from './Motion';
import { PlatinumBadge } from './PlatinumBadge';
import { bestOffer, getHomePriceMarket, homeSaleOffer, priceMovement, type HomePriceMarket } from '../lib/priceMarket';
import { ringPriceAlert } from '../lib/priceRing';
import { colors, fonts } from '../theme';

/** Green that reads on ink. */
const MINT = '#5FD3A3';

/** Today's biggest drop: your watched bottles first, else the best featured sale. */
function biggestMove(market: HomePriceMarket, now: number) {
  let best: { name: string; percent: number } | null = null;
  const consider = (name: string, percent: number) => { if (percent >= 1 && (!best || percent > best.percent)) best = { name, percent: Math.round(percent) }; };
  for (const product of market.drops) {
    const move = priceMovement(product, now, 24 * 3600000);
    if (bestOffer(product, now) && move.direction === 'down') consider(product.name, move.percent);
  }
  if (!best) for (const product of market.sales) {
    const offer = homeSaleOffer(product, now);
    if (offer?.cents != null && offer.reference_cents) consider(product.name, (offer.reference_cents - offer.cents) / offer.reference_cents * 100);
  }
  return best as { name: string; percent: number } | null;
}

/** Home's way into the price market: a small ink button under the wordmark, with today's biggest drop on it. */
export function HomeMarketChip({ member, onPress }: { member: boolean; onPress: () => void }) {
  const [move, setMove] = useState<{ name: string; percent: number } | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    void getHomePriceMarket().then((market) => { if (active) setMove(biggestMove(market, Date.now())); }).catch(() => undefined);
    return () => { active = false; };
  }, []));
  const label = member ? `Price market${move ? `. ${move.name} is down ${move.percent}% today` : ''}` : 'Price market, a drink2 Platinum feature';

  return <SpringPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} containerStyle={s.slot} style={s.chip}
    // Development (Expo Go can't receive pushes): hold it to try the ringtone price alert.
    onLongPress={__DEV__ ? () => ringPriceAlert({ id: `dev-${Date.now()}`, body: `${move?.name ?? 'Gordon’s London Dry Gin'} is now NZ$40.99 at Thirsty Liquor · Papakura.` }) : undefined}>
    <Ionicons name="trending-up" size={15} color={colors.inverse} />
    <Text maxFontSizeMultiplier={1.3} style={s.label}>Market</Text>
    {!member ? <PlatinumBadge size={12} />
      : move ? <View style={s.move}><Ionicons name="arrow-down" size={11} color={MINT} /><Text maxFontSizeMultiplier={1.3} style={s.moveText}>{move.percent}%</Text></View> : null}
  </SpringPressable>;
}

const s = StyleSheet.create({
  slot: { alignSelf: 'flex-start' },
  chip: { minHeight: 34, paddingLeft: 12, paddingRight: 13, paddingVertical: 7, borderRadius: 17, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.ink },
  label: { color: colors.inverse, fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 17, letterSpacing: -.1 },
  move: { flexDirection: 'row', alignItems: 'center', gap: 1, marginLeft: 2 },
  moveText: { color: MINT, fontFamily: fonts.bold, fontSize: 11.5, lineHeight: 16, fontVariant: ['tabular-nums'] },
});
