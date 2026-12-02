const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, deps = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
    { module, exports: module.exports, require: (name) => name in deps ? deps[name] : require(name), URL, Date, Intl, console });
  return module.exports;
}
const { validateSource, validateExtraction, extractBigBarrel, extractWineCentral, liquorlandReference } = load('supabase/functions/price-monitor/validation.ts');
// Volumes format through the real units helper (millilitres, the default), with its phone storage stubbed.
const units = load('src/lib/units.ts', { '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async () => undefined }, react: { useSyncExternalStore: () => 'ml' } });
const market = load('src/lib/priceMarket.ts', { './supabase': {}, './network': {}, './units': units });
const { getNotificationDestination } = load('src/lib/notificationDestination.ts');
const source = { url: 'https://bigbarrel.co.nz/en/absolut-plain-vodka-700ml', allowed_host: 'bigbarrel.co.nz', expected_names: ['Absolut Plain Vodka 700ml'], size_ml: 700, pack_count: 1, currency: 'NZD' };
let passed = 0;
function test(name, run) { run(); passed++; console.log('PASS', name); }
const page = '# Absolut Plain Vodka 700ml\n\nSpecial: $39.99\n\nNormally: $45.99\n\nQty:\n\nAdd to cart\n\n- [Product description](#details)\n\n**Customers who bought this item also bought**\n\n## Cheap wrong drink\n\n$1.00\n\nMates Club: $0.50';
test('main product price excludes crossed-out and recommended prices', () => {
  const result = validateExtraction(extractBigBarrel(page, source), page, source);
  assert.equal(result.cents, 3999); assert.equal(result.available, true);
});
test('member offers use explicit non-member price', () => {
  const text = page.replace('Special: $39.99', 'Mates Club: $34.99\n\nNon-Members: $39.99');
  assert.equal(validateExtraction(extractBigBarrel(text, source), text, source).cents, 3999);
});
test('member-only and conflicting prices are rejected', () => {
  assert.throws(() => extractBigBarrel(page.replace('Special: $39.99', 'Mates Club: $34.99'), source), /ambiguous/);
  assert.throws(() => extractBigBarrel(page.replace('Special: $39.99', '$39.99\n\n$40.99'), source), /ambiguous/);
});
test('wrong bottle, size and pack cannot publish', () => {
  assert.throws(() => extractBigBarrel(page.replace('700ml', '1000ml'), source), /identity/);
  assert.throws(() => extractBigBarrel(page, { ...source, pack_count: 6 }), /variant/);
  const e = extractBigBarrel(page, source);
  for (const change of [{ size_ml: 1000 }, { pack_count: 6 }, { currency: 'AUD' }, { name: 'Absolut Citron 700ml' }]) assert.throws(() => validateExtraction({ ...e, ...change }, page, source));
});
test('missing evidence, wrong amounts, conditional and imprecise prices are rejected', () => {
  const e = extractBigBarrel(page, source);
  for (const change of [{ price: 1 }, { price_quote: 'Special: $1.00' }, { public_single_purchase: false }, { online_price: false }, { price: 39.999 }, { price: NaN }, { price: -10 }, { price_quote: 'Normally: $45.99', price: 45.99 }]) assert.throws(() => validateExtraction({ ...e, ...change }, page, source));
});
test('source allowlist rejects internal hosts and URL credential tricks', () => {
  validateSource(source);
  for (const url of ['http://bigbarrel.co.nz/en/product','https://bigbarrel.co.nz.evil.test','https://user:password@bigbarrel.co.nz','https://127.0.0.1','https://bigbarrel.co.nz:444/en/product']) assert.throws(() => validateSource({ ...source, url }));
});
test('missing cart makes an offer unavailable', () => { assert.equal(extractBigBarrel(page.replace('Add to cart', 'Out of stock'), source).available, false); });
test('pack counts and volume stay exact for beer and RTDs', () => {
  const name = 'Long White 7% Lemon & Lime 12pk Cans 240ml';
  const text = `# ${name}\n\n$28.99\n\nQty:\n\nAdd to cart`;
  const listing = { ...source, expected_names: [name], size_ml: 240, pack_count: 12 };
  assert.equal(validateExtraction(extractBigBarrel(text, listing), text, listing).cents, 2899);
  assert.throws(() => extractBigBarrel(text, { ...listing, pack_count: 10 }), /variant/);
});
test('Shopify groups require one exact variant, matching currency and on-page evidence', () => {
  const s = { ...source, url: 'https://www.winecentral.co.nz/products/absolut-vodka-700ml', expected_names: ['Absolut Vodka 700ml'] };
  const product = { '@type': 'ProductGroup', name: 'Absolut Vodka 700ml', hasVariant: [{ offers: { '@type': 'Offer', url: s.url + '?variant=123', price: '46.99', priceCurrency: 'NZD', availability: 'http://schema.org/InStock' } }] };
  const html = (p) => `<script type="application/ld+json">${JSON.stringify(p)}</script>`;
  const md = '# Absolut Vodka 700ml\n\n$46.99';
  assert.equal(validateExtraction(extractWineCentral(html(product), md, s), md, s).cents, 4699);
  assert.throws(() => extractWineCentral(html({ ...product, hasVariant: [...product.hasVariant, ...product.hasVariant] }), md, s), /ambiguous/);
  assert.throws(() => extractWineCentral(html(product), md.replace('46.99', '1.00'), s), /evidence/);
  product.hasVariant[0].offers.availability = 'http://schema.org/OutOfStock';
  assert.equal(extractWineCentral(html(product), md, s).available, false);
  product.hasVariant[0].offers.priceCurrency = 'AUD';
  assert.throws(() => validateExtraction(extractWineCentral(html(product), md, s), md, s), /variant/);
});
test('first prices never count as drops', () => { assert.equal(market.priceDrop({ cents: 3999, previous_cents: null }), null); assert.equal(market.priceDrop({ cents: 3999, previous_cents: 3999 }), null); assert.equal(market.priceDrop({ cents: 3999, previous_cents: 4599 }).cents, 600); });
test('sale references require the exact main bottle and current price, never a recommendation', () => {
  const doc={description:'Smirnoff Vodka 1L',stylecolour:{variants:[{unitprice:49.99,originalunitprice:57.99,showpromoprice:true}]}};
  const html=p=>`<script>window.product = ${JSON.stringify(p)};</script>`;
  assert.equal(liquorlandReference(html(doc),doc.description,4999),5799);
  assert.equal(liquorlandReference(html(doc),'Smirnoff Vodka 700ml',4999),undefined);
  assert.equal(liquorlandReference(html(doc),doc.description,4899),undefined);
  assert.equal(liquorlandReference(html({...doc,stylecolour:{variants:[{unitprice:49.99,originalunitprice:57.99,showpromoprice:false}]}}),doc.description,4999),undefined);
  assert.equal(liquorlandReference('<script>window.product = {bad json};</script>',doc.description,4999),undefined);
});
test('market line follows the cheapest live chain and removes sold-out or expired quotes', () => {
  const now=Date.now(), at=hours=>new Date(now-hours*3600000).toISOString();
  const a={id:'a',cents:4500,available:true,checked_at:at(.1),history:[{at:at(1.8),cents:5000},{at:at(.1),cents:4500}]};
  const b={id:'b',cents:3000,available:false,checked_at:at(.05),history:[{at:at(1.7),cents:4900},{at:at(.5),cents:4000},{at:at(.05),cents:3000,available:false}]};
  const p={offers:[a,b]};
  const points=market.marketPriceSeries(p,now);
  assert.deepEqual(Array.from(points,p=>p.cents),[5000,4900,4000,4000,4500]);
  assert.equal(market.priceMovement(p,now).direction,'down');
  assert.equal(market.priceMovement(p,now).percent,10);
  assert.equal(market.priceMovement({offers:[{...a,history:[a.history[1]]}]},now).direction,'flat');
  const up={...a,cents:6000,history:[a.history[0],{at:at(.1),cents:6000}]};
  assert.equal(market.priceMovement({offers:[up]},now).direction,'up');
  const expired={...b,history:[{at:at(30),cents:1000}]};
  assert.equal(market.marketPriceSeries({offers:[expired,a]},now).at(-1).cents,4500);
});
test('10000 price simulations agree with independently selected fresh available winner', () => {
  const now=Date.now();let seed=1729;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<10000;i++){
    const offers=Array.from({length:4},(_,j)=>({id:String(j),cents:100+Math.floor(random()*20000),available:random()>.25,checked_at:new Date(now-random()*52*3600000).toISOString()}));
    const eligible=offers.filter(o=>o.available&&now-Date.parse(o.checked_at)<26*3600000);
    const expected=eligible.length?Math.min(...eligible.map(o=>o.cents)):undefined;
    assert.equal(market.bestOffer({offers},now)?.cents,expected);
  }
});
test('home sale badges vanish for stale evidence, unavailable stock and an ended promotion', () => {
  const now=Date.now(),date=new Date(now-1000).toISOString();
  const offer={id:'sale',cents:4999,reference_cents:5799,available:true,checked_at:date,reference_checked_at:date};
  assert.equal(market.homeSaleOffer({offers:[offer],sale_offer_id:'sale'},now)?.id,'sale');
  for(const change of [{available:false},{reference_cents:null},{reference_cents:4999},{reference_checked_at:new Date(now-30*3600000).toISOString()}]) assert.equal(market.homeSaleOffer({offers:[{...offer,...change}]},now),undefined);
});
test('search shows the lowest live price, explicitly falls back to last seen and ignores invalid quotes', () => {
  const now=Date.now(),at=hours=>new Date(now-hours*3600000).toISOString();
  const base={id:'fresh',cents:4999,available:true,checked_at:at(.1),history:[]};
  const product={offers:[base,{...base,id:'stale',cents:1000,checked_at:at(30)},{...base,id:'sold-out',cents:500,available:false},{...base,id:'future',cents:200,checked_at:at(-2)}]};
  assert.equal(market.catalogueOffer(product,now).offer.id,'fresh');assert.equal(market.catalogueOffer(product,now).current,true);
  const last=market.catalogueOffer({offers:product.offers.filter(o=>o.id!=='fresh')},now);
  assert.equal(last.offer.id,'stale');assert.equal(last.current,false);
  assert.equal(market.catalogueOffer({offers:[]},now).offer,undefined);
});
test('charts preserve past weeks, add the actual latest quote and break after stock outages', () => {
  const now=Date.now(),at=hours=>new Date(now-hours*3600000).toISOString();
  const offer={id:'history',cents:4000,available:true,checked_at:at(0),history:[{at:at(32*24),cents:9999},{at:at(7*24),cents:5000},{at:at(2),cents:4500},{at:at(1.5),cents:4500,available:false},{at:at(1),cents:4200}]};
  const points=market.offerPriceSeries(offer,now);
  assert.equal(points[0].cents,9999);assert.equal(points.at(-1).cents,4000);
  assert.equal(points.find(p=>p.cents===4200).breakBefore,true);assert.equal(points.length,5);
  const product={offers:[offer]};assert.equal(market.marketPriceSeries(product,now)[0].cents,9999);
  assert.equal(market.priceMovement(product,now).percent,(9999-4000)/9999*100);
  assert.equal(market.priceMovement(product,now,24*3600000).percent,500/4500*100);
});
test('dense history keeps the first/last observations and real bucket highs and lows', () => {
  const now=Date.now();const history=Array.from({length:1000},(_,i)=>({at:new Date(now-(1000-i)*60000).toISOString(),cents:i===401?1000:i===402?9000:5000}));
  const points=market.offerPriceSeries({id:'dense',history,cents:4500,checked_at:new Date(now).toISOString(),available:true},now);
  assert.equal(points[0].at,history[0].at);assert.equal(points.at(-1).cents,4500);assert(points.length<=360);
  assert(points.some(p=>p.cents===1000));assert(points.some(p=>p.cents===9000));
});
test('cleared deals stay dismissed on refresh and return for a genuinely new promotion',()=>{
 const now=Date.now(),offer={id:'offer',retailer:'Liquorland',cents:3999,reference_cents:4999,reference_checked_at:new Date(now).toISOString(),checked_at:new Date(now).toISOString(),available:true,history:[],deal_version:1};
 const p={id:'bottle',offers:[offer]}; const cleared=market.homeDealKey(p,true,now);assert(cleared);
 assert.equal(market.homeDealKey({...p,offers:[{...offer,checked_at:new Date(now+60000).toISOString()}]},true,now+60000),cleared);
 assert.notEqual(market.homeDealKey({...p,offers:[{...offer,deal_version:3}]},true,now),cleared,'same price after a later promotion must reappear');
 assert.notEqual(market.homeDealKey({...p,offers:[{...offer,cents:3799,deal_version:2}]},true,now),cleared);
 assert.equal(market.homeDealKey({...p,offers:[{...offer,available:false}]},true,now),null);
});
test('Great deal requires at least 20 percent real savings and rejects stale/unavailable prices', () => {
  const now=Date.now(),date=new Date(now).toISOString();
  const offer={id:'sale',cents:4000,reference_cents:5000,available:true,checked_at:date,reference_checked_at:date,history:[]};
  assert.equal(market.isGreatDeal({offers:[offer]},offer,now),true);
  for(const change of [{cents:4001},{available:false},{checked_at:new Date(now-30*3600000).toISOString()}])assert.equal(market.isGreatDeal({offers:[{...offer,...change}]},{...offer,...change},now),false);
  const historical={...offer,reference_cents:null,history:[{at:new Date(now-7*24*3600000).toISOString(),cents:5000}]};
  assert.equal(market.isGreatDeal({offers:[historical]},historical,now),true);
});
test('retailer links accept only supported HTTPS stores with no embedded credentials', () => {
  assert.equal(market.retailerWebsite({url:source.url}),source.url);
  for(const url of ['javascript:alert(1)','http://bigbarrel.co.nz/test','https://evil.test/item','https://bigbarrel.co.nz.evil.test/','https://me:secret@bigbarrel.co.nz/item'])assert.equal(market.retailerWebsite({url}),null);
});
test('stale, unavailable and future-dated cheap offers cannot win', () => {
  const now = Date.now(), offer = { id: 'fresh', cents: 4000, available: true, checked_at: new Date(now - 1000).toISOString() };
  const product = { offers: [{ ...offer, id: 'stale', cents: 1000, checked_at: new Date(now - 26 * 3600000 - 1).toISOString() }, { ...offer, id: 'soldout', cents: 1000, available: false }, { ...offer, id: 'future', cents: 1000, checked_at: new Date(now + 120000).toISOString() }, offer] };
  assert.equal(market.bestOffer(product, now).id, 'fresh');
});
test('targets use exact cents and validate input', () => {
  assert.equal(market.targetFromInput('39.99'), 3999); assert.equal(market.targetFromInput(''), null);
  for (const value of ['0','1.001','1e3','NaN','-10','99999','1,000']) assert.throws(() => market.targetFromInput(value));
});
test('product thumbnails stay HTTPS and request small retailer images', () => {
  assert.equal(market.priceProductImageUrl('file:///secret.jpg',160), null);
  assert.equal(market.priceProductImageUrl('invalid',160), null);
  const url = new URL(market.priceProductImageUrl('https://www.liquorland.co.nz/content/products/bottle.jpg',160));
  assert.equal(url.searchParams.get('width'),'160'); assert.equal(url.searchParams.get('canvas'),'1:1');
  assert.equal(new URL(market.priceProductImageUrl('https://cdn.shopify.com/product.png?v=1',160)).searchParams.get('v'),'1');
});
test('price pushes resolve to a validated product route', () => {
  const id = '12345678-1234-1234-1234-123456789abc';
  assert.equal(getNotificationDestination({ notificationKind: 'price-drop', productId: id }).screen, 'PriceMarket');
  for (const productId of ['javascript:alert(1)', '', null]) assert.equal(getNotificationDestination({ notificationKind: 'price-drop', productId }), null);
});
(async () => {
  let handler, audible = true;
  const channels = [];
  const appState = { currentState: 'active' };
  const notifications = load('src/lib/notifications.ts', {
    'react-native': { Platform: { OS: 'android' }, AppState: appState },
    '@react-native-async-storage/async-storage': { default: {} },
    'expo-constants': { default: { appOwnership: 'standalone' } },
    expo: { isRunningInExpoGo: () => false }, 'expo-device': {}, './supabase': {}, './network': {}, './sounds': {},
    './preferences': { notificationEnabled: () => true, getPreferences: () => ({ notification_sound: audible }) },
    'expo-notifications': {
      AndroidImportance: { MAX: 5, HIGH: 4, DEFAULT: 3 }, AndroidAudioUsage: { NOTIFICATION_RINGTONE: 6 }, AndroidAudioContentType: { SONIFICATION: 4 },
      AndroidNotificationVisibility: { PUBLIC: 1 }, setNotificationHandler: (next) => { handler = next; },
      setNotificationCategoryAsync: async () => {}, deleteNotificationChannelAsync: async () => {},
      // The SDK reports 'custom' only when the build bundles the named sound.
      setNotificationChannelAsync: async (id, config) => { channels.push({ id, ...config }); return { id, sound: config.sound ? 'custom' : null }; },
    },
  });
  notifications.configureNotificationPresentation();
  let serial = 0;
  const receive = (mode) => handler.handleNotification({ request: { identifier: String(++serial), content: { data: { notificationKind: 'price-drop', alertMode: mode } } } });
  assert.equal((await receive('notification')).shouldPlaySound, false);
  // Open app: a ringtone alert rings in the app itself (PriceRingHost), so the system adds no banner or second sound.
  const open = await receive('ringtone');
  assert.equal(open.shouldPlaySound, false); assert.equal(open.shouldShowBanner, false); assert.equal(open.shouldShowList, true);
  appState.currentState = 'background';
  assert.equal((await receive('ringtone')).shouldPlaySound, true);
  audible = false;
  assert.equal((await receive('ringtone')).shouldPlaySound, false);
  audible = true; appState.currentState = 'active';
  passed++; console.log('PASS foreground price alerts honor notification versus ringtone, the in-app ring and global mute');
  await notifications.configureNotificationChannels();
  assert.equal(channels.find((c) => c.id === 'drink-price-ring-v1').sound, 'bell.wav');
  assert.equal(channels.find((c) => c.id === 'drink-price-notification-v1').sound, null);
  const ring = channels.find((c) => c.id === 'drink-price-ring-v2');
  assert.equal(ring.sound, 'price_ring.wav'); assert.equal(ring.importance, 5); assert.equal(ring.audioAttributes.usage, 6);
  passed++; console.log('PASS Android price modes use a ringtone channel, the bell fallback and a quiet notification channel');
  console.log(`PRICE_MARKET_REGRESSIONS_OK ${passed} passed`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
