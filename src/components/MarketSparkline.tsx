import { useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop, Path, Line } from 'react-native-svg';
import { money, type PricePoint } from '../lib/priceMarket';
import { fonts } from '../theme';

/** Only recorded quotes become vertices. Missing observations break the line and fill. */
export function MarketSparkline({ points, color = '#087F5B', height = 78, showRange = false, fillOpacity = .23 }: { points: PricePoint[]; color?: string; height?: number; showRange?: boolean; fillOpacity?: number }) {
  const id = 'stock' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const valid = points.filter((p) => p.available !== false && Number.isFinite(p.cents) && Number.isFinite(Date.parse(p.at))).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const width = 340, pad = 8;
  if (valid.length < 2) return <View accessibilityRole="image" accessibilityLabel={valid.length ? 'First price observation; history is collecting' : 'Waiting for a verified price'}>
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <Line x1="0" x2={width - 10} y1={height / 2} y2={height / 2} stroke="#DDE5DF" strokeDasharray="3 5" />
      {valid.length ? <Circle cx={width - 7} cy={height / 2} r="3.5" fill={color} /> : null}
    </Svg>
  </View>;
  const first = valid[0], latest = valid.at(-1)!;
  const start = Date.parse(first.at), end = Date.parse(latest.at);
  const min = Math.min(...valid.map((p) => p.cents)), max = Math.max(...valid.map((p) => p.cents));
  const spread = Math.max(10, max * .0025, (max - min) * .18);
  const xy = valid.map((p) => ({
    x: pad + (Date.parse(p.at) - start) / Math.max(1, end - start) * (width - pad * 2),
    y: pad + (max + spread - p.cents) / (max - min + spread * 2) * (height - pad * 2),
    at: Date.parse(p.at), breakBefore: p.breakBefore,
  }));
  const segments: typeof xy[] = [];
  xy.forEach((point, index) => {
    if (!index || point.breakBefore) segments.push([]);
    segments.at(-1)!.push(point);
  });
  const line = (segment: typeof xy) => segment.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  const last = xy.at(-1)!;
  const date = (at: string) => new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short' }).format(new Date(at));
  return <View accessibilityRole="image" accessibilityLabel={`Price chart, ${valid.length} verified observations, ${money(first.cents)} on ${date(first.at)} to ${money(latest.cents)} on ${date(latest.at)}`}>
    <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
      <Defs><LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={color} stopOpacity={fillOpacity} /><Stop offset="1" stopColor={color} stopOpacity="0" /></LinearGradient></Defs>
      <Line x1="0" x2={width} y1={height - pad} y2={height - pad} stroke="#E1E7E2" strokeDasharray="2 6" />
      {segments.map((segment, index) => <Path key={`fill-${index}`} d={`${line(segment)} L${segment.at(-1)!.x},${height} L${segment[0].x},${height} Z`} fill={`url(#${id})`} />)}
      {segments.map((segment, index) => <Path key={index} d={line(segment)} stroke={color} strokeWidth="2.3" fill="none" strokeLinecap="round" strokeLinejoin="round" />)}
      {segments.filter((segment) => segment.length === 1).map((segment, index) => <Circle key={`observation-${index}`} cx={segment[0].x} cy={segment[0].y} r="2.5" fill={color} />)}
      <Circle cx={last.x} cy={last.y} r="7" fill={color} opacity=".08" /><Circle cx={last.x} cy={last.y} r="3.5" fill={color} />
    </Svg>
    {showRange ? <View style={s.range}><Text style={s.label}>{date(first.at)} · {money(first.cents)}</Text><Text style={s.label}>{date(latest.at)} · {money(latest.cents)}</Text></View> : null}
  </View>;
}
const s = StyleSheet.create({ range: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 8 }, label: { fontFamily: fonts.medium, fontSize: 11, color: '#7D8781' } });
