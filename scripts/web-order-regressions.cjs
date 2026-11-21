const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;
const site = path.resolve(__dirname, '../website/app');
const load = (name, deps = {}, extra = {}) => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(site, name), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText,
    { exports, require: key => deps[key] ?? require(key), console, ...extra });
  return exports;
};
const menu = load('bar-menu.ts');
const orders = load('web-orders.ts');
let passed = 0;
const check = async (label, run) => { await run(); console.log(`PASS ${++passed} ${label}`); };
const stock = [{ id: 'gin', event_id: 'event', kind: 'alcohol', item_key: 'gin', name: 'Gin', available: true, quantity: 1, custom: false }, { id: 'tonic', event_id: 'event', kind: 'water', item_key: 'tonic-water', name: 'Tonic water', available: true, quantity: null, custom: false }];
async function mount({ failFirst = false, removed = false, closed = false } = {}) {
  const sent = [], stored = new Map(), timers = [];
  let tree, resolveSend;
  const query = result => ({ eq() { return this; }, neq() { return this; }, order() { return this; }, limit() { return this; }, select() { return this; }, abortSignal() { return this; }, single() { return this; }, then(resolve) { return Promise.resolve(result).then(resolve); } });
  const client = { from: table => query({ data: table === 'events' ? { status: closed ? 'completed' : 'live', guests_can_order_anything: false } : stock, error: null }), rpc: (name, args) => {
    if (name === 'create_drink_request') { sent.push(args); return { abortSignal: () => new Promise(resolve => { resolveSend = () => resolve(failFirst && sent.length === 1 ? { error: { message: 'Lost response' } } : { data: [{ request_id: 'ticket' }], error: null }); }) }; }
    return query({ data: name === 'get_my_event_access' ? { role: removed ? null : 'guest', removed } : [], error: null });
  } };
  const { WebBar } = load('WebBar.tsx', { './supabase': { supabase: client }, './bar-menu': menu, './web-orders': orders, './DrinkArtwork': { BottleArtwork: () => null, CocktailArtwork: () => null }, './AppLink': { AppInvite: () => null, AppLink: () => null, Icon: () => null } }, {
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} }, window: { addEventListener() {}, removeEventListener() {}, confirm: () => true },
    AbortSignal, crypto: { randomUUID: () => `order-key-${sent.length}` }, sessionStorage: { getItem: k => stored.get(k), setItem: (k, v) => stored.set(k, v), removeItem: k => stored.delete(k) },
    setInterval: fn => { timers.push(fn); return 1; }, clearInterval() {},
  });
  await act(async () => { tree = create(React.createElement(WebBar, { eventId: 'event', userId: 'guest' })); });
  return { tree, sent, resolve: () => resolveSend(), stored, timers };
}
(async () => {
  await check('web menu is generated exactly from native stock and recipe rules', () => {
    const native = fs.readFileSync(path.resolve(__dirname, '../src/lib/bar.ts'), 'utf8');
    const pure = native.slice(native.indexOf('/**'), native.indexOf('function requireClient()')) + native.slice(native.indexOf('export type BarMenu'));
    assert.ok(fs.readFileSync(path.join(site, 'bar-menu.ts'), 'utf8').endsWith(pure));
    assert.equal(menu.buildBarMenu(stock).cocktails.some(c => c.key === 'gin-tonic'), true);
    assert.equal(menu.buildBarMenu([{ ...stock[0], quantity: 0 }, stock[1]]).cocktails.some(c => c.key === 'gin-tonic'), false);
    assert.equal(menu.buildBarMenu([{ kind: 'cocktail', item_key: 'gin-tonic', guest_disabled: true }], true).cocktails.some(c => c.key === 'gin-tonic'), false);
  });
  await check('beer on its own has no mixer, no ice, and ratio 1:0', () => {
    const args = orders.orderArguments('event', { name: 'Beer', alcohol: 'Beer', mixer: null, strength: 'standard' }, { ice: true, fulfilment: 'pickup', notes: ' hi ' }, 'key');
    assert.equal(args.requested_mixer, ''); assert.equal(args.requested_ratio, '1:0'); assert.match(args.requested_notes, /none ice/); assert.equal(args.requested_fulfilment, 'pickup');
  });
  await check('pickup completion says ready to collect and delivery completion says delivered', () => {
    assert.equal(orders.ticketStatus({ request_status: 'completed', fulfilment_mode: 'pickup' }), 'Ready to collect');
    assert.equal(orders.ticketStatus({ request_status: 'completed', fulfilment_mode: 'delivery' }), 'Delivered');
  });
  await check('double submission sends once, lost response retry reuses key, next order gets new key', async () => {
    const fixture = await mount({ failFirst: true }); const { tree, sent } = fixture;
    await act(async () => tree.root.findAllByType('button').find(node => node.props['aria-label'] === 'Mix with Tonic water').props.onClick());
    const form = () => tree.root.findByType('form');
    let first, duplicate;
    await act(async () => { first = form().props.onSubmit({ preventDefault() {} }); duplicate = form().props.onSubmit({ preventDefault() {} }); });
    assert.equal(sent.length, 1); await duplicate;
    await act(async () => { fixture.resolve(); await first; });
    let retry;
    await act(async () => { retry = form().props.onSubmit({ preventDefault() {} }); });
    assert.equal(sent[0].client_order_key, sent[1].client_order_key);
    await act(async () => { fixture.resolve(); await retry; });
    assert.equal(fixture.stored.size, 0);
    let next;
    await act(async () => { next = form().props.onSubmit({ preventDefault() {} }); });
    assert.notEqual(sent[1].client_order_key, sent[2].client_order_key);
    await act(async () => { fixture.resolve(); await next; tree.unmount(); });
  });
  await check('removed guests and ended events cannot use the ordering form', async () => {
    for (const options of [{ removed: true }, { closed: true }]) {
      const { tree } = await mount(options); assert.equal(tree.root.findAllByType('form').length, 0); await act(async () => tree.unmount());
    }
  });
  await check('web event exposes only Orders, Top bar and Gallery and keeps app installation links on each tab', async () => {
    const links = load('AppLink.tsx', { './PlayLink': { GOOGLE_PLAY_URL: 'https://play.google.com/store/apps/details?id=com.drink2.mobile' } });
    const { WebEvent } = load('WebEvent.tsx', { './AppLink': links, './WebBar': { WebBar: () => React.createElement('p', null, 'Ordering') }, './web-event-data': { loadTopBar: async () => [{ id: 'b', name: 'Alex', serves: 4, place: 1 }], loadPhotos: async () => [{ id: 'photo', signed_url: '/qa.jpg' }] } }, { document: { visibilityState: 'visible' }, window: { addEventListener() {}, removeEventListener() {} }, setInterval: () => 1, clearInterval() {} });
    let tree; await act(async () => { tree = create(React.createElement(WebEvent, { eventId: 'event', userId: 'guest', title: 'Tonight', status: 'live' })); });
    const tabs = tree.root.findByType('nav').findAllByType('button');
    assert.equal(tabs.length, 3); assert.deepEqual(tabs.map(node => node.children.filter(value => typeof value === 'string').join('')), ['Orders', 'Top bar', 'Gallery']);
    await act(async () => tabs[1].props.onClick());
    assert.ok(JSON.stringify(tree.toJSON()).includes('Top bartenders')); assert.ok(JSON.stringify(tree.toJSON()).includes('Alex'));
    assert.ok(tree.root.findAllByType('a').filter(node => node.props.href.includes('play.google.com')).length >= 2);
    await act(async () => tabs[2].props.onClick());
    assert.ok(tree.root.findAllByType('button').some(node => node.props['aria-label'] === 'Open event photo 1'));
    assert.ok(tree.root.findAllByType('a').filter(node => node.props.href.includes('play.google.com')).length >= 2);
    await act(async () => tree.unmount());
  });
  await check('Top bar paginates members, includes former servers and uses competition ranks for ties', async () => {
    const people = Array.from({ length: 401 }, (_, i) => ({ id: String(i), user_id: `u${i}`, name: `Person ${i}`, role: i < 2 ? 'bartender' : 'guest' }));
    let pages = 0;
    const query = table => { let rows = table === 'event_people' ? people : []; const q = { select() { return q; }, eq() { return q; }, order() { return q; }, abortSignal() { return q; }, in() { return q; }, range(start, end) { pages++; rows = rows.slice(start, end + 1); return q; }, then(resolve) { return Promise.resolve({ data: rows, error: null }).then(resolve); } }; return q; };
    const data = load('web-event-data.ts', { './supabase': { supabase: { rpc: () => ({ abortSignal: async () => ({ data: [{ served_by: 'u0', serves: 5 }, { served_by: 'u1', serves: 5 }, { served_by: 'former', serves: 2 }], error: null }) }), from: query } } }, { AbortSignal });
    const ranked = await data.loadTopBar('event');
    assert.equal(pages, 2); assert.equal(ranked.length, 3); assert.equal(ranked.map(person => person.place).join(','), '1,1,3');
    assert.equal(ranked[2].name, 'Former bar team member');
  });
  console.log(`WEB_ORDER_REGRESSIONS_OK ${passed} passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
