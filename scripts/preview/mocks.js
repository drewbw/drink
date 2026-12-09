/* Runtime stand-ins so app components render to SVG in plain Node (see render.js). Shared values are plain objects;
   timing/spring/decay helpers return their target, so a component renders the state you set. */
const React = require('react');
// A native `matrix` prop (G) becomes an SVG transform, so tools posed by one animated matrix render in place.
const nativeProps = (p) => {
  let props = p.animatedProps ? (({ animatedProps, ...rest }) => ({ ...rest, ...animatedProps }))(p) : p;
  if (props.matrix && props.matrix.length === 6) props = (({ matrix, ...rest }) => ({ ...rest, transform: `matrix(${Array.from(matrix).join(' ')})` }))(props);
  // The make stage's stills pass a group's matrix as a six-number transform (see components/make/still).
  if (Array.isArray(props.transform) && props.transform.length === 6 && typeof props.transform[0] === 'number') props = { ...props, transform: `matrix(${props.transform.join(' ')})` };
  return props;
};
const host = (tag) => { const C = React.forwardRef((props, ref) => React.createElement(tag, nativeProps(props))); C.displayName = tag; return C; };
const svgTags = ['Svg', 'Circle', 'ClipPath', 'Defs', 'Ellipse', 'G', 'Line', 'LinearGradient', 'Path', 'RadialGradient', 'Rect', 'Stop', 'Polygon', 'Polyline', 'Mask', 'Text', 'TSpan', 'Use', 'Pattern', 'Image', 'Symbol', 'ForeignObject'];
const svg = Object.fromEntries(svgTags.map((t) => [t, host(t === 'Svg' ? 'svg' : t.charAt(0).toLowerCase() + t.slice(1))]));
svg.default = svg.Svg; svg.__esModule = true;
const clock = { t: 0 };
const sv = (v) => ({ value: v, get: () => v, set(x) { this.value = typeof x === 'function' ? x(this.value) : x; } });
const passthrough = (v) => v;
const reanimated = {
  __esModule: true,
  clock,
  default: { createAnimatedComponent: (C) => C, View: host('g'), Text: host('text') },
  createAnimatedComponent: (C) => C,
  useSharedValue: (v) => React.useRef(sv(v)).current,
  useDerivedValue: (fn) => sv(fn()),
  useAnimatedProps: (fn) => fn(),
  useAnimatedStyle: (fn) => fn(),
  useAnimatedReaction: () => {},
  useFrameCallback: () => ({ setActive: () => {} }),
  withTiming: passthrough, withSpring: passthrough, withDelay: (_d, v) => v, withRepeat: passthrough, withSequence: (...v) => v[v.length - 1],
  withDecay: () => 0, cancelAnimation: () => {}, runOnJS: (fn) => fn, runOnUI: (fn) => fn,
  interpolate: (x, inp, out) => { const i = Math.max(0, Math.min(inp.length - 2, inp.findIndex((v, j) => x <= inp[j + 1]))); const t = (x - inp[i]) / (inp[i + 1] - inp[i]); return out[i] + (out[i + 1] - out[i]) * Math.max(0, Math.min(1, t)); },
  Extrapolation: { CLAMP: 'clamp' }, Easing: new Proxy({}, { get: () => (...a) => (typeof a[0] === 'number' ? a[0] : (x) => x) }),
  FadeIn: { duration: () => ({}) }, FadeInDown: { duration: () => ({}) },
};
const anything = () => new Proxy(function () {}, { get: (_, k) => k === '__esModule' ? true : k === 'default' ? anything() : anything(), apply: () => undefined });
const rn = { __esModule: true, Pressable: host('g'), AccessibilityInfo: { isReduceMotionEnabled: () => Promise.resolve(false), addEventListener: () => ({ remove() {} }) }, View: host('g'), Text: host('text'), StyleSheet: { create: (s) => s, absoluteFill: {}, hairlineWidth: .5 }, Platform: { OS: 'ios', select: (o) => o.ios ?? o.default }, useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }), Dimensions: { get: () => ({ width: 390, height: 844 }) } };
module.exports = { svg, reanimated, rn, anything, clock };
