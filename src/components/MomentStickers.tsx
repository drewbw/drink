import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions, type TextStyle, type ViewStyle } from 'react-native';
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LIQUID } from '../lib/liquid';
import { LABEL_DESIGNS, STICKER_EMOJI_SECTIONS, STICKER_STYLES, STICKER_TEXT_MAX, TEXT_DESIGNS, designKind, type MomentSticker } from '../lib/momentStickers';
import { useReducedMotion } from '../lib/motionPreferences';
import { FLOATING_SHEET, SHEET_EDGE, sheetGap } from '../lib/floatingSheet';
import { fonts } from '../theme';
import { TransformLayer } from './MomentPollSticker';
import { STICKER_ART, StickerArt, isStickerArt, stickerArtWords } from './MomentStickerArt';

const MONO = Platform.select({ ios: 'Courier New', default: 'monospace' });
const SERIF = Platform.select({ ios: 'Georgia', default: 'serif' });
const NEON = ['#FF3C83', '#7B5CFF', '#28C8F0'] as const;

/**
 * Every text and label design. `deco` adds the bits that make a shape: a stamp's inner rule, a ticket's dashed
 * edge, a speech bubble's tail, a neon sign's second tube, the retro offset copy. All flat: no drop shadows, only
 * the legibility halo the borderless designs need over a photo.
 */
type Design = { box: ViewStyle; text: TextStyle; gradient?: readonly [string, string, ...string[]]; tilt?: number; deco?: 'stamp' | 'ticket' | 'bubble' | 'neonsign' | 'retro' };
const halo: TextStyle = { textShadowColor: '#000000A6', textShadowRadius: 8, textShadowOffset: { width: 0, height: 1 } };
const labelText: TextStyle = { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 20, letterSpacing: 1.2 };
const TEXT: Record<string, Design> = {
  pill: { box: { backgroundColor: '#FFFFFF', borderRadius: 14 }, text: {} },
  ink: { box: { backgroundColor: '#11110F', borderRadius: 14 }, text: { color: '#FFFFFF' } },
  clear: { box: {}, text: { color: '#FFFFFF', ...halo } },
  neon: { box: { borderRadius: 14 }, text: { color: '#FFFFFF' }, gradient: NEON },
};
const LABEL: Record<string, Design> = {
  sunset: { box: { borderRadius: 12 }, text: labelText, gradient: ['#FF3C83', '#FFB347'], tilt: -3 },
  ocean: { box: { borderRadius: 12 }, text: labelText, gradient: ['#5B3CF5', '#28C8F0'], tilt: -3 },
  lime: { box: { borderRadius: 12 }, text: labelText, gradient: ['#00B37A', '#A6E84B'], tilt: -3 },
  ink: { box: { borderRadius: 12 }, text: labelText, gradient: ['#11110F', '#3A3A36'], tilt: -3 },
  gold: { box: { borderRadius: 12 }, text: { ...labelText, color: '#3B2A06' }, gradient: ['#FFE48A', '#D49A2A'], tilt: -3 },
  berry: { box: { borderRadius: 12 }, text: labelText, gradient: ['#7B2FF7', '#FF3C83'], tilt: 3 },
  heat: { box: { borderRadius: 12 }, text: labelText, gradient: ['#FF4E1F', '#FFC93C'], tilt: -2 },
  chrome: { box: { borderRadius: 10, borderWidth: 1, borderColor: '#FFFFFFCC' }, text: { ...labelText, color: '#1E1E1C' }, gradient: ['#FAFAFA', '#A6A6A6', '#F2F2F2'] },
  marker: { box: { backgroundColor: '#FFE94D', borderRadius: 3 }, text: { ...labelText, color: '#11110F', letterSpacing: 0 }, tilt: -2 },
  tape: { box: { backgroundColor: '#EFE2C2DE', borderRadius: 2, paddingHorizontal: 24 }, text: { color: '#4A3A22', fontFamily: fonts.semibold, fontSize: 18 }, tilt: 3 },
  stamp: { box: { borderWidth: 3, borderColor: '#E8443A', borderRadius: 8 }, text: { color: '#E8443A', fontFamily: fonts.extraBold, fontSize: 20, letterSpacing: 2.5 }, tilt: -8, deco: 'stamp' },
  ticket: { box: { backgroundColor: '#FFD24D', borderRadius: 8, paddingHorizontal: 20 }, text: { color: '#11110F', fontFamily: fonts.extraBold, fontSize: 19, letterSpacing: 2 }, tilt: 2, deco: 'ticket' },
  bubble: { box: { backgroundColor: '#FFFFFF', borderRadius: 22 }, text: { color: '#11110F', fontFamily: fonts.bold, fontSize: 20 }, deco: 'bubble' },
  neonsign: { box: { borderWidth: 2.5, borderColor: '#FF5FD2', borderRadius: 16, backgroundColor: '#1A0B1F66' }, text: { color: '#FFD6F4', fontFamily: fonts.bold, fontSize: 21, letterSpacing: 1.5 }, deco: 'neonsign' },
  retro: { box: {}, text: { color: '#FFD24D', fontFamily: fonts.extraBold, fontSize: 28, letterSpacing: .5, fontStyle: 'italic' }, tilt: -4, deco: 'retro' },
  type: { box: { backgroundColor: '#F6F1E7', borderRadius: 3 }, text: { color: '#2B2B28', fontFamily: MONO, fontSize: 20 } },
  serif: { box: {}, text: { color: '#FFFFFF', fontFamily: SERIF, fontStyle: 'italic', fontSize: 30, letterSpacing: -.5, ...halo } },
  outline: { box: { borderWidth: 2.5, borderColor: '#FFFFFF', borderRadius: 999, paddingHorizontal: 20 }, text: { ...labelText, ...halo } },
  glass: { box: { backgroundColor: '#FFFFFF2E', borderWidth: 1.5, borderColor: '#FFFFFF80', borderRadius: 16 }, text: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 20 } },
  mint: { box: { backgroundColor: '#B9F5D8', borderRadius: 14 }, text: { ...labelText, color: '#0E3B2A' } },
  lilac: { box: { backgroundColor: '#DCCBFF', borderRadius: 14 }, text: { ...labelText, color: '#2A1659' } },
};
/** Unknown names (from a newer version) fall back to the first design of their kind. */
const designOf = (kind: 'text' | 'label', style: string) => kind === 'label' ? LABEL[style] ?? LABEL.sunset : TEXT[style] ?? TEXT.pill;

/** A design's frame around its text (a Text, or the editor's TextInput). `copy` draws the retro offset layer. */
function Designed({ kind, style, copy, children }: { kind: 'text' | 'label'; style: string; copy?: string; children: (text: TextStyle) => ReactNode }) {
  const design = designOf(kind, style);
  const base: TextStyle = StyleSheet.flatten([s.text, design.text]) ?? {};
  // Line height follows each design's own size (the shared 28 would cut off bigger type like retro and serif).
  const flat: TextStyle = { ...base, lineHeight: Math.ceil((base.fontSize ?? 22) * 1.3) };
  const frame = [s.textBox, design.box, design.tilt ? { transform: [{ rotate: `${design.tilt}deg` }] } : null];
  const inner = <>
    {design.deco === 'stamp' ? <View pointerEvents="none" style={[s.inset, { borderWidth: 1, borderColor: '#E8443A', borderRadius: 5 }]} /> : null}
    {design.deco === 'ticket' ? <View pointerEvents="none" style={[s.inset, { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#11110F66', borderRadius: 5 }]} /> : null}
    {design.deco === 'neonsign' ? <View pointerEvents="none" style={[s.inset, { borderWidth: 1, borderColor: '#7FE7FF', borderRadius: 12 }]} /> : null}
    {design.deco === 'bubble' ? <View pointerEvents="none" style={s.tail} /> : null}
    {design.deco === 'retro' && copy ? <Text allowFontScaling={false} style={[flat, s.retroCopy]}>{copy}</Text> : null}
    {children(flat)}
  </>;
  return design.gradient
    ? <LinearGradient colors={design.gradient} end={{ x: 1, y: 1 }} start={{ x: 0, y: 0 }} style={frame}>{inner}</LinearGradient>
    : <View style={frame}>{inner}</View>;
}

/** Time sticker designs: the value is "time · day[ · yyyy-mm-dd]". */
function TimeSticker({ value, style }: { value: string; style: string }) {
  const [time, day, date] = value.split(' · ');
  if (style === 'stamp') {
    // The orange date a film camera burns into the corner.
    const [y, m, d] = (date ?? '').split('-');
    return <View style={s.timeBare}><Text allowFontScaling={false} style={s.stampText}>{y ? `’${y.slice(2)} ${m} ${d}` : time}</Text></View>;
  }
  if (style === 'big') return <View style={s.timeBare}>
    <Text allowFontScaling={false} style={[s.bigTime, halo]}>{time}</Text>
    {day ? <Text allowFontScaling={false} style={[s.bigDay, halo]}>{day.toUpperCase()}</Text> : null}
  </View>;
  const dark = style === 'dark'; const glass = style === 'glass'; const digital = style === 'digital'; const pink = style === 'pink';
  const light = dark || glass || pink;
  return <View style={[s.time, dark && s.timeDark, glass && s.timeGlass, digital && s.timeDigital, pink && s.timePink]}>
    <Text allowFontScaling={false} style={[s.timeText, light && s.light, digital && s.digitalText]}>{time}</Text>
    {day ? <Text allowFontScaling={false} style={[s.timeDay, light && s.lightMuted, digital && s.digitalDay]}>{day.toUpperCase()}</Text> : null}
  </View>;
}

/** One sticker, drawn at its natural size (the layer around it scales and turns it). */
export function StickerView({ sticker }: { sticker: Pick<MomentSticker, 'kind' | 'value' | 'style'> }) {
  if (sticker.kind === 'emoji') return <Text allowFontScaling={false} style={s.emoji}>{sticker.value}</Text>;
  if (sticker.kind === 'time') return <TimeSticker style={sticker.style} value={sticker.value} />;
  if (sticker.kind === 'label' && isStickerArt(sticker.style)) return <StickerArt id={sticker.style} />;
  return <Designed copy={sticker.value} kind={sticker.kind} style={sticker.style}>{(text) => <Text allowFontScaling={false} style={text}>{sticker.value}</Text>}</Designed>;
}

/** The next style in a time sticker's cycle (tapping it). */
export const nextStickerStyle = (sticker: MomentSticker) => {
  const styles = STICKER_STYLES[sticker.kind];
  return styles[(styles.indexOf(sticker.style) + 1) % styles.length] ?? styles[0];
};

// ---- On the draft ------------------------------------------------------------------------------------------

/** A sticker on the draft photo: drag, pinch, twist, bin; a tap edits text and labels or restyles the time. */
export function DraftStickerLayer({ sticker, box, onChange, onTap, onRemove, onDragging }: {
  sticker: MomentSticker; box: { top: number; left: number; width: number; height: number };
  onChange: (next: MomentSticker) => void; onTap: () => void; onRemove: () => void; onDragging: (dragging: boolean) => void;
}) {
  return <TransformLayer
    box={box} hint={sticker.kind === 'text' || (sticker.kind === 'label' && !isStickerArt(sticker.style)) ? 'Drag to move, pinch and twist with two fingers, tap to edit the words and design.' : sticker.kind === 'time' ? 'Drag to move, pinch and twist with two fingers, tap to change its look.' : 'Drag to move, pinch and twist with two fingers.'}
    label={`${sticker.kind} sticker: ${sticker.value}`} maxScale={3} minScale={.15}
    onChange={(next) => onChange({ ...sticker, ...next })} onDragging={onDragging} onRemove={onRemove} onTap={onTap}
    transform={{ x: sticker.x, y: sticker.y, scale: sticker.scale, rotation: sticker.rotation }}
  >
    <StickerView sticker={sticker} />
  </TransformLayer>;
}

// ---- In the feed ------------------------------------------------------------------------------------------

/** A moment's stickers, exactly where they were left. `frame` is the media's box on the card. */
export function FeedStickerLayer({ stickers, frame }: { stickers: MomentSticker[]; frame: { top: number; bottom: number } }) {
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  return <View onLayout={(event) => setBox({ width: event.nativeEvent.layout.width, height: event.nativeEvent.layout.height })} pointerEvents="none" style={[s.feedLayer, frame]}>
    {box ? stickers.map((sticker) => <PlacedSticker box={box} key={sticker.id} sticker={sticker} />) : null}
  </View>;
}
function PlacedSticker({ sticker, box }: { sticker: MomentSticker; box: { width: number; height: number } }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  return <View
    onLayout={(event) => { const { width, height } = event.nativeEvent.layout; setSize((was) => was.width === width && was.height === height ? was : { width, height }); }}
    style={{ position: 'absolute', opacity: size.width ? 1 : 0, left: sticker.x * box.width - size.width / 2, top: sticker.y * box.height - size.height / 2, transform: [{ rotate: `${sticker.rotation}rad` }, { scale: sticker.scale }] }}
  >
    <StickerView sticker={sticker} />
  </View>;
}

// ---- The picker --------------------------------------------------------------------------------------------

export type StickerChoice = { kind: 'poll' } | { kind: 'time' } | { kind: 'text' } | { kind: 'label'; value: string; style: string } | { kind: 'emoji'; value: string };

/** The sticker tray: tools along the top (poll, time, text), then die-cut stickers, then emoji by section. */
export function StickerPicker({ onPick, onClose, hasPoll }: { onPick: (choice: StickerChoice) => void; onClose: () => void; hasPoll: boolean }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const rise = useSharedValue(reduced ? 0 : 1);
  useEffect(() => { rise.value = reduced ? 0 : withSpring(0, LIQUID.sheet); }, [reduced, rise]);
  const tray = useAnimatedStyle(() => ({ transform: [{ translateY: rise.value * height * .5 }] }));
  return <View style={s.pickerHost}>
    <Pressable accessibilityLabel="Close stickers" onPress={onClose} style={StyleSheet.absoluteFill} />
    <Reanimated.View style={[s.tray, { maxHeight: height * .74, marginBottom: sheetGap(insets.bottom) }, tray]}>
      <View style={s.grip} />
      <ScrollView contentContainerStyle={s.trayContent} showsVerticalScrollIndicator={false}>
        <View style={s.tools}>
          <Tool icon="stats-chart" label={hasPoll ? 'Edit poll' : 'Poll'} onPress={() => onPick({ kind: 'poll' })} />
          <Tool icon="time-outline" label="Time" onPress={() => onPick({ kind: 'time' })} />
          <Tool icon="text" label="Text" onPress={() => onPick({ kind: 'text' })} />
        </View>
        <Text style={s.section}>Stickers</Text>
        <View style={s.artGrid}>
          {STICKER_ART.map((art) => <Pressable accessibilityLabel={`Add ${stickerArtWords(art)} sticker`} accessibilityRole="button" key={art.id} onPress={() => onPick({ kind: 'label', value: stickerArtWords(art), style: art.id })} style={({ pressed }) => [s.artCell, pressed && s.pressed]}>
            <View pointerEvents="none" style={{ transform: [{ scale: 92 / Math.max(art.w, art.h) }] }}><StickerArt id={art.id} /></View>
          </Pressable>)}
        </View>
        {STICKER_EMOJI_SECTIONS.map((section) => <View key={section.title}>
          <Text style={s.section}>{section.title}</Text>
          <View style={s.emojiGrid}>
            {section.items.map((value) => <Pressable accessibilityLabel={`Add ${value} sticker`} accessibilityRole="button" key={`${section.title}-${value}`} onPress={() => onPick({ kind: 'emoji', value })} style={({ pressed }) => [s.emojiCell, pressed && s.pressed]}>
              <Text allowFontScaling={false} style={s.emojiPick}>{value}</Text>
            </Pressable>)}
          </View>
        </View>)}
      </ScrollView>
    </Reanimated.View>
  </View>;
}
function Tool({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.tool, pressed && s.pressed]}>
    <View style={s.toolIcon}><Ionicons color="#FFFFFF" name={icon} size={22} /></View>
    <Text style={s.toolText}>{label}</Text>
  </Pressable>;
}

// ---- Text editor -------------------------------------------------------------------------------------------

/** Every design the editor offers, text ones first; the label 'ink' is left out as the text 'ink' covers it. */
const EDITOR_DESIGNS = [...TEXT_DESIGNS, ...LABEL_DESIGNS.filter((key) => key !== 'ink')];

/** Typing a text sticker (or retyping a label), with every design in a strip along the bottom. */
export function TextStickerEditor({ initial, onDone, onCancel }: { initial: MomentSticker | null; onDone: (value: string, style: string) => void; onCancel: () => void }) {
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState(initial?.value ?? '');
  const [style, setStyle] = useState(initial?.style || 'pill');
  const kind = designKind(style);
  const ready = value.trim().length > 0;
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.editor}>
    <Pressable accessibilityLabel="Cancel" onPress={onCancel} style={StyleSheet.absoluteFill} />
    <View pointerEvents="box-none" style={[s.editorTop, { paddingTop: insets.top + 10 }]}>
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onCancel} style={s.editorTextButton}><Text style={s.editorTextLabel}>Cancel</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: !ready }} disabled={!ready} onPress={() => onDone(value.trim(), style)} style={[s.done, !ready && s.doneOff]}>
        <Text style={s.doneText}>Done</Text>
      </Pressable>
    </View>
    <View pointerEvents="box-none" style={s.editorCenter}>
      <Designed copy={value || 'Type something'} kind={kind} style={style}>{(text) => <TextInput
        accessibilityLabel="Sticker text" autoFocus maxLength={STICKER_TEXT_MAX} multiline onChangeText={setValue} placeholder="Type something"
        placeholderTextColor={`${String(text.color ?? '#11110F').slice(0, 7)}88`} selectionColor={String(text.color ?? '#11110F').slice(0, 7)}
        style={[text, s.textInput]} textAlign="center" value={value}
      />}</Designed>
    </View>
    <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} style={s.styleStrip}
      contentContainerStyle={[s.styleRow, { paddingBottom: Math.max(insets.bottom, 12) + 14 }]}>
      {EDITOR_DESIGNS.map((key) => <Pressable accessibilityLabel={`${key} design`} accessibilityRole="radio" accessibilityState={{ checked: style === key }} key={key} onPress={() => setStyle(key)} style={[s.styleChip, style === key && s.styleChipOn]}>
        <View pointerEvents="none" style={s.swatch}><StickerView sticker={{ kind: designKind(key), style: key, value: 'Aa' }} /></View>
      </Pressable>)}
    </ScrollView>
  </KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  emoji: { fontSize: 72, lineHeight: 86, textAlign: 'center' },
  time: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center' },
  timeDark: { backgroundColor: '#11110F' },
  timeGlass: { backgroundColor: '#FFFFFF2E', borderWidth: 1.5, borderColor: '#FFFFFF80' },
  timeDigital: { backgroundColor: '#0E0E0C', borderRadius: 10, borderWidth: 1, borderColor: '#FF6A3D55' },
  timePink: { backgroundColor: '#FF3C83' },
  timeBare: { alignItems: 'center', paddingHorizontal: 6 },
  timeText: { color: '#11110F', fontFamily: fonts.bold, fontSize: 34, lineHeight: 40, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  timeDay: { color: '#6F706B', fontFamily: fonts.bold, fontSize: 11, letterSpacing: 2.4, marginTop: 1 },
  digitalText: { color: '#FF6A3D', fontFamily: MONO, fontWeight: '700', letterSpacing: 1 },
  digitalDay: { color: '#FF6A3DAA', fontFamily: MONO },
  stampText: { color: '#FF8A2A', fontFamily: MONO, fontWeight: '700', fontSize: 26, letterSpacing: 1, opacity: .92 },
  bigTime: { color: '#FFFFFF', fontFamily: fonts.extraBold, fontSize: 64, lineHeight: 72, letterSpacing: -3, fontVariant: ['tabular-nums'] },
  bigDay: { color: '#FFFFFF', fontFamily: fonts.bold, fontSize: 13, letterSpacing: 4, marginTop: -4 },
  light: { color: '#FFFFFF' },
  lightMuted: { color: '#FFFFFFB3' },
  textBox: { maxWidth: 280, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 14 },
  text: { color: '#11110F', fontFamily: fonts.bold, fontSize: 22, lineHeight: 28, textAlign: 'center' },
  inset: { position: 'absolute', top: 3, right: 3, bottom: 3, left: 3 },
  tail: { position: 'absolute', bottom: -6, left: 22, width: 16, height: 16, borderRadius: 3, backgroundColor: '#FFFFFF', transform: [{ rotate: '45deg' }] },
  retroCopy: { position: 'absolute', top: 12, left: 19, right: 13, color: '#FF3C83' },
  textInput: { padding: 0, minWidth: 120 },
  feedLayer: { position: 'absolute', left: 0, right: 0, zIndex: 5, elevation: 5 },
  pickerHost: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 40, elevation: 40, justifyContent: 'flex-end', paddingHorizontal: SHEET_EDGE, backgroundColor: '#00000059' },
  tray: { ...FLOATING_SHEET, overflow: 'hidden', backgroundColor: '#1B1B19', paddingTop: 10, paddingBottom: 10 },
  grip: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#FFFFFF40', marginBottom: 8 },
  trayContent: { paddingHorizontal: 18, paddingBottom: 6 },
  tools: { flexDirection: 'row', gap: 10, marginTop: 6 },
  tool: { flex: 1, height: 86, borderRadius: 20, backgroundColor: '#FFFFFF12', alignItems: 'center', justifyContent: 'center', gap: 8 },
  toolIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFF1F', alignItems: 'center', justifyContent: 'center' },
  toolText: { color: '#FFFFFF', fontFamily: fonts.semibold, fontSize: 13 },
  section: { color: '#FFFFFF99', fontFamily: fonts.semibold, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', marginTop: 22, marginBottom: 12 },
  artGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  artCell: { width: '33.33%', height: 112, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  emojiGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  emojiCell: { width: '12.5%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  emojiPick: { fontSize: 30 },
  pressed: { opacity: .55 },
  editor: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 40, elevation: 40, backgroundColor: '#000000B3' },
  editorTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14 },
  editorTextButton: { minWidth: 72, height: 40, justifyContent: 'center' },
  editorTextLabel: { color: '#FFFFFF', fontFamily: fonts.medium, fontSize: 15 },
  done: { minWidth: 72, height: 36, paddingHorizontal: 16, borderRadius: 18, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  doneOff: { opacity: .35 },
  doneText: { color: '#111B21', fontFamily: fonts.semibold, fontSize: 15 },
  editorCenter: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  styleStrip: { flexGrow: 0 },
  styleRow: { paddingHorizontal: 14, gap: 8, alignItems: 'center' },
  styleChip: { width: 58, height: 50, borderRadius: 16, borderWidth: 2, borderColor: '#00000000', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  styleChipOn: { borderColor: '#FFFFFF' },
  swatch: { transform: [{ scale: .5 }] },
});
