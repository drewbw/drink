import { useId } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop, Path, Line } from 'react-native-svg';
import type { PricePoint } from '../lib/priceMarket';
import { fonts } from '../theme';

export const marketColors = { green: '#087F5B', blue: '#3478F6', ink: '#12251E', muted: '#738079', line: '#E7EDE9', pale: '#EFF7F2' };

/** Every vertex is a recorded quote; an unavailable observation breaks the series. */
export function PriceChart({ series, height = 240, compact = false }: { series: { points: PricePoint[]; color: string }[]; height?: number; compact?: boolean }) {
  const id = 'history' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const valid = series.map((s) => ({ ...s, points: s.points.filter((p) => Number.isFinite(p.cents) && Number.isFinite(Date.parse(p.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)) }));
  const points = valid.flatMap((s) => s.points).filter((p) => p.available !== false);
  if (!points.length) return <View style={[styles.empty, { height }]}><Text style={styles.title}>No available prices in this period.</Text></View>;
  const times = points.map((p) => Date.parse(p.at)), start = Math.min(...times), end = Math.max(...times);
  const prices = points.map((p) => p.cents), min = Math.min(...prices), max = Math.max(...prices);
  const spread = Math.max((max - min) * .18, 30), w = 340, inset = 8, floor = height - 8;
  const x = (p: PricePoint) => start === end ? w / 2 : inset + (Date.parse(p.at) - start) / (end - start) * (w - inset * 2);
  const y = (p: PricePoint) => 12 + (max + spread - p.cents) / (max - min + 2 * spread) * (height - 28);
  const date = (time: number) => new Date(time).toLocaleDateString('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' });
  return <View accessibilityRole="image" accessibilityLabel={`Price history across ${valid.length} retailers, from ${date(start)} to ${date(end)}. Lowest recorded available price ${(min / 100).toFixed(2)} NZ dollars.`}>
    <Svg width="100%" height={height} viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none">
      <Defs>{valid.map((s, i) => <LinearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={s.color} stopOpacity={.12} /><Stop offset="1" stopColor={s.color} stopOpacity={0} /></LinearGradient>)}</Defs>
      {[0, 1, 2].map((n) => <Line key={n} x1="0" x2={w} y1={16 + n * (height - 32) / 2} y2={16 + n * (height - 32) / 2} stroke={marketColors.line} strokeDasharray="2 6" />)}
      {valid.flatMap((s, i) => {
        const segments: PricePoint[][] = []; let gap = true;
        for (const point of s.points) {
          if (point.available === false) { gap = true; continue; }
          if (gap || point.breakBefore) segments.push([]);
          segments.at(-1)!.push(point); gap = false;
        }
        return segments.map((segment, n) => {
          const first = segment[0], last = segment.at(-1)!;
          const line = segment.map((p, index) => `${index ? 'L' : 'M'}${x(p).toFixed(2)},${y(p).toFixed(2)}`).join(' ');
          return <G key={`${i}-${n}`}>
            {!compact && i === 0 && segment.length > 1 ? <Path d={`${line} L${x(last)},${floor} L${x(first)},${floor} Z`} fill={`url(#${id}-${i})`} /> : null}
            <Path d={line} fill="none" stroke={s.color} strokeWidth={compact ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" />
            {segment.length < 20 ? segment.map((p) => <Circle key={p.at} cx={x(p)} cy={y(p)} r={segment.length === 1 ? 3.8 : 2.2} fill={s.color} />) : null}
            <Circle cx={x(last)} cy={y(last)} r="3.5" fill={s.color} />
          </G>;
        });
      })}
    </Svg>
    {!compact ? <View style={styles.axis}><Text style={styles.caption}>{date(start)}</Text><Text style={styles.caption}>{start === end ? 'First observation' : date(end)}</Text></View> : null}
  </View>;
}
import { G } from 'react-native-svg';
const styles = StyleSheet.create({ empty: { justifyContent: 'center', alignItems: 'center' }, title: { fontFamily: fonts.medium, color: marketColors.muted, fontSize: 14 }, caption: { fontFamily: fonts.medium, color: marketColors.muted, fontSize: 11, lineHeight: 17 }, axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 } });
