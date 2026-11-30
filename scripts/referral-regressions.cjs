// Referral redemption on the phone: retries, drops, guests, double calls and install-link reads.
// Run: npm run test:referrals
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function setup({ rpc, user = { id: 'u1', is_anonymous: false }, installReferrer } = {}) {
  const store = new Map();
  const timers = [];
  const calls = [];
  const deps = {
    '@react-native-async-storage/async-storage': {
      getItem: async (k) => store.has(k) ? store.get(k) : null,
      setItem: async (k, v) => { store.set(k, v); },
      removeItem: async (k) => { store.delete(k); },
    },
    'react-native': { Clipboard: { setString() {} }, Platform: { OS: 'android' }, Share: { share: async () => undefined } },
    './network': { withTimeout: (p) => p },
    './platinum': { refreshPlatinum: async () => undefined },
    './supabase': { supabase: {
      rpc: async (name, args) => { calls.push(args.referral_code); return rpc(args.referral_code, calls.length); },
      auth: { getSession: async () => ({ data: { session: user ? { user } : null } }) },
    } },
    'expo-application': { getInstallReferrerAsync: async () => installReferrer() },
  };
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync('src/lib/referrals.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, {
    module, exports: module.exports, require: (name) => { if (name in deps) return deps[name]; throw new Error(`unexpected require ${name}`); },
    URL, Date, JSON, Promise, Error, Set, Map, Number, String, encodeURIComponent, decodeURIComponent, console,
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }, clearTimeout: () => undefined,
  });
  return { lib: module.exports, store, timers, calls };
}
const PENDING = 'drink2:pending-referral';
const ok = (referrer = 'Sam', already = false) => ({ data: { ok: true, referrer, already }, error: null });
const refused = (hint, message = 'no') => ({ data: null, error: { message, hint } });
const pending = (store) => store.has(PENDING) ? JSON.parse(store.get(PENDING)) : null;

let passed = 0;
async function test(name, run) { await run(); passed++; console.log('PASS', name); }

(async () => {
  await test('a successful redemption clears the code and welcomes once', async () => {
    const { lib, store, calls } = setup({ rpc: () => ok('Sam') });
    const seen = [];
    lib.onReferralRedeemed((name) => seen.push(name));
    await lib.rememberPendingReferral('abc234');
    await lib.redeemPendingReferral();
    assert.equal(pending(store), null);
    assert.deepEqual(seen, ['Sam']);
    assert.deepEqual(calls, ['ABC234']);
  });

  await test('a retry that the server recognises as already done clears quietly', async () => {
    const { lib, store } = setup({ rpc: () => ok('Sam', true) });
    const seen = [];
    lib.onReferralRedeemed((name) => seen.push(name));
    await lib.rememberPendingReferral('ABC234');
    assert.equal(await lib.redeemPendingReferral(), 'Sam');
    assert.equal(pending(store), null);
    assert.deepEqual(seen, []);
  });

  for (const hint of ['invalid_code', 'own_code', 'already_referred', 'too_late', 'circular']) {
    await test(`a final refusal (${hint}) drops the code`, async () => {
      const { lib, store, timers } = setup({ rpc: () => refused(hint) });
      await lib.rememberPendingReferral('ABC234');
      await lib.redeemPendingReferral();
      assert.equal(pending(store), null);
      assert.equal(timers.length, 0);
    });
  }

  for (const [label, rpc] of [
    ['offline', () => { throw new TypeError('Network request failed'); }],
    ['a busy code', () => refused('referrer_busy')],
    ['a server error', () => refused(undefined, 'upstream connect error')],
    ['an expired session', () => refused('sign_in')],
  ]) {
    await test(`${label} keeps the code and schedules a retry`, async () => {
      const { lib, store, timers } = setup({ rpc });
      await lib.rememberPendingReferral('ABC234');
      await lib.redeemPendingReferral();
      assert.equal(pending(store).code, 'ABC234');
      assert.equal(pending(store).tries, 1);
      assert.equal(timers.at(-1).ms, 15000);
    });
  }

  await test('retries back off, then the next launch takes over, then success lands', async () => {
    let fail = true;
    const { lib, store, timers } = setup({ rpc: () => fail ? refused('referrer_busy') : ok('Sam') });
    await lib.rememberPendingReferral('ABC234');
    await lib.redeemPendingReferral();
    for (let i = 0; i < 3; i++) { timers.at(-1).fn(); for (let t = 0; t < 30; t++) await new Promise((r) => setImmediate(r)); }
    assert.deepEqual(timers.map((t) => t.ms), [15000, 60000, 300000]);
    assert.equal(pending(store).tries, 4);
    fail = false;
    assert.equal(await lib.redeemPendingReferral(), 'Sam');
    assert.equal(pending(store), null);
  });

  await test('guests keep the code without calling the server', async () => {
    const { lib, store, calls } = setup({ rpc: () => ok(), user: { id: 'g', is_anonymous: true } });
    await lib.rememberPendingReferral('ABC234');
    await lib.redeemPendingReferral();
    assert.equal(calls.length, 0);
    assert.equal(pending(store).code, 'ABC234');
    assert.equal(pending(store).tries, 0);
  });

  await test('calls made together share one request', async () => {
    let release;
    const gate = new Promise((r) => { release = r; });
    const { lib, store, calls } = setup({ rpc: async () => { await gate; return ok(); } });
    store.set(PENDING, JSON.stringify({ code: 'ABC234', savedAt: Date.now(), tries: 0 }));
    const all = Promise.all([lib.redeemPendingReferral(), lib.redeemPendingReferral(), lib.redeemPendingReferral()]);
    await new Promise((r) => setImmediate(r));
    release();
    assert.deepEqual(await all, ['Sam', 'Sam', 'Sam']);
    assert.equal(calls.length, 1);
  });

  await test('codes saved by older builds (bare text) still redeem', async () => {
    const { lib, store, calls } = setup({ rpc: () => ok() });
    store.set(PENDING, 'abc234');
    await lib.redeemPendingReferral();
    assert.deepEqual(calls, ['ABC234']);
    assert.equal(pending(store), null);
  });

  await test('the first code found wins', async () => {
    const { lib, store } = setup({ rpc: () => ok(), user: null });
    await lib.rememberPendingReferral('ABC234');
    await lib.rememberPendingReferral('XYZ789');
    assert.equal(pending(store).code, 'ABC234');
  });

  await test('codes past the 14-day window, or tried too often, are dropped without a call', async () => {
    for (const saved of [{ savedAt: Date.now() - 16 * 864e5, tries: 0 }, { savedAt: Date.now(), tries: 40 }]) {
      const { lib, store, calls } = setup({ rpc: () => ok() });
      store.set(PENDING, JSON.stringify({ code: 'ABC234', ...saved }));
      await lib.redeemPendingReferral();
      assert.equal(calls.length, 0);
      assert.equal(pending(store), null);
    }
  });

  await test('a failed install-link read is tried again next launch', async () => {
    let attempt = 0;
    const { lib, store } = setup({ rpc: () => ok(), user: null, installReferrer: () => { if (++attempt === 1) throw new Error('service unavailable'); return 'ref=ABC234&utm_source=share'; } });
    await lib.captureInstallReferral();
    assert.equal(store.get('drink2:install-referrer-read'), undefined);
    assert.equal(pending(store), null);
    await lib.captureInstallReferral();
    assert.equal(store.get('drink2:install-referrer-read'), '1');
    assert.equal(pending(store).code, 'ABC234');
    await lib.captureInstallReferral();
    assert.equal(attempt, 2);
  });

  await test('organic installs leave nothing pending', async () => {
    const { lib, store } = setup({ rpc: () => ok(), installReferrer: () => 'utm_source=google-play&utm_medium=organic' });
    await lib.captureInstallReferral();
    assert.equal(pending(store), null);
    assert.equal(store.get('drink2:install-referrer-read'), '1');
  });

  await test('share links carry the code through Google Play and back', async () => {
    const { lib } = setup({ rpc: () => ok() });
    const link = lib.referralLink('ABC234');
    const referrer = new URL(link).searchParams.get('referrer');
    assert.equal(referrer, 'ref=ABC234');
    assert.equal(lib.parseReferralLink('https://drink2.co/?ref=abc234'), 'ABC234');
    assert.equal(lib.parseReferralLink('drink2://ref/ABC234'), 'ABC234');
    assert.equal(lib.parseReferralLink('https://evil.example/?ref=ABC234'), null);
    assert.equal(lib.normalizeReferralCode('ABCI23'), null); // I is never issued
  });

  console.log(`\n${passed} referral regressions passed`);
})().catch((error) => { console.error(error); process.exit(1); });
