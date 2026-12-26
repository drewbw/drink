const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;

// Animation SDKs (Reanimated 4 + worklets) are native-only and can't load under Node. Screens are tested for logic,
// so animated pieces render as plain host views and animation helpers hand back their target values.
const chain = () => new Proxy(function chained() { return chain(); }, { get: (_target, key) => key === 'then' ? undefined : chain() });
const animatedHost = { View: 'View', Text: 'Text', ScrollView: 'ScrollView', Image: 'Image', FlatList: 'FlatList', createAnimatedComponent: (component) => component };
const reanimatedStub = new Proxy({
  __esModule: true, default: animatedHost, ...animatedHost,
  useSharedValue: (value) => ({ value }), useAnimatedStyle: () => ({}), useAnimatedProps: () => ({}), useDerivedValue: (make) => ({ value: make() }),
  useAnimatedReaction: () => {}, useAnimatedScrollHandler: () => () => {}, useAnimatedKeyboard: () => ({ height: { value: 0 }, state: { value: 0 } }),
  useReducedMotion: () => false, withTiming: (value) => value, withSpring: (value) => value, withDelay: (_delay, value) => value,
  withSequence: (...values) => values[values.length - 1], withRepeat: (value) => value, cancelAnimation: () => {},
  interpolate: (_value, _input, output) => output[0], interpolateColor: (_value, _input, output) => output[0], runOnJS: (fn) => fn, runOnUI: (fn) => fn,
}, { get: (target, key) => key in target ? target[key] : chain() });
const workletsStub = { scheduleOnRN: (fn, ...args) => fn(...args), scheduleOnUI: (fn, ...args) => fn(...args), runOnJS: (fn) => fn };

function sourceModule(path, dependencies = {}, globals = {}) {
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const expose = (globals.__testExports ?? []).map((name) => { assert.match(name, /^[A-Za-z]+$/); return `\nexports.${name} = ${name};`; }).join('');
  vm.runInNewContext(output + expose, {
    exports, require: (id) => {
      // Native surfaces are tested separately; utility-only screen imports do not load SDKs.
      if (!(id in dependencies) && id.endsWith('/motionActivity')) return { useAmbientMotion: () => true, setMotionModalPresented() {} };
      if (!(id in dependencies) && id.endsWith('/OutingScreen')) return { OutingScreen: 'OutingScreen' };
      if (!(id in dependencies) && id.endsWith('/OutingRecapScreen')) return { OutingRecapScreen: 'OutingRecapScreen' };
      if (!(id in dependencies) && id.endsWith('/AutoStockControl')) return { AutoStockControl: 'AutoStockControl' };
      if (!(id in dependencies) && id.endsWith('/LimitedDrinkComposer')) return { LimitedDrinkComposer: 'LimitedDrinkComposer' };
      if (!(id in dependencies) && id.endsWith('/ProfileAvatar')) return { ProfileAvatar: 'ProfileAvatar' };
      if (!(id in dependencies) && id.endsWith('/HomeUpdateBanner')) return { HomeUpdateBanner: 'HomeUpdateBanner' };
      if (id.endsWith('/dialogs') && !(id in dependencies) && dependencies['react-native']?.Alert) return { AppAlert: dependencies['react-native'].Alert };
      if (id in dependencies) return dependencies[id];
      if (id === 'react-native-reanimated') return reanimatedStub;
      if (id === 'react-native-worklets') return workletsStub;
      if (id === 'expo-splash-screen') return { preventAutoHideAsync: async () => {}, hideAsync: async () => {}, hide: () => {}, setOptions: () => {} };
      if (id.startsWith('.')) {
        const base = nodePath.resolve(nodePath.dirname(path), id);
        if (/\.(png|jpe?g|webp)$/.test(id)) { assert.ok(fs.existsSync(base), `Missing bundled image: ${base}`); return base; }
        const file = [base + '.ts', base + '.tsx', base + '/index.ts', base + '/index.tsx'].find((candidate) => fs.existsSync(candidate));
        if (file) return sourceModule(file, dependencies, { ...globals, __testExports: [] });
      }
      try { return require(id); } catch (error) {
        // Native-only SDKs (expo-*, react-native-*) whose ESM builds can't load under Node: components render as
        // plain host views, everything else is an inert stub.
        if (!/^(expo-|@expo\/|react-native-)/.test(id)) throw error;
        return new Proxy({ __esModule: true }, { get: (target, key) => key in target ? target[key] : typeof key === 'string' && /^[A-Z]/.test(key) ? key : chain() });
      }
    },
    console, setTimeout, clearTimeout, setInterval, clearInterval, URL, Request, Response, AbortController, fetch,
    // Expo inlines EXPO_PUBLIC_* at build time; under Node they are simply unset.
    process: { env: {} }, __DEV__: false, ...globals,
  }, { filename: path });
  return exports;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const settleManualSheet = async (tree) => act(async () => {
  tree.root.findAll((node) => node.type?.name === 'SmoothModal')[0].props.onEntered();
});
let passed = 0;
// A failing test is reported and the rest still run, so one stale test can't hide the ones after it.
const failures = [];
async function test(name, run) {
  try { await run(); passed++; console.log(`PASS ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n  ${String(error?.stack ?? error).split('\n').slice(0, 4).join('\n  ')}`); }
}

(async () => {
  const fastClock = { setTimeout: (fn, ms) => setTimeout(fn, Math.max(1, ms / 100)) };
  await test('a stalled native connection is aborted and cannot hold a request forever', async () => {
    let signal;
    const { reliableFetch } = sourceModule('src/lib/network.ts', {}, { ...fastClock, fetch: (_url, init) => { signal = init.signal; return new Promise(() => {}); } });
    await assert.rejects(reliableFetch('https://example.test/rest/v1/profiles'), { name: 'AbortError' });
    assert.equal(signal.aborted, true);
  });
  await test('a stalled response body has the same hard deadline', async () => {
    const { reliableFetch } = sourceModule('src/lib/network.ts', {}, { ...fastClock, fetch: async () => ({ status: 200, headers: new Headers(), text: () => new Promise(() => {}) }) });
    await assert.rejects(reliableFetch('https://example.test/rest/v1/profiles'), { name: 'AbortError' });
  });
  await test('safe reads retry once after transient failure', async () => {
    let attempts = 0;
    const { reliableFetch } = sourceModule('src/lib/network.ts', {}, { ...fastClock, fetch: async () => { if (++attempts === 1) throw new Error('Network request failed'); return new Response('{"ok":true}'); } });
    assert.equal((await (await reliableFetch('https://example.test/rest/v1/profiles')).json()).ok, true);
    assert.equal(attempts, 2);
  });
  await test('mutations never automatically repeat after losing a response', async () => {
    let attempts = 0;
    const { reliableFetch } = sourceModule('src/lib/network.ts', {}, { ...fastClock, fetch: async () => { attempts++; throw new Error('Network request failed'); } });
    await assert.rejects(reliableFetch('https://example.test/rest/v1/rpc/create_drink_request', { method: 'POST' }));
    assert.equal(attempts, 1);
  });
  await test('caller cancellation is respected without retry', async () => {
    let attempts = 0;
    const controller = new AbortController(); controller.abort();
    const { reliableFetch } = sourceModule('src/lib/network.ts', {}, { fetch: async () => { attempts++; return new Response('{}'); } });
    await assert.rejects(reliableFetch('https://example.test/rest/v1/profiles', { signal: controller.signal }), { name: 'AbortError' });
    assert.equal(attempts, 0);
  });
  await test('a rejected request does not poison the next request', async () => {
    let broken = true;
    const { reliableFetch } = sourceModule('src/lib/network.ts', {}, { ...fastClock, fetch: async () => { if (broken) throw new Error('Network request failed'); return new Response('[]'); } });
    await assert.rejects(reliableFetch('https://example.test/rest/v1/profiles'));
    broken = false;
    assert.deepEqual(await (await reliableFetch('https://example.test/rest/v1/profiles')).json(), []);
  });

  const bar = sourceModule('src/lib/bar.ts', { './supabase': {} });
  await test('back navigation handles stack roots and stale sign-in routes without signing out', async () => {
    const { goBackSafely, goHomeSafely } = sourceModule('src/navigation/actions.ts');
    let backs = 0; const resets = [];
    const state = { index: 0, routeNames: ['Home','Profile','SignIn'], routes: [{ name: 'EventDetails' }] };
    const navigation = { getState: () => state, canGoBack: () => state.index > 0, goBack: () => backs++, reset: (next) => resets.push(next) };
    goBackSafely(navigation); assert.equal(backs, 0); assert.equal(resets.at(-1).routes[0].name, 'Home');
    state.routes = [{ name: 'SignIn' }, { name: 'EventDetails' }]; state.index = 1;
    goBackSafely(navigation); assert.equal(backs, 0); assert.equal(resets.at(-1).routes[0].name, 'Home');
    state.routes = [{ name: 'Home' }, { name: 'Profile' }];
    goBackSafely(navigation); assert.equal(backs, 1);
    state.routeNames = ['Welcome','SignIn','SignUp']; state.routes = [{ name: 'SignIn' }]; state.index = 0;
    goBackSafely(navigation); assert.equal(resets.at(-1).routes[0].name, 'Welcome');
    goHomeSafely(navigation); assert.equal(resets.at(-1).routes.length, 1);
  });
  await test('OTA metadata cannot disable an installed Firebase setup and native errors stay visible', async () => {
    let nativeFailure = false; let registered = 0;
    const notifications = sourceModule('src/lib/notifications.ts', {
      'react-native': { AppState: { currentState: 'active' }, Platform: { OS: 'android' } },
      '@react-native-async-storage/async-storage': { setItem: async () => {} },
      'expo-constants': { appOwnership: 'standalone', expoConfig: { extra: { firebaseConfigured: false, eas: { projectId: 'test-project' } } } },
      'expo': { isRunningInExpoGo: () => false },
      'expo-device': { isDevice: true },
      'expo-notifications': {
        AndroidImportance: { HIGH: 4 }, setNotificationChannelAsync: async () => {},
        getPermissionsAsync: async () => ({ granted: true }),
        getExpoPushTokenAsync: async () => { if (nativeFailure) throw new Error('Default FirebaseApp is not initialized'); return { data: 'ExpoPushToken[test]' }; },
      },
      './supabase': { getSessionUser: async () => ({ data: { user: { id: 'test-user' } } }), supabase: { rpc: async (name) => { assert.equal(name, 'register_device_push_token'); registered++; return { error: null }; } } },
      './preferences': { getPreferences: () => ({ push_enabled: true }), notificationEnabled: () => true },
      './network': { withTimeout: async (promise) => promise }, './sounds': { playSound: () => {} },
    });
    assert.equal((await notifications.registerPushNotifications()).registered, true);
    assert.equal(registered, 1);
    nativeFailure = true;
    const failure = await notifications.registerPushNotifications();
    assert.equal(failure.registered, false);
    assert.match(failure.reason, /FirebaseApp is not initialized/);
    assert.equal(registered, 1);
  });
  await test('Expo Go never imports the native notification SDK, while installed builds retain push', async () => {
    for (const [constants, expected, expoGo] of [
      [{ appOwnership: 'expo' }, 0, true], [{ appOwnership: null }, 0, true],
      [{ appOwnership: 'standalone' }, 1, false], [{ appOwnership: null, executionEnvironment: 'bare' }, 1, false],
      [{ appOwnership: null, executionEnvironment: 'storeClient' }, 1, false],
    ]) {
      let subscriptions = 0; let removals = 0; let sdkImports = 0; let sounds = 0;
      const notifications = sourceModule('src/lib/notifications.ts', {
        'react-native': { Platform: { OS: 'android' }, AppState: { currentState: 'active' } },
        '@react-native-async-storage/async-storage': {}, 'expo-device': {}, 'expo-constants': constants, 'expo': { isRunningInExpoGo: () => expoGo },
        get 'expo-notifications'() { sdkImports++; assert.equal(expected, 1, 'The SDK import itself must never execute in Expo Go'); return { addPushTokenListener: () => { subscriptions++; return { remove: () => removals++ }; } }; },
        './supabase': {}, './preferences': { notificationEnabled: () => true, getPreferences: () => ({ notification_sound: true }) }, './network': {}, './sounds': { playSound: () => sounds++ },
      });
      assert.equal(sdkImports, expected);
      const listener = notifications.subscribePushTokenChanges(() => {});
      assert.equal(subscriptions, expected);
      listener.remove(); assert.equal(removals, expected);
      if (!expected) {
        assert.equal(notifications.Notifications, null);
        notifications.configureNotificationPresentation();
        await notifications.configureNotificationChannels();
        assert.equal((await notifications.registerPushNotifications()).registered, false);
        await notifications.showLocalDrinkNotification('Order', 'Test', 'event', 'request');
        await notifications.previewNotificationBell();
        assert.equal(sounds, 2); assert.equal(sdkImports, 0);
      }
    }
  });
  await test('Android configuration rejects missing credentials and a different Firebase package', async () => {
    const source = fs.readFileSync('app.config.js', 'utf8');
    const configure = (exists, firebase, env = {}) => {
      const module = { exports: {} };
      const mockedFs = { existsSync: () => exists, readFileSync: () => JSON.stringify(firebase) };
      vm.runInNewContext(source, { module, process: { env }, require: (id) => id === 'node:fs' ? mockedFs : id === './app.json' ? require('../app.json') : require(id) });
      return module.exports({ config: require('../app.json').expo });
    };
    assert.equal(configure(false, {}).extra.firebaseConfigured, false);
    assert.equal(configure(false, {}).runtimeVersion.policy, 'fingerprint', 'release runtime matching remains native-specific');
    assert.equal(configure(false, {}, { NODE_ENV: 'development' }).runtimeVersion, 'sdk58-development', 'Metro does not fingerprint changing native build outputs');
    assert.throws(() => configure(false, {}, { GOOGLE_SERVICES_JSON: 'missing.json' }), /existing/);
    assert.throws(() => configure(true, { client: [{ client_info: { android_client_info: { package_name: 'another.app' } } }] }), /com.drink2.mobile/);
    const valid = configure(true, { client: [{ client_info: { android_client_info: { package_name: 'com.drink2.mobile' } } }] });
    assert.equal(valid.extra.firebaseConfigured, true);
    assert.equal(valid.android.googleServicesFile, './google-services.json');
  });
  await test('Android never ships a media playback foreground service', async () => {
    // Play Console demands a declaration (with a video) for every foreground service type in the manifest.
    // expo-audio adds the media playback one unless told not to, and nothing here plays in the background.
    const { expo } = require('../app.json');
    const audio = expo.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-audio');
    assert.equal(audio?.[1]?.enableBackgroundPlayback, false, 'expo-audio background playback stays off');
    assert.notEqual(audio?.[1]?.enableBackgroundRecording, true, 'background recording would add a microphone foreground service');
    assert.ok(expo.android.blockedPermissions.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'));
    const withAudio = require('expo-audio/plugin/build/withAudio').default;
    const declared = withAudio({ name: 'drink2', slug: 'drink2', android: { package: 'com.drink2.mobile' } }, audio[1]).android.permissions.join(' ');
    assert.doesNotMatch(declared, /FOREGROUND_SERVICE/, 'the audio plugin adds no foreground service');
    for (const file of ['src/lib/sounds.ts', 'src/lib/sendSound.ts', 'src/lib/chaseRadio.ts', 'src/lib/recapAudio.ts']) assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /shouldPlayInBackground:\s*true/, file);
  });
  await test('order view and pins survive a new module/session and stay scoped to the account', async () => {
    const storage = new Map();
    const asyncStorage = { getItem: async (key) => storage.get(key) ?? null, setItem: async (key, value) => { storage.set(key, value); } };
    const moduleFor = (id) => sourceModule('src/lib/orderMemory.ts', { '@react-native-async-storage/async-storage': asyncStorage, './supabase': { getSessionUser: async () => ({ data: { user: { id } } }) } });
    let memory; let tree;
    const hook = moduleFor('guest-one');
    function Probe() { memory = hook.useOrderMemory(); return React.createElement('Probe'); }
    await act(async () => { tree = create(React.createElement(Probe)); });
    assert.equal(memory.view, 'grid');
    await act(async () => { await memory.setView('list'); await Promise.all([memory.togglePin('gin'), memory.togglePin('coke')]); });
    await act(async () => tree.unmount());
    const reloaded = moduleFor('guest-one');
    function Reloaded() { memory = reloaded.useOrderMemory(); return React.createElement('Probe'); }
    await act(async () => { tree = create(React.createElement(Reloaded)); });
    assert.equal(memory.view, 'list'); assert.equal(memory.pins.join(','), 'coke,gin');
    await act(async () => tree.unmount());
    const other = moduleFor('another-account');
    function Other() { memory = other.useOrderMemory(); return React.createElement('Probe'); }
    await act(async () => { tree = create(React.createElement(Other)); });
    assert.equal(memory.view, 'grid'); assert.equal(memory.pins.length, 0);
    await act(async () => tree.unmount());
  });
  await test('a thousand simultaneous queue refreshes serialize into one read and one trailing read', async () => {
    const { createCoalescedRefresh } = sourceModule('src/lib/refresh.ts');
    let release; let reads = 0; let concurrent = 0; let peak = 0;
    const gate = new Promise((resolve) => { release = resolve; });
    const refresh = createCoalescedRefresh(async () => { reads++; concurrent++; peak = Math.max(peak, concurrent); if (reads === 1) await gate; concurrent--; });
    const calls = Array.from({ length: 1000 }, () => refresh.run());
    assert.equal(reads, 1); release(); await Promise.all(calls);
    assert.equal(reads, 2); assert.equal(peak, 1);
  });
  await test('a scheduled refresh still runs after a manual refresh cancels its timer', async () => {
    const { createCoalescedRefresh } = sourceModule('src/lib/refresh.ts');
    let reads = 0;
    const refresh = createCoalescedRefresh(async () => { reads++; }, 1);
    refresh.schedule(); await refresh.run(); refresh.schedule(); await pause(15);
    assert.equal(reads, 2); refresh.cancelPending();
  });
  await test('one held delivery preserves its position while other tickets arrive and leave', async () => {
    const { mergeHeldTickets } = sourceModule('src/lib/refresh.ts');
    const held = { request_id: 'a', created_at: '1', phase: 'old' };
    const result = mergeHeldTickets([{ request_id: 'c', created_at: '3' }], [held, { request_id: 'b', created_at: '2' }], new Set(['a']));
    assert.equal(result.map((row) => row.request_id).join(','), 'a,c'); assert.equal(result[0], held);
  });
  await test('stock lists use the requested priorities and durable pins take precedence', async () => {
    const prefs = sourceModule('src/lib/orderMemory.ts', { '@react-native-async-storage/async-storage': {}, './supabase': {} });
    const bases = prefs.sortOrderOptions(['gin','dark-rum','brandy','whiskey','scotch','bourbon'], (key) => key, [], prefs.BASE_PRIORITY);
    assert.equal(bases.join(','), 'bourbon,scotch,whiskey,brandy,dark-rum,gin');
    const mixes = prefs.sortOrderOptions(['lemonade','ginger-ale','diet-coke','coke','tonic-water'], (key) => key, ['tonic-water'], prefs.MIXER_PRIORITY);
    assert.equal(mixes.join(','), 'tonic-water,coke,diet-coke,ginger-ale,lemonade');
    const waters = prefs.sortOrderOptions(['orange-juice','coke','lemonade','ginger-beer','still-water','sparkling-water','soda-water','tonic-water'], (key) => key, [], prefs.MIXER_PRIORITY);
    assert.equal(waters.join(','), 'coke,lemonade,still-water,sparkling-water,soda-water,tonic-water,orange-juice,ginger-beer');
  });
  await test('optional and critical updates compare installed build numbers and reject unsafe URLs', async () => {
    const { availableStoreUpdate } = sourceModule('src/lib/appUpdates.ts');
    const policy = { latest_build: 40, minimum_build: 30, store_url: 'https://play.google.com/store/apps/details?id=com.drink2.mobile', version: '1.0.3' };
    assert.equal(availableStoreUpdate(policy, '35', 'android').critical, false);
    assert.equal(availableStoreUpdate(policy, '29', 'android').critical, true);
    assert.equal(availableStoreUpdate(policy, '40', 'android'), null);
    assert.equal(availableStoreUpdate({ ...policy, store_url: 'https://attacker.example' }, '29', 'android'), null);
    assert.equal(availableStoreUpdate(policy, null, 'android'), null);
  });
  await test('queue cursor pagination cannot skip unseen tickets when early tickets are delivered', async () => {
    let rows = Array.from({ length: 1200 }, (_, index) => ({ request_id: String(index).padStart(6, '0'), created_at: String(index).padStart(6, '0') }));
    let page = 0;
    const drinks = sourceModule('src/lib/drinks.ts', { './supabase': { supabase: { rpc: () => {
      let cursor = '';
      const q = { eq: () => q, order: () => q, gt: (_key, value) => { cursor = value; return q; }, limit: async (count) => {
        if (++page === 2) rows = rows.slice(200);
        return { data: rows.filter((row) => row.request_id > cursor).slice(0, count), error: null };
      } }; return q;
    } } } });
    const result = await drinks.getEventDrinkRequests('event');
    assert.equal(result.length, 1200); assert.equal(new Set(result.map((row) => row.request_id)).size, 1200);
  });
  await test('scheduled events preserve the exact selected date and time', async () => {
    const createEvent = sourceModule('src/screens/CreateEventScreen.tsx', {
      react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
      'react-native-qrcode-svg': 'QRCode', '../lib/supabase': {}, '../lib/errors': {}, '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-haptics': {}, 'react-native': { StyleSheet: { create: (value) => value }, Platform: { OS: 'android' } },
      'react-native-safe-area-context': {}, '../components/Motion': {},
      '../lib/events': { EVENT_TYPES: [], ROLE_LABELS: {} }, '../lib/friends': {}, '../lib/invites': {},
      '../lib/preferences': { getPreferences: () => ({ private_events: true }) },
      '../theme': { colors: new Proxy({}, { get: () => '#000000' }), fonts: new Proxy({}, { get: () => 'sans' }) },
      // UI pieces the date helper never touches (their native animation SDKs don't load under Node).
      ...Object.fromEntries(['../components/MotionSurface', '../components/SmoothModal', '../lib/dialogs', '../navigation/actions', '../components/AddPeopleSheet', '../components/EventChoiceBars', '../components/InviteQrSheet', '../components/RoleAvatar', '../components/EventCode', '../components/EventPeopleCard', '../components/EventTypePicker', '../components/RoleFriendPicker', '../lib/crashPad', '../components/CrashPadForm', '../components/CrashPadRooms', '../lib/crashPadRooms', '../components/CoffeeMenu', '../lib/stockPresets']
        .map((id) => [id, new Proxy({}, { get: (_target, key) => key === '__esModule' ? false : key === 'CRASH_PAD_TAGLINE' ? '' : () => null })])),
    });
    const selected = new Date(2026, 10, 14, 21, 35, 0, 0);
    assert.equal(createEvent.scheduleDate('custom', selected), selected.toISOString());
    assert.equal(createEvent.scheduleDate('tonight', selected), selected.toISOString());
  });
  await test('event creation uses one atomic authenticated RPC rather than separate inserts', async () => {
    let call;
    const event = { id: 'created-event' };
    const events = sourceModule('src/lib/events.ts', { './supabase': {
      getSessionUser: async () => ({ data: { user: { id: 'creator' } }, error: null }),
      supabase: {
        from: () => { throw new Error('Event creation must not use direct inserts'); },
        rpc: (name, args) => { call = { name, args }; return { single: async () => ({ data: event, error: null }) }; },
      },
    } });
    assert.equal((await events.createEvent({ title: '  Night  ', people: [{ name: ' Guest ', role: 'guest' }] })).id, event.id);
    assert.equal(call.name, 'create_event_atomic');
    assert.equal(call.args.input_title, 'Night');
    assert.equal(call.args.input_people[0].name, 'Guest');
    const sql = fs.readFileSync('supabase/migrations/20260924082629_atomic_event_creation.sql', 'utf8');
    assert.match(sql, /security invoker/i);
    assert.match(sql, /revoke all on function public\.create_event_atomic/i);
  });
  await test('home event lookup prioritizes a live night and the nearest future event', async () => {
    const statuses = [];
    const events = sourceModule('src/lib/events.ts', { './supabase': { supabase: { from: () => ({
      select: () => {
        const query = { neq: () => query, eq: (_column, status) => { statuses.push(status); return query; }, gte: () => query, lt: () => query, order: () => query,
          limit: async () => ({ data: statuses.at(-1) === 'live' ? [{ id: 'live' }] : [{ id: 'soon' }], error: null }) };
        return query;
      },
    }) } } });
    assert.equal((await events.getActiveEvents()).map((event) => event.id).join(','), 'live,soon');
    assert.deepEqual(statuses, ['live', 'upcoming', 'upcoming']);
  });
  await test('event history loads every page instead of stopping at the API row cap', async () => {
    const rows = Array.from({ length: 805 }, (_, index) => ({ id: `event-${index}` }));
    const ranges = [];
    const query = { neq: () => query, order: () => query, range: async (start, end) => { ranges.push([start, end]); return { data: rows.slice(start, end + 1), error: null }; } };
    const events = sourceModule('src/lib/events.ts', { './supabase': { supabase: { from: () => ({ select: () => query }) } } });
    assert.equal((await events.getMyEvents()).length, 805);
    assert.deepEqual(ranges, [[0, 399], [400, 799], [800, 1199]]);
  });
  await test('large event rosters continue after the first API page', async () => {
    const people = Array.from({ length: 805 }, (_, index) => ({ id: `person-${index}` }));
    const ranges = [];
    const rosterQuery = { eq: () => rosterQuery, order: () => rosterQuery, range: async (start, end) => {
      ranges.push([start, end]); return { data: people.slice(start, end + 1), error: null };
    } };
    const events = sourceModule('src/lib/events.ts', { './supabase': {
      getSessionUser: async () => ({ data: { user: { id: 'viewer' } } }),
      supabase: { from: (table) => ({ select: () => table === 'events'
        ? { neq: () => ({ eq: () => ({ single: async () => ({ data: { id: 'event' }, error: null }) }) }) }
        : rosterQuery }) },
    } });
    assert.equal((await events.getEvent('event')).people.length, 805);
    assert.deepEqual(ranges, [[0, 399], [400, 799], [800, 1199]]);
  });
  await test('large live drink queues load beyond the API cap without historical tickets', async () => {
    const rows = Array.from({ length: 805 }, (_, index) => ({
      request_id: `request-${String(index).padStart(4, '0')}`,
      request_status: 'assigned',
      created_at: `2026-09-24T00:00:${String(index % 60).padStart(2, '0')}Z`,
    }));
    const cursors = [];
    let statusFilter;
    const drinks = sourceModule('src/lib/drinks.ts', { './supabase': { supabase: { rpc: () => {
      let cursor = null;
      const query = { eq: (key, value) => { statusFilter = [key, value]; return query; }, order: () => query,
        gt: (_key, value) => { cursor = value; return query; }, limit: async (count) => {
          cursors.push(cursor); return { data: rows.filter((row) => !cursor || row.request_id > cursor).slice(0, count), error: null };
        } };
      return query;
    } } } });
    const result = await drinks.getEventDrinkRequests('event');
    assert.equal(result.length, 805);
    assert.equal(result[0].request_id, 'request-0000');
    assert.deepEqual(statusFilter, ['request_status', 'assigned']);
    assert.deepEqual(cursors, [null, 'request-0399', 'request-0799']);
  });
  await test('a guest can see a recently completed ticket without loading order history', async () => {
    const calls = [];
    const query = {
      eq: (key, value) => { calls.push(['eq', key, value]); return query; },
      gte: (key, value) => { calls.push(['gte', key, value]); return query; },
      order: (key, value) => { calls.push(['order', key, value]); return query; },
      limit: async (count) => { calls.push(['limit', count]); return { data: [{ request_id: 'delivered-1', request_status: 'completed' }], error: null }; },
    };
    const drinks = sourceModule('src/lib/drinks.ts', { './supabase': { supabase: { rpc: () => query } } });
    const recent = await drinks.getRecentCompletedDrinkRequest('event', 'guest');
    assert.equal(recent.request_id, 'delivered-1');
    assert.ok(calls.some((call) => call[1] === 'requester_id' && call[2] === 'guest'));
    assert.ok(calls.some((call) => call[1] === 'request_status' && call[2] === 'completed'));
    assert.ok(calls.some((call) => call[0] === 'limit' && call[1] === 1));
    calls.length = 0;
    await drinks.getRecentCompletedDrinkRequest('event', 'guest', 'specific-ready-ticket');
    assert.ok(calls.some((call) => call[1] === 'request_id' && call[2] === 'specific-ready-ticket'));
    assert.ok(calls.some((call) => call[1] === 'requester_id' && call[2] === 'guest'));
    assert.ok(calls.some((call) => call[1] === 'request_status' && call[2] === 'completed'));
    assert.equal(calls.some((call) => call[0] === 'gte'), false); // Older phone alerts still open their own ready ticket.
  });
  await test('top bartender counts include pours beyond the first API page', async () => {
    const rows = Array.from({ length: 1005 }, () => ({ served_by: 'bartender' }));
    const query = { eq: () => query, order: () => query, range: async (start, end) => ({ data: rows.slice(start, end + 1), error: null }), limit: async (count) => ({ data: rows.slice(0, count), error: null }) };
    const events = sourceModule('src/lib/events.ts', { './supabase': { supabase: { from: () => ({ select: () => query }) } } });
    assert.equal((await events.getEventDrinkServers('event')).length, 1005);
  });
  await test('recap API errors are not converted into fake zeroes', async () => {
    const events = sourceModule('src/lib/events.ts', { './supabase': { supabase: { rpc: async () => ({ data: null, error: new Error('offline') }) } } });
    await assert.rejects(events.getEventWrapped('event'), /offline/);
  });
  await test('cold-start auth restores and refreshes an expired persisted session', async () => {
    const expired = { user: { id: 'persisted-user' }, expires_at: 1, refresh_token: 'stored-refresh' };
    const fresh = { ...expired, expires_at: Math.floor(Date.now() / 1000) + 3600 };
    let starts = 0; let options;
    const auth = {
      getSession: async () => ({ data: { session: expired }, error: null }),
      refreshSession: async () => ({ data: { session: fresh }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      startAutoRefresh: () => { starts += 1; }, stopAutoRefresh() {},
    };
    const module = sourceModule('src/lib/supabase.ts', {
      '@supabase/supabase-js': { createClient: (_url, _key, next) => { options = next; return { auth }; }, processLock: async (_name, _timeout, fn) => fn() },
      '@react-native-async-storage/async-storage': { __esModule: true, default: {} },
      'react-native-url-polyfill/auto': {},
      'react-native': { AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } },
      './network': { reliableFetch: async () => new Response(), withTimeout: (work) => Promise.resolve(work) },
    }, { process: { env: { EXPO_PUBLIC_SUPABASE_URL: 'https://example.supabase.co', EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'publishable' } } });
    assert.equal(options.auth.persistSession, true);
    assert.equal(starts, 1);
    assert.equal((await module.restorePersistedSession()).expires_at, fresh.expires_at);
  });
  await test('the read cache shares overlapping reads, reuses a fresh answer, and never keeps an invalidated one', async () => {
    let now = 1_000;
    const cache = sourceModule('src/lib/dataCache.ts', {}, { Date: { now: () => now } });
    let reads = 0; let release;
    const slow = () => { reads++; return new Promise((resolve) => { release = () => resolve(`value-${reads}`); }); };
    const first = cache.cachedRead('home:a', slow, 20_000); const second = cache.cachedRead('home:a', slow, 20_000);
    assert.equal(reads, 1, 'overlapping reads share one request');
    release(); assert.equal(await first, 'value-1'); assert.equal(await second, 'value-1');
    assert.equal(await cache.cachedRead('home:a', slow, 20_000), 'value-1'); assert.equal(reads, 1, 'a fresh answer is reused');
    now += 20_001;
    const stale = cache.cachedRead('home:a', slow, 20_000); assert.equal(reads, 2, 'a stale answer is read again');
    cache.invalidateCached('home:'); release(); assert.equal(await stale, 'value-2');
    const after = cache.cachedRead('home:a', slow, 20_000); assert.equal(reads, 3, 'an answer invalidated on its way is not kept');
    release(); await after;
    await assert.rejects(cache.cachedRead('home:b', async () => { throw new Error('offline'); }, 20_000), /offline/);
    assert.equal(await cache.cachedRead('home:b', async () => 'recovered', 20_000), 'recovered', 'a failure is never cached');
    cache.clearDataCache(); cache.cachedRead('home:a', slow, 20_000); assert.equal(reads, 4, 'an account change empties the cache');
    release();
  });
  await test('a late restore failure cannot blank an already authenticated app', async () => {
    const app = fs.readFileSync('App.tsx', 'utf8');
    assert.ok(app.includes('restoreEpoch === authEpoch.current && !sessionRef.current) setStartupError(true)'));
    assert.ok(app.includes('const authenticate = useCallback((next: Session) => {'));
  });
  await test('order-anything populates an unstocked bar with pours and cocktails', async () => {
    const menu = bar.buildBarMenu([], true);
    assert.ok(menu.pours.length > 15 && menu.cocktails.length > 20);
    assert.ok(menu.mixers.some((row) => row.name === 'Red Bull'));
    assert.ok(menu.mixers.some((row) => row.name === 'V Green'));
    assert.ok(menu.mixers.some((row) => row.name === 'V Blue'));
  });
  await test('scotch and brandy remain independent stock and recipe ingredients', async () => {
    const combined = bar.ALCOHOL_CATALOG.filter((row) => row.key === 'brandy' || row.key === 'scotch');
    assert.equal(combined.length, 2);
    assert.equal(combined.map((row) => row.name).join(','), 'Scotch,Brandy');
    assert.equal(bar.TOP_POUR_KEYS.filter((key) => key === 'brandy' || key === 'scotch').length, 2);
    for (const recipe of bar.COCKTAIL_CATALOG.filter((row) => row.key === 'scotch-soda' || row.key === 'brandy-dry')) {
      assert.ok(recipe.needs.includes(recipe.key === 'scotch-soda' ? 'scotch' : 'brandy'));
      assert.equal(recipe.spirit, recipe.key === 'scotch-soda' ? 'Scotch' : 'Brandy');
    }
  });
  await test('disabling one cocktail hides only that cocktail in full menu mode', async () => {
    const initial = bar.buildBarMenu([], true);
    const recipe = bar.COCKTAIL_CATALOG[0];
    const next = bar.buildBarMenu([{ kind: 'cocktail', item_key: recipe.key, guest_disabled: true }], true);
    assert.equal(next.cocktails.length, initial.cocktails.length - 1);
    assert.equal(next.pours.length, initial.pours.length);
  });
  await test('an empty stocked menu does not invent available alcohol', async () => {
    assert.equal(bar.buildBarMenu([], false).pours.length, 0);
  });
  await test('depleted ingredients and recipes stay listed for guests and return to orderable after restock', () => {
    const recipe = bar.COCKTAIL_CATALOG.find((item) => item.key === 'gin-tonic');
    const bottles = recipe.needs.map((key) => {
      for (const kind of ['alcohol', 'mixer', 'water']) {
        const entry = bar.CATALOGS[kind].find((item) => item.key === key);
        if (entry) return { kind, item_key: key, name: entry.name, available: true, quantity: key === 'gin' ? 0 : 1 };
      }
      throw new Error(`Missing ingredient ${key}`);
    });
    const order = { drink_name: recipe.name, alcohol: recipe.spirit, mixer: recipe.mix };
    for (const fullMenu of [false, true]) {
      const empty = bar.buildBarMenu(bottles, fullMenu, true);
      assert.equal(empty.pours.find((item) => item.item_key === 'gin').quantity, 0);
      assert.equal(empty.stocked.has('gin'), false);
      assert.equal(empty.cocktails.find((item) => item.key === recipe.key).outOfStock, true);
      assert.equal(bar.isReorderable(order, empty), false);
      assert.equal(bar.buildBarMenu(bottles, fullMenu).pours.some((item) => item.item_key === 'gin'), false);
      const restocked = bar.buildBarMenu(bottles.map((item) => ({ ...item, quantity: 1 })), fullMenu, true);
      assert.equal(bar.isReorderable(order, restocked), true);
    }
  });
  await test('rank fallback handles every boundary and assigned Elite status', async () => {
    const { divisionFromServes } = sourceModule('src/lib/rank.ts');
    for (const [pours, rank] of [[0, 'Rookie'], [9, 'Rookie'], [10, 'Apprentice'], [24, 'Apprentice'], [25, 'Pro'], [49, 'Pro'], [50, 'Champion'], [99, 'Champion'], [100, 'Master'], [249, 'Master'], [250, 'Mythic'], [999, 'Mythic'], [1000, 'Elite']]) {
      assert.equal(divisionFromServes('one', pours, false).division_name, rank);
    }
    assert.equal(divisionFromServes('one', 11, true).division_name, 'Elite');
  });
  await test('profile stats open real activity lists without the redundant edit label', async () => {
    const screen = fs.readFileSync('src/screens/ProfileScreen.tsx', 'utf8');
    const profileLib = fs.readFileSync('src/lib/profile.ts', 'utf8');
    assert.equal(screen.includes('Edit profile & handle'), false);
    for (const kind of ['events', 'drinks', 'pours', 'friends']) assert.ok(screen.includes(`openStat('${kind}')`));
    assert.ok(profileLib.includes("supabase.rpc('get_public_profile_activity'"));
  });
  await test('runner mode stays in the quick-order sheet and guest menus warm from cache', async () => {
    const event = fs.readFileSync('src/screens/EventDetailsScreen.tsx', 'utf8');
    const manual = fs.readFileSync('src/components/ManualOrderSheet.tsx', 'utf8');
    const guest = fs.readFileSync('src/screens/DrinkRequestScreen.tsx', 'utf8');
    assert.ok(event.includes('onManual={() => setManualOpen(true)}'));
    assert.equal(event.includes("runnerMode ? navigation.navigate('DrinkRequest'"), false);
    assert.ok(manual.includes('runnerMode ? readyForNext : dismissSheet'));
    assert.ok(guest.includes('getCachedEventBar(eventId)'));
    assert.ok(guest.includes("getGuestFullMenu(eventId)"));
  });
  await test('a live stock refresh cannot reset an in-progress quick order', async () => {
    const manual = fs.readFileSync('src/components/ManualOrderSheet.tsx', 'utf8');
    assert.ok(manual.includes('initialStockRef.current = initialStock'));
    assert.ok(manual.includes('}, [load, readyForNext, refresh, sheetY, visible]);'));
    assert.equal(manual.includes('}, [initialStock, load, readyForNext, sheetY, visible]);'), false);
  });
  await test('realtime stock cannot override a pending bottle count', async () => {
    const screen = fs.readFileSync('src/screens/EventDetailsScreen.tsx', 'utf8');
    const stock = fs.readFileSync('src/lib/bar.ts', 'utf8');
    assert.ok(screen.includes("setBar(rows.map((row) => pendingStock.current.has(row.id)"));
    assert.ok(stock.includes(".update({ quantity: Math.max(0, Math.min(999, quantity)) })"));
    assert.ok(stock.includes(".select('id')\n    .single()"));
  });
  await test('search-result Accept answers the pending request and friends show no rank', async () => {
    const friends = fs.readFileSync('src/screens/FriendsScreen.tsx', 'utf8');
    assert.ok(friends.includes('respondFriendRequest(person.friendship_id, true)'));
    assert.equal(friends.includes('friend.rank'), false);
    assert.equal(friends.includes('request.created_at'), false);
  });
  await test('profile search skips blank and bare-handle queries and returns only literal name or handle matches', async () => {
    const calls=[];
    const friends=sourceModule('src/lib/friends.ts',{'./supabase':{supabase:{rpc:async(_name,args)=>{
      calls.push(args.search_term);
      return {data:[{profile_id:'sam',display_name:'Sam',handle:'sammy'},{profile_id:'samantha',display_name:'Samantha',handle:'samantha'},{profile_id:'olivia',display_name:'Olivia',handle:'olivia'},{profile_id:'hidden',display_name:'Sam Guest',handle:'member_12345678'}],error:null};
    }}}});
    for(const term of ['', '   ', '@', ' @@ ']) assert.equal((await friends.searchPotentialFriends(term)).length,0);
    assert.equal(calls.length,0);
    assert.equal((await friends.searchPotentialFriends(' @SaM ')).map((person)=>person.profile_id).join(','),'sam,samantha');
    assert.equal(calls[0],'SaM');
    assert.equal((await friends.searchPotentialFriends('%')).length,0);
  });
  await test('gallery pages beyond the API row cap, batches signatures, and surfaces failures', async () => {
    let rows = Array.from({ length: 20 }, (_, index) => ({ id: String(index), storage_path: `event/${index}.jpg` }));
    let calls = 0; let fail = false;
    const query = { eq: () => query, order: () => query, range: async (start, end) => ({ data: rows.slice(start, end + 1), error: null }), limit: async (count) => ({ data: rows.slice(0, count), error: null }) };
    const client = { from: () => ({ select: () => query }), storage: { from: () => ({ createSignedUrls: async (paths) => { calls++; return fail ? { error: new Error('offline') } : { data: paths.map((path) => ({ path, signedUrl: `https://example.test/${path}` })) }; } }) } };
    const gallery = sourceModule('src/lib/gallery.ts', { './supabase': { supabase: client }, 'expo-file-system': {}, 'expo-media-library/legacy': {}, 'react-native': { Platform: { OS: 'android', Version: 36 } } });
    assert.equal((await gallery.getEventPhotos('event')).length, 20);
    assert.equal(calls, 1);
    rows = Array.from({ length: 850 }, (_, index) => ({ id: String(index), storage_path: `event/${index}.jpg` }));
    assert.equal((await gallery.getEventPhotos('event')).length, 850);
    assert.equal(calls, 10);
    assert.equal((await gallery.getEventPhotos('event', 18)).length, 18);
    assert.equal(calls, 11);
    fail = true;
    await assert.rejects(gallery.getEventPhotos('event'));
  });
  await test('profile activity requests bounded pages', async () => {
    const ranges = [];
    const client = { rpc: () => ({ range: async (start, end) => { ranges.push([start, end]); return { data: [], error: null }; } }) };
    const profileLib = sourceModule('src/lib/profile.ts', { './supabase': { supabase: client }, './network': { withTimeout: (work) => Promise.resolve(work) } });
    await profileLib.getProfileActivity('profile', 'drinks', 50);
    assert.deepEqual(ranges, [[50, 99]]);
  });

  const native = {
    AccessibilityInfo: { isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) }, BackHandler: { addEventListener: () => ({ remove() {} }) }, Keyboard: { dismiss() {}, addListener: () => ({ remove() {} }) },
    StyleSheet: { create: (value) => value, flatten: (style) => Array.isArray(style) ? Object.assign({}, ...style) : style, absoluteFill: {} }, Platform: { OS: 'android' },
    ActivityIndicator: 'ActivityIndicator', View: 'View', Text: 'Text', ScrollView: 'ScrollView', FlatList: ({ data, renderItem, ListHeaderComponent, ListFooterComponent, ListEmptyComponent, ...props }) => React.createElement('FlatList', { ...props, data }, typeof ListHeaderComponent === 'function' ? React.createElement(ListHeaderComponent) : ListHeaderComponent, data.length ? data.map((item, index) => React.createElement(React.Fragment, { key: props.keyExtractor?.(item, index) ?? index }, renderItem({ item, index }))) : (typeof ListEmptyComponent === 'function' ? React.createElement(ListEmptyComponent) : ListEmptyComponent), typeof ListFooterComponent === 'function' ? React.createElement(ListFooterComponent) : ListFooterComponent), Image: 'Image', Pressable: 'Pressable', RefreshControl: 'RefreshControl', KeyboardAvoidingView: 'KeyboardAvoidingView', TextInput: 'TextInput', Modal: ({ visible, children, ...props }) => React.createElement('Modal', { visible, ...props }, visible ? children : null), Alert: { alert() {} },
    useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
    Dimensions: { get: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }), addEventListener: () => ({ remove() {} }) },
    Animated: { createAnimatedComponent: (component) => component, Value: class { interpolate() { return this; } setValue() {} stopAnimation() {} }, View: 'AnimatedView', Text: 'AnimatedText', timing: () => ({ start() {}, stop() {} }), spring: () => ({ start() {}, stop() {} }), sequence: () => ({ start() {}, stop() {} }), parallel: () => ({ start() {}, stop() {} }), loop: () => ({ start() {}, stop() {} }), delay: () => ({ start() {}, stop() {} }),
      // Derived values (the liquid controls combine their thumb position and stretch).
      ...Object.fromEntries(['multiply', 'add', 'subtract', 'divide', 'modulo', 'diffClamp'].map((name) => [name, () => ({ interpolate() { return this; }, setValue() {}, stopAnimation() {} })])) },
    Easing: { bezier: () => 0, out: (v) => v, in: (v) => v, inOut: (v) => v, cubic: 0, quad: 0, linear: 0 }, PanResponder: { create: () => ({ panHandlers: {} }) },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  };
  const theme = { colors: new Proxy({}, { get: () => '#000000' }), fonts: new Proxy({}, { get: () => 'sans' }) };
  const motion = { ...Object.fromEntries(['IconButton', 'SpringPressable', 'WiggleIcon', 'WigglePressable', 'Entrance'].map((key) => [key, key])), Boop: ({ children }) => children ?? null };
  const net = sourceModule('src/lib/network.ts', {}, fastClock);
  // The built-in "drink2 default" preset (and its helpers) are plain data, so fixtures share the real ones.
  const stockPresetsLib = sourceModule('src/lib/stockPresets.ts', { './supabase': {} });
  const common = {
    '../lib/bartenderRounds': { getBartenderRound: async () => null, getActiveBartenderRound: async () => null, roundIsOpen: () => false },
    '../lib/stockPresets': { ...stockPresetsLib, getStockPresets: async () => [], presetChoices: () => [], presetFromStock: () => [] },
    './supabase': {},
    './AnimatedDecisionRow': { AnimatedDecisionRow: ({ onDecision, children }) => children((accept) => { void onDecision(accept, async () => {}); }, false) },
    '../lib/stockAutomation': { getStockSettings: async () => ({ auto_quantity: false, consumption_rate: 1 }) },
    '../components/CountUp': { CountUp: ({ value, style }) => React.createElement('Text', { style }, String(value).padStart(2, '0')) },
    'expo-image': { Image: 'Image' },
    './Motion': motion,
    '../lib/eventStats': { getEventFunStats: async () => { throw new Error('Stats not configured in this fixture'); }, statNumber: (value) => String(value) },
    // Every SVG element renders as a host node named after it (Polygon, RadialGradient, ...), so new art never breaks fixtures.
    'react-native-svg': new Proxy({ __esModule: true, default: 'Svg' }, { get: (target, key) => key in target ? target[key] : typeof key === 'string' && /^[A-Z]/.test(key) ? key : undefined }),
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'), 'react-native': native,
    '@react-navigation/native': { useFocusEffect: (callback) => React.useEffect(callback, [callback]) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
    '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-haptics': { selectionAsync: async () => {}, impactAsync: async () => {}, ImpactFeedbackStyle: { Medium: 2 } }, 'expo-image-picker': {}, 'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '../theme': theme, '../components/Motion': motion, '../lib/notifications': {}, '../lib/sounds': {}, '../lib/errors': { errorText: (error) => error?.message ?? 'Failed' }, '../lib/network': net,
    '../lib/rank': sourceModule('src/lib/rank.ts'),
    '../components/LoadFailure': { LoadFailure: ({ onRetry }) => React.createElement('RetryScreen', { onRetry }) },
    '../lib/preferences': { getPreferences: () => ({ runner_mode: false }) },
    '../lib/refresh': sourceModule('src/lib/refresh.ts'),
    '../lib/eventAccess': { getMyEventAccess: async () => null },
    '../lib/orderMemory': { ...sourceModule('src/lib/orderMemory.ts', { '@react-native-async-storage/async-storage': {}, './supabase': {} }), useOrderMemory: () => ({ view: 'grid', pins: [], ready: true, setView: async () => {}, togglePin: async () => {} }) },
    '../components/OrdersViewSlider': { OrdersViewSlider: 'OrdersViewSlider' },
    '../components/RecentOrders': { RecentOrders: () => null },
    '../components/EventPosts': { EventPosts: () => null },
    // Event music (native media session + animations) is exercised on device and in its database tests.
    '../components/EventMusicPlayer': { EventMusicPlayer: () => null },
    '../components/ProfileFlag': { ProfileFlag: () => null, FlagImage: () => null, RevealFlag: () => null },
    '../components/LiquidSegmentedControl': { LiquidSegmentedControl: 'LiquidSegmentedControl' },
    '../components/LiquidSegmented': { LiquidSegmented: 'LiquidSegmented' },
    '../components/ProfileReveal': { SmoothReveal: ({ children }) => children ?? null, useProgressFill: () => ({}), VerifiedBadgeReveal: () => null },
    '../lib/eventMusic': { stopMusicShare: async () => {}, resumeMusicShare: async () => {}, canShareMusic: () => false, musicSharingOn: async () => false, setMusicSharing: async () => {}, openMusicAccessSettings: async () => false },
    './RecentOrders': { RecentOrders: () => null, recentOrderKey: (order) => JSON.stringify(order) },
  };
  const profile = { id: 'profile1', display_name: 'Drew', handle: 'drew', is_elite: true };
  await test('people search keeps its input mounted, ignores older queries, and retries failures honestly', async () => {
    const pending={};const searchCalls=[];let fail=true;
    const person=(name)=>({profile_id:name.toLowerCase(),display_name:name,handle:name.toLowerCase(),avatar_url:null,friendship_id:null,friendship_status:null,requested_by:null});
    const { FriendsScreen }=sourceModule('src/screens/FriendsScreen.tsx',{...common,
      '../lib/supabase':{supabase:null,getSessionUser:async()=>({data:{user:{id:'viewer'}}})},
      '../components/VerifiedBadge': { VerifiedBadge: 'VerifiedBadge' },
      '../lib/profile':{},'../lib/friends':{
        getFriends:async()=>[person('James'),person('Alex')],
        getPendingFriendRequests:async()=>[],
        getVerifiedProfileIds:async(people)=>new Set(people.map(p=>p.profile_id).filter(id=>['james','olivia'].includes(id))),
        searchPotentialFriends:(term)=>{
        searchCalls.push(term);
        if(!term)return Promise.resolve([person('Sam'),person('Olivia')]);
        if(term==='retry')return fail?Promise.reject(new Error('offline')):Promise.resolve([]);
        return new Promise((resolve)=>{pending[term]=resolve;});
      }},
    },fastClock);
    let tree;
    await act(async()=>{tree=create(React.createElement(FriendsScreen,{navigation:{},route:{params:{}}}));});
    assert.ok(tree.root.findAllByProps({ accessibilityLabel: 'James, verified' }).length);
    assert.equal(tree.root.findAllByProps({ accessibilityLabel: 'Alex, verified' }).length,0);
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Add friends'}).props.onPress());
    await act(async()=>pause(8));
    assert.equal(searchCalls.length,0);
    const input=tree.root.findByType('TextInput');
    await act(async()=>input.props.onChangeText('sam'));await act(async()=>pause(8));
    await act(async()=>input.props.onChangeText('olivia'));await act(async()=>pause(8));
    await act(async()=>pending.olivia([person('Olivia')]));
    await act(async()=>pending.sam([person('Sam')]));
    const text=()=>tree.root.findAllByType('Text').flatMap((node)=>node.children).filter((value)=>typeof value==='string');
    assert.ok(text().includes('Olivia'));assert.equal(text().includes('Sam'),false);
    assert.ok(tree.root.findAllByProps({ accessibilityLabel: 'Olivia, verified' }).length);
    assert.equal(tree.root.findByType('TextInput'),input);
    const beforeClear=searchCalls.length;
    await act(async()=>input.props.onChangeText('  '));await act(async()=>pause(8));
    assert.equal(searchCalls.length,beforeClear);assert.equal(text().includes('Olivia'),false);assert.equal(text().includes('Sam'),false);
    await act(async()=>input.props.onChangeText('retry'));await act(async()=>pause(8));
    assert.ok(text().includes('Couldn’t search. Tap to retry.'));assert.equal(text().includes('No matching profiles.'),false);
    fail=false;
    const retry=tree.root.findAllByType('Pressable').find((node)=>node.findAllByType('Text').some((item)=>item.children.includes('Couldn’t search. Tap to retry.')));
    await act(async()=>retry.props.onPress());await act(async()=>pause(8));
    assert.ok(text().includes('No matching profiles.'));assert.equal(tree.root.findByType('TextInput'),input);
    await act(async()=>tree.unmount());
  });
  await test('Home friend requests accept with a tick, decline with X, keep failures, and ignore stale reads', async () => {
    let rows=Array.from({length:4},(_,i)=>({friendship_id:`friendship${i}`,profile_id:`profile${i}`,display_name:`Person ${i}`,avatar_url:null}));
    let foreground,holdRead=false,finishRead,finishResponse,fail=false;
    const calls=[],alerts=[],profiles=[]; let all=0;
    const { HomeFriendRequests }=sourceModule('src/components/HomeFriendRequests.tsx',{...common,
      '../lib/refresh':sourceModule('src/lib/refresh.ts',{},fastClock),
      'react-native':{...native,Alert:{alert:(...args)=>alerts.push(args)},AppState:{currentState:'active',addEventListener:(_,callback)=>{foreground=callback;return {remove(){}};}}},
      '../lib/supabase':{supabase:null,getSessionUser:async()=>({data:{user:{id:'viewer'}}})},
      '../lib/friends':{
        getPendingFriendRequests:async()=>holdRead?new Promise((resolve)=>{finishRead=resolve;}):rows,
        respondFriendRequest:(id,accept)=>{calls.push([id,accept]);if(fail)return Promise.reject(new Error('offline'));if(calls.length===1)return new Promise((resolve)=>{finishResponse=resolve;});rows=rows.filter((row)=>row.friendship_id!==id);return Promise.resolve({friendship_status:'accepted'});},
      },
    },fastClock);
    let tree;
    await act(async()=>{tree=create(React.createElement(HomeFriendRequests,{onProfile:(id)=>profiles.push(id),onAll:()=>all++}));});
    const button=(label)=>tree.root.findAllByType('Pressable').find((node)=>node.props.accessibilityLabel===label);
    assert.equal(tree.root.findAllByType('Pressable').filter((node)=>node.props.accessibilityLabel?.startsWith('Accept friend')).length,3);
    await act(async()=>button("View Person 0's profile").props.onPress());assert.equal(profiles[0],'profile0');
    const more=tree.root.findAllByType('Pressable').find((node)=>node.findAllByType('Text').some((text)=>text.children.join('')==='View all 4 requests'));
    await act(async()=>more.props.onPress());assert.equal(all,0);assert.ok(button('Accept friend request from Person 3'));
    holdRead=true;await act(async()=>{foreground('active');await pause(8);});assert.equal(typeof finishRead,'function');
    const decline=button('Decline friend request from Person 0');
    await act(async()=>{decline.props.onPress();decline.props.onPress();});assert.deepEqual(calls,[['friendship0',false]]);
    const stale=rows;rows=rows.slice(1);
    await act(async()=>{finishResponse({friendship_status:'declined'});await pause(1);});
    holdRead=false;await act(async()=>{finishRead(stale);await pause(10);});
    assert.equal(Boolean(button('Decline friend request from Person 0')),false);
    fail=true;await act(async()=>button('Accept friend request from Person 1').props.onPress());
    assert.equal(alerts.length,1);assert.ok(button('Accept friend request from Person 1'));
    fail=false;await act(async()=>button('Accept friend request from Person 1').props.onPress());
    assert.equal(calls.at(-1)[1],true);assert.equal(Boolean(button('Accept friend request from Person 1')),false);
    await act(async()=>tree.unmount());
  });
  await test('podium profile taps use account IDs and never mistake an event roster ID for a profile', async () => {
    const opened=[];
    const { PodiumColumn }=sourceModule('src/screens/EventDetailsScreen.tsx',{...common,
      'expo-image':{Image:'Image'},'react-native-qrcode-svg':'QRCode','../components/Bottle':{Bottle:'Bottle'},'../components/IceBag':{IceBag:'IceBag'},'../components/InvitePoster':{InvitePoster:'InvitePoster'},'../components/ManualOrderSheet':{ManualOrderSheet:'ManualOrderSheet'},
      '../lib/supabase':{supabase:null},'../lib/bar':bar,'../lib/drinks':{},'../lib/events':{},'../lib/gallery':{},'../lib/invites':{},
    },{__testExports:['PodiumColumn']});
    const person={id:'roster-id',profileId:'account-id',name:'Drew',serves:12,place:1,avatarUrl:null};
    let tree;
    await act(async()=>{tree=create(React.createElement(PodiumColumn,{person,tier:0,onProfile:(id)=>opened.push(id)}));});
    await act(async()=>tree.root.findByType('Pressable').props.onPress());assert.equal(opened[0],'account-id');
    await act(async()=>tree.update(React.createElement(PodiumColumn,{person:{...person,profileId:null},tier:0,onProfile:(id)=>opened.push(id)})));
    assert.equal(tree.root.findByType('Pressable').props.disabled,true);
    tree.root.findByType('Pressable').props.onPress();assert.equal(opened.length,1);
    await act(async()=>tree.unmount());
  });
  await test('liquid controls ignore vertical scrolling, settle cancelled drags, and respect disabled and reduced motion', async () => {
    const choices = []; const animations = []; let gestures; let reduced = false;
    class Value { constructor(value) { this.value = value; } interpolate() { return 0; } setValue(value) { this.value = value; } stopAnimation(done) { done?.(this.value); } }
    const { LiquidSegmentedControl } = sourceModule('src/components/LiquidSegmentedControl.tsx', { ...common,
      '../lib/motionPreferences': { useReducedMotion: () => reduced },
      'react-native': { ...native, PanResponder: { create: (handlers) => { gestures = handlers; return { panHandlers: {} }; } }, Animated: { ...native.Animated, Value, multiply: () => new Value(0), add: () => new Value(0), subtract: () => new Value(0), parallel: (items) => ({ start(done) { items.forEach((item) => item.start()); done?.({ finished: true }); }, stop() {} }), sequence: (items) => ({ start(done) { items.forEach((item) => item.start()); done?.({ finished: true }); }, stop() {} }), divide: () => new Value(0), modulo: () => new Value(0), diffClamp: () => new Value(0), spring: (value, config) => { animations.push(config); return { start() { value.setValue(config.toValue); }, stop() {} }; }, timing: (value, config) => { animations.push(config); return { start() { value.setValue(config.toValue); }, stop() {} }; } } },
    });
    const props = { accessibilityLabel:'Layout', options:[{value:'grid',label:'Tiles'},{value:'list',label:'Single'}], value:'grid', onChange:(value)=>choices.push(value) };
    let tree;
    await act(async()=>{ tree=create(React.createElement(LiquidSegmentedControl,props)); });
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Layout'}).findByType('View').props.onLayout({nativeEvent:{layout:{width:88}}}));
    assert.equal(gestures.onMoveShouldSetPanResponder(null,{dx:2,dy:20}),false);
    assert.equal(gestures.onMoveShouldSetPanResponder(null,{dx:28,dy:2}),true);
    gestures.onPanResponderGrant(); gestures.onPanResponderMove(null,{dx:1000,dy:0}); gestures.onPanResponderTerminate();
    assert.deepEqual(choices,[]);
    gestures.onPanResponderGrant(); gestures.onPanResponderRelease(null,{dx:1000,dy:0});
    assert.deepEqual(choices,['list']);
    await act(async()=>tree.update(React.createElement(LiquidSegmentedControl,{...props,value:'list'})));
    // The thumb travels on a native-driven liquid spring (not a fixed-duration tween).
    assert.ok(animations.some((config)=>config.toValue===1&&config.stiffness>0&&config.useNativeDriver));
    await act(async()=>tree.update(React.createElement(LiquidSegmentedControl,{...props,disabled:true})));
    assert.equal(gestures.onMoveShouldSetPanResponder(null,{dx:28,dy:2}),false);
    tree.root.findAllByType('Pressable')[1].props.onPress(); assert.equal(choices.length,1);
    reduced=true; animations.length=0;
    await act(async()=>tree.update(React.createElement(LiquidSegmentedControl,{...props,value:'list'})));
    assert.equal(animations.length,0);
    await act(async()=>tree.unmount());
  });
  await test('native action sheets dismiss before opening the next action and never run a cancelled action', async () => {
    for (const platform of ['ios','android']) {
      let chosen=0, closed=0;
      const { NativeActionSheet }=sourceModule('src/components/NativeActionSheet.tsx',{...common,'react-native':{...native,Platform:{OS:platform},Animated:{...native.Animated,parallel:()=>({start:(done)=>done?.({finished:true}),stop(){}})}}},fastClock);
      let tree;
      const props={visible:true,title:'Your profile',actions:[{label:'Change role',icon:'person-outline',onPress:()=>chosen++}],onClose:()=>closed++};
      await act(async()=>{tree=create(React.createElement(NativeActionSheet,props));});
      assert.equal(tree.root.findByType('Modal').props.animationType,'none');
      const button=tree.root.findAllByType('Pressable').find((node)=>node.findAllByType('Text').some((text)=>text.children.includes('Change role')));
      await act(async()=>{button.props.onPress();button.props.onPress();});
      assert.equal(closed,1);
      await act(async()=>tree.update(React.createElement(NativeActionSheet,{...props,visible:false})));
      if(platform==='ios') { assert.equal(chosen,0); await act(async()=>tree.root.findByType('Modal').props.onDismiss()); }
      else await act(async()=>pause(10));
      assert.equal(chosen,1);
      await act(async()=>tree.root.findByType('Modal').props.onDismiss()); assert.equal(chosen,1);
      await act(async()=>tree.root.findByType('Modal').props.onRequestClose());
      await act(async()=>tree.root.findByType('Modal').props.onDismiss()); assert.equal(chosen,1);
      await act(async()=>tree.unmount());
    }
  });
  await test('orders change between tiles and single rows without remounting the toggle or losing tickets', async () => {
    let mounts=0,unmounts=0;const entrances=[];
    function Slider(props) { React.useEffect(()=>{mounts++;return()=>unmounts++;},[]);return React.createElement('Slider',props); }
    const { OrdersTab }=sourceModule('src/screens/EventDetailsScreen.tsx',{...common,
      'react-native':{...native,Animated:{...native.Animated,timing:(_value,config)=>{entrances.push(config);return {start(){},stop(){}};}}},
      'expo-image':{Image:'Image'},'react-native-qrcode-svg':'QRCode',
      '../components/Bottle':{Bottle:'Bottle'},'../components/IceBag':{IceBag:'IceBag'},'../components/InvitePoster':{InvitePoster:'InvitePoster'},'../components/ManualOrderSheet':{ManualOrderSheet:'ManualOrderSheet'},
      '../components/OrdersViewSlider':{OrdersViewSlider:Slider},
      '../lib/orderMemory':{useOrderMemory:()=>{const [view,setView]=React.useState('grid');return {view,ready:true,setView:async(next)=>setView(next)};}},
      '../lib/supabase':{supabase:null},'../lib/bar':bar,'../lib/drinks':{manualServeDetails:()=>null,orderNote:()=>''},'../lib/events':{},'../lib/gallery':{},'../lib/invites':{},
    },{__testExports:['OrdersTab']});
    const requests=Array.from({length:3},(_,index)=>({request_id:String(index),request_status:'assigned',drink_name:'Coke',requester_name:'Guest',created_at:new Date().toISOString()}));
    const props={showOrders:true,header:React.createElement('EventHeader'),children:null,dashboard:{viewer_role:'host',can_manage:true},event:{status:'live'},requests,onServeStart(){},onServeEnd(){}};
    let tree;
    await act(async()=>{tree=create(React.createElement(OrdersTab,props));});
    const list=()=>tree.root.findByType('FlatList');
    assert.equal(list().props.data.length,1); assert.equal(list().props.data[0].length,3);
    await act(async()=>tree.root.findByType('Slider').props.onChange('list'));
    assert.equal(list().props.data.length,3); assert.equal(mounts,1); assert.equal(unmounts,0);
    await act(async()=>tree.root.findByType('Slider').props.onChange('grid'));
    assert.equal(list().props.data.flat().map((request)=>request.request_id).join(','),'0,1,2');
    assert.equal(mounts,1); assert.equal(list().props.windowSize,5); assert.equal(list().props.maxToRenderPerBatch,8);
    assert.ok(entrances.some((config)=>config.toValue===1&&config.duration===380&&config.useNativeDriver));
    const busyQueue = Array.from({ length: 43 }, (_, index) => ({ ...requests[0], request_id: String(index) }));
    await act(async () => tree.update(React.createElement(OrdersTab, { ...props, requests: busyQueue })));
    assert.equal(list().props.data[0].length, 20);
    const clearState = () => tree.root.findAll(node => node.type?.name === 'AnimatedDisclosure')[0].props.open;
    assert.equal(clearState(), false);
    await act(async () => list().props.onEndReached());
    await act(async () => list().props.onEndReached());
    assert.equal(list().props.data[0].at(-1).request_id, '42');
    await act(async()=>tree.update(React.createElement(OrdersTab,{...props,requests:[]})));
    assert.equal(clearState(), true);
    const empty=tree.root.findAllByType('AnimatedView').find((node)=>[].concat(node.props.style).some((style)=>style?.marginHorizontal===24)&&node.findAllByType('Text').some((text)=>text.children.includes('All clear')));
    assert.ok(empty);assert.equal(mounts,1);
    await act(async()=>tree.unmount()); assert.equal(unmounts,1);
  });
  await test('the optional account prompt uses one dismissible native dialog and remembers dismissal', async () => {
    const alerts = []; const saved = new Map(); let signups = 0;
    const { AccountPrompt } = sourceModule('src/components/AccountPrompt.tsx', { ...common,
      'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } },
      '@react-native-async-storage/async-storage': { getItem: async () => null, setItem: async (key, value) => saved.set(key,value) },
    }, fastClock);
    let tree;
    const props = { userId: 'guest', enabled: true, onSignIn() {}, onSignUp: () => signups++ };
    await act(async () => { tree = create(React.createElement(AccountPrompt, props)); });
    await act(async () => { await pause(25); });
    assert.equal(alerts.length, 1); assert.equal(alerts[0][2].length, 3); assert.equal(alerts[0][3].cancelable, true);
    await act(async () => tree.update(React.createElement(AccountPrompt, {...props, onSignUp: () => signups++})));
    assert.equal(alerts.length, 1);
    await act(async () => alerts[0][2].find((b) => b.text === 'Create account').onPress());
    assert.equal(signups, 1); assert.ok(Number([...saved.values()][0]) > Date.now());
    await act(async () => tree.unmount());
  });
  await test('native update dialogs remember Later and keep critical failures available for retry', async () => {
    for (const critical of [false,true]) {
      const alerts=[]; const writes=[];
      const { AppUpdatePrompt }=sourceModule('src/components/AppUpdatePrompt.tsx',{...common,
        'react-native':{...native,Alert:{alert:(...args)=>alerts.push(args)},Linking:{openURL:async()=>{throw new Error('offline')}}},
        'expo-application':{nativeBuildVersion:'1'},'expo-updates':{isEnabled:false,useUpdates:()=>({isUpdatePending:false})},
        '@react-native-async-storage/async-storage':{getItem:async()=>null,setItem:async(...args)=>writes.push(args)},
        '../lib/supabase':{supabase:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:{},error:null})})})})}},
        '../lib/appUpdates':{availableStoreUpdate:()=>({latest_build:90,critical,message:'A new version is ready.',store_url:'https://play.google.com/store/apps/details?id=com.drink2.mobile'}),releaseNotesOf:()=>null},
        '../lib/notifications':{showUpdateNotification:async()=>{}},
        '../lib/playUpdates':{checkPlayUpdate:async()=>null,openPlayStore:async()=>{throw new Error('offline')},PLAY_STORE_URL:'https://play.google.com/store/apps/details?id=com.drink2.mobile'},
        '../lib/updateAvailability':{isOtaUpdateSuppressed:async()=>false,publishAvailableUpdate:()=>{},recordOtaUpdateFailure:async()=>false},
        './ReleaseNotesSheet':{ReleaseNotesSheet:()=>null},
      },{__DEV__:false});
      let tree; await act(async()=>{tree=create(React.createElement(AppUpdatePrompt,{enabled:true}))});
      assert.equal(alerts.length,1);assert.equal(alerts[0][3].cancelable,!critical);
      assert.equal(alerts[0][2].length,critical?1:2);
      if(critical){
        await act(async()=>alerts[0][2][0].onPress());
        assert.equal(alerts.length,2);assert.equal(alerts[1][0],'Could not update');
        assert.equal(alerts[1][3].cancelable,false);assert.equal(alerts[1][2][0].text,'Try again');
      }else{
        await act(async()=>alerts[0][2].find(b=>b.text==='Later').onPress());
        assert.equal(writes.length,1);assert.match(writes[0][0],/update-dismissed/);
      }
      await act(async()=>tree.unmount());
    }
  });
  await test('re-entry approval uses three native actions including ban, and sends the chosen decision', async () => {
    const alerts = []; const decisions = [];
    const { EventAccessPrompts } = sourceModule('src/components/EventAccessPrompts.tsx', { ...common,
      'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } },
      '../lib/supabase': { supabase: null },
      '../lib/eventAccess': { getEventPrompts: async () => [{ id:'join',created_at:'now',kind:'join',name:'Guest',event_title:'Night',event_id:'event' }], respondEventRequest: async (...args) => decisions.push(args) },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(EventAccessPrompts, {userId:'host',enabled:true,onRemoved(){}})); });
    assert.equal(alerts.length,1); assert.equal(alerts[0][2].length,3);
    assert.ok(alerts[0][2].some((b) => b.text === 'Ban from event'));
    await act(async () => alerts[0][2].find((b) => b.text === 'Approve').onPress());
    assert.deepEqual(decisions[0],['join','join','approve']);
    await act(async () => tree.unmount());
  });
  await test('shared event midnight handles summer time, fractional offsets and the catch-up window', async () => {
    const clock = sourceModule('src/lib/eventClock.ts', { './supabase': {} });
    for (const [zone, expected] of [
      ['Pacific/Auckland', '2026-12-31T11:00:00.000Z'], ['America/New_York', '2027-01-01T05:00:00.000Z'],
      ['Asia/Kathmandu', '2026-12-31T18:15:00.000Z'], ['Australia/Lord_Howe', '2026-12-31T13:00:00.000Z'],
    ]) {
      const midnight = clock.newYearMidnight(2027, zone);
      assert.equal(new Date(midnight).toISOString(), expected);
      assert.equal(clock.newYearMoment(midnight - 1, zone).celebrate, false);
      assert.equal(clock.newYearMoment(midnight - 1, zone).nextCheckMs, 1);
      assert.equal(clock.newYearMoment(midnight, zone).celebrate, true);
      assert.equal(clock.newYearMoment(midnight + 899999, zone).celebrate, true);
      assert.equal(clock.newYearMoment(midnight + 900000, zone).celebrate, false);
    }
    const canonical = { celebration_at: '2027-01-01T05:00:00Z', celebration_year: 2027, time_zone: 'Pacific/Auckland' };
    assert.equal(clock.eventNewYearMoment(canonical, Date.parse(canonical.celebration_at)).celebrate, true);
    assert.equal(clock.eventNewYearMoment(canonical, Date.parse('2026-12-31T11:00:00Z')).celebrate, false);
  });
  await test('event stats preserve unknown nutrition and fail on missing, invalid or offline data', async () => {
    let row = { total_served: '4', sugar_grams: null, sugar_unknown: '4', volume_ml: '1000', cup_stack_metres: '0.36', bathtub_count: '0.0066667' };
    let error = null;
    const stats = sourceModule('src/lib/eventStats.ts', { './supabase': { supabase: { rpc: async (name, args) => { assert.equal(name, 'get_event_fun_stats'); assert.equal(args.target_event_id, 'event'); return { data: [row], error }; } } } });
    assert.equal((await stats.getEventFunStats('event')).sugar_grams, null);
    assert.equal((await stats.getEventFunStats('event')).total_served, 4);
    row.volume_ml = -1;
    await assert.rejects(stats.getEventFunStats('event'), /could not be read/);
    row = null;
    await assert.rejects(stats.getEventFunStats('event'), /unavailable/);
    error = new Error('offline');
    await assert.rejects(stats.getEventFunStats('event'), /offline/);
  });
  await test('stock rows keep their order and show zero lit bars when a bottle runs out', async () => {
    const barRows = [
      { id: 'bourbon', kind: 'alcohol', item_key: 'bourbon', name: 'Bourbon', available: true, quantity: 1 },
      { id: 'vodka', kind: 'alcohol', item_key: 'vodka', name: 'Vodka', available: true, quantity: 1 },
    ];
    const { StockTab } = sourceModule('src/screens/EventDetailsScreen.tsx', {
      ...common,
      'react-native-qrcode-svg': 'QRCode',
      '../lib/bar': bar, '../lib/supabase': { supabase: null }, '../lib/gallery': {}, '../lib/drinks': {}, '../lib/events': {}, '../lib/invites': {},
      '../components/Bottle': { Bottle: 'Bottle' }, '../components/IceBag': {}, '../components/InvitePoster': {}, '../components/ManualOrderSheet': {},
    }, { __testExports: ['StockTab'] });
    const props = { eventId: 'e', menu: { mixers: [], waters: [], cocktails: [] }, settings: { auto_quantity: false }, onCommit() {} };
    let tree;
    await act(async () => { tree = create(React.createElement(StockTab, { ...props, bar: barRows })); });
    const meters = () => tree.root.findAllByType('View').filter(node => node.props.accessibilityLabel === 'How full it is');
    const order = () => tree.root.findAllByType('Text').flatMap(node => node.children).filter(text => text === 'Bourbon' || text === 'Vodka').join(',');
    const initialOrder = order();
    const depleted = initialOrder.split(',')[0];
    await act(async () => tree.update(React.createElement(StockTab, {
      ...props, bar: barRows.map(row => row.name === depleted ? { ...row, quantity: 0 } : row),
    })));
    assert.equal(order(), initialOrder);
    assert.equal(meters().length, 2);
    assert.equal(meters()[0].props.accessibilityValue.now, 0);
    assert.equal(meters()[0].findAllByType('View').filter(node => Array.isArray(node.props.style) && node.props.style[1] === false).length, 10);
    await act(async () => tree.unmount());
  });
  await test('New Year opens at server midnight, closes, and stays dismissed across remounts', async () => {
    const storage = new Map(); const visibility = []; const midnight = Date.parse('2027-01-01T05:00:00Z');
    const clockLib = sourceModule('src/lib/eventClock.ts', { './supabase': {} });
    const { NewYearCelebration } = sourceModule('src/components/NewYearCelebration.tsx', { ...common,
      'expo-status-bar': { StatusBar: 'StatusBar' },
      'expo-haptics': { notificationAsync: async () => {}, NotificationFeedbackType: { Success: 1 } },
      '@react-native-async-storage/async-storage': { getItem: async (key) => storage.get(key) ?? null, setItem: async (key, value) => storage.set(key, value) },
      '../lib/eventClock': { ...clockLib, getEventClock: async () => ({ event_id: 'event', event_title: 'Night', time_zone: 'America/New_York', starts_at: new Date(midnight - 1000).toISOString(), server_time: new Date(midnight - 25).toISOString(), celebration_at: new Date(midnight).toISOString(), celebration_year: 2027 }) },
    }, { performance: globalThis.performance });
    let tree;
    const props = { userId: 'guest', eventId: 'event', enabled: true, onVisibleChange: (v) => visibility.push(v) };
    await act(async () => { tree = create(React.createElement(NewYearCelebration, props)); });
    assert.equal(tree.root.findAllByType('Pressable').length, 0);
    await act(async () => { await pause(45); });
    assert.ok(visibility.includes(true));
    const close = tree.root.findByProps({ accessibilityLabel: 'Close New Year celebration' });
    await act(async () => { close.props.onPress(); });
    assert.equal(tree.root.findAll(node => node.type?.name === 'SmoothModal')[0].props.visible, false);
    assert.equal(storage.size, 1);
    await act(async () => { tree.unmount(); tree = create(React.createElement(NewYearCelebration, props)); });
    await act(async () => { await pause(45); });
    assert.equal(tree.root.findAllByType('Pressable').length, 0);
    await act(async () => tree.unmount());
  });
  await test('pickup and delivery choices are sent with stable retry keys', async () => {
    const stock = [{ kind: 'alcohol', item_key: 'beer', name: 'Beer', available: true, quantity: 2 }];
    const sent = []; let keys = 0;
    const { DrinkRequestScreen } = sourceModule('src/screens/DrinkRequestScreen.tsx', { ...common,
      '../lib/supabase': { supabase: null }, '../lib/events': { getGuestFullMenu: async () => false },
      '../lib/bar': { ...bar, getCachedEventBar: () => stock, getEventBar: async () => stock },
      '../lib/drinks': { getSavedDrinks: async () => [], getMyRecentDrinks: async () => [], newOrderKey: () => `order-${++keys}`, createDrinkRequest: async (_event, order) => { sent.push(order); throw new Error('lost response'); } },
      '../components/DrinkGlass': { DrinkGlass: 'DrinkGlass' }, '../components/OptionDrum': { OptionDrum: 'OptionDrum' },
      'expo-haptics': { selectionAsync: async () => {}, notificationAsync: async () => {}, NotificationFeedbackType: { Success: 1 } },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(DrinkRequestScreen, { navigation: {}, route: { params: { eventId: 'event', eventTitle: 'Night', fullMenu: false } } })); });
    // Nothing is picked by default: choose the drink first.
    await act(async () => tree.root.findAll((n) => n.props.label === 'Beer' && typeof n.props.onPress === 'function')[0].props.onPress());
    const pick = () => tree.root.findAllByType('Pressable').find((n) => n.props.accessibilityLabel === 'I’ll pick it up');
    await act(async () => tree.root.findAllByType('Pressable').find((n) => n.props.accessibilityLabel === 'Customise drink').props.onPress());
    assert.equal(pick().props.accessibilityState.selected, false);
    assert.equal(tree.root.findAllByType('Pressable').find((n) => n.props.accessibilityLabel === 'Bring it to me').props.accessibilityState.selected, true);
    await act(async () => pick().props.onPress()); assert.equal(pick().props.accessibilityState.selected, true);
    await act(async () => pick().props.onPress());
    const send = () => tree.root.findAllByType('Pressable').find((n) => n.props.accessibilityLabel === 'Send order');
    await act(async () => send().props.onPress());
    await act(async () => send().props.onPress());
    assert.equal(sent.length, 2); assert.equal(sent[0].fulfilmentMode, 'pickup');
    assert.equal(sent[0].clientOrderKey, sent[1].clientOrderKey);
    await act(async () => tree.root.findAllByType('Pressable').find((n) => n.props.accessibilityLabel === 'Bring it to me').props.onPress());
    await act(async () => send().props.onPress());
    assert.equal(sent[2].fulfilmentMode, 'delivery'); assert.notEqual(sent[2].clientOrderKey, sent[0].clientOrderKey);
    await act(async () => tree.unmount());
  });
  await test('ready pickups show a collection action and cannot be cancelled', async () => {
    const { OrderCard } = sourceModule('src/screens/EventDetailsScreen.tsx', { ...common,
      '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-image': { Image: 'Image' }, 'react-native-qrcode-svg': 'QRCode',
      '../components/Bottle': {}, '../components/IceBag': {}, '../components/InvitePoster': {}, '../components/ManualOrderSheet': {},
      '../lib/supabase': { supabase: null }, '../lib/bar': bar, '../lib/drinks': { manualServeDetails: () => null, orderNote: () => '' }, '../lib/gallery': {}, '../lib/invites': {}, '../lib/events': { EVENT_TYPES: [] },
    }, { __testExports: ['OrderCard'] });
    const props = { guest: false, canComplete: true, compact: true, index: 0, request: { drink_name: 'Coke', mixer: 'Coke', strength: 'none', fulfilment_mode: 'pickup', request_status: 'assigned', requester_name: 'Guest', created_at: new Date().toISOString() } };
    let tree;
    await act(async () => { tree = create(React.createElement(OrderCard, props)); });
    let text = tree.root.findAllByType('Text').flatMap((n) => n.children);
    assert.ok(text.includes('PICK UP')); assert.ok(text.includes('Mark as ready'));
    await act(async () => tree.update(React.createElement(OrderCard, { ...props, guest: true, request: { ...props.request, request_status: 'completed' } })));
    text = tree.root.findAllByType('Text').flatMap((n) => n.children);
    assert.ok(text.some((s) => typeof s === 'string' && /^ready to collect$/i.test(s))); assert.equal(text.includes('Cancel this order'), false);
    assert.equal(text.some((s) => typeof s === 'string' && /collected/i.test(s)), false);
    await act(async () => tree.unmount());
  });
  await test('bartender beer selection skips mixing and queues no mixer or dilution', async () => {
    const stock = [{ kind: 'alcohol', item_key: 'beer', name: 'Beer', available: true, quantity: 2 }];
    let queued;
    const { ManualOrderSheet } = sourceModule('src/components/ManualOrderSheet.tsx', { ...common,
      'react-native': { ...native, useWindowDimensions: () => ({ width: 390, height: 844 }), Keyboard: { dismiss() {} } },
      './Motion': motion, './useKeyboardInset': { useKeyboardInset: () => 0 },
      '../lib/supabase': { supabase: null }, '../lib/bar': { ...bar, getEventBar: async () => stock },
      '../lib/drinks': { newOrderKey: () => 'qa-order-key', getMyRecentDrinks: async () => [], createDrinkRequest: async (_eventId, order) => { queued = order; throw new Error('stop after capture'); } },
      'expo-haptics': { impactAsync: async () => {}, ImpactFeedbackStyle: { Light: 1, Medium: 2 } },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(ManualOrderSheet, { eventId: 'event', initialStock: stock, requests: [], unrestricted: false, visible: true, onClose() {}, onCreated() {} })); });
    await settleManualSheet(tree);
    await act(async () => tree.root.findAll((node) => node.props.label === 'Beer' && typeof node.props.onPress === 'function')[0].props.onPress());
    await act(async () => tree.root.findAllByType('TextInput').find((node) => node.props.placeholder === 'Name or @handle').props.onChangeText('Guest'));
    const queue = tree.root.findAllByType('SpringPressable').find((node) => node.findAllByType('Text').some((text) => text.children.join('') === 'Add order for Guest'));
    await act(async () => queue.props.onPress());
    assert.equal(queued.name, 'Beer'); assert.equal(queued.mixer, null); assert.equal(queued.serve.ratio, '1:0');
    await act(async () => tree.unmount());
  });
  await test('beer skips mixer and strength steps and saves a standalone drink', async () => {
    const stock = [{ kind: 'alcohol', item_key: 'beer', name: 'Beer', available: true, quantity: 2 }];
    let saved;
    const { DrinkRequestScreen } = sourceModule('src/screens/DrinkRequestScreen.tsx', { ...common,
      '../lib/supabase': { supabase: null }, '../lib/events': { getGuestFullMenu: async () => false },
      '../lib/bar': { ...bar, getCachedEventBar: () => stock, getEventBar: async () => stock },
      '../lib/drinks': { getSavedDrinks: async () => [], getMyRecentDrinks: async () => [], saveDrink: async (drink) => { saved = drink; return { id: 'saved', ...drink }; } },
      '../components/DrinkGlass': { DrinkGlass: 'DrinkGlass' }, '../components/OptionDrum': { OptionDrum: 'OptionDrum' },
      'expo-haptics': { selectionAsync: async () => {}, notificationAsync: async () => {}, NotificationFeedbackType: { Success: 1 } },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(DrinkRequestScreen, { navigation: {}, route: { params: { eventId: 'event', eventTitle: 'Night', fullMenu: false } } })); });
    // Nothing is picked by default: choose the drink first.
    await act(async () => tree.root.findAll((n) => n.props.label === 'Beer' && typeof n.props.onPress === 'function')[0].props.onPress());
    const texts = tree.root.findAllByType('Text').flatMap((node) => node.children);
    assert.equal(texts.includes('WITH'), false); assert.equal(texts.includes('POUR'), false);
    assert.equal(tree.root.findAllByType('Svg').some((node) => node.props.viewBox === '0 0 120 140'), true);
    assert.equal(tree.root.findAllByType('Pressable').some((node) => node.props.accessibilityLabel === 'Ice'), false);
    await act(async () => tree.root.findAllByType('IconButton').find((node) => node.props.accessibilityLabel === 'Save this drink').props.onPress());
    assert.equal(saved.name, 'Beer'); assert.equal(saved.alcohol, 'Beer'); assert.equal(saved.mixer, null); assert.equal(saved.strength, 'standard');
    await act(async () => tree.unmount());
  });
  await test('gallery export saves directly on modern Android, preserves order, and cleans cache', async () => {
    const saved = [], downloads = [], cleaned = [], progress = [];
    class File {
      constructor(_directory, name) { this.uri = `file:///${name}`; this.exists = true; }
      delete() { cleaned.push(this.uri); }
      static async downloadFileAsync(url, file) { downloads.push(url); return file; }
    }
    const gallery = sourceModule('src/lib/gallery.ts', {
      './supabase': {}, 'react-native': { Platform: { OS: 'android', Version: 36 } },
      'expo-file-system': { File, Paths: { cache: 'cache' } },
      'expo-media-library/legacy': { saveToLibraryAsync: async (uri) => saved.push(uri), requestPermissionsAsync: () => { throw new Error('Must not request broad access'); } },
    });
    const total = await gallery.exportEventGallery([
      { id: 'later', signed_url: 'later-url', taken_at: '2026-10-12T10:00:00Z' },
      { id: 'earlier', signed_url: 'earlier-url', taken_at: '2026-10-12T09:00:00Z' },
    ], 'Party', (done) => progress.push(done));
    assert.equal(total, 2); assert.deepEqual(downloads, ['earlier-url', 'later-url']);
    assert.deepEqual(cleaned, saved); assert.deepEqual(progress, [1, 2]);
  });
  await test('gallery save denial and failed writes do not report success or leak cached photos', async () => {
    let deleted = 0;
    class File {
      constructor() { this.uri = 'file:///photo.jpg'; this.exists = true; }
      delete() { deleted++; }
      static async downloadFileAsync(_url, file) { return file; }
    }
    const platform = { OS: 'ios', Version: 26 };
    let granted = false;
    const gallery = sourceModule('src/lib/gallery.ts', {
      './supabase': {}, 'react-native': { Platform: platform }, 'expo-file-system': { File, Paths: { cache: 'cache' } },
      'expo-media-library/legacy': { requestPermissionsAsync: async () => ({ granted }), saveToLibraryAsync: async () => { throw new Error('disk full'); } },
    });
    const photos = [{ id: 'one', signed_url: 'url', taken_at: '2026-10-12T09:00:00Z' }];
    await assert.rejects(gallery.exportEventGallery(photos, 'Party'), /Allow drink2/);
    assert.equal(deleted, 0); granted = true;
    await assert.rejects(gallery.exportEventGallery(photos, 'Party'), /disk full/);
    assert.equal(deleted, 1);
  });
  await test('profile friends count opens the full Friends route without an activity query', async () => {
    const navigations = [];
    const { ProfileScreen } = sourceModule('src/screens/ProfileScreen.tsx', { ...common,
      '../lib/supabase': { supabase: {} },
      '../lib/profile': { getMyProfile: async () => ({ profile }), isGuestAccount: async () => false,
        getProfileStats: async () => ({ events: 0, completed: 0, drinks: 0, pours: 0, friends: 3 }),
        getProfileActivity: () => { throw new Error('Must not open a sheet'); } },
      '../lib/drinks': { getProfileDivision: async () => ({ serves: 0 }) },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(ProfileScreen, { navigation: { navigate: (...args) => navigations.push(args) }, route: {} })); await pause(5); });
    await act(async () => tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === '3 friends').props.onPress());
    assert.equal(navigations[0][0], 'Friends');
    await act(async () => tree.unmount());
  });
  await test('create-page QR is live immediately and finishing edits reuses the event', async () => {
    let creates = 0, updates = 0; const replacements = [];
    const event = { id: 'event1', title: 'Night', owner_id: 'profile1' };
    const events = sourceModule('src/lib/events.ts', { './supabase': {} });
    const inviteLib = sourceModule('src/lib/invites.ts', { './supabase': {}, 'react-native': {} });
    const { CreateEventScreen } = sourceModule('src/screens/CreateEventScreen.tsx', { ...common,
      '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'react-native-qrcode-svg': 'QRCode',
      'expo-haptics': { notificationAsync: async () => {}, NotificationFeedbackType: { Success: 1 } },
      '../lib/events': { ...events, createEvent: async () => { creates++; return event; }, getEvent: async () => ({ people: [], currentUserId: 'profile1' }) },
      '../lib/friends': {}, '../lib/invites': { ...inviteLib, getEventInvites: async () => [{ token: 'a'.repeat(32), role: 'guest' }] },
      '../lib/supabase': { supabase: { from: () => ({ update: (fields) => ({ eq: () => ({ select: () => ({ single: async () => { updates++; return { data: { ...event, ...fields }, error: null }; } }) }) }) }) } },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(CreateEventScreen, { navigation: { replace: (...args) => replacements.push(args) } })); });
    const actions = tree.root.findAll((node) => typeof node.props.onQr === 'function');
    await act(async () => actions[0].props.onFriends());
    // Select a guest role through its add control, then trigger its QR action.
    const roleRows = tree.root.findAll((node) => node.props.role === 'guest' && typeof node.props.onAdd === 'function');
    await act(async () => roleRows[0].props.onAdd());
    await act(async () => tree.root.findAll((node) => typeof node.props.onQr === 'function')[0].props.onQr());
    const qr = tree.root.findByType('QRCode');
    assert.ok(qr.props.value.includes('invite=' + 'a'.repeat(32))); assert.ok(qr.props.value.includes('role=guest'));
    assert.equal(creates, 1); assert.equal(replacements.length, 0);
    const name = tree.root.findAllByType('TextInput').find((node) => node.props.placeholder === 'Untitled event');
    await act(async () => name.props.onChangeText('Updated night'));
    const finish = tree.root.findAllByType('SpringPressable').find((node) => node.findAllByType('Text').some((text) => text.children.includes('Save + open event')));
    await act(async () => finish.props.onPress());
    assert.equal(creates, 1); assert.equal(updates, 1); assert.equal(replacements[0][1].eventId, 'event1');
    await act(async () => tree.unmount());
  });
  await test('profile renders while optional statistics are stalled', async () => {
    const { ProfileScreen } = sourceModule('src/screens/ProfileScreen.tsx', { ...common,
      '../lib/supabase': { supabase: {} },
      '../lib/profile': { getMyProfile: async () => ({ profile }), isGuestAccount: async () => false, getProfileStats: () => new Promise(() => {}), getProfileEvents: async () => [] },
      '../lib/drinks': { getProfileDivision: () => new Promise(() => {}) },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(ProfileScreen, { navigation: {}, route: {} })); });
    assert.equal(tree.root.findAllByType('ActivityIndicator').length, 0);
    assert.ok(tree.root.findAllByType('Text').some((node) => node.children.includes('Drew')));
    await act(async () => tree.unmount());
  });
  await test('profile identity timeout shows retry and a retry can recover', async () => {
    let fail = true;
    const { ProfileScreen } = sourceModule('src/screens/ProfileScreen.tsx', { ...common,
      '../lib/supabase': { supabase: null },
      '../lib/profile': { getMyProfile: () => fail ? new Promise(() => {}) : Promise.resolve({ profile }), isGuestAccount: async () => false }, '../lib/drinks': {},
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(ProfileScreen, { navigation: {}, route: {} })); });
    await act(async () => { await pause(130); });
    assert.equal(tree.root.findAllByType('ActivityIndicator').length, 0);
    assert.ok(tree.root.findAllByType('Text').some((node) => node.children.includes('Profile unavailable.')));
    fail = false;
    await act(async () => { tree.root.findByType('SpringPressable').props.onPress(); });
    assert.ok(tree.root.findAllByType('Text').some((node) => node.children.includes('Drew')));
    await act(async () => tree.unmount());
  });
  await test('profile renders real event, drink, pour and friend totals', async () => {
    let events = 27, friends = 3;
    const opened = [];
    const { ProfileScreen } = sourceModule('src/screens/ProfileScreen.tsx', { ...common,
      'react-native': { ...native, Linking: { openURL: async (url) => { opened.push(url); } } },
      '../lib/supabase': { supabase: {} },
      '../lib/profile': { getMyProfile: async () => ({ profile }), isGuestAccount: async () => false, getProfileStats: async () => ({ events, completed: Math.min(events, 26), drinks: 12, pours: 7, friends }), getProfileEvents: async () => [] },
      '../lib/drinks': { getProfileDivision: async () => ({ profile_id: 'profile1', serves: 7, division_name: 'Rookie', next_division: 'Shaker', next_at: 10 }) },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(ProfileScreen, { navigation: {}, route: {} })); await pause(5); });
    const values = tree.root.findAllByType('Text').flatMap((node) => node.children).map(String);
    for (const value of ['27', '12', '07', '03']) assert.ok(values.includes(value));
    const hasBadge = () => tree.root.findAllByType('Text').some(node => node.props.accessibilityLabel?.endsWith(', verified'));
    assert.equal(hasBadge(), true);
    const featureRequest = tree.root.findAllByType('SpringPressable').find(node => node.props.accessibilityHint === 'Opens your email app');
    await act(async () => featureRequest.props.onPress());
    assert.deepEqual(opened, ['mailto:support.drink2@gmail.com']);
    await act(async () => tree.unmount());
    for (const [eventTotal, friendTotal, expected] of [[5, 1, true], [4, 1, false], [5, 0, false]]) {
      events = eventTotal; friends = friendTotal;
      await act(async () => { tree = create(React.createElement(ProfileScreen, { navigation: {}, route: {} })); await pause(5); });
      assert.equal(hasBadge(), expected);
      await act(async () => tree.unmount());
    }
  });
  await test('long profile activity opens in a bounded scrolling sheet and fetches the next page', async () => {
    const rows = Array.from({ length: 85 }, (_, index) => ({
      activity_kind: 'drinks', item_id: String(index), title: `Drink ${index + 1}`,
      subtitle: 'Private event', occurred_at: '2026-09-24T08:00:00Z', profile_id: null,
      handle: null, avatar_url: null,
    }));
    const offsets = [];
    const { ProfileScreen } = sourceModule('src/screens/ProfileScreen.tsx', { ...common,
      'expo-haptics': { selectionAsync: async () => {} },
      '../lib/supabase': { supabase: {} },
      '../lib/profile': {
        getMyProfile: async () => ({ profile }), isGuestAccount: async () => false,
        getProfileStats: async () => ({ events: 0, completed: 0, drinks: 85, pours: 0, friends: 0 }),
        getProfileActivity: async (_profileId, _kind, offset = 0) => { offsets.push(offset); return rows.slice(offset, offset + 50); },
        PROFILE_ACTIVITY_PAGE_SIZE: 50,
      },
      '../lib/drinks': { getProfileDivision: async () => ({ profile_id: 'profile1', serves: 0, division_name: 'Rookie', next_division: 'Shaker', next_at: 10 }) },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(ProfileScreen, { navigation: {}, route: {} })); await pause(5); });
    assert.equal(tree.root.findAllByType('Text').some((node) => node.children.includes('Hosted events')), false);
    const stat = tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === '85 drinks');
    await act(async () => { stat.props.onPress(); await pause(1); });
    const sheet = tree.root.findAllByType('View').find((node) => (Array.isArray(node.props.style) ? node.props.style : [node.props.style]).some((style) => style?.height === '78%'));
    assert.ok(sheet);
    const activityScroll = tree.root.findAllByType('FlatList').find((node) => node.props.style?.flex === 1);
    assert.ok(activityScroll);
    assert.equal(tree.root.findAllByType('Text').some((node) => node.children.includes('Drink 50')), true);
    assert.equal(tree.root.findAllByType('Text').some((node) => node.children.includes('Drink 85')), false);
    await act(async () => { activityScroll.props.onEndReached(); await pause(1); });
    assert.equal(tree.root.findAllByType('Text').some((node) => node.children.includes('Drink 85')), true);
    assert.deepEqual(offsets, [0, 50]);
    await act(async () => tree.unmount());
  });
  await test('recap failure exits its spinner and exposes a retry', async () => {
    const { EventWrappedScreen } = sourceModule('src/screens/EventWrappedScreen.tsx', { ...common,
      'expo-media-library/legacy': {}, 'expo-sharing': {}, 'react-native-view-shot': {},
      '../lib/events': { getEvent: async () => { throw new Error('offline'); }, getEventDashboard: async () => null, getEventWrapped: async () => null },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(EventWrappedScreen, { navigation: {}, route: { params: { eventId: 'event1' } } })); });
    assert.equal(tree.root.findAllByType('ActivityIndicator').length, 0);
    assert.equal(tree.root.findAllByType('RetryScreen').length, 1);
    await act(async () => tree.unmount());
  });
  await test('a failed recap query never produces a shareable card with invented zero stats', async () => {
    const { EventWrappedScreen } = sourceModule('src/screens/EventWrappedScreen.tsx', { ...common,
      'expo-media-library/legacy': {}, 'expo-sharing': {}, 'react-native-view-shot': {},
      '../lib/events': {
        getEvent: async () => ({ event: { id: 'event1', title: 'Night', owner_id: 'host' }, people: [] }),
        getEventDashboard: async () => ({ total_drinks: 4 }),
        getEventWrapped: async () => { throw new Error('recap unavailable'); },
      },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(EventWrappedScreen, { navigation: {}, route: { params: { eventId: 'event1' } } })); });
    assert.equal(tree.root.findAllByType('RetryScreen').length, 1);
    await act(async () => tree.unmount());
  });
  await test('event Back keeps the event mounted until its downward slide finishes', async () => {
    const resets = [];
    const pops = [];
    let finishSlide;
    const eventsLib = sourceModule('src/lib/events.ts', { './supabase': {} });
    const { EventDetailsScreen } = sourceModule('src/screens/EventDetailsScreen.tsx', { ...common,
      // The exit slides the whole page past the bottom edge (the 844pt window plus an overshoot), so nothing stays visible.
      'react-native': { ...native, Animated: { ...native.Animated, timing: (_value, config) => ({
        start: (done) => { if (config.toValue > 844) finishSlide = done; },
        stop() {},
      }) } },
      '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-image': { Image: 'Image' }, 'react-native-qrcode-svg': 'QRCode',
      '../components/Bottle': { Bottle: 'Bottle' }, '../components/IceBag': { IceBag: 'IceBag' }, '../components/InvitePoster': { InvitePoster: 'InvitePoster' }, '../components/ManualOrderSheet': { ManualOrderSheet: 'ManualOrderSheet' },
      '../lib/supabase': { supabase: null }, '../lib/bar': { ...bar, getEventBar: async () => [] },
      '../lib/drinks': { getEventDrinkRequests: async () => [] }, '../lib/gallery': { getEventPhotos: async () => [] }, '../lib/invites': { getEventInvites: async () => [] },
      '../lib/events': { ...eventsLib,
        getEvent: async () => ({ event: {id:'event',title:'Friday’s very long birthday gathering with the whole group',owner_id:'host',status:'live',starts_at:new Date().toISOString(),join_code:'ABC123'}, people:[{id:'person',user_id:'host',name:'Host',role:'host'}], currentUserId:'host' }),
        getEventDashboard: async () => ({viewer_role:'host',can_manage:true,total_drinks:328}),
      },
    });
    const routeNames = ['Home', 'JoinEvent', 'EventDetails'];
    const eventRoute = { name: 'EventDetails', key: 'linked' };
    let routes = [{ name: 'Home', key: 'home' }, { name: 'JoinEvent', key: 'join' }, eventRoute];
    const navigation = {
      getState: () => ({ index: routes.length - 1, routeNames, routes }),
      reset: (value) => { resets.push(value); routes = value.routes; },
      popTo: (name) => pops.push(name),
      setOptions() {},
    };
    let tree;
    await act(async () => { tree=create(React.createElement(EventDetailsScreen,{navigation,route:{key:'linked',params:{eventId:'event'}}})); });
    const text=tree.root.findAllByType('Text').flatMap((n)=>n.children).filter((v)=>typeof v==='string');
    assert.deepEqual(text.slice(-2),['End event','Leave event']);
    assert.ok(text.includes('Stock the bar'));
    assert.ok(!text.includes('Open the queue'));
    assert.ok(text.indexOf('TOTAL DRINKS SERVED')<text.lastIndexOf('End event'));
    const eventScroll=tree.root.findByType('FlatList');
    assert.ok(eventScroll.findAllByType('IconButton').some((node)=>node.props.accessibilityLabel==='Go back'));
    assert.equal(eventScroll.props.stickyHeaderIndices,undefined);
    assert.equal(tree.root.findAllByType('IconButton').filter((node)=>node.props.accessibilityLabel==='Event statistics').length,1);
    const title=tree.root.findAllByType('Text').find(node=>node.props.children==='Friday’s very long birthday gathering with the whole group');
    assert.ok(title);assert.equal(title.props.numberOfLines,undefined,'event titles wrap rather than clip');
    const games=tree.root.findAllByType('SpringPressable').find(node=>node.props.accessibilityLabel==='Open party games');assert.ok(games);assert.ok(games.findAllByType('Text').some(node=>node.children.includes('Games')),'games is a labelled footer button');assert.ok(games.parent.findAllByType('Text').some(node=>node.children.includes('End event')));
    const pressBack = () => tree.root.findAllByType('IconButton').find((node) => node.props.accessibilityLabel === 'Go back').props.onPress();
    await act(async () => pressBack());
    assert.equal(resets[0].routes.length, 2);
    assert.equal(resets[0].routes[0].key, 'home');
    assert.equal(resets[0].routes[1], eventRoute);
    assert.deepEqual(pops, []);
    await act(async () => pressBack());
    assert.deepEqual(pops, [], 'a second Back during the slide neither pops early nor restarts the exit');
    await act(async () => finishSlide({ finished: true }));
    assert.deepEqual(pops, ['Home']);
    assert.equal(resets.length, 1);
    await act(async () => tree.unmount());
  });
  await test('confirmed deliveries close grid gaps immediately and stale queue reads cannot bring them back', async () => {
    const requests = Array.from({ length: 3 }, (_, index) => ({
      request_id: `order${index}`, request_status: 'assigned', drink_name: 'Coke', requester_name: 'Guest',
    }));
    let reads = 0, releaseRead;
    const { EventDetailsScreen } = sourceModule('src/screens/EventDetailsScreen.tsx', { ...common,
      '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-image': { Image: 'Image' }, 'react-native-qrcode-svg': 'QRCode',
      '../components/Bottle': { Bottle: 'Bottle' }, '../components/IceBag': { IceBag: 'IceBag' }, '../components/InvitePoster': { InvitePoster: 'InvitePoster' }, '../components/ManualOrderSheet': { ManualOrderSheet: 'ManualOrderSheet' },
      '../lib/supabase': { supabase: null }, '../lib/bar': { ...bar, getEventBar: async () => [] },
      '../lib/orderMemory': { useOrderMemory: () => ({ view: 'grid', ready: true }) },
      '../lib/drinks': {
        getEventDrinkRequests: async () => ++reads === 1 ? requests : new Promise(resolve => { releaseRead = resolve; }),
        completeDrinkRequest: async () => {}, reopenDrinkRequest: async () => {}, manualServeDetails: () => null, orderNote: () => '',
      },
      '../lib/gallery': { getEventPhotos: async () => [] }, '../lib/invites': { getEventInvites: async () => [] },
      '../lib/events': {
        ...sourceModule('src/lib/events.ts', { './supabase': {} }),
        getEvent: async () => ({ event: { id: 'event', title: 'Night', owner_id: 'host', status: 'live', starts_at: new Date().toISOString() }, people: [], currentUserId: 'host' }),
        getEventDashboard: async () => ({ viewer_role: 'host', can_manage: true, total_drinks: 0 }),
      },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(EventDetailsScreen, { navigation: {}, route: { key: 'queue', params: { eventId: 'event', openTab: 'orders' } } })); });
    const list = () => tree.root.findByType('FlatList');
    const ticket = id => tree.root.findAll(node => node.type?.name === 'OrderCard').find(node => node.props.request.request_id === id);
    const ids = () => list().props.data.flat().map(row => row.request_id).join(',');
    assert.equal(ids(), 'order0,order1,order2');
    await act(async () => list().props.refreshControl.props.onRefresh());
    assert.equal(typeof releaseRead, 'function');

    const neighbour = ticket('order1');
    await act(async () => {
      ticket('order0').props.onServeStart();
      neighbour.props.onServeStart();
      await ticket('order0').props.onComplete();
      await neighbour.props.onComplete();
      ticket('order0').props.onServeEnd();
    });
    assert.equal(ids(), 'order1,order2');
    assert.equal(ticket('order1'), neighbour, 'a neighbouring ticket keeps its local undo state after grid reflow');
    await act(async () => releaseRead(requests));
    assert.equal(ids(), 'order1,order2', 'a read made before delivery cannot resurrect a removed ticket');

    await act(async () => {
      await neighbour.props.onUndo();
      neighbour.props.onServeEnd();
    });
    assert.equal(ids(), 'order1,order2', 'successful undo keeps the ticket in the live queue');

    const empty = () => tree.root.findAll(node => node.type?.name === 'AnimatedDisclosure')[0];
    await act(async () => {
      neighbour.props.onServeStart();
      await neighbour.props.onComplete();
      neighbour.props.onCollapseStart();
      neighbour.props.onServeEnd();
    });
    assert.equal(ids(), 'order2');
    const last = ticket('order2');
    await act(async () => {
      last.props.onServeStart();
      await last.props.onComplete();
    });
    assert.equal(empty().props.open, false, 'the undo window still belongs to the ticket');
    await act(async () => last.props.onCollapseStart());
    assert.equal(ids(), 'order2');
    assert.equal(empty().props.open, true, 'All clear grows while the last ticket shrinks');
    const handoff = empty();
    await act(async () => last.props.onServeEnd());
    assert.equal(ids(), '');
    assert.equal(empty(), handoff);
    assert.equal(empty().props.open, true);
    await act(async () => tree.unmount());
  });
  await test('event dashboard connection failure exits its spinner with retry', async () => {
    let gestureHandlers;
    const { EventDetailsScreen, BottleMeter } = sourceModule('src/screens/EventDetailsScreen.tsx', { ...common,
      'react-native': { ...native, PanResponder: { create: (handlers) => { gestureHandlers = handlers; return { panHandlers: {} }; } } },
      'expo-haptics': { impactAsync: async () => {}, ImpactFeedbackStyle: { Rigid: 1, Light: 2 } },
      '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-image': { Image: 'Image' }, 'react-native-qrcode-svg': 'QRCode',
      '../components/Bottle': { Bottle: 'Bottle' }, '../components/IceBag': { IceBag: 'IceBag' },
      '../components/InvitePoster': { InvitePoster: 'InvitePoster' }, '../components/ManualOrderSheet': { ManualOrderSheet: 'ManualOrderSheet' },
      // The voice order sheet reads the stock catalogues when the screen module loads.
      '../lib/supabase': { supabase: null }, '../lib/bar': { ...bar, buildBarMenu: () => ({ pours: [], cocktails: [], mixers: [], waters: [] }) },
      '../lib/drinks': { getEventDrinkRequests: async () => [] }, '../lib/gallery': {}, '../lib/invites': {},
      '../lib/events': { EVENT_TYPES: [], getEvent: async () => { throw new Error('offline'); }, getEventDashboard: async () => null },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(EventDetailsScreen, { navigation: {}, route: { key: 'qa-event', params: { eventId: 'event1' } } })); });
    assert.equal(tree.root.findAllByType('ActivityIndicator').length, 0);
    assert.equal(tree.root.findAllByType('RetryScreen').length, 1);
    await act(async () => tree.unmount());
    await test('stock gesture ignores taps and vertical scrolling, moves relatively, and cancels safely', async () => {
      const changes = []; const commits = [];
      await act(async () => { tree = create(React.createElement(BottleMeter, { value: 5, onChange: (v) => changes.push(v), onSettle: (v) => commits.push(v) })); });
      await act(async () => tree.root.findAllByType('View')[0].props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
      assert.equal(gestureHandlers.onStartShouldSetPanResponder(), false);
      assert.equal(gestureHandlers.onMoveShouldSetPanResponder(null, { dx: 5, dy: 1 }), false);
      assert.equal(gestureHandlers.onMoveShouldSetPanResponder(null, { dx: 20, dy: 30 }), false);
      assert.equal(gestureHandlers.onMoveShouldSetPanResponder(null, { dx: 25, dy: 2 }), true);
      gestureHandlers.onPanResponderGrant();
      assert.equal(changes.length, 0);
      gestureHandlers.onPanResponderMove(null, { dx: 24 });
      gestureHandlers.onPanResponderMove(null, { dx: 25 });
      assert.equal(changes.join(','), '6');
      gestureHandlers.onPanResponderRelease();
      assert.equal(commits.join(','), '6');
      gestureHandlers.onPanResponderGrant();
      gestureHandlers.onPanResponderMove(null, { dx: -48 });
      gestureHandlers.onPanResponderTerminate();
      assert.equal(changes.at(-1), 6);
      assert.equal(commits.length, 1);
      await act(async () => tree.unmount());
    });
  });
  await test('a stale settings refresh cannot undo a newly saved sound opt-out', async () => {
    let finishRead;
    const preferences = sourceModule('src/lib/preferences.ts', {
      '@react-native-async-storage/async-storage': { __esModule: true, default: { getItem: async () => null, setItem: async () => {} } },
      './network': net,
      './supabase': { getSessionUser: async () => ({ data: { user: { id: 'one' } } }), supabase: { from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: () => new Promise((resolve) => { finishRead = resolve; }) }) }),
        upsert: async () => ({ error: null }),
      }) } },
    });
    preferences.resetPreferences('one');
    const refresh = preferences.loadPreferences();
    await pause(0);
    await preferences.savePreferences({ ...preferences.DEFAULT_PREFERENCES, sound_effects: false });
    finishRead({ data: preferences.DEFAULT_PREFERENCES, error: null });
    await refresh;
    assert.equal(preferences.getPreferences().sound_effects, false);
  });
  await test('the four notification opt-outs persist across restart and master-off suppresses all push kinds', async () => {
    const storage = new Map(); let row = { bartender_invites: false }; let userId = 'one';
    const moduleFor = () => sourceModule('src/lib/preferences.ts', {
      '@react-native-async-storage/async-storage': { getItem: async (key) => storage.get(key) ?? null, setItem: async (key, value) => { storage.set(key, value); } },
      './network': net,
      './supabase': { getSessionUser: async () => ({ data: { user: { id: userId } } }), supabase: { from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
        upsert: async (value) => { row = value; return { error: null }; },
      }) } },
    });
    let prefs = moduleFor(); await prefs.loadPreferences();
    assert.equal(prefs.notificationEnabled('event-invite'), false); // Older invitation opt-out survives.
    assert.equal(prefs.notificationEnabled('event-ended'), true); // Older rows have a safe new default.
    const kinds = ['event-invite', 'drink-ready', 'new-order', 'event-ended'];
    const keys = ['bartender_invites', 'drink_ready', 'new_orders', 'event_ended'];
    for (let index = 0; index < keys.length; index++) {
      await prefs.savePreferences({ ...prefs.DEFAULT_PREFERENCES, [keys[index]]: false });
      prefs = moduleFor(); await prefs.loadPreferences();
      for (let other = 0; other < kinds.length; other++) assert.equal(prefs.notificationEnabled(kinds[other]), other !== index);
    }
    await prefs.savePreferences({ ...prefs.DEFAULT_PREFERENCES, push_enabled: false });
    prefs = moduleFor(); await prefs.loadPreferences();
    for (const kind of [...kinds, 'bartender-invite']) assert.equal(prefs.notificationEnabled(kind), false);
    await prefs.savePreferences(prefs.DEFAULT_PREFERENCES);
    for (const kind of ['friend-request', 'unknown']) assert.equal(prefs.notificationEnabled(kind), false);
    assert.equal(prefs.notificationEnabled('nudge'), true);
    await prefs.savePreferences({ ...prefs.DEFAULT_PREFERENCES, order_nudges: false });
    assert.equal(prefs.notificationEnabled('nudge'), false);
    for (const kind of ['event-access', 'event-update', 'order-cancelled', 'stock-empty', 'limited-drink', 'pace-warning', 'safe-ride']) assert.equal(prefs.notificationEnabled(kind), true);
    await prefs.savePreferences({ ...prefs.DEFAULT_PREFERENCES, important_activity: false });
    for (const kind of ['event-access', 'event-update', 'order-cancelled', 'stock-empty', 'limited-drink', 'pace-warning', 'safe-ride']) assert.equal(prefs.notificationEnabled(kind), false);
    userId = 'two'; row = null; await prefs.loadPreferences();
    for (const kind of kinds) assert.equal(prefs.notificationEnabled(kind), true);
  });
  await test('Settings exposes the four notification types and saves independent toggles with master-off', async () => {
    let saved; let registrations = 0; let backs = 0;
    const defaults = { push_enabled: true, bartender_invites: true, drink_ready: true, new_orders: true, event_ended: true, notification_sound: true, friend_requests: true };
    const { SettingsScreen } = sourceModule('src/screens/SettingsScreen.tsx', { ...common,
      'react-native': { ...native, Switch: 'Switch', Linking: { openSettings: async () => {} } },
      '../lib/profile': { getMyProfile: async () => ({ profile: { ...profile, allow_friend_requests: true } }), updateProfileSettings: async () => {} },
      '../lib/preferences': { DEFAULT_PREFERENCES: defaults, loadPreferences: async () => defaults, savePreferences: async (value) => { saved = value; } },
      '../lib/notifications': { registerPushNotifications: async () => { registrations++; return { registered: true }; }, getNotificationAccess: async () => 'on', previewNotificationBell: async () => {} },
      '../lib/sounds': { playSound: () => {} },
      '../lib/presence': { setShowPresence: async () => {} },
      '../lib/platinum': { usePlatinum: () => ({ platinum: null }), setPlatinumBadge: async () => {} },
      '../lib/priceMarket': { getPriceCountry: async () => null, setPriceCountry: async () => {}, PRICE_COUNTRIES: {} },
      '../lib/units': { useVolumeUnit: () => 'ml', setVolumeUnit: () => {} },
    });
    let tree; await act(async () => { tree = create(React.createElement(SettingsScreen, { navigation: { canGoBack: () => true, goBack: () => { backs++; } } })); });
    const labels = ['Event invitations', 'Your drink delivered', 'Someone ordered a drink', 'Event ended'];
    // Settings rows use the liquid toggle: a native switch-role pressable that flips its value when tapped.
    const toggle = (label) => tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'switch' && node.props.accessibilityLabel === label)[0];
    for (const label of labels) { assert.ok(toggle(label), label); assert.equal(toggle(label).props.accessibilityState.checked, true); }
    const text = tree.root.findAllByType('Text').flatMap((node) => node.children);
    for (const legacy of ['Order reminders', 'Friend requests', 'Bartender invitations']) assert.equal(text.includes(legacy), false);
    await act(async () => { toggle('Event ended').props.onPress(); });
    await act(async () => { toggle('Someone ordered a drink').props.onPress(); });
    assert.equal(toggle('Event ended').props.accessibilityState.checked, false);
    assert.equal(toggle('Your drink delivered').props.accessibilityState.checked, true, 'each type toggles independently');
    await act(async () => { toggle('Push notifications').props.onPress(); });
    for (const label of labels) assert.equal(toggle(label).props.disabled, true);
    const save = tree.root.findAllByType('SpringPressable').find((node) => node.findAllByType('Text').some((t) => t.children.includes('Save settings')));
    await act(async () => { await save.props.onPress(); });
    assert.equal(saved.event_ended, false); assert.equal(saved.new_orders, false);
    assert.equal(saved.drink_ready, true); assert.equal(saved.bartender_invites, true); assert.equal(saved.push_enabled, false);
    assert.equal(registrations, 0); assert.equal(backs, 1);
    await act(async () => tree.unmount());
  });
  await test('notification taps open invitations, orders and recaps and reject malformed event IDs', async () => {
    const { getNotificationDestination: destination } = sourceModule('src/lib/notificationDestination.ts');
    const eventId = '01234567-89ab-cdef-0123-456789abcdef';
    assert.equal(destination({ notificationKind: 'event-invite', screen: 'Home', eventId }).screen, 'Home');
    assert.equal(destination({ notificationKind: 'event-invite', screen: 'EventDetails', eventId }).eventId, eventId);
    for (const notificationKind of ['new-order', 'drink-ready']) {
      const target = destination({ notificationKind, screen: 'EventDetails', eventId, requestId: eventId });
      assert.equal(target.screen, 'EventDetails'); assert.equal(target.openTab, 'orders');
      assert.equal(target.notificationRequestId, eventId);
    }
    assert.equal(destination({ notificationKind: 'drink-ready', eventId, requestId: 'invalid' }).notificationRequestId, undefined);
    assert.equal(destination({ notificationKind: 'event-ended', screen: 'EventWrapped', eventId }).screen, 'EventWrapped');
    assert.equal(destination({ eventId: 'https://malicious.example/' }), null);
    assert.equal(destination({}), null);
  });

  await test('styled dialog queue is FIFO and rejects a stale dismissal', async () => {
    const dialogs=sourceModule('src/lib/dialogs.ts');
    let changed=0; const unsubscribe=dialogs.subscribeDialogs(()=>changed++);
    dialogs.AppAlert.alert('First','One'); const first=dialogs.getDialog();
    dialogs.AppAlert.alert('Second','Two',[{text:'Continue'}]);
    assert.equal(dialogs.getDialog().title,'First'); assert.equal(dialogs.dismissDialog(first.id+1),false);
    assert.equal(dialogs.dismissDialog(first.id),true); assert.equal(dialogs.getDialog().title,'Second');
    assert.equal(dialogs.dismissDialog(first.id),false);
    dialogs.dismissDialog(dialogs.getDialog().id); assert.equal(dialogs.getDialog(),null);
    assert.equal(changed,4); unsubscribe();
  });
  await test('avatar falls back to a trimmed name initial when its image fails', async () => {
    const {ProfileAvatar}=sourceModule('src/components/ProfileAvatar.tsx',common); let tree;
    await act(async()=>{tree=create(React.createElement(ProfileAvatar,{name:'  nina',uri:'https://example.invalid/broken'}));});
    await act(async()=>tree.root.findByType('Image').props.onError());
    assert.equal(tree.root.findByType('Text').children[0],'N');
    await act(async()=>tree.update(React.createElement(ProfileAvatar,{name:'Nina',uri:'https://example.invalid/new'})));
    assert.equal(tree.root.findAllByType('Image').length,1); await act(async()=>tree.unmount());
  });
  await test('existing accounts are never replaced by guest signup', async () => {
    let created=0;
    const profileLib=sourceModule('src/lib/profile.ts',{'./supabase':{getSessionUser:async()=>({data:{user:{id:'member',is_anonymous:false}}}),supabase:{auth:{getSession:async()=>({data:{session:{user:{id:'member'}}}}),signInAnonymously:async()=>{created++;}}}},'./network':net});
    assert.equal((await profileLib.signInAsGuest('Nina')).user.id,'member'); assert.equal(created,0);
  });
  await test('guest handoff persists safely, retries once, and discards corrupt local state', async () => {
    const storage=new Map();let merges=0;
    const upgrade=sourceModule('src/lib/guestUpgrade.ts',{'@react-native-async-storage/async-storage':{getItem:async(k)=>storage.get(k)??null,setItem:async(k,v)=>storage.set(k,v),removeItem:async(k)=>storage.delete(k)},'./supabase':{getSessionUser:async()=>({data:{user:{id:'member'}}}),supabase:{rpc:async()=>{merges++;return{error:null};}}},'./network':net});
    await upgrade.acceptGuestUpgradeLink('drink2://invite/'+'a'.repeat(32)+'?guest_link='+'b'.repeat(64));
    await Promise.all([upgrade.finishGuestUpgrade(),upgrade.finishGuestUpgrade()]); assert.equal(merges,1);assert.equal(storage.size,0);
    storage.set('drink2:pending-guest-link','{bad json'); await upgrade.finishGuestUpgrade(); assert.equal(storage.size,0);
    await upgrade.acceptGuestUpgradeLink('drink2://invite/'+'a'.repeat(32)+'?guest_link=invalid'); assert.equal(storage.size,0);
  });
  // The guest menu tabs (Your mix, Cocktails, Coffee, Recent) are the real liquid segmented control, so tests tap tabs by label.
  // The outgoing tab pane stays mounted (hidden, untouchable) until its slide settles, so a tap waits for the swap to finish.
  const menuTabs = () => ({ '../components/LiquidSegmentedControl': sourceModule('src/components/LiquidSegmentedControl.tsx', common) });
  const chooseMenuTab = async (tree, label) => {
    await act(async () => tree.root.findAll((node) => node.type === 'Pressable' && node.props.accessibilityRole === 'tab' && node.props.accessibilityLabel === label)[0].props.onPress());
    await act(async () => pause(30));
  };
  await test('recent recipes retain ingredients, double taps deduplicate, and another order uses a new key', async () => {
    let finish; const sent=[],routes=[];let keys=0;
    const recipe={name:'Same name',alcohol:'Bourbon',mixer:'Coke',strength:'strong'};
    const {DrinkRequestScreen}=sourceModule('src/screens/DrinkRequestScreen.tsx',{...common,...menuTabs(),
      '../lib/supabase':{supabase:null},'../lib/events':{getGuestFullMenu:async()=>false},
      '../lib/bar':{...bar,getCachedEventBar:()=>[],getEventBar:async()=>[],isReorderable:()=>true,buildBarMenu:()=>({pours:[{item_key:'bourbon',name:'Bourbon'}],mixers:[{item_key:'coke',name:'Coke'}],waters:[],cocktails:[{...recipe,alcohol:'Scotch',strength:'light',key:'same'}]})},
      '../lib/drinks':{getSavedDrinks:async()=>[],getMyRecentDrinks:async()=>[{...recipe,drink_name:recipe.name}],newOrderKey:()=>String(++keys).padStart(16,'x'),createDrinkRequest:async(_event,order)=>{sent.push(order);if(sent.length===1)await new Promise(resolve=>finish=resolve);return{request_id:'r'+sent.length};}},
      '../lib/sounds':{playSound(){}},'expo-haptics':{selectionAsync:async()=>{},notificationAsync:async()=>{},NotificationFeedbackType:{Success:1}},'../components/DrinkGlass':{DrinkGlass:'DrinkGlass'},
    },fastClock);
    // A sent order shows its moment and then returns to the queue, so "another order" is the guest coming back to order again.
    const orderRecent=async()=>{
      let tree; await act(async()=>{tree=create(React.createElement(DrinkRequestScreen,{navigation:{popTo:(...r)=>routes.push(r)},route:{params:{eventId:'e',eventTitle:'Night'}}}));});
      await chooseMenuTab(tree,'Recent');
      const row=tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityRole==='radio'&&n.findAllByType('Text').some(t=>t.children.includes('Same name')));
      await act(async()=>row.props.onPress());
      return {tree,send:()=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Send order')};
    };
    const first=await orderRecent();
    await act(async()=>{first.send().props.onPress();first.send().props.onPress();});
    assert.equal(sent.length,1);assert.equal(sent[0].alcohol,'Bourbon');assert.equal(sent[0].mixer,'Coke');assert.equal(sent[0].strength,'strong');
    await act(async()=>{finish();await pause(1);});
    await act(async()=>first.send().props.onPress());
    assert.equal(sent.length,1,'a tap after the order lands cannot file it twice');
    await act(async()=>pause(30));
    assert.equal(routes.length,1);assert.equal(routes[0][0],'EventDetails');assert.equal(routes[0][1].openTab,'orders');
    await act(async()=>first.tree.unmount());
    const again=await orderRecent();
    await act(async()=>again.send().props.onPress());
    assert.equal(sent.length,2);assert.equal(sent[1].alcohol,'Bourbon');assert.notEqual(sent[0].clientOrderKey,sent[1].clientOrderKey);
    await act(async()=>{await pause(30);again.tree.unmount();});
  });
  await test('all app-owned alerts use the styled dialog service', async () => {
    function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(nodePath.join(dir,e.name)):[nodePath.join(dir,e.name)]);}
    for(const file of ['App.tsx',...files('src')].filter(f=>/\.tsx?$/.test(f))){
      const s=fs.readFileSync(file,'utf8');
      assert.equal(/import\s*\{[^}]*\bAlert\b[^}]*\}\s*from ['"]react-native['"]/.test(s),false,file);
    }
    assert.ok(fs.readFileSync('App.tsx','utf8').includes('<AppDialogHost />'));
  });
  await test('browser and native guest histories both survive a sign-in handoff', async () => {
    const storage=new Map();const claimed=[];let anonymous=true;
    const upgrade=sourceModule('src/lib/guestUpgrade.ts',{'@react-native-async-storage/async-storage':{getItem:async(k)=>storage.get(k)??null,setItem:async(k,v)=>storage.set(k,v),removeItem:async(k)=>storage.delete(k)},'./supabase':{getSessionUser:async()=>({data:{user:{id:anonymous?'native-guest':'member',is_anonymous:anonymous}}}),supabase:{rpc:async(name,args)=>name==='begin_guest_account_link'?{data:'c'.repeat(64),error:null}:(claimed.push(args.token),{error:null})}},'./network':net});
    await upgrade.acceptGuestUpgradeLink('drink2://invite/'+'a'.repeat(32)+'?guest_link='+'b'.repeat(64));
    await upgrade.prepareGuestUpgrade(); assert.equal(JSON.parse(storage.get('drink2:pending-guest-link')).length,2);
    anonymous=false;await upgrade.finishGuestUpgrade();assert.deepEqual(claimed,['b'.repeat(64),'c'.repeat(64)]);assert.equal(storage.size,0);
  });
  await test('guest spirit-only orders distinguish ice from neat without inventing a mixer', async () => {
    const stock=[{kind:'alcohol',item_key:'bourbon',name:'Bourbon',available:true,quantity:2}];
    const sent=[];
    const {DrinkRequestScreen}=sourceModule('src/screens/DrinkRequestScreen.tsx',{...common,
      '../lib/supabase':{supabase:null},'../lib/events':{getGuestFullMenu:async()=>false},
      '../lib/bar':{...bar,getCachedEventBar:()=>stock,getEventBar:async()=>stock},
      '../lib/drinks':{getSavedDrinks:async()=>[],getMyRecentDrinks:async()=>[],newOrderKey:()=>String(sent.length),createDrinkRequest:async(_e,order)=>{sent.push(order);return{request_id:'r'};}},
      '../lib/sounds':{playSound(){}},'expo-haptics':{selectionAsync:async()=>{},notificationAsync:async()=>{},NotificationFeedbackType:{Success:1}},
    },fastClock);
    // A sent order leaves for the queue, so the neat order is placed from a fresh visit to the menu.
    const open=async()=>{let tree;await act(async()=>{tree=create(React.createElement(DrinkRequestScreen,{navigation:{popTo(){}},route:{params:{eventId:'e',eventTitle:'Night'}}}));});await act(async()=>tree.root.findAll(n=>n.props.label==='Bourbon'&&typeof n.props.onPress==='function')[0].props.onPress());return tree;};
    let tree=await open();
    let press=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    await act(async()=>press('Send order').props.onPress());
    assert.equal(sent[0].name,'Bourbon, on the rocks');assert.equal(sent[0].mixer,null);assert.equal(sent[0].serve.ice,'regular');assert.equal(sent[0].serve.ratio,'1:0');
    await act(async()=>{await pause(30);tree.unmount();});
    tree=await open();
    await act(async()=>press('Customise drink').props.onPress());
    assert.equal(press('With ice').props.accessibilityState.checked,true);
    await act(async()=>press('With ice').props.onPress());
    assert.equal(press('With ice').props.accessibilityState.checked,false);
    await act(async()=>tree.root.findAllByType('Pressable').find(n=>n.findAllByType('Text').some(t=>t.children.includes('Done'))).props.onPress());
    assert.ok(tree.root.findAllByType('Text').some(n=>n.children.includes('Bourbon, neat')),'the mix preview names the neat pour before sending');
    await act(async()=>press('Send order').props.onPress());
    assert.equal(sent[1].name,'Bourbon, neat');assert.equal(sent[1].serve.ice,'none');assert.equal(sent[1].mixer,null);assert.equal(sent[1].serve.ratio,'1:0');
    await act(async()=>{await pause(30);tree.unmount();});
  });
  await test('a guest sees a selected bottle go out of stock without losing the tile or submitting it', async () => {
    let refreshStock, created = 0;
    let quantity = 1;
    const stock = () => [{ kind: 'alcohol', item_key: 'bourbon', name: 'Bourbon', available: true, quantity }];
    const channel = {
      on(_kind, filter, callback) { if (filter.table === 'event_bar_items') refreshStock = callback; return this; },
      subscribe() { return this; },
    };
    const { DrinkRequestScreen } = sourceModule('src/screens/DrinkRequestScreen.tsx', {
      ...common,
      '../lib/supabase': { supabase: { channel: () => channel, removeChannel: async () => {} } },
      '../lib/events': { getGuestFullMenu: async () => false },
      '../lib/bar': { ...bar, getCachedEventBar: stock, getEventBar: async () => stock() },
      '../lib/drinks': { getSavedDrinks: async () => [], getMyRecentDrinks: async () => [], newOrderKey: () => 'order-key',
        createDrinkRequest: async () => { created++; return { request_id: 'r' }; } },
      '../lib/sounds': { playSound() {} },
      'expo-haptics': { selectionAsync: async () => {} },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(DrinkRequestScreen, {
      navigation: { popTo() {} }, route: { params: { eventId: 'e', eventTitle: 'Night' } },
    })); });
    const press = label => tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label);
    await act(async () => press('Bourbon').props.onPress());
    quantity = 0;
    // Stock changes are gathered for 400 ms, so a burst of pours is one menu read.
    await act(async () => { refreshStock(); await pause(450); });
    assert.equal(press('Bourbon, out of stock').props.disabled, true);
    assert.equal(press('Send order').props.disabled, true);
    assert.ok(press('Send order').findAllByType('Text').some(node => node.children.includes('Out of stock')));
    await act(async () => press('Send order').props.onPress());
    assert.equal(created, 0);
    quantity = 1;
    await act(async () => { refreshStock(); await pause(450); });
    assert.equal(press('Bourbon').props.accessibilityState.selected, true);
    assert.equal(press('Send order').props.disabled, false);
    await act(async () => tree.unmount());
  });
  await test('cocktail customisation preserves selection and submits strength, delivery and notes', async () => {
    const recipe={key:'gin-tonic',name:'Gin & tonic',alcohol:'Gin',mixer:'Tonic water, lime',strength:'standard',tint:'#DDDFCC'};
    let sent;
    const {DrinkRequestScreen}=sourceModule('src/screens/DrinkRequestScreen.tsx',{...common,...menuTabs(),
      '../lib/supabase':{supabase:null},'../lib/events':{getGuestFullMenu:async()=>false},
      '../lib/bar':{...bar,getCachedEventBar:()=>[],getEventBar:async()=>[],buildBarMenu:()=>({pours:[],mixers:[],waters:[],cocktails:[recipe]})},
      '../lib/drinks':{getSavedDrinks:async()=>[],getMyRecentDrinks:async()=>[],newOrderKey:()=>'order-key',createDrinkRequest:async(_e,order)=>{sent=order;return{request_id:'r'};}},
      '../lib/sounds':{playSound(){}},'expo-haptics':{selectionAsync:async()=>{},notificationAsync:async()=>{},NotificationFeedbackType:{Success:1}},
    },fastClock);
    let tree;await act(async()=>{tree=create(React.createElement(DrinkRequestScreen,{navigation:{popTo(){}},route:{params:{eventId:'e',eventTitle:'Night'}}}));});
    const press=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    await chooseMenuTab(tree,'Cocktails');await act(async()=>press('Gin & tonic').props.onPress());
    await act(async()=>press('Customise drink').props.onPress());await act(async()=>press('Strong').props.onPress());
    assert.equal(press('Gin & tonic').props.accessibilityState.checked,true);
    await act(async()=>press('Bring it to me').props.onPress());
    await act(async()=>tree.root.findAllByType('TextInput').find(n=>n.props.accessibilityLabel==='Order note').props.onChangeText('Less sweet'));
    await act(async()=>tree.root.findAllByType('Pressable').find(n=>n.findAllByType('Text').some(t=>t.children.includes('Done'))).props.onPress());
    await act(async()=>press('Send order').props.onPress());
    assert.equal(sent.strength,'strong');assert.equal(sent.serve.ratio,'80:20');assert.equal(sent.fulfilmentMode,'delivery');assert.equal(sent.notes,'Less sweet');assert.equal(sent.mixer,recipe.mixer);assert.equal(sent.serve.glass,'auto');
    await act(async()=>tree.unmount());
  });
  await test('staff on-the-rocks selection queues only the spirit with regular ice', async () => {
    const stock=[{kind:'alcohol',item_key:'bourbon',name:'Bourbon',available:true,quantity:2}];let sent;
    const {ManualOrderSheet}=sourceModule('src/components/ManualOrderSheet.tsx',{...common,
      './useKeyboardInset':{useKeyboardInset:()=>0},'../lib/supabase':{supabase:null},'../lib/bar':{...bar,getEventBar:async()=>stock},
      '../lib/drinks':{getMyRecentDrinks:async()=>[],newOrderKey:()=>'staff-key',createDrinkRequest:async(_e,order)=>{sent=order;throw new Error('capture only');}},
      'expo-haptics':{impactAsync:async()=>{},ImpactFeedbackStyle:{Light:1,Medium:2}},
    });
    let tree;await act(async()=>{tree=create(React.createElement(ManualOrderSheet,{eventId:'e',requests:[],visible:true,unrestricted:false,onClose(){},onCreated(){}}));});
    await settleManualSheet(tree);
    const press=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    await act(async()=>press('Bourbon').props.onPress());await act(async()=>press('On the rocks').props.onPress());
    await act(async()=>tree.root.findAllByType('TextInput').find(n=>n.props.placeholder==='Name or @handle').props.onChangeText('Guest'));
    await act(async()=>tree.root.findAllByType('SpringPressable').find(n=>n.findAllByType('Text').some(t=>t.children.includes('Add order for Guest'))).props.onPress());
    assert.equal(sent.name,'Bourbon, on the rocks');assert.equal(sent.mixer,null);assert.equal(sent.serve.ratio,'1:0');assert.equal(sent.serve.ice,'regular');assert.equal(sent.serve.glass,'rocks');
    await act(async()=>tree.unmount());
  });
  await test('staff cached menu is ready during entry and revalidation waits until motion settles', async () => {
    const stock = [{kind:'alcohol',item_key:'bourbon',name:'Bourbon',available:true,quantity:2}];
    let reads = 0;
    const { ManualOrderSheet } = sourceModule('src/components/ManualOrderSheet.tsx', { ...common,
      './useKeyboardInset': { useKeyboardInset: () => 0 }, '../lib/supabase': { supabase: null },
      '../lib/bar': { ...bar, getEventBar: async () => { reads++; return stock; } },
      '../lib/drinks': { getMyRecentDrinks: async () => [] },
    });
    const props = { eventId: 'e', initialStock: stock, requests: [], visible: true, unrestricted: false, onClose() {}, onCreated() {} };
    let tree; await act(async () => { tree = create(React.createElement(ManualOrderSheet, props)); });
    assert.equal(reads, 0);
    assert.ok(tree.root.findAllByType('Pressable').some(node => node.props.accessibilityLabel === 'Bourbon'));
    const entered = tree.root.findAll(node => node.type?.name === 'SmoothModal')[0].props.onEntered;
    await settleManualSheet(tree); assert.equal(reads, 1);
    await act(async () => tree.update(React.createElement(ManualOrderSheet, { ...props, visible: false })));
    await act(async () => entered()); assert.equal(reads, 1, 'a late entry callback cannot refresh a closed form');
    await act(async () => tree.unmount());
  });
  await test('the guest builder starts empty, dedupes mixers, and allows two mixers only with a two-mixer base', async () => {
    const stock=[{kind:'alcohol',item_key:'bourbon',name:'Bourbon',available:true,quantity:2},{kind:'alcohol',item_key:'vodka',name:'Vodka',available:true,quantity:2},{kind:'mixer',item_key:'coke',name:'Coke',available:true,quantity:2},{kind:'mixer',item_key:'lemonade',name:'Lemonade',available:true,quantity:2},{kind:'water',item_key:'coke',name:'Coke',available:true,quantity:2}];
    const sent=[];
    const {DrinkRequestScreen}=sourceModule('src/screens/DrinkRequestScreen.tsx',{...common,
      '../lib/supabase':{supabase:null},'../lib/events':{getGuestFullMenu:async()=>false},
      '../lib/bar':{...bar,getCachedEventBar:()=>stock,getEventBar:async()=>stock},
      '../lib/drinks':{getSavedDrinks:async()=>[],getMyRecentDrinks:async()=>[],newOrderKey:()=>String(sent.length),createDrinkRequest:async(_e,order)=>{sent.push(order);return{request_id:'r'};}},
      '../lib/sounds':{playSound(){}},'expo-haptics':{selectionAsync:async()=>{},notificationAsync:async()=>{},NotificationFeedbackType:{Success:1}},
    },fastClock);
    let tree;await act(async()=>{tree=create(React.createElement(DrinkRequestScreen,{navigation:{popTo(){}},route:{params:{eventId:'e',eventTitle:'Night'}}}));});
    const tiles=label=>tree.root.findAll(n=>n.props.label===label&&typeof n.props.onPress==='function');
    const send=()=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Send order');
    assert.equal(tiles('Bourbon')[0].props.selected,false);assert.equal(tiles('Alcohol free')[0].props.selected,false);
    assert.equal(tiles('Coke').length,1,'one Coke tile even when stocked twice');
    assert.equal(send().props.disabled,true,'nothing to send until something is picked');
    await act(async()=>tiles('Bourbon')[0].props.onPress());
    await act(async()=>tiles('Coke')[0].props.onPress());
    await act(async()=>tiles('Lemonade')[0].props.onPress());
    assert.equal(tiles('Coke')[0].props.selected,false,'bourbon takes one mixer: the new pick swaps it');assert.equal(tiles('Lemonade')[0].props.selected,true);
    await act(async()=>tiles('Vodka')[0].props.onPress());
    assert.equal(tiles('Lemonade')[0].props.selected,true);assert.equal(tiles('Coke')[0].props.selected,false,'choosing a base never picks a mixer');
    await act(async()=>tiles('Coke')[0].props.onPress());
    assert.equal(tiles('Coke')[0].props.selected,true);assert.equal(tiles('Lemonade')[0].props.selected,true);
    await act(async()=>tiles('Bourbon')[0].props.onPress());
    assert.equal(tiles('Lemonade')[0].props.selected,false,'back on a one-mixer base only the newest pick stays');assert.equal(tiles('Coke')[0].props.selected,true);
    await act(async()=>tiles('Vodka')[0].props.onPress());await act(async()=>tiles('Lemonade')[0].props.onPress());
    await act(async()=>send().props.onPress());
    assert.equal(sent[0].alcohol,'Vodka');assert.equal(sent[0].mixer,'Coke');assert.equal(sent[0].mixer2,'Lemonade');assert.equal(sent[0].name,'Vodka, coke & lemonade');assert.equal(sent[0].serve.glass,'rocks');
    await act(async()=>{await pause(30);tree.unmount();});
  });
  await test('rapid confirmation taps show one prompt and stale prompts cannot order after leaving', async () => {
    const stock=[{kind:'alcohol',item_key:'beer',name:'Beer',available:true,quantity:2}];const prompts=[];let sent=0;
    const {DrinkRequestScreen}=sourceModule('src/screens/DrinkRequestScreen.tsx',{...common,
      '../lib/supabase':{supabase:null},'../lib/events':{getGuestFullMenu:async()=>false},'../lib/bar':{...bar,getCachedEventBar:()=>stock,getEventBar:async()=>stock},
      '../lib/preferences':{getPreferences:()=>({confirm_orders:true})},'../lib/dialogs':{AppAlert:{alert:(...args)=>prompts.push(args)}},
      '../lib/drinks':{getSavedDrinks:async()=>[],getMyRecentDrinks:async()=>[],newOrderKey:()=>'key',createDrinkRequest:async()=>{sent++;return{request_id:'r'};}},
      '../lib/sounds':{playSound(){}},'expo-haptics':{selectionAsync:async()=>{},notificationAsync:async()=>{},NotificationFeedbackType:{Success:1}},
    });
    let tree;const props={navigation:{popTo(){}},route:{params:{eventId:'e',eventTitle:'Night'}}};
    await act(async()=>{tree=create(React.createElement(DrinkRequestScreen,props));});
    await act(async()=>tree.root.findAll(n=>n.props.label==='Beer'&&typeof n.props.onPress==='function')[0].props.onPress());
    const send=()=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Send order');
    await act(async()=>{send().props.onPress();send().props.onPress();send().props.onPress();});assert.equal(prompts.length,1);
    await act(async()=>prompts[0][2].find(b=>b.style==='cancel').onPress());
    await act(async()=>send().props.onPress());assert.equal(prompts.length,2);
    await act(async()=>tree.unmount());await act(async()=>prompts[1][2].find(b=>b.text==='Send order').onPress());assert.equal(sent,0);
  });
  await test('a slow staff order cannot overwrite the next form after closing and reopening', async () => {
    const stock=[{kind:'alcohol',item_key:'bourbon',name:'Bourbon',available:true,quantity:2}];let finish;const sent=[];let refreshed=0;
    const {ManualOrderSheet}=sourceModule('src/components/ManualOrderSheet.tsx',{...common,
      './useKeyboardInset':{useKeyboardInset:()=>0},'../lib/supabase':{supabase:null},'../lib/bar':{...bar,getEventBar:async()=>stock},
      '../lib/drinks':{getMyRecentDrinks:async()=>[],newOrderKey:()=>String(sent.length),createDrinkRequest:async(_e,order)=>{sent.push(order);if(sent.length===1)await new Promise(resolve=>finish=resolve);return{request_id:'r'+sent.length};}},
      '../lib/sounds':{playSound(){}},'expo-haptics':{impactAsync:async()=>{},notificationAsync:async()=>{},ImpactFeedbackStyle:{Light:1,Medium:2},NotificationFeedbackType:{Success:1}},
    });
    const props={eventId:'e',requests:[],visible:true,unrestricted:false,onClose(){},onCreated(){refreshed++;if(refreshed===2)throw new Error('refresh failed after commit');}};
    let tree;await act(async()=>{tree=create(React.createElement(ManualOrderSheet,props));});
    await settleManualSheet(tree);
    const press=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    const person=()=>tree.root.findAllByType('TextInput').find(n=>n.props.placeholder==='Name or @handle');
    const queue=()=>tree.root.findAllByType('SpringPressable').find(n=>n.findAllByType('Text').some(t=>String(t.children).startsWith('Add order for')));
    await act(async()=>press('Bourbon').props.onPress());await act(async()=>press('On the rocks').props.onPress());await act(async()=>person().props.onChangeText('First'));
    await act(async()=>{queue().props.onPress();});
    await act(async()=>tree.update(React.createElement(ManualOrderSheet,{...props,visible:false})));
    await act(async()=>tree.update(React.createElement(ManualOrderSheet,props)));
    await act(async()=>press('Bourbon').props.onPress());await act(async()=>press('On the rocks').props.onPress());await act(async()=>person().props.onChangeText('Second'));
    await act(async()=>{finish();await pause(1);});assert.equal(person().props.value,'Second');assert.equal(refreshed,1);
    await act(async()=>queue().props.onPress());assert.equal(sent.length,2);assert.equal(sent[1].forName,'Second');assert.equal(refreshed,2);
    assert.ok(tree.root.findAllByType('AnimatedText').some(n=>n.children.includes('On the board')));
    await act(async()=>tree.unmount());
  });
  await test('custom bar orders take base, mixer and add without search or a required name', async () => {
    const stock=[{kind:'alcohol',item_key:'bourbon',name:'Bourbon',available:true,quantity:2},{kind:'mixer',item_key:'coke',name:'Coke',available:true,quantity:2}];let sent;
    const {ManualOrderSheet}=sourceModule('src/components/ManualOrderSheet.tsx',{...common,
      './useKeyboardInset':{useKeyboardInset:()=>0},'../lib/supabase':{supabase:null},'../lib/bar':{...bar,getEventBar:async()=>stock},
      '../lib/drinks':{getMyRecentDrinks:async()=>[],newOrderKey:()=>'fast-key',createDrinkRequest:async(_e,order)=>{sent=order;return{request_id:'r'};}},
      '../lib/sounds':{playSound(){}},'expo-haptics':{impactAsync:async()=>{},notificationAsync:async()=>{},ImpactFeedbackStyle:{Light:1,Medium:2},NotificationFeedbackType:{Success:1}},
    });
    let tree;await act(async()=>{tree=create(React.createElement(ManualOrderSheet,{eventId:'e',requests:[],visible:true,unrestricted:false,onClose(){},onCreated(){}}));});
    await settleManualSheet(tree);
    const press=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    assert.ok(press('Bourbon'));assert.ok(press('Coke'));assert.equal(press('Coke').props.disabled,true);
    assert.equal(tree.root.findAllByType('TextInput').some(n=>n.props.accessibilityLabel==='Search bar menu'),false);
    await act(async()=>press('Bourbon').props.onPress());assert.equal(press('Coke').props.disabled,false);
    await act(async()=>press('Coke').props.onPress());
    assert.equal(tree.root.findAllByType('TextInput').some(n=>n.props.autoFocus),false);
    await act(async()=>tree.root.findAllByType('SpringPressable').find(n=>n.findAllByType('Text').some(t=>t.children.includes('Add to bar'))).props.onPress());
    assert.equal(sent.alcohol,'Bourbon');assert.equal(sent.mixer,'Coke');assert.equal(sent.forName,'Walk-up');assert.equal(sent.serve.ice,'regular');
    await act(async()=>tree.unmount());
  });
  await test('gallery download-all saves fresh photos beyond the visible grid and locks repeated taps', async () => {
    let reads=0,finish;const exported=[];
    const photos=Array.from({length:24},(_,n)=>({id:String(n+1),event_id:'e',uploader_id:'g',signed_url:'url'+n,storage_path:'e/'+n+'.jpg'}));
    const {InlineEventGallery}=sourceModule('src/components/InlineEventGallery.tsx',{...common,'../lib/gallery':{getEventPhotos:async()=>++reads===1?photos.slice(0,21):photos,exportEventGallery:async(targets,_title,progress)=>{exported.push(targets.map(p=>p.id));progress(1,targets.length);await new Promise(resolve=>finish=resolve);return targets.length;}}});
    let tree;await act(async()=>{tree=create(React.createElement(InlineEventGallery,{eventId:'e',title:'Night',initialPhotos:photos.slice(0,18),userId:'g',manage:false,canUpload:true,onCamera(){}}));});
    const download=()=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Download all photos');
    assert.ok(download());assert.equal(tree.root.findAll(n=>n.props.accessibilityLabel==='Select photos').length,0);
    assert.equal(tree.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Event photo ')).length,18);
    await act(async()=>{download().props.onPress();download().props.onPress();});
    assert.equal(exported.length,1);assert.equal(exported[0].length,24);assert.ok(exported[0].includes('24'));
    assert.equal(download().props.disabled,true);assert.ok(tree.root.findAllByType('Text').some(n=>n.children.includes('Saving 1 of 24')));
    await act(async()=>finish());assert.equal(download().props.disabled,false);
    await act(async()=>tree.unmount());
  });
  await test('gallery tab selects and saves a subset without opening the separate screen', async () => {
    let finish;let haptics=0;const exported=[];
    const photos=[1,2,3].map(n=>({id:String(n),event_id:'e',uploader_id:n===2?'other':'g',storage_path:'e/g/'+n+'.jpg',signed_url:'url'+n,taken_at:new Date().toISOString()}));
    const {InlineEventGallery}=sourceModule('src/components/InlineEventGallery.tsx',{...common,'expo-haptics':{impactAsync:async()=>{haptics++;},selectionAsync:async()=>{},ImpactFeedbackStyle:{Medium:2}},'../lib/gallery':{getEventPhotos:async()=>photos,exportEventGallery:async(targets)=>{exported.push(targets.map(p=>p.id));await new Promise(resolve=>finish=resolve);return targets.length;}}});
    let tree;await act(async()=>{tree=create(React.createElement(InlineEventGallery,{eventId:'e',title:'Night',initialPhotos:photos,userId:'g',manage:false,canUpload:true,onCamera(){}}));});
    const press=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    // Selection needs a deliberate hold (the tile's own squish-and-tick tuning), never an ordinary tap.
    const hold=press('Event photo 1').props.delayLongPress;assert.ok(hold>=400&&hold<=800,`long-press delay ${hold}`);
    await act(async()=>press('Event photo 1').props.onLongPress());assert.equal(haptics,1);
    assert.equal(press('Event photo 1').props.accessibilityState.selected,true);
    // A repeated long press while already selecting is inert: it neither resets the selection nor gives start-selection feedback.
    await act(async()=>press('Event photo 1').props.onLongPress());const repeatHaptics=haptics;
    assert.equal(press('Event photo 1').props.accessibilityState.selected,true);
    await act(async()=>press('Event photo 3').props.onPress());
    await act(async()=>{press('Save selected photos').props.onPress();press('Save selected photos').props.onPress();});
    assert.deepEqual(exported,[['1','3']]);
    await act(async()=>{finish();await pause(1);});await act(async()=>press('Event photo 2').props.onPress());
    assert.equal(Boolean(tree.root.findAllByType('IconButton').find(n=>n.props.accessibilityLabel==='Delete selected photos')),false);
    await act(async()=>tree.unmount());
    assert.equal(repeatHaptics,1,'a long press that cannot start a new selection must not buzz as if it had');
  });
  await test('gallery tab opens large previews, saves an individual original and keeps every photo inline', async () => {
    const exported=[];let camera=0;
    const photos=Array.from({length:21},(_,n)=>({id:String(n+1),event_id:'e',uploader_id:'other',signed_url:'url'+n,storage_path:'e/'+n+'.jpg'}));
    const {InlineEventGallery}=sourceModule('src/components/InlineEventGallery.tsx',{...common,'../lib/gallery':{getEventPhotos:async()=>photos,exportEventGallery:async(targets)=>{exported.push(targets.map(p=>p.id));return targets.length;}}},fastClock);
    let tree;await act(async()=>{tree=create(React.createElement(InlineEventGallery,{eventId:'e',title:'Night',initialPhotos:photos,userId:'g',manage:false,canUpload:true,onCamera(){camera++;}}));});
    const press=label=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel===label);
    const textButton=text=>tree.root.findAllByType('Pressable').find(n=>n.findAllByType('Text').some(t=>t.children.includes(text)));
    assert.equal(tree.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Event photo ')).length,18);
    assert.equal(tree.root.findAllByType('Text').some(t=>/full gallery/i.test(t.children.join(''))),false);
    await act(async()=>tree.root.findAllByType('SpringPressable').find(n=>n.props.accessibilityLabel==='Take photo').props.onPress());assert.equal(camera,1);
    await act(async()=>textButton('Show more photos').props.onPress());assert.ok(press('Event photo 21'));
    await act(async()=>press('Event photo 20').props.onPress());assert.equal(tree.root.findByType('Modal').props.visible,true);
    const large=tree.root.findAll(n=>n.props.contain===true&&n.props.photo?.id==='20');assert.ok(large.length>0);
    assert.equal(tree.root.findAllByType('IconButton').some(n=>n.props.accessibilityLabel==='Delete photo'),false);
    await act(async()=>textButton('Save photo').props.onPress());
    assert.deepEqual(exported, [], 'saving waits for native modal dismissal');
    await act(async()=>{tree.root.findByType('Modal').props.onDismiss();await pause(15);});assert.deepEqual(exported,[['20']]);
    assert.equal(tree.root.findAll(n=>n.type?.name==='SmoothModal')[0].props.visible,false);await act(async()=>tree.unmount());
  });
  await test('gallery camera taps open the camera and long presses upload a picked image once', async () => {
    const uploads = [];
    let cameraOpens = 0, pickerOpens = 0, resolvePicker;
    const uploaded = { id: 'new', uploader_id: 'g', signed_url: 'url', storage_path: 'e/new.jpg' };
    const { InlineEventGallery } = sourceModule('src/components/InlineEventGallery.tsx', {
      ...common,
      'expo-haptics': { selectionAsync: async () => {} },
      'expo-image-picker': { launchImageLibraryAsync: async (options) => {
        pickerOpens++;
        assert.equal(options.mediaTypes.join(','), 'images');
        return new Promise(resolve => { resolvePicker = resolve; });
      } },
      '../lib/gallery': {
        getEventPhotos: async () => uploads.length ? [uploaded] : [],
        uploadEventPhoto: async (...args) => { uploads.push(args); },
      },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(InlineEventGallery, {
      eventId: 'e', title: 'Night', initialPhotos: [], userId: 'g', manage: false,
      canUpload: true, onCamera: () => cameraOpens++,
    })); });
    const shutter = () => tree.root.findAllByType('SpringPressable').find(node => node.props.accessibilityLabel === 'Take photo');
    await act(async () => shutter().props.onPress());
    assert.equal(cameraOpens, 1);
    await act(async () => { shutter().props.onLongPress(); shutter().props.onLongPress(); });
    assert.equal(pickerOpens, 1);
    await act(async () => resolvePicker({ canceled: true }));
    assert.deepEqual(uploads, []);
    await act(async () => shutter().props.onAccessibilityAction({ nativeEvent: { actionName: 'pickPhoto' } }));
    await act(async () => resolvePicker({ canceled: false, assets: [{ uri: 'file:///photo.jpg' }] }));
    assert.deepEqual(uploads, [['e', 'file:///photo.jpg']]);
    assert.equal(cameraOpens, 1);
    assert.ok(tree.root.findAllByType('Pressable').some(node => node.props.accessibilityLabel === 'Event photo 1'));
    await act(async () => tree.unmount());
  });
  await test('gallery haptic failure keeps inline selection usable', async () => {
    let haptics=0;const photo={id:'p',uploader_id:'g',signed_url:'url',storage_path:'e/p.jpg'};
    const {InlineEventGallery}=sourceModule('src/components/InlineEventGallery.tsx',{...common,'expo-haptics':{impactAsync:async()=>{haptics++;throw new Error('Unavailable');},ImpactFeedbackStyle:{Medium:2}},'../lib/gallery':{getEventPhotos:async()=>[photo]}});
    let tree;await act(async()=>{tree=create(React.createElement(InlineEventGallery,{eventId:'e',title:'Night',initialPhotos:[photo],userId:'g',manage:false,canUpload:true,onCamera(){}}));});
    await act(async()=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Event photo 1').props.onLongPress());
    assert.equal(haptics,1);assert.ok(tree.root.findAllByType('Pressable').some(n=>n.props.accessibilityLabel==='Save selected photos'&&!n.props.disabled));await act(async()=>tree.unmount());
  });
  await test('an empty Home priority slot has no caught-up message or reserved height', async () => {
    const {HomePriorityAlerts}=sourceModule('src/components/HomePriorityAlerts.tsx',{...common,'./ProfileAvatar':{ProfileAvatar:'ProfileAvatar'},'../lib/supabase':{supabase:null,getSessionUser:async()=>({data:{user:{id:'viewer'}}})},'../lib/friends':{getPendingFriendRequests:async()=>[]},'../lib/activity':{getPriorityActivity:async()=>[]}});
    let tree;await act(async()=>{tree=create(React.createElement(HomePriorityAlerts,{availableHeight:500,invitations:[],responding:new Set(),onInvite(){},onOpen(){},onProfile(){}}));});
    assert.equal(tree.root.findAllByType('Text').length,0);const slot=tree.root.findAllByType('View').find(n=>n.props.testID==='home-priority-slot');assert.equal(slot.props.style[1].marginVertical,0);await act(async()=>tree.unmount());
  });
  await test('gallery image refreshes a failed URL once and offers an explicit retry afterward', async () => {
    let calls=0;
    const {GalleryImage}=sourceModule('src/components/GalleryImage.tsx',{...common,'../lib/gallery':{refreshEventPhotoUrl:async()=>{calls++;return'fresh-'+calls;}}});
    let tree;await act(async()=>{tree=create(React.createElement(GalleryImage,{photo:{id:'p',signed_url:'expired',storage_path:'e/p.jpg'}}));});
    await act(async()=>tree.root.findByType('Image').props.onError());assert.equal(calls,1);assert.equal(tree.root.findByType('Image').props.source.uri,'fresh-1');
    await act(async()=>tree.root.findByType('Image').props.onError());assert.equal(calls,1);
    await act(async()=>tree.root.findByType('Pressable').props.onPress());assert.equal(calls,2);assert.equal(tree.root.findByType('Image').props.source.uri,'fresh-2');
    await act(async()=>tree.unmount());
  });
  await test('camera uploads read native file bytes directly and reject an empty file', async () => {
    let empty=false,uploaded=0;
    class File{constructor(uri){assert.equal(uri,'file:///camera.jpg');}async arrayBuffer(){return new ArrayBuffer(empty?0:4);}}
    const gallery=sourceModule('src/lib/gallery.ts',{'./supabase':{getSessionUser:async()=>({data:{user:{id:'g'}}}),supabase:{storage:{from:()=>({upload:async(_p,body)=>{uploaded++;assert.equal(body.byteLength,4);return{error:null};},createSignedUrl:async()=>({data:{signedUrl:'signed'}})})},from:()=>({insert:()=>({select:()=>({single:async()=>({data:{id:'p',event_id:'e',uploader_id:'g',storage_path:'path'}})})})})}},'expo-file-system':{File},'expo-media-library/legacy':{},'react-native':native,'./network':net,'./photoShrink':{EVENT_PHOTO_EDGE:1600,shrinkPhoto:async(uri,edge)=>{assert.equal(edge,1600);return uri;}}});
    assert.equal((await gallery.uploadEventPhoto('e','file:///camera.jpg')).signed_url,'signed');assert.equal(uploaded,1);
    empty=true;await assert.rejects(gallery.uploadEventPhoto('e','file:///camera.jpg'),/empty/);assert.equal(uploaded,1);
  });
  await test('activity history marks alerts read and opens only known app destinations', async () => {
    let rows=Array.from({length:6},(_,n)=>({id:'a'+n,kind:'event-update',title:'Activity '+n,body:'An update',data:{screen:'EventDetails',eventId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'},created_at:'2026-10-16T04:00:00Z',read_at:null}));const opened=[],marked=[];
    const {HomeActivity}=sourceModule('src/components/HomeActivity.tsx',{...common,'../lib/supabase':{supabase:null,getSessionUser:async()=>({data:{user:{id:'g'}}})},'../lib/refresh':sourceModule('src/lib/refresh.ts',{},fastClock),'../lib/activity':{getMyActivity:async()=>({items:rows,unread:rows.filter(r=>!r.read_at).length}),markActivityRead:async(ids)=>{marked.push(ids);rows=rows.map(r=>!ids||ids.includes(r.id)?{...r,read_at:'now'}:r);}}},fastClock);
    let tree;await act(async()=>{tree=create(React.createElement(HomeActivity,{onOpen:d=>opened.push(d)}));});
    const button=text=>tree.root.findAllByType('Pressable').find(n=>n.findAllByType('Text').some(t=>t.children.includes(text)));
    assert.equal(tree.root.findAllByType('Text').some(t=>t.children.includes('Activity 5')),false);
    await act(async()=>button('View all activity').props.onPress());assert.ok(tree.root.findAllByType('Text').some(t=>t.children.includes('Activity 5')));
    await act(async()=>tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel?.startsWith('Unread: Activity 0')).props.onPress());
    assert.equal(marked[0].join(','),'a0');assert.equal(opened[0].screen,'EventDetails');
    await act(async()=>button('Mark all read').props.onPress());assert.equal(marked[1],undefined);
    await act(async()=>tree.unmount());
  });
  await test('popup close cross cancels safely and never invokes a destructive action', async () => {
    let cancelled=0,deleted=0;
    const dialogs=sourceModule('src/lib/dialogs.ts');
    const {AppDialogHost}=sourceModule('src/components/AppDialogHost.tsx',{...common,'../lib/dialogs':dialogs},fastClock);
    let tree;await act(async()=>{tree=create(React.createElement(AppDialogHost));dialogs.AppAlert.alert('Delete?','Confirm',[{text:'Keep',style:'cancel',onPress:()=>cancelled++},{text:'Delete',style:'destructive',onPress:()=>deleted++}]);});
    await act(async()=>{tree.root.findAllByType('Pressable').find(n=>n.props.accessibilityLabel==='Close notice').props.onPress();await pause(4);});
    assert.equal(cancelled,1, 'the cancel action runs as the exit starts');assert.equal(dialogs.getDialog()?.title,'Delete?', 'the dialog stays queued until its exit ends');
    await act(async()=>tree.root.findByType('Modal').props.onDismiss());
    assert.equal(cancelled,1);assert.equal(deleted,0);assert.equal(dialogs.getDialog(),null);
    await act(async()=>tree.unmount());
  });
  await test('Home shares a three-alert budget, excludes routine traffic and duplicate bartender alerts', async () => {
    const priority=sourceModule('src/lib/homePriority.ts');
    const activity=(kind,id,extra={})=>({id,kind,title:id,body:id,data:{screen:'EventDetails'},created_at:'2026-10-16T04:00:00Z',read_at:null,...extra});
    const rows=priority.homePriorityItems([{friendship_id:'f',created_at:'2026-10-16T01:00:00Z'}],[{request_id:'b',created_at:'2026-10-16T02:00:00Z'}],[
      activity('drink-ready','drink'),activity('new-order','order'),activity('event-update','update'),activity('event-ended','end'),activity('event-invite','direct'),
      activity('event-invite','duplicate',{data:{screen:'Home',inviteRequestId:'b'}}),activity('event-access','access'),activity('event-invite','read',{read_at:'now'}),
    ]);
    assert.equal(rows.map(r=>r.key).join(','),'bartender:b,friend:f,activity:access,activity:direct');
    assert.equal(priority.homeAlertCapacity(1000),3);assert.equal(priority.homeAlertCapacity(210),3);assert.equal(priority.homeAlertCapacity(94),1);assert.equal(priority.homeAlertCapacity(35),0);
    assert.equal(priority.homeAlertCapacity(210,2),1);
    for(const scale of [1,1.3,2])for(const height of [0,35,94,210,400,1000]){const cap=priority.homeAlertCapacity(height,scale);assert.ok(cap<=3);if(cap)assert.ok(cap*priority.homeAlertRowHeight(scale)<=height);}
  });
  await test('bottle and cocktail gradients pass the native SVG extractor without invalid offsets', async () => {
    const warnings=[];
    const extract=sourceModule('node_modules/react-native-svg/src/lib/extract/extractGradient.ts',{
      react:React,'react-native':{processColor:()=>0xff112233},'./extractOpacity':{__esModule:true,default:()=>1},'./extractTransform':{__esModule:true,default:()=>null},'../units':{__esModule:true,default:{objectBoundingBox:0}},
    },{console:{...console,warn:(message)=>warnings.push(message)}}).default;
    const artwork=sourceModule('src/components/DrinkArtwork.tsx',common);
    let tree;await act(async()=>{tree=create(React.createElement(React.Fragment,null,React.createElement(artwork.BottleArtwork,{itemKey:'bourbon',tint:'#A06832'}),React.createElement(artwork.CocktailArtwork,{name:'Negroni',tint:'#CE5A29'})));});
    const gradients=tree.root.findAllByType('LinearGradient').map(node=>extract(node.props,null));
    assert.equal(gradients.length,4);assert.equal(warnings.length,0);
    assert.ok(gradients.some(g=>g.gradient.some((value,index)=>index%2===0&&value===0.22)));
    await act(async()=>tree.unmount());
  });
  await test('Home priority query filters unread important alerts before limiting and checks the recipient', async () => {
    const calls=[];const query=new Proxy({then:resolve=>resolve({data:[],error:null})},{get(target,key){if(key==='then')return target.then;return(...args)=>{calls.push([key,...args]);return query;};}});
    const activity=sourceModule('src/lib/activity.ts',{'./supabase':{supabase:{from:()=>query},getSessionUser:async()=>({data:{user:{id:'viewer'}}})},'./network':net});
    await activity.getPriorityActivity();
    assert.ok(calls.some(c=>c[0]==='eq'&&c[1]==='recipient'&&c[2]==='viewer'));
    assert.ok(calls.some(c=>c[0]==='is'&&c[1]==='read_at'&&c[2]===null));
    assert.equal(calls.find(c=>c[0]==='in')[2].join(','),'event-invite,event-access');
    assert.ok(calls.findIndex(c=>c[0]==='in')<calls.findIndex(c=>c[0]==='limit'));assert.equal(calls.find(c=>c[0]==='limit')[1],5);
  });
  await test('Home renders one bounded priority list and friend responses cannot double-submit', async () => {
    let finish,answered=0;let friends=Array.from({length:8},(_,n)=>({friendship_id:'f'+n,profile_id:'p'+n,display_name:'Friend '+n,created_at:'2026-10-16T04:00:00Z'}));
    const {HomePriorityAlerts}=sourceModule('src/components/HomePriorityAlerts.tsx',{...common,'./ProfileAvatar':{ProfileAvatar:'ProfileAvatar'},'../lib/supabase':{supabase:null,getSessionUser:async()=>({data:{user:{id:'viewer'}}})},'../lib/refresh':sourceModule('src/lib/refresh.ts',{},fastClock),'../lib/friends':{getPendingFriendRequests:async()=>friends,respondFriendRequest:async(id)=>{answered++;await new Promise(resolve=>finish=resolve);friends=friends.filter(f=>f.friendship_id!==id);}},'../lib/activity':{getPriorityActivity:async()=>[],markActivityRead:async()=>{}}},fastClock);
    let tree;await act(async()=>{tree=create(React.createElement(HomePriorityAlerts,{invitations:[{request_id:'b',event_title:'Tonight',host_name:'Sam',created_at:'2026-10-16T03:00:00Z'}],responding:new Set(),onInvite(){},onOpen(){},onProfile(){}}));});
    const slot=()=>tree.root.findAllByType('View').find(n=>n.props.testID==='home-priority-slot');
    await act(async()=>slot().props.onLayout({nativeEvent:{layout:{height:1000}}}));
    const accepts=()=>tree.root.findAllByType('Pressable').filter(n=>n.props.accessibilityLabel?.startsWith('Accept '));
    assert.equal(accepts().length,3);assert.equal(tree.root.findAllByType('ScrollView').length,0);
    await act(async()=>{accepts()[0].props.onPress();accepts()[0].props.onPress();});assert.equal(answered,1);
    await act(async()=>{finish();await pause(2);});
    await act(async()=>slot().props.onLayout({nativeEvent:{layout:{height:94}}}));assert.equal(accepts().length,1);
    await act(async()=>slot().props.onLayout({nativeEvent:{layout:{height:35}}}));assert.equal(accepts().length,0);
    await act(async()=>tree.unmount());
  });
  await require('./stock-feature-regressions.cjs')({ test, sourceModule, React, create, act, common, native, fastClock, pause });
  await require('./event-resume-regressions.cjs')({ test, sourceModule, React, create, act, common, native, fastClock, pause });
  await require('./rounds-ui-regressions.cjs')({ test, sourceModule, React, create, act, common, native, fastClock, pause });
  await require('./party-ui-regressions.cjs')({ test, sourceModule, React, create, act, common, native, fastClock, pause });
  await test('stock usage slider previews without writes, ignores vertical scroll, and commits once on release',async()=>{
    let gestures;const writes=[];
    const {StockUsageSlider}=sourceModule('src/components/AutoStockControl.tsx',{...common,'../lib/supabase':{supabase:null},'react-native':{...native,PanResponder:{create:handlers=>{gestures=handlers;return{panHandlers:{}};}}},'../lib/stockAutomation':{},'expo-haptics':{selectionAsync:async()=>{}}});
    let tree;await act(async()=>{tree=create(React.createElement(StockUsageSlider,{value:1,disabled:false,onCommit:async value=>{writes.push(value);return true;}}));});
    const slider=()=>tree.root.findAll(n=>n.props.accessibilityLabel==='Stock usage rate'&&n.type==='View')[0];
    await act(async()=>slider().props.onLayout({nativeEvent:{layout:{width:297}}}));
    assert.equal(gestures.onMoveShouldSetPanResponder(null,{dx:2,dy:30}),false);
    assert.equal(gestures.onMoveShouldSetPanResponder(null,{dx:40,dy:1}),true);
    assert.equal(gestures.onMoveShouldSetPanResponderCapture(null,{dx:40,dy:1}),true,'horizontal drags preempt the nested pressable');assert.equal(gestures.onMoveShouldSetPanResponderCapture(null,{dx:1,dy:40}),false,'vertical scroll is not captured');assert.equal(slider().type,'View','native drag owner must not be a Pressable, which overwrites responder handlers');
    await act(async()=>{gestures.onPanResponderGrant({nativeEvent:{locationX:86}},{dx:0});gestures.onPanResponderMove(null,{dx:100,dy:0});});
    assert.equal(writes.length,0,'drag previews never call the server');assert.equal(slider().props.accessibilityValue.now,5.25);
    await act(async()=>{gestures.onPanResponderRelease(null,{dx:100,dy:0});gestures.onPanResponderRelease(null,{dx:100,dy:0});});
    assert.deepEqual(writes,[5.25],'duplicate release saves once');await act(async()=>tree.unmount());
  });
  await test('stock usage slider cancels safely, clamps taps, and restores the saved rate on failure',async()=>{
    let gestures;const writes=[];
    const {StockUsageSlider}=sourceModule('src/components/AutoStockControl.tsx',{...common,'../lib/supabase':{supabase:null},'react-native':{...native,PanResponder:{create:handlers=>{gestures=handlers;return{panHandlers:{}};}}},'../lib/stockAutomation':{},'expo-haptics':{selectionAsync:async()=>{}}});
    let tree;await act(async()=>{tree=create(React.createElement(StockUsageSlider,{value:1,disabled:false,onCommit:async value=>{writes.push(value);return false;}}));});
    const slider=()=>tree.root.findAll(n=>n.props.accessibilityLabel==='Stock usage rate'&&n.type==='View')[0];await act(async()=>slider().props.onLayout({nativeEvent:{layout:{width:297}}}));
    await act(async()=>{gestures.onPanResponderGrant({nativeEvent:{locationX:86}},{dx:0});gestures.onPanResponderMove(null,{dx:90});gestures.onPanResponderTerminate();});
    assert.equal(writes.length,0);assert.equal(slider().props.accessibilityValue.now,1);
    await act(async()=>slider().findByType('Pressable').props.onPress({nativeEvent:{locationX:10000}}));assert.equal(writes[0],12);assert.equal(slider().props.accessibilityValue.now,1,'failed save restores committed rate');
    await act(async()=>slider().props.onAccessibilityAction({nativeEvent:{actionName:'decrement'}}));assert.equal(writes[1],.95,'accessible adjustment uses the same save path');await act(async()=>tree.unmount());
  });
  await test('pour percentages preserve exact serving proportions and display older ratios as percentages', () => {
    const strength = sourceModule('src/lib/drinkStrength.ts');
    for (let percent = strength.MIN_STRENGTH_PERCENT; percent <= strength.MAX_STRENGTH_PERCENT; percent++) {
      const ratio = strength.ratioForPercent(percent);
      const [base, mixer] = ratio.split(':').map(Number);
      assert.equal(base + mixer, 100);
      assert.equal(base, percent);
      assert.equal(strength.servingStrengthLabel(ratio), `${percent}% base`);
      assert.match(ratio, /^[0-9]{1,3}(\.[0-9]{1,4})?:[0-9]{1,3}(\.[0-9]{1,4})?$/);
    }
    assert.equal(strength.servingStrengthLabel('1:4'), '20% base');
    assert.equal(strength.servingStrengthLabel('1:0'), 'Neat');
    assert.equal(strength.servingStrengthLabel('0:1'), 'Alcohol free');
    assert.equal(strength.servingStrengthLabel('0:0'), '0:0');
    assert.equal(strength.clampStrengthPercent(NaN), strength.HOUSE_STRENGTH_PERCENT);
    assert.equal(strength.percentForStrength('strong'), 80);
    for (const category of ['light', 'standard', 'strong']) assert.equal(strength.strengthForPercent(strength.percentForStrength(category)), category);
  });
  await test('pour slider uses stable displacement, previews locally, and commits once after horizontal dragging', async () => {
    let gestures; const writes = [];
    const { StrengthSlider } = sourceModule('src/components/StrengthSlider.tsx', { ...common,
      'react-native': { ...native, PanResponder: { create: handlers => { gestures = handlers; return { panHandlers: {} }; } } },
      'expo-haptics': { selectionAsync: async () => {} },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(StrengthSlider, { value: 33, onChange: value => writes.push(value) })); });
    const slider = () => tree.root.findAll(n => n.type === 'View' && n.props.accessibilityRole === 'adjustable')[0];
    await act(async () => slider().props.onLayout({ nativeEvent: { layout: { width: 328 } } }));
    assert.equal(gestures.onStartShouldSetPanResponder(), false, 'a vertical swipe can start on the slider');
    assert.equal(gestures.onMoveShouldSetPanResponder(null, { dx: 2, dy: 30, numberActiveTouches: 1 }), false);
    assert.equal(gestures.onMoveShouldSetPanResponderCapture(null, { dx: 30, dy: 2, numberActiveTouches: 1 }), true);
    assert.equal(gestures.onMoveShouldSetPanResponder(null, { dx: 30, dy: 0, numberActiveTouches: 2 }), false);
    await act(async () => {
      gestures.onPanResponderGrant({ nativeEvent: { locationX: 4 } });
      gestures.onPanResponderMove({ nativeEvent: { locationX: 8000 } }, { dx: 48, numberActiveTouches: 1 });
    });
    assert.equal(slider().props.accessibilityValue.now, 45, '48px equals 12 percentage points on a 300px travel');
    assert.equal(writes.length, 0, 'preview does not rerender the whole order form');
    await act(async () => { gestures.onPanResponderRelease(null, { dx: 48 }); gestures.onPanResponderRelease(null, { dx: 48 }); });
    assert.deepEqual(writes, [45]);
    await act(async () => {
      gestures.onPanResponderGrant();
      gestures.onPanResponderMove(null, { dx: 5000, numberActiveTouches: 1 });
    });
    assert.equal(slider().props.accessibilityValue.now, 86);
    await act(async () => gestures.onPanResponderTerminate());
    assert.equal(slider().props.accessibilityValue.now, 33, 'interrupted gestures return to the prop value');
    assert.deepEqual(writes, [45]);
    await act(async () => {
      gestures.onPanResponderGrant();
      gestures.onPanResponderMove(null, { dx: 25, numberActiveTouches: 2 });
      gestures.onPanResponderRelease(null, { dx: 200 });
    });
    assert.equal(slider().props.accessibilityValue.now, 33, 'a second finger cancels the preview');
    assert.deepEqual(writes, [45]);
    await act(async () => tree.unmount());
  });
  await test('pour slider supports exact taps, presets, 1 percent steps, disabled state, and changed callbacks', async () => {
    const writes = [], nextWrites = [];
    const { StrengthSlider } = sourceModule('src/components/StrengthSlider.tsx', { ...common, 'expo-haptics': { selectionAsync: async () => {} } });
    let tree;
    await act(async () => { tree = create(React.createElement(StrengthSlider, { value: 33, onChange: value => writes.push(value) })); });
    const slider = () => tree.root.findAll(n => n.type === 'View' && n.props.accessibilityRole === 'adjustable')[0];
    const press = label => tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === label);
    await act(async () => slider().props.onLayout({ nativeEvent: { layout: { width: 328 } } }));
    await act(async () => press('Increase strength by 1 percent').props.onPress());
    await act(async () => press('Increase strength by 1 percent').props.onPress());
    assert.deepEqual(writes, [34, 35]);
    await act(async () => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'decrement' } }));
    assert.equal(writes.at(-1), 34);
    await act(async () => press('Light strength, 18 percent').props.onPress());
    assert.equal(writes.at(-1), 18);
    await act(async () => press('Strong strength, 80 percent').props.onPress());
    assert.equal(writes.at(-1), 80);
    await act(async () => slider().props.onTouchStart());
    await act(async () => slider().findByType('Pressable').props.onPress({ nativeEvent: { locationX: -1000 } }));
    assert.equal(writes.at(-1), 11);
    assert.equal(press('Decrease strength by 1 percent').props.disabled, true);
    await act(async () => tree.update(React.createElement(StrengthSlider, { value: 50, onChange: value => nextWrites.push(value) })));
    await act(async () => press('Increase strength by 1 percent').props.onPress());
    assert.deepEqual(nextWrites, [51]);
    await act(async () => tree.update(React.createElement(StrengthSlider, { value: 50, disabled: true, onChange: value => nextWrites.push(value) })));
    await act(async () => slider().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    assert.deepEqual(nextWrites, [51]);
    await act(async () => tree.unmount());
  });
  await test('staff percentage selection reaches serving metadata and stays hidden for unmixed spirits', async () => {
    const stock = [{kind:'alcohol',item_key:'bourbon',name:'Bourbon',available:true,quantity:2}, {kind:'mixer',item_key:'coke',name:'Coke',available:true,quantity:2}];
    let sent;
    const { ManualOrderSheet } = sourceModule('src/components/ManualOrderSheet.tsx', { ...common,
      './useKeyboardInset': { useKeyboardInset: () => 0 }, '../lib/supabase': { supabase: null }, '../lib/bar': { ...bar, getEventBar: async () => stock },
      '../lib/drinks': { getMyRecentDrinks: async () => [], newOrderKey: () => 'percent-key', createDrinkRequest: async (_e, order) => { sent = order; throw new Error('capture only'); } },
      'expo-haptics': { selectionAsync: async () => {}, impactAsync: async () => {}, ImpactFeedbackStyle: { Light: 1, Medium: 2 } },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(ManualOrderSheet, { eventId: 'e', requests: [], visible: true, unrestricted: false, onClose() {}, onCreated() {} })); });
    await settleManualSheet(tree);
    const press = label => tree.root.findAllByType('Pressable').find(n => n.props.accessibilityLabel === label);
    const settings = () => press('Serving details');
    await act(async () => press('Bourbon').props.onPress());
    await act(async () => press('Coke').props.onPress());
    await act(async () => settings().props.onPress());
    await act(async () => press('Increase strength by 1 percent').props.onPress());
    assert.ok(settings().findAllByType('Text').some(t => t.children.join('').includes('34% base')));
    await act(async () => tree.root.findAllByType('SpringPressable').find(n => n.findAllByType('Text').some(t => t.children.includes('Add to bar'))).props.onPress());
    assert.equal(sent.serve.ratio, '34:66');
    assert.equal(sent.strength, 'standard');
    await act(async () => press('Strong strength, 80 percent').props.onPress());
    await act(async () => tree.root.findAllByType('SpringPressable').find(n => n.findAllByType('Text').some(t => t.children.includes('Add to bar'))).props.onPress());
    assert.equal(sent.serve.ratio, '80:20');
    assert.equal(sent.strength, 'strong');
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Back' }).props.onPress());
    await act(async () => press('On the rocks').props.onPress());
    assert.equal(press('Increase strength by 1 percent'), undefined);
    await act(async () => tree.unmount());
  });
  await test('guest success, being-made, and request prompts are mutually exclusive and recover after celebration', async () => {
    const { OverviewTab } = sourceModule('src/screens/EventDetailsScreen.tsx', { ...common,
      '../lib/supabase': { supabase: null }, '../lib/bar': bar, '../lib/drinks': {}, '../lib/events': {}, '../lib/gallery': {}, '../lib/invites': {},
      '../components/Bottle': { Bottle: 'Bottle' }, '../components/IceBag': { IceBag: 'IceBag' }, '../components/InvitePoster': { InvitePoster: 'InvitePoster' }, '../components/ManualOrderSheet': { ManualOrderSheet: 'ManualOrderSheet' },
      'react-native-qrcode-svg': 'QRCode',
    }, { __testExports: ['OverviewTab'] });
    let nudges = 0, cancels = 0;
    const props = { bartenders: [], dashboard: { viewer_role: 'guest', can_manage: false, total_drinks: 4 }, event: { status: 'active' }, menu: { pours: [] }, people: [], photos: [], openCount: 0, onNudge: () => nudges++, onCancelOrder: () => cancels++ };
    const incoming = { request_id: 'next', drink_name: 'Gin & tonic', assigned_bartender_name: 'Drew', created_at: new Date().toISOString() };
    const delivered = { id: 'done', drink: 'Bourbon & coke' };
    let tree;
    const text = () => tree.root.findAllByType('Text').map(n => n.children.join('')).join('\n');
    await act(async () => { tree = create(React.createElement(OverviewTab, { ...props, incoming: null, delivered })); });
    assert.match(text(), /Delivered/);
    assert.doesNotMatch(text(), /What are you|Request a drink|BEING MADE NOW/);
    await act(async () => tree.update(React.createElement(OverviewTab, { ...props, incoming, delivered })));
    assert.doesNotMatch(text(), /What are you|Request a drink|BEING MADE NOW/);
    await act(async () => tree.update(React.createElement(OverviewTab, { ...props, incoming, delivered: null })));
    assert.match(text(), /BEING MADE NOW/);
    // The being-made card's own tracker reads Ordered · Making · Delivered; the delivered celebration (its drink) is gone.
    assert.doesNotMatch(text(), /What are you|Request a drink|Bourbon & coke/);
    const button = label => tree.root.findAllByType('SpringPressable').find(n => n.findAllByType('Text').some(t => t.children.includes(label)));
    await act(async () => { button('Hurry them up').props.onPress(); button('Cancel').props.onPress(); });
    assert.equal(nudges, 1); assert.equal(cancels, 1);
    await act(async () => tree.update(React.createElement(OverviewTab, { ...props, incoming: null, delivered: null })));
    assert.match(text(), /What are you/); assert.match(text(), /Request a drink/);
    await act(async () => tree.unmount());
  });

  await test('house strength stays quiet while explicit adjustments survive order serialization', async () => {
    const writes = [];
    const drinks = sourceModule('src/lib/drinks.ts', { './supabase': { supabase: { rpc: async (_name, args) => { writes.push(args); return { data: { request_id: 'created' } }; } } } });
    const order = { name: 'Bourbon & coke', alcohol: 'Bourbon', mixer: 'Coke', strength: 'standard', serve: { ice: 'regular', glass: 'highball', ratio: '33:67', strengthAdjusted: false } };
    await drinks.createDrinkRequest('event', order);
    assert.equal(writes[0].requested_ratio, '33:67');
    assert.equal(drinks.manualServeDetails(writes[0].requested_notes).strengthAdjusted, false);
    await drinks.createDrinkRequest('event', { ...order, serve: { ...order.serve, ratio: '34:66', strengthAdjusted: true } });
    const details = drinks.manualServeDetails(writes[1].requested_notes);
    assert.equal(details.ratio, '34:66'); assert.equal(details.glass, 'highball'); assert.equal(details.strengthAdjusted, true);
    assert.equal(drinks.manualServeDetails('Serve: regular ice | rocks glass | 1:2').strengthAdjusted, false);
    assert.equal(drinks.manualServeDetails('Serve: regular ice | rocks glass | 80:20').strengthAdjusted, true);
    assert.equal(drinks.manualServeDetails('Serve: regular ice | wine glass | 80:20\nStrength: house').strengthAdjusted, false, 'a recipe default is not a manual adjustment');
    assert.equal(drinks.orderNote('Walk-up for Sam\nServe: regular ice | highball glass | 1:4\nStrength: house\nLess sweet\nFor my mum'), 'Less sweet · For my mum', 'the bar sees what the guest typed, not the app\'s own lines');
    assert.equal(drinks.orderNote('Serve: none ice | auto glass | 0:1\nCoffee: Oat · 1 sugar\nOrdered by voice'), '');
  });
  await test('sheet exit retains its surface and backdrop until completion, then dismisses exactly once', async () => {
    const transitions = []; let dismissals = 0;
    const animation = { ...native.Animated, parallel: (items) => { const run = { items, start(done) { this.complete = done; }, stop() { this.stopped = true; } }; transitions.push(run); return run; }, timing: (value, config) => ({ config }) };
    const { SmoothModal } = sourceModule('src/components/SmoothModal.tsx', { ...common, 'react-native': { ...native, Animated: animation }, '../lib/motionPreferences': { useReducedMotion: () => false } });
    const props = { visible: true, onDismiss: () => dismissals++, children: React.createElement('View', { style: { flex: 1, backgroundColor: '#11111144' } }, React.createElement('Sheet')) };
    let tree; await act(async () => { tree = create(React.createElement(SmoothModal, props)); });
    await act(async () => tree.root.findByType('Modal').props.onShow());
    assert.ok(transitions.at(-1).items.every(item => item.config.useNativeDriver));
    // The slide uses the shared sheet timing (a full sheet travel, slower than a popup) after the first-frame delay.
    const timing = sourceModule('src/lib/modalTransition.ts', common);
    assert.equal(transitions.at(-1).items[0].config.duration, timing.MODAL_ENTER.sheet);
    assert.ok(timing.MODAL_ENTER.sheet > timing.MODAL_ENTER.popup && timing.MODAL_ENTER.sheet <= 420);
    assert.equal(transitions.at(-1).items[0].config.delay, timing.SHEET_FIRST_FRAME_DELAY);
    assert.ok(timing.SHEET_FIRST_FRAME_DELAY > 0);
    await act(async () => tree.update(React.createElement(SmoothModal, { ...props, visible: false, children: null })));
    assert.equal(tree.root.findByType('Modal').props.visible, true); assert.equal(tree.root.findAllByType('Sheet').length, 1);
    assert.equal(dismissals, 0);
    await act(async () => { transitions.at(-1).complete({ finished: true }); await pause(4); });
    assert.equal(tree.root.findByType('Modal').props.visible, false); assert.equal(dismissals, 1);
    await act(async () => tree.root.findByType('Modal').props.onDismiss()); assert.equal(dismissals, 1);
    await act(async () => tree.unmount());
  });
  await test('film export waits for both the graded photo and bundled grain, and ignores stale photo callbacks', async () => {
    let ready = 0;
    const { MomentFilmPhoto } = sourceModule('src/components/MomentFilmPhoto.tsx', { ...common,
      'react-native': { ...native, Image: 'Texture' }, 'expo-image': { Image: 'ImageLoader' },
      'react-native-svg': { __esModule: true, default: 'Svg', Defs: 'Defs', FeColorMatrix: 'Matrix', Filter: 'Filter', Image: 'SvgImage', RadialGradient: 'RadialGradient', Rect: 'Rect', Stop: 'Stop' },
    });
    const props = { uri: 'portrait', film: true, onReady: () => ready++, onError() {} };
    let tree; await act(async () => { tree = create(React.createElement(MomentFilmPhoto, props)); });
    const old = tree.root.findByType('SvgImage').props.onLoad;
    await act(async () => old()); assert.equal(ready, 0);
    await act(async () => tree.root.findAllByType('Texture').find(node => node.props.resizeMode === 'repeat').props.onLoad()); assert.equal(ready, 1);
    await act(async () => tree.update(React.createElement(MomentFilmPhoto, { ...props, uri: 'next' })));
    await act(async () => old()); assert.equal(ready, 1);
    await act(async () => tree.root.findAllByType('Texture').find(node => node.props.resizeMode === 'repeat').props.onLoad()); assert.equal(ready, 1);
    await act(async () => tree.root.findByType('SvgImage').props.onLoad()); assert.equal(ready, 2);
    await act(async () => tree.unmount());
  });
  await test('native popup motion eases in and out and rejects an already-queued completion from an interrupted close', async () => {
    // Pop-ups now spring in (scale, drift and fade on POPUP_SPRING) and leave on an eased fade-and-shrink. A close can complete
    // two ways, both delivered to JS through scheduleOnRN: its fade's completion callback, or the UI-thread watch that ends the
    // close the frame the surface is effectively gone (GONE_AT). Shared values jump straight to their targets here.
    const timings = [], springs = [], queued = [], delays = [], reactions = []; let exits = 0;
    const { ModalMotionNative } = sourceModule('src/components/ModalMotionNative.tsx', { react: React, 'react-native': native,
      'react-native-reanimated': { __esModule: true, default: { View: 'UIFrame' },
        useSharedValue: (initial) => React.useRef({ value: initial }).current, useAnimatedStyle: (style) => style(), cancelAnimation() {},
        useAnimatedReaction: (prepare, react) => { const slot = React.useRef({ previous: null }).current; Object.assign(slot, { prepare, react }); if (!reactions.includes(slot)) reactions.push(slot); },
        Easing: { bezier: (...points) => points, cubic: 'cubic', out: value => value, in: value => value, inOut: value => value, quad: 'quad' },
        withDelay: (delay, target) => { delays.push(delay); return target; },
        withTiming: (target, config, done) => { timings.push({ target, config, done }); return target; },
        withSpring: (target, config, done) => { springs.push({ target, config, done }); return target; },
        withSequence: (...steps) => steps.at(-1),
      }, 'react-native-worklets': { scheduleOnRN: (callback, ...args) => queued.push(() => callback(...args)) },
      'react-native-gesture-handler': { GestureHandlerRootView: 'GestureRoot', GestureDetector: ({ children }) => children, usePanGesture: (config) => config },
    });
    const motion = sourceModule('src/lib/modalTransition.ts', { react: React });
    // One UI-thread frame of every animated reaction (the GONE_AT watch), with Reanimated's (current, previous) arguments.
    const uiFrame = () => { for (const slot of reactions) { const now = slot.prepare(); slot.react(now, slot.previous); slot.previous = now; } };
    const flush = () => act(async () => { while (queued.length) queued.shift()(); });
    const props = { visible: true, showToken: 0, reduced: false, distance: 10, popup: true, openDuration: 260, closeDuration: 220, background: '#0008', onExited: () => exits++ };
    let tree; await act(async () => { tree = create(React.createElement(ModalMotionNative, props)); });
    assert.equal(timings.length + springs.length, 0, 'entrance waits for the native window to be shown');
    await act(async () => tree.update(React.createElement(ModalMotionNative, { ...props, showToken: 1 })));
    // In: scale, drift and opacity all ride the same pop-up spring; only the opacity spring reports the entrance.
    assert.deepEqual(springs.map(item => item.target), [1, 0, 1]);
    assert.ok(springs.every(item => JSON.stringify(item.config) === JSON.stringify(motion.POPUP_SPRING)));
    assert.equal(typeof springs.at(-1).done, 'function');
    const close = async () => { timings.length = 0; delays.length = 0; await act(async () => tree.update(React.createElement(ModalMotionNative, { ...props, showToken: 1, visible: false }))); return timings.at(-1); };
    // Out: an eased fade (led by a short delay) while the scale shrinks on an accelerating curve.
    let fade = await close();
    assert.equal(fade.target, 0); assert.equal(fade.config.duration, motion.POPUP_EXIT.fade.duration);
    assert.deepEqual([...fade.config.easing], [...motion.POPUP_EXIT.fade.curve]); assert.ok(delays.includes(motion.POPUP_EXIT.fade.delay));
    assert.ok(timings.some(item => item.target === motion.POPUP_EXIT.shrink.scale && String(item.config.easing) === String(motion.POPUP_EXIT.shrink.curve)));
    // The fade's completion is queued, then the pop-up reopens before JS runs it: it must not unmount the open pop-up.
    fade.done(true);
    await act(async () => tree.update(React.createElement(ModalMotionNative, { ...props, showToken: 1 })));
    await flush(); assert.equal(exits, 0);
    fade = await close(); fade.done(true); await flush(); assert.equal(exits, 1);
    // A close also ends the frame the surface is gone.
    await act(async () => tree.update(React.createElement(ModalMotionNative, { ...props, showToken: 1 })));
    await close(); uiFrame(); await flush(); assert.equal(exits, 2, 'the gone watch ends a close without waiting out the curve');
    await act(async () => tree.unmount());

    await act(async () => { tree = create(React.createElement(ModalMotionNative, { ...props, popup: false, distance: 844 })); });
    const initial = tree.root.findAllByType('UIFrame').at(-1).props.style.at(-1);
    assert.equal(initial.opacity, 1, 'a closed sheet is fully opaque and offscreen');
    assert.equal(initial.transform[0].translateY, 844);
    assert.equal(initial.transform[1].scaleY, 1);
    const sheetProps = { ...props, popup: false, distance: 844, showToken: 1, openDuration: 380, closeDuration: 360 };
    springs.length = 0; delays.length = 0;
    await act(async () => tree.update(React.createElement(ModalMotionNative, sheetProps)));
    // The first slide waits one frame for the native window; the landing swell starts that much later too.
    assert.deepEqual(delays, [motion.SHEET_FIRST_FRAME_DELAY, motion.SHEET_FIRST_FRAME_DELAY + motion.SHEET_SETTLE.delay]);
    assert.ok(springs.some(item => item.target === 1 && JSON.stringify(item.config) === JSON.stringify(motion.SHEET_SPRING) && item.done));
    await act(async () => tree.update(React.createElement(ModalMotionNative, { ...sheetProps, visible: false })));
    delays.length = 0;
    await act(async () => tree.update(React.createElement(ModalMotionNative, sheetProps)));
    assert.deepEqual(delays, [motion.SHEET_SETTLE.delay], 'a sheet reversing direction resumes without a second first-frame delay');
    await act(async () => tree.unmount());

    // The gone watch's completion is queued from the UI thread too. Reopened before JS runs it, it must be rejected like the fade's.
    exits = 0;
    await act(async () => { tree = create(React.createElement(ModalMotionNative, { ...props, showToken: 1 })); });
    await close(); uiFrame();
    await act(async () => tree.update(React.createElement(ModalMotionNative, { ...props, showToken: 1 })));
    await flush(); assert.equal(exits, 0, 'a gone-watch completion queued before reopening must not report the open pop-up as exited');
    await act(async () => tree.unmount());
  });
  await test('native sheets use a hardware-accelerated refresh-rate driver and ignore a stale exit after reopening', async () => {
    let dismissals = 0, entries = 0;
    const { SmoothModal } = sourceModule('src/components/SmoothModal.tsx', { ...common, '../lib/nativeMotion': { nativeMotionAvailable: true }, './ModalMotionNative': { ModalMotionNative: 'NativeMotion' } });
    const props = { visible: true, onEntered: () => entries++, onDismiss: () => dismissals++, children: React.createElement('Sheet') };
    let tree; await act(async () => { tree = create(React.createElement(SmoothModal, props)); });
    assert.equal(tree.root.findByType('Modal').props.hardwareAccelerated, true);
    assert.equal(tree.root.findByType('NativeMotion').props.showToken, 0);
    await act(async () => tree.root.findByType('Modal').props.onShow());
    assert.equal(tree.root.findByType('NativeMotion').props.showToken, 1);
    await act(async () => tree.root.findByType('NativeMotion').props.onEntered());
    assert.equal(entries, 1);
    await act(async () => tree.update(React.createElement(SmoothModal, { ...props, visible: false, children: null })));
    assert.equal(tree.root.findByType('Modal').props.visible, true);
    assert.equal(tree.root.findAllByType('Sheet').length, 1);
    const complete = tree.root.findByType('NativeMotion').props.onExited;
    await act(async () => tree.update(React.createElement(SmoothModal, props)));
    await act(async () => complete());
    assert.equal(dismissals, 0); assert.equal(tree.root.findByType('Modal').props.visible, true);
    await act(async () => tree.update(React.createElement(SmoothModal, { ...props, visible: false })));
    await act(async () => { complete(); await pause(4); });
    assert.equal(tree.root.findByType('Modal').props.visible, false); assert.equal(dismissals, 1);
    await act(async () => tree.unmount());
  });
  await test('reopening a closing sheet cancels its old dismissal without hiding the new surface', async () => {
    const transitions = []; let dismissals = 0;
    const animation = { ...native.Animated, parallel: () => { const run = { start(done) { this.complete = done; }, stop() { this.stopped = true; } }; transitions.push(run); return run; } };
    const { SmoothModal } = sourceModule('src/components/SmoothModal.tsx', { ...common, 'react-native': { ...native, Animated: animation }, '../lib/motionPreferences': { useReducedMotion: () => false } });
    const props = { visible: true, onDismiss: () => dismissals++, children: React.createElement('View') };
    let tree; await act(async () => { tree = create(React.createElement(SmoothModal, props)); });
    await act(async () => tree.root.findByType('Modal').props.onShow());
    await act(async () => tree.update(React.createElement(SmoothModal, { ...props, visible: false })));
    const exit = transitions.at(-1);
    await act(async () => tree.update(React.createElement(SmoothModal, props)));
    assert.equal(exit.stopped, true);
    await act(async () => exit.complete({ finished: true }));
    assert.equal(dismissals, 0); assert.equal(tree.root.findByType('Modal').props.visible, true);
    await act(async () => tree.unmount());
  });


  await test('the louder bell respects notification sound independently of interface sound effects', async () => {
    let now = 1000, played = 0;
    let preferences = { notification_sound: true, sound_effects: false };
    const created = [];
    const sounds = sourceModule('src/lib/sounds.ts', {
      'react-native': { AppState: { currentState: 'active' } },
      'expo-audio': { setAudioModeAsync: async () => {}, createAudioPlayer: source => { const player = { source, volume: 0, loop: false, seekTo: async () => {}, play() { played++; }, pause() {}, remove() {} }; created.push(player); return player; } },
      './preferences': { getPreferences: () => preferences },
      ...Object.fromEntries(['tap','transition','order_delivered','bell','bird','price_ring'].map(name => [`../../assets/sounds/${name}.wav`, name])),
    }, { Date: class extends Date { static now() { return now; } } });
    sounds.playSound('bell'); await pause(1);
    assert.equal(played, 1); assert.equal(created[0].volume, 1);
    now += 100; preferences = { notification_sound: false, sound_effects: true };
    sounds.playSound('bell'); await pause(1); assert.equal(played, 1);
    now += 100; sounds.playSound('tap'); await pause(1);
    assert.equal(played, 2); assert.equal(created[1].volume, .16);
    sounds.releaseSounds();
    // The price ringtone loops while the app shows a ringing alert, follows the notification-sound setting and stops on demand.
    preferences = { notification_sound: false, sound_effects: true };
    assert.equal(sounds.startRing(1000), false);
    preferences = { notification_sound: true, sound_effects: false };
    assert.equal(sounds.startRing(1000), true); await pause(1);
    const ring = created.at(-1);
    assert.equal(ring.source, 'price_ring'); assert.equal(ring.loop, true); assert.equal(played, 3);
    sounds.stopRing(); assert.equal(ring.loop, false);
    sounds.releaseSounds();
  });


  await test('ambient motion shares one foreground listener and stays paused until every covering modal closes', async () => {
    let appListener, listenerCount = 0, removals = 0;
    const activity = sourceModule('src/lib/motionActivity.ts', { react: React, '@react-navigation/native': { NavigationContext: React.createContext(null) }, './motionPreferences': { useReducedMotion: () => false }, 'react-native': { AppState: { currentState: 'active', addEventListener: (_event, listener) => { appListener = listener; listenerCount++; return { remove() { removals++; } }; } } } });
    const Probe = () => React.createElement('Motion', { enabled: activity.useAmbientMotion() });
    let tree; await act(async () => { tree = create(React.createElement(React.Fragment, null, React.createElement(Probe), React.createElement(Probe))); });
    const enabled = () => tree.root.findAllByType('Motion').map(node => node.props.enabled);
    assert.equal(listenerCount, 1); assert.deepEqual(enabled(), [true, true]);
    const first = {}, second = {};
    await act(async () => { activity.setMotionModalPresented(first, true); activity.setMotionModalPresented(second, true); }); assert.deepEqual(enabled(), [false, false]);
    await act(async () => activity.setMotionModalPresented(first, false)); assert.deepEqual(enabled(), [false, false]);
    await act(async () => activity.setMotionModalPresented(second, false)); assert.deepEqual(enabled(), [true, true]);
    await act(async () => appListener('background')); assert.deepEqual(enabled(), [false, false]);
    await act(async () => appListener('active')); assert.deepEqual(enabled(), [true, true]);
    await act(async () => tree.unmount()); assert.equal(removals, 1);
  });
  await test('native disclosure submits measured target heights to the UI transition without a JS frame animation', async () => {
    let jsAnimations = 0; const targets=[];
    const { AutoHeightNative } = sourceModule('src/components/AutoHeightNative.tsx', { react: React, 'react-native': { ...native, Animated: { ...native.Animated, timing() { jsAnimations++; } } }, './MotionSurfaceNative': { SURFACE_LAYOUT: 'native-size-transition' }, '../lib/motionPreferences': {useReducedMotion:()=>false}, 'react-native-reanimated': { __esModule: true, default: { View: 'NativeHeight' }, Easing:{bezier:()=> 'ease'}, useSharedValue:value=>React.useRef({value}).current, useAnimatedStyle:callback=>({get height(){return callback().height;}}), withTiming:(target,options)=>{targets.push({target,...options});return target;},cancelAnimation(){} } });
    let tree; await act(async () => { tree = create(React.createElement(AutoHeightNative, { open: false }, React.createElement('Content'))); });
    const panel = () => tree.root.findByType('NativeHeight');
    const measure = height => tree.root.findByType('View').props.onLayout({ nativeEvent: { layout: { height } } });
    await act(async () => measure(140)); assert.equal(panel().props.style.height, 0);
    await act(async () => tree.update(React.createElement(AutoHeightNative, { open: true }, React.createElement('Content')))); assert.equal(panel().props.style.height, 140);
    await act(async () => measure(230)); assert.equal(panel().props.style.height, 230); assert.equal(targets.at(-1).target,230); assert.equal(targets.at(-1).duration,300);
    await act(async () => tree.update(React.createElement(AutoHeightNative, { open: false }, React.createElement('Content')))); assert.equal(panel().props.style.height, 0);
    assert.equal(jsAnimations, 0); await act(async () => tree.unmount());
  });
  await test('quick orders place other base and mixer in their columns and keep rounds in the footer', async () => {
    const { ManualOrderSheet } = sourceModule('src/components/ManualOrderSheet.tsx', { ...common, './useKeyboardInset': { useKeyboardInset: () => 0 }, '../lib/supabase': { supabase: null }, '../lib/bar': { ...bar, getEventBar: async () => [{ kind: 'alcohol', item_key: 'bourbon', name: 'Bourbon', available: true, quantity: 2 }] }, '../lib/drinks': { getMyRecentDrinks: async () => [] } });
    let tree; await act(async () => { tree = create(React.createElement(ManualOrderSheet, { eventId: 'e', requests: [], visible: true, unrestricted: false, onClose() {}, onCreated() {} })); });
    await settleManualSheet(tree);
    const buttons = tree.root.findAllByType('SpringPressable').filter(node => ['Other drink', 'New bartender round'].includes(node.props.accessibilityLabel));
    assert.equal(buttons.length, 1); assert.equal(buttons[0].props.accessibilityLabel, 'New bartender round');
    assert.ok(tree.root.findAllByType('Pressable').some(node => node.props.accessibilityLabel === 'Other base'));
    assert.ok(tree.root.findAllByType('Pressable').some(node => node.props.accessibilityLabel === 'Other mixer'));
    assert.equal(buttons[0].parent.props.style.flexDirection, 'row');
    for (const button of buttons) { assert.equal(button.props.containerStyle.flex, 1); assert.ok(button.props.style.minHeight >= 48); }
    await act(async () => tree.unmount());
  });

  await test('the native event exit translates the whole screen without fading before navigation', async () => {
    let ended = 0, finish;
    const { EventExitSurfaceNative } = sourceModule('src/components/EventExitSurfaceNative.tsx', {
      react: React, 'react-native': native,
      'react-native-worklets': { scheduleOnRN: fn => fn() },
      'react-native-reanimated': { __esModule: true, default: { View: 'ExitSurface' }, Easing: native.Easing,
        useSharedValue: initial => React.useRef({ value: initial }).current,
        useAnimatedStyle: fn => ({ read: fn }), cancelAnimation() {},
        withTiming: (_target, _config, done) => { finish = done; return .5; } },
    });
    const props = { height: 800, duration: 390, curve: [.32, 0, .28, 1], onExited: () => ended++ };
    let tree;
    await act(async () => { tree = create(React.createElement(EventExitSurfaceNative, { ...props, exiting: true })); });
    const motion = tree.root.findByType('ExitSurface').props.style[1].read();
    assert.equal(motion.transform[0].translateY, 400);
    assert.equal(motion.opacity, undefined);
    assert.equal(ended, 0);
    finish(true);
    assert.equal(ended, 1);
    await act(async () => tree.unmount());
  });

  await test('native delivered collapse preserves rounded clipping and ignores a completion queued before unmount', async () => {
    let ended = 0; const runs = [], queued = [];
    const { OrderCollapseNative } = sourceModule('src/components/OrderCollapseNative.tsx', {
      react: React, 'react-native': native, '../lib/motionPreferences': { useReducedMotion: () => false },
      'react-native-worklets': { scheduleOnRN: fn => queued.push(fn) },
      'react-native-reanimated': { __esModule: true, default: { View: 'Collapse' },
        useSharedValue: initial => React.useRef({ value: initial }).current,
        useAnimatedStyle: fn => fn(), cancelAnimation() {}, Easing: native.Easing,
        interpolate: (progress, _stops, values) => progress === 0 ? values[0] : values.at(-1),
        // The collapse now runs on a clamped spring (reduced motion: a zero-length timing); either hands back a mid-flight value.
        withTiming: (value, config, done) => { runs.push({ value, config, done }); return .5; },
        withSpring: (value, config, done) => { runs.push({ value, config, done, spring: true }); return .5; } },
    });
    const collapseMotion = sourceModule('src/lib/orderCollapseMotion.ts');
    const props = { collapsing: false, radius: 28, onCollapsed: () => ended++, children: React.createElement('Card') };
    let tree; await act(async () => { tree = create(React.createElement(OrderCollapseNative, props)); });
    await act(async () => tree.root.findByType('View').props.onLayout({ nativeEvent: { layout: { height: 180 } } }));
    await act(async () => tree.update(React.createElement(OrderCollapseNative, { ...props, collapsing: true })));
    await act(async () => tree.update(React.createElement(OrderCollapseNative, { ...props, collapsing: true })));
    const [space, shell] = tree.root.findAllByType('Collapse');
    assert.equal(space.props.style.height, 95);
    assert.equal(shell.props.style[0].borderRadius, 28);
    assert.equal(shell.props.style[0].overflow, 'hidden');
    assert.equal(shell.props.style[1].height, 90);
    assert.equal(shell.props.style[1].opacity, undefined, 'the rounded card stays opaque as it shrinks');
    assert.equal(tree.root.findByType('View').props.onLayout, undefined, 'no JS layout callbacks are dispatched each shrinking frame');
    assert.equal(runs.at(-1).spring, true);
    assert.deepEqual({ ...runs.at(-1).config }, { ...collapseMotion.ORDER_COLLAPSE_SPRING });
    assert.equal(runs.at(-1).config.overshootClamping, true, 'the row never bounces open again');
    assert.equal(runs.at(-1).value, 1);
    runs.at(-1).done(true); await act(async () => tree.unmount()); queued.shift()(); assert.equal(ended, 0);
  });
  await test('custom base and mixer names reach a manual order and blank custom ingredients cannot proceed', async () => {
    let sent;
    const { ManualOrderSheet } = sourceModule('src/components/ManualOrderSheet.tsx', { ...common,
      './useKeyboardInset': { useKeyboardInset: () => 0 }, '../lib/supabase': { supabase: null },
      '../lib/bar': { ...bar, getEventBar: async () => [] },
      '../lib/drinks': { getMyRecentDrinks: async () => [], newOrderKey: () => 'custom-order', createDrinkRequest: async (_event, order) => { sent = order; return { request_id: 'custom' }; } },
      '../lib/sounds': { playSound() {} }, 'expo-haptics': { impactAsync: async () => {}, notificationAsync: async () => {}, ImpactFeedbackStyle: { Light: 1, Medium: 2 }, NotificationFeedbackType: { Success: 1 } },
    });
    let tree; await act(async () => { tree = create(React.createElement(ManualOrderSheet, { eventId: 'e', visible: true, unrestricted: false, requests: [], onClose() {}, onCreated() {} })); });
    await settleManualSheet(tree);
    const press = label => tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel === label);
    const input = label => tree.root.findAllByType('TextInput').find(node => node.props.accessibilityLabel === label);
    await act(async () => press('Other base').props.onPress()); assert.equal(press('On the rocks').props.disabled, true);
    await act(async () => input('Other base name').props.onChangeText('Rye'));
    await act(async () => press('Other mixer').props.onPress()); assert.equal(press('Use other mixer').props.disabled, true);
    await act(async () => input('Other mixer name').props.onChangeText('Ginger ale'));
    await act(async () => press('Use other mixer').props.onPress());
    await act(async () => tree.root.findAllByType('SpringPressable').find(node => node.findAllByType('Text').some(text => text.children.includes('Add to bar'))).props.onPress());
    assert.equal(sent.alcohol, 'Rye'); assert.equal(sent.mixer, 'Ginger ale'); assert.equal(sent.unassigned, true);
    await act(async () => tree.unmount());
  });
  if (failures.length) { console.log(`PRODUCTION_REGRESSIONS_FAILED ${failures.length} failed, ${passed} passed`); process.exit(1); }
  console.log(`PRODUCTION_REGRESSIONS_OK ${passed} passed`);
})().catch((error) => { console.error(error); process.exit(1); });
