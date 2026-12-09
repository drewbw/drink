import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { SpringPressable, WiggleIcon } from './Motion';
import { bestOffer, getHomePriceMarket, homeSaleOffer, priceMovement, type HomePriceMarket } from '../lib/priceMarket';
import { ringPriceAlert } from '../lib/priceRing';
import { useMarketEnabled } from '../lib/marketSwitch';
import { colors, fonts } from '../theme';

/** The app's price-drop green, on a light tile. */
const GREEN = '#087F5B';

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

/**
 * Home's way into the price market: a plain icon at the end of the date line, with today's biggest drop beside it.
 * Platinum members only.
 */
export function HomeMarketChip({ member, onPress }: { member: boolean; onPress: () => void }) {
  const [move, setMove] = useState<{ name: string; percent: number } | null>(null);
  const marketOn = useMarketEnabled();
  const shown = member && marketOn;
  useFocusEffect(useCallback(() => {
    if (!shown) return;
    let active = true;
    void getHomePriceMarket().then((market) => { if (active) setMove(biggestMove(market, Date.now())); }).catch(() => undefined);
    return () => { active = false; };
  }, [shown]));
  // Platinum members only, and only while the market is switched on (lib/marketSwitch).
  if (!shown) return null;
  const label = `Price market${move ? `. ${move.name} is down ${move.percent}% today` : ''}`;

  return <SpringPressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={12} containerStyle={s.slot} style={s.button}
    // Development (Expo Go can't receive pushes): hold it to try the ringtone price alert.
    onLongPress={__DEV__ ? () => ringPriceAlert({ id: `dev-${Date.now()}`, body: `${move?.name ?? 'Gordon’s London Dry Gin'} is now NZ$40.99 at Thirsty Liquor · Papakura.` }) : undefined}>
    <WiggleIcon color={colors.ink} name="trending-up" size={20} />
    {move ? <View style={s.move}><Ionicons name="arrow-down" size={11} color={GREEN} /><Text maxFontSizeMultiplier={1.3} style={s.moveText}>{move.percent}%</Text></View> : null}
  </SpringPressable>;
}

const s = StyleSheet.create({
  slot: { alignSelf: 'center' },
  button: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  move: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  moveText: { color: GREEN, fontFamily: fonts.bold, fontSize: 11.5, lineHeight: 16, fontVariant: ['tabular-nums'] },
});
