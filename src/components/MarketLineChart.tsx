import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Stop, Text as SvgText } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { money, type PricePoint } from '../lib/priceMarket';
import { colors, fonts } from '../theme';

type Props = {
  points: PricePoint[];
  height: number;
  color: string;
  /** Draws your alert price as a dashed rule (full chart only). */
  target?: number | null;
  compact?: boolean;
  /** Compact chart that runs to the bottom and left edges of its card. */
  bleed?: boolean;
  /** Changing this replays the draw-in. */
  animateKey?: string;
  onScrub?: (point: PricePoint | null) => void;
  onScrubActive?: (active: boolean) => void;
};

/**
 * A shelf price holds until the next check, so the line is drawn as steps between recorded quotes
 * rather than implying a gradual slope nobody observed. Drag across the full chart to read any day.
 */
export function MarketLineChart({ points, height, color, target, compact = false, bleed = false, animateKey, onScrub, onScrubActive }: Props) {
  const id = 'mlc' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const [width, setWidth] = useState(0);
  const [scrubX, setScrubX] = useState<number | null>(null);
  const reveal = useSharedValue(0);
  const lastIndex = useRef(-1);

  const valid = useMemo(() => points.filter((p) => p.available !== false && Number.isFinite(p.cents) && p.cents > 0 && Number.isFinite(Date.parse(p.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), [points]);

  const padTop = bleed ? 10 : compact ? 5 : 22, padBottom = bleed ? 0 : compact ? 5 : 16, padLeft = bleed ? 0 : compact ? 2 : 0, padRight = bleed ? 14 : compact ? 5 : 10;
  const floor = height - padBottom;

  const geometry = useMemo(() => {
    if (!width || !valid.length) return null;
    const prices = valid.map((p) => p.cents);
    if (!compact && target != null && target > 0) prices.push(target);
    const min = Math.min(...prices), max = Math.max(...prices);
    const room = Math.max((max - min) * .22, max * .035, 60);
    const lo = min - room, hi = max + room;
    const t0 = Date.parse(valid[0].at), t1 = Date.parse(valid.at(-1)!.at);
    const span = Math.max(1, t1 - t0);
    const x = (t: number) => padLeft + (valid.length < 2 ? 1 : (t - t0) / span) * (width - padLeft - padRight);
    const y = (cents: number) => padTop + (hi - cents) / (hi - lo) * (floor - padTop);
    const xy = valid.map((p) => ({ x: x(Date.parse(p.at)), y: y(p.cents), point: p }));
    const segments: typeof xy[] = [];
    xy.forEach((p, i) => { if (!i || p.point.breakBefore) segments.push([]); segments.at(-1)!.push(p); });
    const stroke = segments.map((seg) => seg.map((p, i) => i ? `H${p.x.toFixed(1)}V${p.y.toFixed(1)}` : `M${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('')).join('');
    const fill = segments.filter((seg) => seg.length > 1).map((seg) => `${seg.map((p, i) => i ? `H${p.x.toFixed(1)}V${p.y.toFixed(1)}` : `M${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('')}V${floor}H${seg[0].x.toFixed(1)}Z`).join('');
    return { xy, stroke, fill, targetY: target != null && target > 0 ? y(target) : null };
  }, [width, valid, compact, target, padLeft, padRight, padTop, floor]);

  useEffect(() => {
    reveal.value = 0;
    reveal.value = withTiming(1, { duration: compact ? 600 : 800, easing: Easing.out(Easing.cubic) });
  }, [animateKey, compact, reveal]);
  // A plain fade (not an animated SVG clip, which some Android devices never repaint) so the line always shows.
  const fade = useAnimatedStyle(() => ({ opacity: reveal.value, transform: [{ translateY: (1 - reveal.value) * 4 }] }));

  const indexAt = (touchX: number) => {
    if (!geometry) return -1;
    let index = 0;
    geometry.xy.forEach((p, i) => { if (p.x <= touchX + .5) index = i; });
    return index;
  };
  const scrubTo = (touchX: number) => {
    if (!geometry) return;
    const clamped = Math.max(geometry.xy[0].x, Math.min(width - padRight, touchX));
    setScrubX(clamped);
    const index = indexAt(clamped);
    if (index !== lastIndex.current) {
      lastIndex.current = index;
      void Haptics.selectionAsync().catch(() => undefined);
      onScrub?.(geometry.xy[index]?.point ?? null);
    }
  };
  const endScrub = () => { lastIndex.current = -1; setScrubX(null); onScrub?.(null); onScrubActive?.(false); };

  const interactive = !compact && valid.length > 1 && !!onScrub;
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_, g) => interactive && Math.abs(g.dx) > 6 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
    onPanResponderGrant: (event) => { onScrubActive?.(true); scrubTo(event.nativeEvent.locationX); },
    onPanResponderMove: (event) => scrubTo(event.nativeEvent.locationX),
    onPanResponderRelease: endScrub,
    onPanResponderTerminate: endScrub,
    onPanResponderTerminationRequest: () => false,
  }), [interactive, geometry, width]);

  const onLayout = (event: LayoutChangeEvent) => { const next = Math.round(event.nativeEvent.layout.width); if (next !== width) setWidth(next); };
  const last = geometry?.xy.at(-1);
  const scrubIndex = scrubX != null ? indexAt(scrubX) : -1;
  const scrubPoint = scrubIndex >= 0 ? geometry?.xy[scrubIndex] : undefined;
  const first = valid[0], latest = valid.at(-1);
  const label = !valid.length ? 'Waiting for the first verified price'
    : valid.length === 1 ? `First price ${money(valid[0].cents)}, history is collecting`
      : `Price chart from ${money(first!.cents)} to ${money(latest!.cents)}`;

  return <View accessibilityRole="image" accessibilityLabel={label} onLayout={onLayout} style={{ height }} {...(interactive ? responder.panHandlers : {})}>
    {geometry ? <Animated.View style={fade}><Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={color} stopOpacity={bleed ? .2 : compact ? .14 : .16} />
          <Stop offset="1" stopColor={color} stopOpacity="0" />
        </LinearGradient>
      </Defs>

      {!compact ? <Line x1="0" x2={width} y1={floor + .5} y2={floor + .5} stroke={colors.line} strokeWidth={StyleSheet.hairlineWidth} /> : null}

      {geometry.targetY != null && !compact ? <G>
        <Line x1="0" x2={width} y1={geometry.targetY} y2={geometry.targetY} stroke={colors.ink} strokeOpacity={.35} strokeWidth={1} strokeDasharray="3 4" />
        <SvgText x="0" y={geometry.targetY - 6} fill={colors.muted} fontSize="10.5" fontFamily={fonts.semibold}>{`Your alert ${money(target ?? null)}`}</SvgText>
      </G> : null}

      {valid.length === 1 && last ? <G>
        <Line x1={padLeft} x2={last.x} y1={last.y} y2={last.y} stroke={color} strokeWidth={compact ? 2 : 2.4} strokeLinecap="round" />
        <Circle cx={last.x} cy={last.y} r={compact ? 3 : 4} fill={color} />
      </G> : <G>
        {geometry.fill && !compact ? <Path d={geometry.fill} fill={`url(#${id}-fill)`} /> : null}
        <Path d={geometry.stroke} stroke={color} strokeWidth={compact ? 2 : 2.4} fill="none" strokeLinejoin="round" strokeLinecap="round" opacity={scrubPoint ? .9 : 1} />
        {last && !scrubPoint ? <G>
          {!compact ? <Circle cx={last.x} cy={last.y} r={8} fill={color} opacity={.14} /> : null}
          <Circle cx={last.x} cy={last.y} r={compact ? 2.8 : 4} fill={color} />
          {!compact ? <Circle cx={last.x} cy={last.y} r={1.6} fill="#fff" /> : null}
        </G> : null}
      </G>}

      {scrubPoint && scrubX != null ? <G>
        <Line x1={scrubX} x2={scrubX} y1={padTop - 10} y2={floor} stroke={colors.ink} strokeOpacity={.28} strokeWidth={1} />
        <Circle cx={scrubX} cy={scrubPoint.y} r={9} fill={color} opacity={.16} />
        <Circle cx={scrubX} cy={scrubPoint.y} r={4.5} fill="#fff" stroke={color} strokeWidth={2.2} />
      </G> : null}
    </Svg></Animated.View> : null}
  </View>;
}
