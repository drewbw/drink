const assert = require('node:assert/strict');
module.exports = async function ({ test, sourceModule, React, create, act, common, native, fastClock, pause }) {
  await test('round notifications open the drink chooser with the correct round and reject malformed IDs', async () => {
    const { getNotificationDestination } = sourceModule('src/lib/notificationDestination.ts');
    const eventId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roundId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const destination = getNotificationDestination({ notificationKind: 'bartender-round', eventId, roundId, eventTitle: 'Friday' });
    assert.equal(destination.screen, 'DrinkRequest'); assert.equal(destination.roundId, roundId); assert.equal(destination.eventId, eventId);
    assert.equal(getNotificationDestination({ notificationKind: 'bartender-round', eventId, roundId: 'https://evil.invalid' }).screen, 'EventDetails');
  });
  await test('stock bundles include mixers and retain fractional counts and custom items', async () => {
    const bar = sourceModule('src/lib/bar.ts', { './supabase': {} });
    const presets = sourceModule('src/lib/stockPresets.ts', { './supabase': {}, './bar': bar });
    const items = [{ kind: 'alcohol', item_key: 'mine', name: 'House gin', custom: true, quantity: 1.25, available: true }, { kind: 'mixer', item_key: 'coke', name: 'Coke', quantity: 0, available: true }];
    const snapshot = presets.presetFromStock(items);
    assert.equal(snapshot.length, 1); assert.equal(snapshot[0].quantity, 1.25); assert.equal(snapshot[0].custom, true);
    assert.ok(presets.presetChoices(items).some((item) => item.name === 'House gin'));
    assert.ok(presets.presetChoices(items).some((item) => item.kind === 'mixer'));
    assert.ok(presets.presetChoices(items).some((item) => item.item_key === 'ice'));
  });
  await test('Play availability still prompts when the release policy request fails', async () => {
    const alerts = [];
    const { AppUpdatePrompt } = sourceModule('src/components/AppUpdatePrompt.tsx', { ...common,
      'react-native': { ...native, Platform: { OS: 'android' }, Alert: { alert: (...args) => alerts.push(args) } },
      'expo-application': { nativeBuildVersion: '41' }, 'expo-updates': { useUpdates: () => ({ isUpdatePending: false }), isEnabled: false },
      '@react-native-async-storage/async-storage': { getItem: async () => null },
      '../lib/playUpdates': { checkPlayUpdate: async () => ({ available: true, build: 42 }), PLAY_STORE_URL: 'https://play.google.com/store/apps/details?id=com.drink2.mobile' },
      // A found update also rings the notification bell once; the prompt is what this test covers.
      '../lib/notifications': { showUpdateNotification: async () => {} },
      '../lib/supabase': { supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => { throw Error('offline'); } }) }) }) } },
    }, { __DEV__: false });
    let tree; await act(async () => { tree = create(React.createElement(AppUpdatePrompt, { enabled: true })); });
    assert.equal(alerts.length, 1); assert.equal(alerts[0][0], 'Update drink2');
    await act(async () => tree.unmount());
  });
  await test('a downloaded OTA update restarts directly instead of failing a second download', async () => {
    let reloads = 0, fetches = 0; const alerts = [];
    const { AppUpdatePrompt } = sourceModule('src/components/AppUpdatePrompt.tsx', { ...common,
      'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } }, 'expo-application': {},
      'expo-updates': { isEnabled: true, useUpdates: () => ({ isUpdatePending: true }), fetchUpdateAsync: async () => { fetches++; return { isNew: false }; }, reloadAsync: async () => reloads++ },
      '@react-native-async-storage/async-storage': { getItem: async () => null }, '../lib/supabase': { supabase: null },
      '../lib/playUpdates': { checkPlayUpdate: async () => null }, '../lib/notifications': { showUpdateNotification: async () => {} },
    }, { __DEV__: false });
    let tree; await act(async () => { tree = create(React.createElement(AppUpdatePrompt, { enabled: true })); });
    await act(async () => alerts[0][2].find((button) => button.text === 'Update now').onPress());
    assert.equal(reloads, 1); assert.equal(fetches, 0);
    await act(async () => tree.unmount());
  });
  await test('rating clicks open Play once and suppress the popup after a remount', async () => {
    const saved = new Map(); let opens = 0;
    const { RateAppPrompt } = sourceModule('src/components/RateAppPrompt.tsx', { ...common,
      'react-native': { ...native, Platform: { OS: 'android' } },
      '@react-native-async-storage/async-storage': { multiGet: async (keys) => keys.map((key) => [key, saved.get(key) ?? null]), setItem: async (key, value) => saved.set(key, value) },
      '../lib/playUpdates': { openPlayStore: async () => opens++ }, '../lib/serviceNoticePause': { useServiceNoticesPaused: () => false },
    }, fastClock);
    const props = { enabled: true, userId: 'viewer', onVisibleChange() {} }; let tree;
    await act(async () => { tree = create(React.createElement(RateAppPrompt, props)); });
    await act(async () => pause(330));
    assert.equal(tree.root.findByType('Modal').props.visible, true);
    const button = tree.root.findAllByType('Pressable').find((node) => JSON.stringify(node.findAllByType('Text').flatMap((n) => n.children)).includes('Rate us'));
    await act(async () => { button.props.onPress(); button.props.onPress(); });
    assert.equal(opens, 1); assert.equal(saved.get('drink2:play-rating-clicked'), '1');
    await act(async () => { tree.unmount(); tree = create(React.createElement(RateAppPrompt, props)); });
    await act(async () => pause(10)); assert.equal(tree.root.findByType('Modal').props.visible, false);
    await act(async () => tree.unmount());
  });
  await test('profile friend control accepts an incoming request and locks repeated taps', async () => {
    let responses = 0, finish;
    const { ProfileFriendButton } = sourceModule('src/components/ProfileFriendButton.tsx', { ...common,
      '../lib/supabase': { getSessionUser: async () => ({ data: { user: { id: 'viewer' } } }), supabase: { from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: { id: 'friendship', status: 'pending', requested_by: 'other' } }) }) } },
      '../lib/friends': { respondFriendRequest: async () => { responses++; await new Promise((resolve) => finish = resolve); return { friendship_id: 'friendship', friendship_status: 'accepted' }; } },
    });
    let tree; await act(async () => { tree = create(React.createElement(ProfileFriendButton, { profileId: 'other', onSignIn() {} })); });
    await act(async () => { tree.root.findByType('Pressable').props.onPress(); tree.root.findByType('Pressable').props.onPress(); });
    assert.equal(responses, 1); await act(async () => finish());
    assert.ok(tree.root.findByType('Text').children.includes('Friends')); assert.equal(tree.root.findByType('Pressable').props.disabled, true);
    await act(async () => tree.unmount());
  });
  await test('round publish retries use the same action key and prevent double taps', async () => {
    const calls = []; let fail = true;
    const { BartenderRoundComposer } = sourceModule('src/components/BartenderRoundComposer.tsx', { ...common,
      '../lib/bartenderRounds': { getActiveBartenderRound: async () => null, startBartenderRound: async (...args) => { calls.push(args); if (fail) throw Error('lost response'); } },
      '../lib/drinks': { newOrderKey: () => 'stable_round_key' },
    });
    let tree; await act(async () => { tree = create(React.createElement(BartenderRoundComposer, { eventId: 'event', onBack() {}, onCreated() {} })); });
    const submit = () => tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityState?.busy !== undefined);
    await act(async () => { submit().props.onPress(); submit().props.onPress(); }); assert.equal(calls.length, 1);
    fail = false; await act(async () => submit().props.onPress()); assert.equal(calls.length, 2); assert.equal(calls[0][2], calls[1][2]); assert.equal(calls[1][1], 20);
    await act(async () => tree.unmount());
  });
  await test('custom presets start with an empty shelf and save the chosen stock without stale quantity drafts', async () => {
    const item = { kind: 'alcohol', item_key: 'gin', name: 'Gin', quantity: 1.25, custom: false, detail: null }; let saved;
    const { StockPresets } = sourceModule('src/components/StockPresets.tsx', { ...common,
      '../lib/stockPresets': { ...common['../lib/stockPresets'], getStockPresets: async () => [], presetChoices: () => [item], presetFromStock: () => [item], saveStockPreset: async (_name, items) => { saved = items; return { id: 'saved', name: 'House', items }; } },
    });
    let tree; await act(async () => { tree = create(React.createElement(StockPresets, { eventId: 'event', stock: [], onApplied() {} })); });
    // The shelf always offers the built-in house default first; with nothing saved, it holds no custom presets.
    const presetSlots = () => tree.root.findAllByType('Pressable').filter((node) => /, \d+ items?$/.test(node.props.accessibilityLabel ?? ''));
    const builtIn = common['../lib/stockPresets'].DEFAULT_STOCK_PRESET;
    assert.deepEqual(presetSlots().map((node) => node.props.accessibilityLabel), [`${builtIn.name}, ${builtIn.items.length} items`]);
    await act(async () => tree.root.findAllByType('Pressable').find((n) => n.findAllByType('Text').some((t) => t.children.includes('Add your own + preset'))).props.onPress());
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Gin quantity' }).props.onChangeText('1.5'));
    for (let n = 0; n < 2; n++) await act(async () => tree.root.findByProps({ accessibilityRole: 'checkbox' }).props.onPress());
    assert.equal(tree.root.findByProps({ accessibilityLabel: 'Gin quantity' }).props.value, '1.25');
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Preset name' }).props.onChangeText('House'));
    await act(async () => tree.root.findAllByType('Pressable').find((n) => n.findAllByType('Text').some((t) => t.children.includes('Save preset'))).props.onPress());
    assert.equal(saved[0].quantity, 1.25);
    assert.equal(presetSlots().length, 2); assert.equal(presetSlots()[1].props.accessibilityLabel, 'House, 1 item');
    await act(async () => tree.unmount());
  });
};
