/* Draws every step of every recipe's make stage (and its finished glass) in Node, and reports anything that throws or
   produces an invalid drawing value (NaN, undefined, Infinity). Run it after changing the stage, the glass or a recipe.
   1. Build:  node scripts/preview/render.js build src/components/make/MakeStage.tsx src/components/CocktailGlass.tsx src/lib/cocktails.ts
   2. Sweep:  node scripts/preview/sweep-make-stage.js [start] [count]      (default: the whole library; exits 1 on any issue)
   Run one sweep at a time. */
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const { load, React, mocks } = require(path.join(ROOT, 'scripts/preview/render.js'));
const TR = require('react-test-renderer');
const start = Number(process.argv[2] || 0), count = Number(process.argv[3] || Infinity);
const { COCKTAILS } = load('lib/cocktails.js');
const stage = load('components/make/MakeStage.js');
const { CocktailGlass } = load('components/CocktailGlass.js');
const BAD = /NaN|undefined|Infinity|\[object/;
const results = [];
const origError = console.error; console.error = () => {};
function scan(node, bad, stats) {
  if (node == null || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) scan(n, bad, stats); return; }
  stats.nodes++;
  const props = node.props || {};
  for (const [k, v] of Object.entries(props)) {
    if (k === 'children' || typeof v === 'function') continue;
    if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${node.type}.${k}=${v}`);
    else if (Array.isArray(v) && v.some((x) => typeof x === 'number' && !Number.isFinite(x))) bad.push(`${node.type}.${k}=[${v.slice(0, 6)}]`);
    else if (typeof v === 'string' && k !== 'accessibilityLabel' && BAD.test(v)) bad.push(`${node.type}.${k}=${v.slice(0, 60)}`);
    else if (v && typeof v === 'object' && k !== 'style') { try { const s = JSON.stringify(v); if (s && /null|NaN/.test(s) && /matrix|transform|points/.test(k)) bad.push(`${node.type}.${k}=${s.slice(0, 60)}`); } catch {} }
    else if (k === 'style' && v) { const s = JSON.stringify(v); if (/null/.test(s) && /transform|opacity/.test(s)) bad.push(`${node.type}.style=${s.slice(0, 80)}`); }
  }
  scan(node.children, bad, stats);
}
function tryRender(label, make) {
  const bad = [], stats = { nodes: 0 };
  try {
    let tree; TR.act(() => { tree = TR.create(make()); });
    scan(tree.toJSON(), bad, stats);
    TR.act(() => tree.unmount());
  } catch (e) { return { label, error: String(e && e.stack || e).split('\n').slice(0, 4).join(' | ') }; }
  return bad.length ? { label, bad: [...new Set(bad)].slice(0, 6), nodes: stats.nodes } : { label, nodes: stats.nodes };
}
for (const cocktail of COCKTAILS.slice(start, start + count)) {
  const entry = { key: cocktail.key, issues: [], maxNodes: 0 };
  let plans = [];
  try { plans = stage.planStage(cocktail); } catch (e) { entry.issues.push({ label: 'planStage', error: String(e && e.stack || e).split('\n').slice(0, 4).join(' | ') }); }
  if (plans.length !== cocktail.method.length + 1 && plans.length) entry.steps = `${plans.length} plans for ${cocktail.method.length} steps`;
  for (const plan of plans) {
    {
      const r = tryRender(`step ${plan.index}`, () => React.createElement(stage.MakeStage, { cocktail, step: plan.index, height: 300 }));
      entry.maxNodes = Math.max(entry.maxNodes, r.nodes || 0);
      if (r.error || r.bad) entry.issues.push(r);
    }
  }
  for (const live of [false, true]) {
    const r = tryRender(`glass live=${live}`, () => React.createElement(CocktailGlass, { cocktail, height: 240, live }));
    if (r.error || r.bad) entry.issues.push(r);
  }
  results.push(entry);
}
console.error = origError;
const failing = results.filter((r) => r.issues.length);
for (const r of failing) console.log(r.key, JSON.stringify(r.issues));
console.log(`${results.length} recipes drawn, ${failing.length} with issues, largest step ${Math.max(...results.map((r) => r.maxNodes))} elements`);
process.exit(failing.length ? 1 : 0);
