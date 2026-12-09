/* Renders app components (react-native-svg) to SVG/PNG frames in Node, so drawings and animation moments can be checked
   by eye without running the app.
   1. Build:  node scripts/preview/render.js build            (compiles src to .preview-build with tsc)
   2. Use from a script:  const { render } = require('./scripts/preview/render.js'); render(element, 'out.png', { width: 400 })
   Mocked hooks: useSharedValue gives { value }, withTiming/withSpring return their target, useAnimatedProps runs once.
   To show a moment of an animation, pass the progress/time as a prop or set shared values before rendering. */
const path = require('path'), fs = require('fs'), cp = require('child_process'), Module = require('module');
const ROOT = path.resolve(__dirname, '../..'), OUT = process.env.PREVIEW_OUT || path.join(ROOT, '.preview-build');
if (process.argv[2] === 'build') {
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = process.argv.slice(3).length ? process.argv.slice(3) : ['src/components/CocktailGlass.tsx', 'src/lib/cocktails.ts'];
  try { cp.execFileSync(path.join(ROOT, 'node_modules/.bin/tsc'), [...files, '--outDir', OUT, '--rootDir', 'src', '--module', 'commonjs', '--target', 'es2020', '--jsx', 'react-jsx', '--esModuleInterop', '--skipLibCheck', '--allowJs', '--noEmitOnError', 'false', '--resolveJsonModule', '--moduleResolution', 'node', '--ignoreConfig'], { cwd: ROOT, stdio: 'pipe' }); } catch { /* type errors still emit */ }
  console.log('built to', OUT); process.exit(0);
}
// Builds may live outside the repo (one folder per agent): resolve packages from the repo's node_modules regardless.
process.env.NODE_PATH = [path.join(ROOT, 'node_modules'), process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
Module._initPaths();
const mocks = require('./mocks');
const real = Module._resolveFilename;
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'react-native-svg') return mocks.svg;
  if (request === 'react-native-reanimated') return mocks.reanimated;
  if (request === 'react-native') return mocks.rn;
  if (/^(expo|@expo|@react-native|react-native-|@react-navigation|@supabase)/.test(request) || /(\.png|\.jpg|\.ttf)$/.test(request)) return mocks.anything();
  try { return origLoad.apply(this, arguments); } catch (e) { if (e.code === 'MODULE_NOT_FOUND') return mocks.anything(); throw e; }
};
const React = require('react');
const TR = require('react-test-renderer');
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const ATTR = { strokeWidth: 'stroke-width', strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin', strokeOpacity: 'stroke-opacity', fillOpacity: 'fill-opacity', stopColor: 'stop-color', stopOpacity: 'stop-opacity', clipPath: 'clip-path', fillRule: 'fill-rule', clipRule: 'clip-rule', strokeDasharray: 'stroke-dasharray', gradientUnits: 'gradientUnits', gradientTransform: 'gradientTransform', viewBox: 'viewBox', mask: 'mask' };
function toSvg(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return esc(node);
  if (Array.isArray(node)) return node.map(toSvg).join('');
  const tag = node.type === 'svg' ? 'svg' : node.type;
  const props = { ...(node.props || {}), ...((node.props || {}).animatedProps || {}) };
  if (props.style && typeof props.style === 'object' && props.style.opacity != null) props.opacity = props.style.opacity;
  const attrs = Object.entries(props).filter(([k, v]) => v != null && v !== false && typeof v !== 'function' && typeof v !== 'object' && k !== 'children' && !k.startsWith('accessib') && k !== 'testID' && k !== 'pointerEvents')
    .map(([k, v]) => ` ${ATTR[k] ?? k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())}="${esc(v)}"`).join('');
  const kids = toSvg(node.children);
  if (tag === 'g' && !attrs && !kids) return '';
  return `<${tag}${attrs}${tag === 'svg' ? ' xmlns="http://www.w3.org/2000/svg"' : ''}>${kids}</${tag}>`;
}
let renders = 0;
/** Renders an element to an SVG string; with a .png path also writes a PNG (via macOS Quick Look) and returns its path. */
function render(element, file, { width = 400, background = '#FFFFFF' } = {}) {
  let tree; TR.act(() => { tree = TR.create(element); });
  const json = tree.toJSON();
  TR.act(() => tree.unmount());
  const n = ++renders;
  let svg = toSvg(json).replace(/«|»|:(r[0-9a-z]+):|[«»]/g, (m, id) => id ? `_${id}_` : '_').replace(/_r_([0-9a-z]+)_/g, `_q${n}x$1_`);
  // Give the outer svg a background so transparent art is visible.
  svg = svg.replace(/<svg([^>]*)>/, (m, a) => `<svg${a}><rect x="-1000" y="-1000" width="3000" height="3000" fill="${background}"/>`);
  if (!file) return svg;
  const svgFile = file.replace(/\.png$/, '') + '.svg';
  fs.writeFileSync(svgFile, svg);
  if (file.endsWith('.png')) {
    const dir = path.dirname(file);
    cp.execFileSync('qlmanage', ['-t', '-s', String(width), '-o', dir, svgFile], { stdio: 'ignore' });
    fs.renameSync(svgFile + '.png', file);
  }
  return file;
}
/** Lays SVG strings out as a grid of frames (a filmstrip of animation moments) in one PNG. Quick Look renders into a
    square, so frames wrap into rows to keep the sheet square-ish and nothing gets cropped. */
function strip(svgs, file, { cell = 200, height = 260, labels = [], columns } = {}) {
  const cols = columns || Math.max(1, Math.ceil(Math.sqrt(svgs.length * height / cell)));
  const rows = Math.ceil(svgs.length / cols);
  const inner = svgs.map((s, i) => {
    const body = s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    const vb = (s.match(/viewBox="([^"]+)"/) || [])[1] || `0 0 ${cell} ${height}`;
    const x = (i % cols) * cell, y = Math.floor(i / cols) * height;
    return `<svg x="${x}" y="${y}" width="${cell}" height="${height}" viewBox="${vb}">${body}</svg>` + (labels[i] ? `<text x="${x + 6}" y="${y + 14}" font-size="11" font-family="Helvetica" fill="#555">${esc(labels[i])}</text>` : '');
  }).join('');
  const W = cell * cols, H = height * rows, side = Math.max(W, H);
  const all = `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}" viewBox="0 0 ${side} ${side}"><rect width="100%" height="100%" fill="#fff"/>${inner}</svg>`;
  const svgFile = file.replace(/\.png$/, '') + '.svg';
  fs.writeFileSync(svgFile, all);
  cp.execFileSync('qlmanage', ['-t', '-s', String(Math.min(2000, side * 2)), '-o', path.dirname(file), svgFile], { stdio: 'ignore' });
  fs.renameSync(svgFile + '.png', file);
  return file;
}
const load = (rel) => require(path.join(OUT, rel));
module.exports = { render, strip, load, React, mocks, OUT };
