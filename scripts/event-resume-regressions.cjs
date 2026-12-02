const assert = require('node:assert/strict');
module.exports = async function ({ test, sourceModule, React, create, act, common, native, pause }) {
  const eventId = '12345678-1234-4234-8234-123456789012';
  await test('the browser invitation clears a stale joined state and allows joining the same link again', async () => {
    let membership = true, joins = 0;
    const focus = new Set();
    const current = { user: { id: 'account', is_anonymous: false, user_metadata: {} } };
    const storage = { getItem: () => null, setItem() {}, removeItem() {} };
    const { InviteJoin } = sourceModule('website/app/InviteJoin.tsx', {
      react: React, 'react/jsx-runtime': require('react/jsx-runtime'), './Brand': { Brand: 'Brand' }, './WebEvent': { WebEvent: () => null }, './AppLink': { AppLink: () => null }, './web-guest.css': {},
      './supabase': { supabase: { auth: { getSession: async () => ({ data: { session: current } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, rpc: async (name) => {
        const access = { role: membership ? 'guest' : null, removed: false, restriction: null };
        if (name === 'resolve_event_invite') return { data: { event_id: eventId, title: 'Event', invited_role: 'guest', access } };
        if (name === 'join_event_with_role') { joins++; membership = true; return { data: {} }; }
        if (name === 'get_my_event_access') return { data: access };
        return { data: null };
      } } },
    }, { URL, URLSearchParams, sessionStorage: storage, localStorage: storage, document: { visibilityState: 'visible' }, window: { location: { origin: 'https://drink2.co' }, addEventListener: (name, callback) => { if (name === 'focus') focus.add(callback); }, removeEventListener: (name, callback) => { if (name === 'focus') focus.delete(callback); } }, setInterval, clearInterval });
    let tree; await act(async () => { tree = create(React.createElement(InviteJoin, { token: 'same-link', appUrl: 'drink2://join?invite=same-link' })); await pause(10); });
    assert.equal(joins, 1); membership = false;
    await act(async () => { for (const refresh of [...focus]) await refresh(); await pause(1); });
    const rejoin = tree.root.findAllByType('button').find((node) => node.children.join('') === 'Join event');
    assert.ok(rejoin, 'Leaving must reveal a usable rejoin action');
    await act(async () => { await rejoin.props.onClick(); await pause(1); }); assert.equal(joins, 2);
    await act(async () => tree.unmount());
  });
  await test('hundreds of stock realtime changes coalesce without overlapping inventory downloads', async () => {
    const callbacks = []; let reads = 0, concurrent = 0, maximum = 0;
    const bar = sourceModule('src/lib/bar.ts', { './supabase': {} });
    const channel = { on(_kind, _filter, callback) { callbacks.push(callback); return this; }, subscribe() { return this; } };
    const { BarStockScreen } = sourceModule('src/screens/BarStockScreen.tsx', {
      ...common, 'react-native': { ...native, Switch: 'Switch' }, '../components/Bottle': { Bottle: 'Bottle', GhostBottle: 'GhostBottle' },
      '../navigation/actions': {}, '../lib/network': { withTimeout: (promise) => promise },
      '../lib/bar': { ...bar, getEventBar: async () => { concurrent++; maximum = Math.max(maximum, concurrent); reads++; await pause(20); concurrent--; return []; } },
      '../lib/events': { getGuestFullMenu: async () => false }, '../lib/supabase': { supabase: { channel: () => channel, removeChannel: async () => {} } },
    });
    let tree; await act(async () => { tree = create(React.createElement(BarStockScreen, { route: { params: { eventId, eventTitle: 'Test' } }, navigation: {} })); await pause(1); });
    await act(async () => { for (let n = 0; n < 500; n++) callbacks[0](); await pause(380); });
    assert.equal(maximum, 1); assert.ok(reads <= 2, `Unexpected stock downloads: ${reads}`);
    await act(async () => tree.unmount());
  });
  await test('event resume persists per account, rejects corrupt data and removes transient route fields', async () => {
    const storage = new Map();
    const resume = sourceModule('src/lib/eventResume.ts', {
      '@react-native-async-storage/async-storage': { getItem: async (key) => storage.get(key) ?? null, setItem: async (key, value) => storage.set(key, value), removeItem: async (key) => storage.delete(key) },
      './eventAccess': {}, './events': {},
    });
    await resume.saveEventResume('a', { eventId, openTab: 'stock', notificationRequestId: 'transient' });
    assert.deepEqual(JSON.parse(JSON.stringify(await resume.readEventResume('a'))), { eventId, openTab: 'stock' });
    assert.equal(await resume.readEventResume('b'), null);
    await resume.saveEventResume('b', { eventId }); await resume.saveEventResume('a', null);
    assert.equal(await resume.readEventResume('a'), null); assert.equal((await resume.readEventResume('b')).eventId, eventId);
    storage.set('drink2:open-event:a', '{bad'); assert.equal(await resume.readEventResume('a'), null);
    storage.set('drink2:open-event:a', JSON.stringify({ eventId: 'not-an-event' })); assert.equal(await resume.readEventResume('a'), null);
  });
  await test('slow or failed resume writes cannot restore an event after a later leave', async () => {
    let release, saved = null, fail = false;
    const resume = sourceModule('src/lib/eventResume.ts', {
      '@react-native-async-storage/async-storage': { getItem: async () => saved, setItem: async (_key, value) => { if (fail) throw Error('disk'); await new Promise((resolve) => release = resolve); saved = value; }, removeItem: async () => { saved = null; } },
      './eventAccess': {}, './events': {},
    });
    const writing = resume.saveEventResume('a', { eventId });
    const leaving = resume.saveEventResume('a', null); await pause(1); release();
    await Promise.all([writing, leaving]); assert.equal(await resume.readEventResume('a'), null);
    fail = true; await assert.rejects(resume.saveEventResume('a', { eventId }), /disk/);
    await resume.saveEventResume('a', null); assert.equal(await resume.readEventResume('a'), null);
  });
  await test('event resume checks membership, role changes and completed or cancelled events', async () => {
    let access = { role: 'guest', removed: false }, status = 'live';
    const resume = sourceModule('src/lib/eventResume.ts', {
      '@react-native-async-storage/async-storage': {}, './eventAccess': { getMyEventAccess: async () => access }, './events': { getEvent: async () => ({ event: { status } }) },
    });
    let destination = await resume.eventResumeDestination({ eventId, openTab: 'stock' });
    assert.equal(destination.name, 'EventDetails'); assert.equal(destination.params.openTab, 'overview');
    access = { role: 'host', removed: false }; destination = await resume.eventResumeDestination({ eventId, openTab: 'stock' }); assert.equal(destination.params.openTab, 'stock');
    status = 'completed'; assert.equal((await resume.eventResumeDestination({ eventId })).name, 'EventWrapped');
    status = 'cancelled'; assert.equal(await resume.eventResumeDestination({ eventId }), null);
    status = 'live'; access = { role: null, removed: false }; assert.equal(await resume.eventResumeDestination({ eventId }), null);
    access = { role: 'guest', removed: true }; assert.equal(await resume.eventResumeDestination({ eventId }), null);
  });
  await test('stock preparation completes before a manager reads inventory and failures remain visible', async () => {
    const calls = []; let failure = false;
    const query = { select() { return this; }, eq() { return this; }, order() { return this; }, then(resolve) { resolve({ data: [], error: null }); } };
    const bar = sourceModule('src/lib/bar.ts', { './supabase': { supabase: { rpc: async (name) => { calls.push(name); return { error: failure ? Error('offline') : null }; }, from: () => { calls.push('read'); return query; } } } });
    await bar.getEventBar(eventId, true); assert.deepEqual(calls, ['prepare_event_stock', 'read']);
    calls.length = 0; await bar.getEventBar(eventId); assert.deepEqual(calls, ['read']);
    calls.length = 0; failure = true; await assert.rejects(bar.getEventBar(eventId, true), /offline/); assert.deepEqual(calls, ['prepare_event_stock']);
  });
  await test('the same invitation can join again after leaving without reusing a stale screen', async () => {
    let joins = 0, opens = 0;
    // A Stayover (crash pad) opens its own screen; this invitation is an ordinary event, so it must open EventDetails.
    const { JoinRoleScreen } = sourceModule('src/screens/JoinRoleScreen.tsx', {
      ...common, '../navigation/actions': {}, '../lib/events': { ROLE_LABELS: { guest: { singular: 'Guest' } }, CRASH_PAD: 'crash_pad' },
      'expo-haptics': { notificationAsync: async () => {}, NotificationFeedbackType: { Success: 1 } },
      '../lib/invites': { previewEventJoin: async () => ({ event_id: eventId, invited_role: 'guest', access: { removed: false } }), joinEventWithRole: async () => { joins++; return { event_id: eventId }; } },
    });
    for (let n = 0; n < 3; n++) {
      let tree; await act(async () => { tree = create(React.createElement(JoinRoleScreen, { route: { params: { token: 'same-token', role: 'guest', autoJoin: true } }, navigation: { replace: (name, params) => { assert.equal(name, 'EventDetails'); assert.equal(params.eventId, eventId); opens++; } } })); await pause(1); });
      await act(async () => tree.unmount());
    }
    assert.equal(joins, 3); assert.equal(opens, 3);
  });
  await test('manual join rejects double taps and a late response cannot reopen an abandoned screen', async () => {
    let resolveJoin, joins = 0, opens = 0;
    const { JoinRoleScreen } = sourceModule('src/screens/JoinRoleScreen.tsx', {
      ...common, '../navigation/actions': {}, '../lib/events': { ROLE_LABELS: { guest: { singular: 'Guest' } } },
      'expo-haptics': { notificationAsync: async () => {}, NotificationFeedbackType: { Success: 1 } },
      '../lib/invites': { previewEventJoin: async () => ({ event_id: eventId, invited_role: 'guest', access: { removed: false } }), joinEventWithRole: () => { joins++; return new Promise((resolve) => resolveJoin = resolve); } },
    });
    let tree; await act(async () => { tree = create(React.createElement(JoinRoleScreen, { route: { params: { token: 'same-token', role: 'guest' } }, navigation: { replace: () => opens++ } })); await pause(1); });
    const enter = tree.root.findAllByType('SpringPressable').find((row) => row.props.disabled !== undefined);
    await act(async () => { enter.props.onPress(); enter.props.onPress(); }); assert.equal(joins, 1);
    await act(async () => tree.unmount()); await act(async () => { resolveJoin({ event_id: eventId }); await pause(1); }); assert.equal(opens, 0);
  });
  await test('V product images distinguish Blue and Original and stop motion in the background', async () => {
    let stateListener, starts = 0, stops = 0;
    const appState = { currentState: 'active', addEventListener: (_name, callback) => { stateListener = callback; return { remove() {} }; } };
    const motionActivity = sourceModule('src/lib/motionActivity.ts', { react: React, 'react-native': { AppState: appState }, '@react-navigation/native': { NavigationContext: React.createContext(null) }, './motionPreferences': { useReducedMotion: () => false } });
    const { VEnergyCan } = sourceModule('src/components/VEnergyCan.tsx', {
      ...common, '../lib/motionActivity': motionActivity, '../lib/motionPreferences': { useReducedMotion: () => false },
      '../../assets/drinks/v-green.png': 'green-product-image', '../../assets/drinks/v-blue.png': 'blue-product-image',
      'react-native': { ...native, AppState: { currentState: 'active', addEventListener: (_name, callback) => { stateListener = callback; return { remove() {} }; } }, Animated: { ...native.Animated, loop: () => ({ start() { starts++; }, stop() { stops++; } }) } },
    });
    let tree; await act(async () => { tree = create(React.createElement(VEnergyCan, { blue: true })); });
    assert.equal(tree.root.findByType('Image').props.source, 'blue-product-image'); assert.equal(tree.root.findByType('Image').props.resizeMode, 'contain'); assert.equal(starts, 1);
    await act(async () => stateListener('background')); assert.equal(stops, 1);
    await act(async () => tree.update(React.createElement(VEnergyCan, { blue: false })));
    assert.equal(tree.root.findByType('Image').props.source, 'green-product-image');
    await act(async () => stateListener('active')); assert.equal(starts, 2);
    await act(async () => tree.unmount());
    assert.equal(stops, 2);
  });
};
