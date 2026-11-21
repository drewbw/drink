import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import Reanimated, { interpolate, interpolateColor, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Ellipse, Path, Rect } from 'react-native-svg';
import { LiquidSegmentedControl } from './LiquidSegmentedControl';
import { colors, fonts } from '../theme';

export type CoffeeSize = 'Small' | 'Regular' | 'Large';
export type CoffeeMilk = 'Full cream' | 'Trim' | 'Oat' | 'Almond' | 'Soy' | 'Lactose free';
export type CoffeeState = {
  drink: string; size: CoffeeSize; shots: number; milk: CoffeeMilk; sugar: number;
  syrup: string | null; extraHot: boolean; decaf: boolean; foam: 'normal' | 'extra' | 'none'; chocolate: boolean;
};
/** Stocked coffee line keys, or null when the full menu is open and everything is available. */
export type CoffeeStock = Set<string> | null;
type CupShape = 'cup' | 'small' | 'glass';
type Coffee = { key: string; name: string; blurb: string; milk: boolean; shots: number; shape: CupShape; iced?: boolean; base?: 'chocolate' | 'chai' | 'matcha'; liquid: string };

export const COFFEES: Coffee[] = [
  { key: 'flat-white', name: 'Flat white', blurb: 'Double shot · velvety milk', milk: true, shots: 2, shape: 'cup', liquid: '#C9A27E' },
  { key: 'latte', name: 'Latte', blurb: 'Espresso · steamed milk', milk: true, shots: 1, shape: 'cup', liquid: '#D6B593' },
  { key: 'cappuccino', name: 'Cappuccino', blurb: 'Milk · foam · chocolate dust', milk: true, shots: 1, shape: 'cup', liquid: '#CFA986' },
  { key: 'long-black', name: 'Long black', blurb: 'Double shot · hot water', milk: false, shots: 2, shape: 'cup', liquid: '#3B2416' },
  { key: 'americano', name: 'Americano', blurb: 'Espresso · topped with water', milk: false, shots: 1, shape: 'cup', liquid: '#45291A' },
  { key: 'espresso', name: 'Espresso', blurb: 'Short and intense', milk: false, shots: 1, shape: 'small', liquid: '#2E1A0F' },
  { key: 'macchiato', name: 'Macchiato', blurb: 'Espresso · a mark of foam', milk: true, shots: 1, shape: 'small', liquid: '#7A5236' },
  { key: 'piccolo', name: 'Piccolo', blurb: 'Ristretto · warm milk', milk: true, shots: 1, shape: 'small', liquid: '#A97A55' },
  { key: 'cortado', name: 'Cortado', blurb: 'Half espresso · half milk', milk: true, shots: 2, shape: 'small', liquid: '#9C6E4B' },
  { key: 'mocha', name: 'Mocha', blurb: 'Espresso · chocolate · milk', milk: true, shots: 1, shape: 'cup', base: 'chocolate', liquid: '#8A5A3C' },
  { key: 'iced-latte', name: 'Iced latte', blurb: 'Espresso · cold milk · ice', milk: true, shots: 2, shape: 'glass', iced: true, liquid: '#D8BC9C' },
  { key: 'iced-long-black', name: 'Iced long black', blurb: 'Double shot · cold water · ice', milk: false, shots: 2, shape: 'glass', iced: true, liquid: '#3B2416' },
  { key: 'hot-chocolate', name: 'Hot chocolate', blurb: 'Rich chocolate · steamed milk', milk: true, shots: 0, shape: 'cup', base: 'chocolate', liquid: '#7B4B32' },
  { key: 'chai-latte', name: 'Chai latte', blurb: 'Spiced chai · steamed milk', milk: true, shots: 0, shape: 'cup', base: 'chai', liquid: '#C99D6C' },
  { key: 'matcha-latte', name: 'Matcha latte', blurb: 'Stone-ground matcha · milk', milk: true, shots: 0, shape: 'cup', base: 'matcha', liquid: '#9DB46B' },
];
const SIZES: CoffeeSize[] = ['Small', 'Regular', 'Large'];
const MILKS: Array<{ value: CoffeeMilk; label: string; key: string }> = [
  { value: 'Full cream', label: 'Full cream', key: 'full-cream-milk' },
  { value: 'Trim', label: 'Trim', key: 'trim-milk' },
  { value: 'Oat', label: 'Oat', key: 'oat-milk' },
  { value: 'Almond', label: 'Almond', key: 'almond-milk' },
  { value: 'Soy', label: 'Soy', key: 'soy-milk' },
  { value: 'Lactose free', label: 'Lactose free', key: 'lactose-free-milk' },
];
const SYRUPS = [{ value: 'Vanilla', key: 'vanilla-syrup' }, { value: 'Caramel', key: 'caramel-syrup' }, { value: 'Hazelnut', key: 'hazelnut-syrup' }];

const has = (stock: CoffeeStock, key: string) => stock === null || stock.has(key);
const isCoffeeDrink = (coffee: Coffee) => !coffee.base || coffee.base === 'chocolate' && coffee.shots > 0;

export const coffeeFor = (key: string) => COFFEES.find((item) => item.key === key) ?? COFFEES[0];

/** Whether the bar can make this drink with what is on hand right now. */
export function coffeeAvailable(coffee: Coffee, stock: CoffeeStock) {
  if (stock === null) return true;
  if (isCoffeeDrink(coffee) && !stock.has('espresso-beans') && !stock.has('decaf-beans')) return false;
  if (coffee.base && !stock.has(coffee.base)) return false;
  if (coffee.milk && !MILKS.some((milk) => stock.has(milk.key))) return false;
  return true;
}
export const coffeeMenuOpen = (stock: CoffeeStock) => COFFEES.some((coffee) => coffeeAvailable(coffee, stock));

/** Keep a choice valid against stock: a stocked milk, a stocked syrup, sugar only if there is some. */
export function fitCoffee(state: CoffeeState, stock: CoffeeStock): CoffeeState {
  // If the chosen drink can't be made any more, move to the first one that can.
  if (!coffeeAvailable(coffeeFor(state.drink), stock)) {
    const next = COFFEES.find((item) => coffeeAvailable(item, stock));
    if (next) state = { ...state, drink: next.key, shots: next.shots, chocolate: next.key === 'cappuccino' };
  }
  const coffee = coffeeFor(state.drink);
  const milks = MILKS.filter((milk) => has(stock, milk.key));
  const onlyDecaf = stock !== null && !stock.has('espresso-beans') && stock.has('decaf-beans');
  return {
    ...state,
    milk: milks.some((milk) => milk.value === state.milk) ? state.milk : milks[0]?.value ?? state.milk,
    syrup: state.syrup && SYRUPS.some((syrup) => syrup.value === state.syrup && has(stock, syrup.key)) ? state.syrup : null,
    sugar: has(stock, 'sugar') ? state.sugar : 0,
    decaf: isCoffeeDrink(coffee) && (onlyDecaf || (state.decaf && has(stock, 'decaf-beans'))),
    chocolate: state.chocolate && coffee.milk && has(stock, 'chocolate'),
    // Added shots need beans; a coffee always keeps at least one.
    shots: isCoffeeDrink(coffee) ? Math.max(1, state.shots) : (has(stock, 'espresso-beans') || has(stock, 'decaf-beans') ? state.shots : 0),
  };
}

export const defaultCoffee = (key = 'flat-white', stock: CoffeeStock = null): CoffeeState => {
  const coffee = coffeeFor(key);
  return fitCoffee({ drink: coffee.key, size: 'Regular', shots: coffee.shots, milk: 'Full cream', sugar: 0, syrup: null, extraHot: false, decaf: false, foam: 'normal', chocolate: coffee.key === 'cappuccino' }, stock);
};

const milkWord: Record<CoffeeMilk, string> = { 'Full cream': '', Trim: 'trim', Oat: 'oat', Almond: 'almond', Soy: 'soy', 'Lactose free': 'lactose-free' };

/** The order name the bar sees at a glance, plus a full specification for the notes. */
export function describeCoffee(state: CoffeeState) {
  const coffee = coffeeFor(state.drink);
  const words = [state.size === 'Regular' ? null : state.size.toLowerCase(), coffee.milk ? milkWord[state.milk] || null : null, state.decaf && isCoffeeDrink(coffee) ? 'decaf' : null, coffee.name.toLowerCase()].filter(Boolean).join(' ');
  const name = words.charAt(0).toUpperCase() + words.slice(1);
  const detail = [
    state.size,
    !isCoffeeDrink(coffee) && !coffee.shots ? (state.shots ? `${state.shots} ${state.shots === 1 ? 'shot' : 'shots'} added` : null) : `${state.shots} ${state.shots === 1 ? 'shot' : 'shots'}`,
    coffee.milk ? `${state.milk} milk` : null,
    state.sugar ? `${state.sugar} ${state.sugar === 1 ? 'sugar' : 'sugars'}` : null,
    state.syrup ? `${state.syrup} syrup` : null,
    state.extraHot && !coffee.iced ? 'Extra hot' : null,
    state.decaf && isCoffeeDrink(coffee) ? 'Decaf' : null,
    coffee.milk && state.foam !== 'normal' ? (state.foam === 'extra' ? 'Extra foam' : 'No foam') : null,
    state.chocolate ? 'Chocolate on top' : null,
  ].filter(Boolean) as string[];
  return { name, detail, notes: `Coffee: ${detail.join(' · ')}`, liquid: coffee.liquid, iced: Boolean(coffee.iced), shape: coffee.shape, milky: coffee.milk };
}

/** Guest menu: preview, illustrated menu, then every option. */
export function CoffeeBuilder({ value, onChange, stock = null }: { value: CoffeeState; onChange: (next: CoffeeState) => void; stock?: CoffeeStock }) {
  const summary = describeCoffee(value);
  if (!coffeeMenuOpen(stock)) return <CoffeeClosed />;
  return <>
    <View style={s.preview}>
      <View style={s.previewCopy}>
        <Text style={s.previewLabel}>YOUR COFFEE</Text>
        <Text style={s.previewName}>{summary.name}</Text>
        <Text style={s.previewMeta}>{summary.detail.slice(1).join(' · ') || 'Made just how you like it'}</Text>
      </View>
      <CoffeeCup liquid={summary.liquid} shape={summary.shape} milky={summary.milky} size={value.size} height={118} />
    </View>
    <Heading title="The coffee menu" detail={`${COFFEES.filter((coffee) => coffeeAvailable(coffee, stock)).length} available`} />
    <CoffeeGrid selected={value.drink} stock={stock} onPick={(key) => onChange(fitCoffee({ ...defaultCoffee(key, stock), size: value.size, milk: value.milk, sugar: value.sugar, syrup: value.syrup, decaf: value.decaf }, stock))} />
    <CoffeeOptions value={value} onChange={onChange} stock={stock} />
  </>;
}

export function CoffeeClosed() {
  return <View style={s.closed}>
    <CoffeeCup liquid="#C9A27E" shape="cup" milky size="Regular" height={110} />
    <Text style={s.closedTitle}>Coffee isn’t on tonight</Text>
    <Text style={s.closedBody}>The bar team can add beans and milk in Stock.</Text>
  </View>;
}

/** Illustrated tiles, matching the cocktail menu. */
export function CoffeeGrid({ selected, stock = null, compact, onPick, tileStyle }: { selected?: string | null; stock?: CoffeeStock; compact?: boolean; onPick: (key: string) => void; tileStyle?: StyleProp<ViewStyle> }) {
  return <View style={s.grid}>
    {/* Only what the bar can actually make right now. */}
    {COFFEES.filter((item) => coffeeAvailable(item, stock)).map((item) => <CoffeeTile key={item.key} coffee={item} compact={compact} selected={item.key === selected} outOfStock={false} onPress={() => onPick(item.key)} style={tileStyle} />)}
  </View>;
}

function CoffeeTile({ coffee, selected, outOfStock, compact, onPress, style }: { coffee: Coffee; selected: boolean; outOfStock: boolean; compact?: boolean; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={outOfStock ? `${coffee.name}, out of stock` : coffee.name} accessibilityState={{ selected, checked: selected, disabled: outOfStock }} disabled={outOfStock}
    onPress={() => { void Haptics.selectionAsync().catch(() => undefined); onPress(); }}
    style={({ pressed }) => [s.tile, selected && s.tileOn, outOfStock && s.tileOut, pressed && s.pressed, style]}>
    <View style={[s.stage, compact && s.stageCompact]}><CoffeeCup liquid={coffee.liquid} shape={coffee.shape} milky={coffee.milk} size="Regular" height={compact ? 76 : 96} /></View>
    {!outOfStock ? <View style={[s.mark, selected && s.markOn]}><Ionicons name={selected ? 'checkmark' : 'add'} color={selected ? colors.inverse : colors.ink} size={15} /></View> : null}
    <Text style={s.tileName}>{coffee.name}</Text>
    <Text style={s.tileBlurb}>{outOfStock ? 'Out of stock' : coffee.blurb}</Text>
  </Pressable>;
}

/** Size, shots, milk, sweetness and extras — shared by the guest menu and the bar's New order sheet. */
export function CoffeeOptions({ value, onChange, stock = null }: { value: CoffeeState; onChange: (next: CoffeeState) => void; stock?: CoffeeStock }) {
  const coffee = coffeeFor(value.drink);
  const set = (patch: Partial<CoffeeState>) => { void Haptics.selectionAsync().catch(() => undefined); onChange({ ...value, ...patch }); };
  const shotOptions = (isCoffeeDrink(coffee) ? ['1', '2', '3', '4'] : ['0', '1', '2', '3']).map((shot) => ({ value: shot, label: shot === '0' ? 'None' : shot }));
  const milks = MILKS.filter((milk) => has(stock, milk.key));
  const milkRows = milks.length > 4 ? [milks.slice(0, 3), milks.slice(3)] : [milks];
  const syrups = SYRUPS.filter((syrup) => has(stock, syrup.key));
  const canDecaf = isCoffeeDrink(coffee) && has(stock, 'decaf-beans') && has(stock, 'espresso-beans');
  return <>
    <Heading title="Size" />
    <LiquidSegmentedControl accessibilityLabel="Size" height={46} fontSize={12} options={SIZES.map((size) => ({ value: size, label: size }))} value={value.size} onChange={(size) => set({ size })} />

    {isCoffeeDrink(coffee) || has(stock, 'espresso-beans') || has(stock, 'decaf-beans') ? <>
      <Heading title={isCoffeeDrink(coffee) ? 'Shots' : 'Add espresso'} detail={value.shots ? `${value.shots} ${value.shots === 1 ? 'shot' : 'shots'}` : 'None'} />
      <LiquidSegmentedControl accessibilityLabel="Espresso shots" height={46} fontSize={13} options={shotOptions} value={String(value.shots)} onChange={(shot) => set({ shots: Number(shot) })} />
    </> : null}

    {coffee.milk && milks.length ? <>
      <Heading title="Milk" detail={value.milk} />
      <View style={s.stack}>{milkRows.map((row, index) => <LiquidSegmentedControl key={index} accessibilityLabel="Milk" height={44} fontSize={11} options={row.map((milk) => ({ value: milk.value, label: milk.label }))}
        value={row.some((milk) => milk.value === value.milk) ? value.milk : null} onChange={(milk) => set({ milk })} />)}</View>
      <Heading title="Foam" />
      <LiquidSegmentedControl accessibilityLabel="Foam" height={44} fontSize={12} options={[{ value: 'none', label: 'None' }, { value: 'normal', label: 'Normal' }, { value: 'extra', label: 'Extra' }] as const} value={value.foam} onChange={(foam) => set({ foam })} />
    </> : null}

    {has(stock, 'sugar') ? <>
      <Heading title="Sugar" />
      <LiquidSegmentedControl accessibilityLabel="Sugar" height={44} fontSize={12} options={['0', '1', '2', '3'].map((sugar) => ({ value: sugar, label: sugar === '0' ? 'None' : sugar }))} value={String(value.sugar)} onChange={(sugar) => set({ sugar: Number(sugar) })} />
    </> : null}

    {syrups.length ? <>
      <Heading title="Syrup" />
      <LiquidSegmentedControl accessibilityLabel="Syrup" height={44} fontSize={11} options={[{ value: 'none', label: 'None' }, ...syrups.map((syrup) => ({ value: syrup.value, label: syrup.value }))]} value={value.syrup ?? 'none'} onChange={(syrup) => set({ syrup: syrup === 'none' ? null : syrup })} />
    </> : null}

    <Heading title="Extras" />
    <View style={s.switches}>
      {!coffee.iced ? <LiquidSwitch label="Extra hot" icon="flame-outline" value={value.extraHot} onChange={(extraHot) => set({ extraHot })} /> : null}
      {canDecaf ? <LiquidSwitch label="Decaf" icon="moon-outline" value={value.decaf} onChange={(decaf) => set({ decaf })} /> : null}
      {coffee.milk && has(stock, 'chocolate') ? <LiquidSwitch label="Chocolate on top" icon="sparkles-outline" value={value.chocolate} onChange={(chocolate) => set({ chocolate })} /> : null}
    </View>
  </>;
}

/** A switch whose thumb stretches as it travels, like a drop of liquid, then settles with a spring. */
export function LiquidSwitch({ label, icon, value, onChange }: { label: string; icon?: keyof typeof Ionicons.glyphMap; value: boolean; onChange: (value: boolean) => void }) {
  const on = useSharedValue(value ? 1 : 0);
  const squish = useSharedValue(0);
  useEffect(() => {
    on.value = withSpring(value ? 1 : 0, { damping: 16, stiffness: 190, mass: .7 });
    squish.value = 1;
    squish.value = withSpring(0, { damping: 12, stiffness: 160 });
  }, [on, squish, value]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.value, [0, 1], ['#E2DFD6', colors.ink]) }));
  const thumb = useAnimatedStyle(() => ({
    width: 26 + squish.value * 9,
    transform: [{ translateX: interpolate(on.value, [0, 1], [3, 51 - 26 - 3]) - squish.value * 9 * on.value }],
  }));
  return <Pressable accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} onPress={() => onChange(!value)} style={({ pressed }) => [s.switchRow, pressed && s.pressed]}>
    {icon ? <Ionicons name={icon} size={18} color={colors.muted} /> : null}
    <Text style={s.switchLabel}>{label}</Text>
    <Reanimated.View style={[s.track, track]}><Reanimated.View style={[s.thumb, thumb]} /></Reanimated.View>
  </Pressable>;
}

function Heading({ title, detail }: { title: string; detail?: string }) {
  return <View style={s.heading}><Text accessibilityRole="header" style={s.headingTitle}>{title}</Text>{detail ? <Text style={s.headingDetail}>{detail}</Text> : null}</View>;
}

/** Café illustrations: a cup with crema or latte art, a short glass for small coffees, a tall glass with ice for iced drinks. */
export function CoffeeCup({ liquid, shape = 'cup', milky = true, size = 'Regular', height = 100 }: { liquid: string; shape?: CupShape; milky?: boolean; size?: CoffeeSize; iced?: boolean; height?: number }) {
  const scale = size === 'Small' ? .88 : size === 'Large' ? 1.08 : 1;
  const h = height * scale; const w = h * .86;
  if (shape === 'glass') return <Svg width={w} height={h} viewBox="0 0 96 112">
    <Path d="M24 16 h48 l-6 82 a7 7 0 0 1 -7 6 h-22 a7 7 0 0 1 -7 -6 z" fill="#FFFFFFCC" stroke="#D9D6CC" strokeWidth={2} />
    <Path d="M27 44 h42 l-4 52 a5 5 0 0 1 -5 5 h-24 a5 5 0 0 1 -5 -5 z" fill={liquid} />
    <Path d="M27 44 h42 l-.6 8 h-40.8 z" fill="#FFFFFF33" />
    <Rect x={33} y={50} width={13} height={13} rx={3} fill="#FFFFFFB3" transform="rotate(-8 39 56)" />
    <Rect x={50} y={60} width={12} height={12} rx={3} fill="#FFFFFF99" transform="rotate(10 56 66)" />
    <Rect x={38} y={72} width={11} height={11} rx={3} fill="#FFFFFF80" />
    <Rect x={58} y={2} width={4} height={52} rx={2} fill="#11110F" transform="rotate(12 60 28)" />
  </Svg>;
  if (shape === 'small') return <Svg width={w} height={h} viewBox="0 0 96 112">
    <Ellipse cx={48} cy={100} rx={30} ry={6} fill="#E7E4DA" />
    <Path d="M28 58 h40 l-4 32 a8 8 0 0 1 -8 7 h-16 a8 8 0 0 1 -8 -7 z" fill="#FFFFFFE6" stroke="#D9D6CC" strokeWidth={2} />
    <Path d="M30 62 h36 l-3.4 26 a6 6 0 0 1 -6 5 h-17.2 a6 6 0 0 1 -6 -5 z" fill={liquid} />
    <Ellipse cx={48} cy={62} rx={18} ry={3.4} fill={milky ? '#F3E6D3' : '#B07A4F'} />
    <Path d="M42 44 q3 5 0 10 M52 40 q3 6 0 12" stroke="#CFCBC0" strokeWidth={2.2} strokeLinecap="round" fill="none" />
  </Svg>;
  return <Svg width={w} height={h} viewBox="0 0 96 112">
    <Ellipse cx={46} cy={99} rx={40} ry={8} fill="#E7E4DA" />
    <Path d="M71 52 a13 13 0 1 1 0 24" fill="none" stroke="#FFFFFF" strokeWidth={7} />
    <Path d="M71 52 a13 13 0 1 1 0 24" fill="none" stroke="#D9D6CC" strokeWidth={2} />
    <Path d="M14 40 h64 v26 a30 30 0 0 1 -30 30 h-4 a30 30 0 0 1 -30 -30 z" fill="#FFFFFF" stroke="#D9D6CC" strokeWidth={2} />
    <Ellipse cx={46} cy={42} rx={30} ry={6.4} fill={liquid} />
    {milky ? <Path d="M46 46 c-5 -3 -9 -5 -9 -7.6 a4.4 4.4 0 0 1 9 -1 a4.4 4.4 0 0 1 9 1 c0 2.6 -4 4.6 -9 7.6 z" fill="#FFF7EC" opacity={0.92} />
      : <Ellipse cx={46} cy={41.6} rx={20} ry={3.4} fill="#B07A4F" opacity={0.6} />}
    <Path d="M38 16 q4 6 0 12 M50 12 q4 7 0 14" stroke="#CFCBC0" strokeWidth={2.4} strokeLinecap="round" fill="none" />
  </Svg>;
}

const s = StyleSheet.create({
  preview: { minHeight: 145, flexDirection: 'row', alignItems: 'center', backgroundColor: '#F2F1E9', borderRadius: 22, paddingHorizontal: 20, overflow: 'hidden', gap: 6 },
  previewCopy: { flex: 1, paddingVertical: 16 },
  previewLabel: { fontFamily: fonts.semibold, color: '#727567', fontSize: 8, letterSpacing: 1.5, marginBottom: 8 },
  previewName: { color: colors.ink, fontFamily: fonts.semibold, fontSize: 22, letterSpacing: -.8, lineHeight: 30 },
  previewMeta: { color: colors.muted, fontFamily: fonts.regular, fontSize: 10, lineHeight: 16, marginTop: 5 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 23, marginBottom: 12 },
  headingTitle: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 13, letterSpacing: -.2 },
  headingDetail: { fontFamily: fonts.regular, color: colors.muted, fontSize: 9 },
  grid: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', rowGap: 9, justifyContent: 'space-between' },
  tile: { width: '48%', backgroundColor: '#F6F5F0', borderRadius: 20, padding: 14, paddingTop: 4, borderWidth: 1.2, borderColor: 'transparent' },
  tileOn: { borderColor: colors.ink, backgroundColor: '#EEEEE5' },
  tileOut: { opacity: .45 },
  stage: { height: 119, alignItems: 'center', justifyContent: 'center' },
  stageCompact: { height: 91 },
  mark: { position: 'absolute', top: 10, right: 10, width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFFCC', alignItems: 'center', justifyContent: 'center' },
  markOn: { backgroundColor: colors.ink },
  tileName: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 13, lineHeight: 18, letterSpacing: -.25 },
  tileBlurb: { fontFamily: fonts.regular, color: '#73736A', fontSize: 10, lineHeight: 15, marginTop: 4, minHeight: 30 },
  stack: { gap: 8 },
  switches: { gap: 2, borderRadius: 18, backgroundColor: '#F6F5F0', paddingHorizontal: 14, paddingVertical: 4 },
  switchRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 11 },
  switchLabel: { flex: 1, fontFamily: fonts.medium, color: colors.ink, fontSize: 13 },
  track: { width: 51, height: 31, borderRadius: 16, justifyContent: 'center' },
  thumb: { height: 26, borderRadius: 13, backgroundColor: '#FFFFFF', shadowColor: '#000', shadowOpacity: .18, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  closed: { width: '100%', flexGrow: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 8 },
  closedTitle: { fontFamily: fonts.semibold, color: colors.ink, fontSize: 15, marginTop: 8 },
  closedBody: { fontFamily: fonts.regular, color: colors.muted, fontSize: 12, textAlign: 'center' },
  pressed: { opacity: .8, transform: [{ scale: .98 }] },
});
