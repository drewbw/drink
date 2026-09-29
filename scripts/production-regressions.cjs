const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;

function sourceModule(path, dependencies = {}, globals = {}) {
  const output = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(output, {
    exports, require: (id) => id in dependencies ? dependencies[id] : require(id),
    console, setTimeout, clearTimeout, setInterval, clearInterval, URL, Request, Response, AbortController, fetch, ...globals,
  }, { filename: path });
  return exports;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
async function test(name, run) { await run(); passed++; console.log(`PASS ${name}`); }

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
  await test('scheduled events preserve the exact selected date and time', async () => {
    const createEvent = sourceModule('src/screens/CreateEventScreen.tsx', {
      react: React, 'react/jsx-runtime': require('react/jsx-runtime'),
      '@expo/vector-icons': { Ionicons: {} }, 'expo-haptics': {}, 'react-native': { StyleSheet: { create: (value) => value }, Platform: { OS: 'android' } },
      'react-native-safe-area-context': {}, '../components/Motion': {},
      '../lib/events': { EVENT_TYPES: [], ROLE_LABELS: {} }, '../lib/friends': {}, '../lib/invites': {},
      '../lib/preferences': { getPreferences: () => ({ private_events: true }) },
      '../theme': { colors: new Proxy({}, { get: () => '#000000' }), fonts: new Proxy({}, { get: () => 'sans' }) },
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
        const query = { eq: (_column, status) => { statuses.push(status); return query; }, gte: () => query, lt: () => query, order: () => query,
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
        ? { eq: () => ({ single: async () => ({ data: { id: 'event' }, error: null }) }) }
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
    const ranges = [];
    let statusFilter;
    const query = { eq: (key, value) => { statusFilter = [key, value]; return query; }, order: () => query, range: async (start, end) => {
      ranges.push([start, end]); return { data: rows.slice(start, end + 1), error: null };
    } };
    const drinks = sourceModule('src/lib/drinks.ts', { './supabase': { supabase: { rpc: () => query } } });
    const result = await drinks.getEventDrinkRequests('event');
    assert.equal(result.length, 805);
    assert.equal(result[0].request_id, 'request-0000');
    assert.deepEqual(statusFilter, ['request_status', 'assigned']);
    assert.deepEqual(ranges, [[0, 399], [400, 799], [800, 1199]]);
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
  await test('a late restore failure cannot blank an already authenticated app', async () => {
    const app = fs.readFileSync('App.tsx', 'utf8');
    assert.ok(app.includes('restoreEpoch === authEpoch.current && !sessionRef.current) setStartupError(true)'));
    assert.ok(app.includes('const authenticate = useCallback((next: Session) => {'));
  });
  await test('order-anything populates an unstocked bar with pours and cocktails', async () => {
    const menu = bar.buildBarMenu([], true);
    assert.ok(menu.pours.length > 15 && menu.cocktails.length > 20);
    assert.ok(menu.mixers.some((row) => row.name === 'Red Bull'));
    assert.ok(menu.mixers.some((row) => row.name === 'V'));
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
  await test('rank fallback handles every boundary and assigned Elite status', async () => {
    const { divisionFromServes } = sourceModule('src/lib/rank.ts');
    for (const [pours, rank] of [[0, 'Rookie'], [9, 'Rookie'], [10, 'Shaker'], [24, 'Shaker'], [25, 'Mixer'], [49, 'Mixer'], [50, 'Pour Pro'], [99, 'Pour Pro'], [100, 'Headliner'], [249, 'Headliner'], [250, 'Elite']]) {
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
    assert.ok(manual.includes('runnerMode ? readyForNext : onClose'));
    assert.ok(guest.includes('getCachedEventBar(route.params.eventId)'));
    assert.ok(guest.includes("typeof route.params.fullMenu === 'boolean'"));
  });
  await test('a live stock refresh cannot reset an in-progress quick order', async () => {
    const manual = fs.readFileSync('src/components/ManualOrderSheet.tsx', 'utf8');
    assert.ok(manual.includes('initialStockRef.current = initialStock'));
    assert.ok(manual.includes('}, [load, readyForNext, sheetY, visible]);'));
    assert.equal(manual.includes('}, [initialStock, load, readyForNext, sheetY, visible]);'), false);
  });
  await test('realtime stock cannot override a pending bottle count', async () => {
    const screen = fs.readFileSync('src/screens/EventDetailsScreen.tsx', 'utf8');
    const stock = fs.readFileSync('src/lib/bar.ts', 'utf8');
    assert.ok(screen.includes("getEventBar(eventId).then((rows) => setBar(rows.map((row) => pendingStock.current.has(row.id)"));
    assert.ok(stock.includes(".update({ quantity: Math.max(0, Math.min(999, quantity)) })"));
    assert.ok(stock.includes(".select('id')\n    .single()"));
  });
  await test('search-result Accept answers the pending request and friends show no rank', async () => {
    const friends = fs.readFileSync('src/screens/FriendsScreen.tsx', 'utf8');
    assert.ok(friends.includes('respondFriendRequest(person.friendship_id, true)'));
    assert.equal(friends.includes('friend.rank'), false);
    assert.equal(friends.includes('request.created_at'), false);
  });
  await test('gallery pages beyond the API row cap, batches signatures, and surfaces failures', async () => {
    let rows = Array.from({ length: 20 }, (_, index) => ({ id: String(index), storage_path: `event/${index}.jpg` }));
    let calls = 0; let fail = false;
    const query = { eq: () => query, order: () => query, range: async (start, end) => ({ data: rows.slice(start, end + 1), error: null }), limit: async (count) => ({ data: rows.slice(0, count), error: null }) };
    const client = { from: () => ({ select: () => query }), storage: { from: () => ({ createSignedUrls: async (paths) => { calls++; return fail ? { error: new Error('offline') } : { data: paths.map((path) => ({ path, signedUrl: `https://example.test/${path}` })) }; } }) } };
    const gallery = sourceModule('src/lib/gallery.ts', { './supabase': { supabase: client }, 'expo-file-system': {}, 'expo-media-library': {} });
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
    StyleSheet: { create: (value) => value, absoluteFill: {} }, Platform: { OS: 'android' },
    ActivityIndicator: 'ActivityIndicator', View: 'View', Text: 'Text', ScrollView: 'ScrollView', FlatList: ({ data, renderItem, ...props }) => React.createElement('FlatList', props, data.map((item, index) => React.createElement(React.Fragment, { key: index }, renderItem({ item, index })))), Image: 'Image', Pressable: 'Pressable', RefreshControl: 'RefreshControl', KeyboardAvoidingView: 'KeyboardAvoidingView', TextInput: 'TextInput', Modal: 'Modal', Alert: { alert() {} },
    useWindowDimensions: () => ({ width: 390, height: 844 }),
    Animated: { Value: class { interpolate() { return 0; } setValue() {} }, View: 'AnimatedView', timing: () => ({ start() {} }), spring: () => ({ start() {} }) },
    Easing: { out: (v) => v, cubic: 0 }, PanResponder: { create: () => ({ panHandlers: {} }) },
    AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
  };
  const theme = { colors: new Proxy({}, { get: () => '#000000' }), fonts: new Proxy({}, { get: () => 'sans' }) };
  const motion = Object.fromEntries(['IconButton', 'SpringPressable', 'WiggleIcon', 'WigglePressable', 'Entrance'].map((key) => [key, key]));
  const net = sourceModule('src/lib/network.ts', {}, fastClock);
  const common = {
    react: React, 'react/jsx-runtime': require('react/jsx-runtime'), 'react-native': native,
    '@react-navigation/native': { useFocusEffect: (callback) => React.useEffect(callback, [callback]) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
    'expo-haptics': {}, 'expo-image-picker': {}, 'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '../theme': theme, '../components/Motion': motion, '../lib/notifications': {}, '../lib/sounds': {}, '../lib/errors': { errorText: (error) => error?.message ?? 'Failed' }, '../lib/network': net,
    '../lib/rank': sourceModule('src/lib/rank.ts'),
    '../components/LoadFailure': { LoadFailure: ({ onRetry }) => React.createElement('RetryScreen', { onRetry }) },
    '../lib/preferences': { getPreferences: () => ({ runner_mode: false }) },
  };
  const profile = { id: 'profile1', display_name: 'Drew', handle: 'drew', is_elite: true };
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
    const { ProfileScreen } = sourceModule('src/screens/ProfileScreen.tsx', { ...common,
      '../lib/supabase': { supabase: {} },
      '../lib/profile': { getMyProfile: async () => ({ profile }), isGuestAccount: async () => false, getProfileStats: async () => ({ events: 27, completed: 26, drinks: 12, pours: 7, friends: 3 }), getProfileEvents: async () => [] },
      '../lib/drinks': { getProfileDivision: async () => ({ profile_id: 'profile1', serves: 7, division_name: 'Rookie', next_division: 'Shaker', next_at: 10 }) },
    }, fastClock);
    let tree;
    await act(async () => { tree = create(React.createElement(ProfileScreen, { navigation: {}, route: {} })); await pause(5); });
    const values = tree.root.findAllByType('Text').flatMap((node) => node.children).map(String);
    for (const value of ['27', '12', '07', '03']) assert.ok(values.includes(value));
    await act(async () => tree.unmount());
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
      'expo-media-library': {}, 'expo-sharing': {}, 'react-native-view-shot': {},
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
      'expo-media-library': {}, 'expo-sharing': {}, 'react-native-view-shot': {},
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
  await test('event dashboard connection failure exits its spinner with retry', async () => {
    let gestureHandlers;
    const { EventDetailsScreen, BottleMeter } = sourceModule('src/screens/EventDetailsScreen.tsx', { ...common,
      'react-native': { ...native, PanResponder: { create: (handlers) => { gestureHandlers = handlers; return { panHandlers: {} }; } } },
      'expo-haptics': { impactAsync: async () => {}, ImpactFeedbackStyle: { Rigid: 1, Light: 2 } },
      '@expo/vector-icons': { Ionicons: 'Ionicons' }, 'expo-image': { Image: 'Image' }, 'react-native-qrcode-svg': 'QRCode',
      '../components/Bottle': { Bottle: 'Bottle' }, '../components/IceBag': { IceBag: 'IceBag' },
      '../components/InvitePoster': { InvitePoster: 'InvitePoster' }, '../components/ManualOrderSheet': { ManualOrderSheet: 'ManualOrderSheet' },
      '../lib/supabase': { supabase: null }, '../lib/bar': { buildBarMenu: () => ({ pours: [], cocktails: [], mixers: [], waters: [] }) },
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
  console.log(`PRODUCTION_REGRESSIONS_OK ${passed} passed`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
