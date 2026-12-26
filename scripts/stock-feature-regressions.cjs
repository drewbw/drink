const assert = require('node:assert/strict');
module.exports = async function ({ test, sourceModule, React, create, act, common, native, fastClock, pause }) {
  await test('alert responses commit before exiting left for decline or right for accept, and taps cannot duplicate', async () => {
    for (const accept of [false,true]) {
      const animations=[]; let resolveServer, calls=0, removed=0, respond;
      class Value { constructor(value){this.value=value;} setValue(value){this.value=value;} stopAnimation(){} }
      const { AnimatedDecisionRow }=sourceModule('src/components/AnimatedDecisionRow.tsx',{...common,'../lib/motionPreferences':{useReducedMotion:()=>false},'react-native':{...native,Animated:{Value,View:'AnimatedView',timing:(value,config)=>{animations.push(config);return{start(done){value.setValue(config.toValue);done?.({finished:true});}};},parallel:(list)=>({start(done){list.forEach(a=>a.start());done({finished:true});}})}}});
      let tree;await act(async()=>{tree=create(React.createElement(AnimatedDecisionRow,{height:58,onDecision:async(direction,exit)=>{calls++;assert.equal(direction,accept);await new Promise(resolve=>resolveServer=resolve);await exit();removed++;}},(fn)=>{respond=fn;return React.createElement('Text',null,'Alert');}));});
      await act(async()=>{respond(accept);respond(accept);});assert.equal(calls,1);assert.equal(animations.length,0);assert.equal(removed,0);
      await act(async()=>{resolveServer();await pause(1);});assert.equal(removed,1);
      assert.equal(animations[0].toValue,(accept?1:-1)*414);assert.equal(animations[0].useNativeDriver,true);assert.equal(animations[1].toValue,0);assert.equal(animations[2].toValue,0);assert.equal(animations[2].useNativeDriver,false);
      await act(async()=>tree.unmount());
    }
  });
  await test('failed alert responses stay available, reduced motion skips the slide, and unmount resolves an exit', async () => {
    for(const mode of ['failure','reduced','unmount']){
      let respond,removed=0,animations=0;
      class Value{setValue(){}stopAnimation(){}}
      const {AnimatedDecisionRow}=sourceModule('src/components/AnimatedDecisionRow.tsx',{...common,'../lib/motionPreferences':{useReducedMotion:()=>mode==='reduced'},'react-native':{...native,Animated:{Value,View:'AnimatedView',timing:()=>{animations++;return{start(){}};},parallel:()=>({start(){}})}}});
      let tree;await act(async()=>{tree=create(React.createElement(AnimatedDecisionRow,{height:58,onDecision:async(_accept,exit)=>{if(mode==='failure')throw Error('offline');await exit();removed++;}},(fn,pending)=>{respond=fn;return React.createElement('Text',null,pending?'Saving':'Alert');}));});
      await act(async()=>{respond(false);await pause(1);});
      if(mode==='failure'){assert.equal(removed,0);assert.equal(animations,0);assert.equal(tree.root.findByType('Text').children.join(''),'Alert');}
      if(mode==='reduced'){assert.equal(removed,1);assert.equal(animations,0);}
      await act(async()=>{tree.unmount();await pause(1);});if(mode==='unmount')assert.equal(removed,1);
    }
  });
  await test('delivery links detect DoorDash alone and recover when an installed app fails to open', async () => {
    const opened = [];
    const links = sourceModule('src/lib/deliveryLinks.ts', { 'react-native': { Platform: { OS: 'android' }, Linking: { canOpenURL: async (url) => url.startsWith('doordash'), openURL: async (url) => { opened.push(url); if (url.startsWith('doordash:')) throw Error('uninstalled'); } } } }, { process: { env: {} } });
    assert.equal((await links.installedDeliveryProviders()).join(','), 'DoorDash');
    await links.openDeliveryProvider('DoorDash');
    assert.equal(opened.join(','), 'doordash://,https://www.doordash.com/');
    await links.openUberRide();
    assert.equal(opened.at(-1), 'https://m.uber.com/ul/?action=setPickup&pickup=my_location');
    assert.equal(links.uberRideLink().affiliate, false);
    assert.equal(links.uberRideLink('https://uber.com.attacker.test/').affiliate, false);
  });
  await test('all five template avatars resolve locally and unknown profiles retain their initials', async () => {
    const avatars = sourceModule('src/lib/avatarTemplates.ts');
    assert.equal(avatars.AVATAR_TEMPLATES.length, 5);
    const { ProfileAvatar } = sourceModule('src/components/ProfileAvatar.tsx', common);
    for (const avatar of avatars.AVATAR_TEMPLATES) {
      const uri = avatars.avatarTemplateUri(avatar.key);
      assert.equal(avatars.getAvatarTemplate(uri).key, avatar.key);
      let tree; await act(async () => { tree = create(React.createElement(ProfileAvatar, { name: 'Sam', uri })); });
      assert.equal(tree.root.findAllByType('Svg').length, 1); assert.equal(tree.root.findAllByType('Image').length, 0);
      await act(async () => tree.unmount());
    }
    assert.equal(avatars.getAvatarTemplate('drink2-avatar:unknown'), undefined);
  });
  await test('profile count-up replays, respects reduced motion, clamps invalid values and cleans its listener', async () => {
    let reduced = false, progress, listener, stopped = 0, removed = 0;
    class Value { constructor() { progress = this; } stopAnimation() {} setValue() {} addListener(fn) { listener = fn; return 'one'; } removeListener(id) { assert.equal(id, 'one'); removed++; } }
    const { CountUp } = sourceModule('src/components/CountUp.tsx', { ...common, '../lib/motionPreferences': { useReducedMotion: () => reduced }, 'react-native': { ...native, Animated: { Value, timing: () => ({ start() {}, stop() { stopped++; } }) } } });
    let tree; await act(async () => { tree = create(React.createElement(CountUp, { value: 50, replay: 1 })); });
    const value = () => tree.root.findByType('Text').children.join('');
    assert.equal(value(), '00'); await act(async () => listener({ value: 25 })); assert.equal(value(), '25');
    await act(async () => tree.update(React.createElement(CountUp, { value: 50, replay: 2 }))); assert.equal(value(), '00'); assert.equal(removed, 1);
    await act(async () => listener({ value: 50 })); assert.equal(value(), '50');
    reduced = true; await act(async () => tree.update(React.createElement(CountUp, { value: 73, replay: 2 }))); assert.equal(value(), '73');
    await act(async () => tree.update(React.createElement(CountUp, { value: NaN, replay: 3 }))); assert.equal(value(), '00');
    await act(async () => tree.unmount()); assert.equal(removed, 2); assert.equal(stopped, 2); assert.ok(progress);
  });
  await test('auto stock meters ignore touch, cancellation and accessibility changes after tracking engages', async () => {
    let handlers; const changes = [], commits = [];
    const { BottleMeter } = sourceModule('src/screens/EventDetailsScreen.tsx', { ...common,
      'react-native': { ...native, PanResponder: { create: (h) => { handlers = h; return { panHandlers: {} }; } } },
      'react-native-qrcode-svg': 'QRCode', '../lib/supabase': { supabase: null }, '../lib/bar': {}, '../lib/drinks': {}, '../lib/events': {}, '../lib/invites': {}, '../lib/gallery': {},
      '../components/InvitePoster': {}, '../components/Bottle': {}, '../components/IceBag': {}, '../components/ManualOrderSheet': {},
      // The voice order sheet reads the bar catalogues at module load; the meter does not use it.
      '../components/VoiceOrder': { VoiceOrderButton: 'VoiceOrderButton', VoiceOrderSheet: 'VoiceOrderSheet' },
    });
    const props = { value: 4.75, onChange: (n) => changes.push(n), onSettle: (n) => commits.push(n) };
    let tree; await act(async () => { tree = create(React.createElement(BottleMeter, props)); });
    assert.equal(handlers.onMoveShouldSetPanResponder(null, { dx: 1, dy: 35 }), false);
    assert.equal(handlers.onMoveShouldSetPanResponder(null, { dx: 35, dy: 1 }), true);
    await act(async () => tree.update(React.createElement(BottleMeter, { ...props, disabled: true })));
    assert.equal(handlers.onMoveShouldSetPanResponder(null, { dx: 35, dy: 1 }), false);
    handlers.onPanResponderGrant(); handlers.onPanResponderMove(null, { dx: 50 }); handlers.onPanResponderRelease(); handlers.onPanResponderTerminate();
    tree.root.findByType('View').props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
    assert.equal(changes.length, 0); assert.equal(commits.length, 0); assert.equal(tree.root.findByType('View').props.accessibilityRole, 'progressbar');
    await act(async () => tree.unmount());
  });
  await test('auto quantity serializes taps and keeps the saved setting after a failed rate update', async () => {
    let writes = 0, finish, fail = false; const alerts = [];
    const initial = { auto_quantity: false, consumption_rate: 1 };
    const { AutoStockControl } = sourceModule('src/components/AutoStockControl.tsx', { ...common,
      'react-native': { ...native, Switch: 'Switch' }, '../lib/dialogs': { AppAlert: { alert: (...args) => alerts.push(args) } }, '../lib/supabase': { supabase: null },
      '../lib/stockAutomation': { getStockSettings: async () => initial, saveStockSettings: async () => { writes++; if (fail) throw Error('offline'); await new Promise((resolve) => { finish = resolve; }); } },
    });
    function Fixture() { const [settings, setSettings] = React.useState(null); return React.createElement(AutoStockControl, { eventId: 'e', settings, onSettings: setSettings }); }
    let tree; await act(async () => { tree = create(React.createElement(Fixture)); });
    const toggle = () => tree.root.findByProps({ accessibilityLabel: 'Auto quantity' });
    assert.equal(toggle().props.disabled, false);
    await act(async () => { toggle().props.onPress(); toggle().props.onPress(); }); assert.equal(writes, 1); assert.equal(toggle().props.disabled, true);
    await act(async () => finish()); assert.equal(toggle().props.accessibilityState.checked, true);
    fail = true; await act(async () => toggle().props.onPress()); assert.equal(alerts.length, 1); assert.equal(toggle().props.accessibilityState.checked, true);
    await act(async () => tree.unmount());
  });
  await test('limited drink publish retries keep one action key and prevent duplicate submissions', async () => {
    let finish; const calls = []; let created = 0;
    const { LimitedDrinkComposer } = sourceModule('src/components/LimitedDrinkComposer.tsx', { ...common,
      './DrinkArtwork': { CocktailArtwork: 'CocktailArtwork' }, '../lib/bar': { tintFor: () => '#000' }, '../lib/drinks': { newOrderKey: () => 'stable-key' },
      '../lib/drinkDrops': { createDrinkDrop: async (_e, input) => { calls.push(input); if (calls.length === 1) await new Promise((resolve, reject) => { finish = () => reject(Error('lost response')); }); } },
    });
    const props = { eventId: 'e', menu: { pours: [{ item_key: 'gin', name: 'Gin' }], mixers: [], waters: [] }, onBack() {}, onCreated() { created++; } };
    let tree; await act(async () => { tree = create(React.createElement(LimitedDrinkComposer, props)); });
    const input = tree.root.findAllByType('TextInput').find((n) => n.props.accessibilityLabel === 'Limited drink name'); assert.equal(input.props.maxLength, 60);
    await act(async () => { input.props.onChangeText('Tiny batch'); tree.root.findAllByType('Pressable').find((n) => n.findAllByType('Text').some((t) => t.children.join('') === 'Gin')).props.onPress(); });
    const publish = () => tree.root.findAllByType('Pressable').find((n) => n.props.accessibilityState?.busy !== undefined);
    await act(async () => { publish().props.onPress(); publish().props.onPress(); }); assert.equal(calls.length, 1);
    await act(async () => finish()); assert.equal(created, 0);
    await act(async () => publish().props.onPress()); assert.equal(created, 1); assert.equal(calls[0].key, calls[1].key);
    assert.equal(calls[1].spots, 10); await act(async () => tree.unmount());
  });
  await test('claim popup prevents duplicate claims, stays scrollable on small phones and retries a lost response', async () => {
    let finish; let claims = 0, reads = 0;
    const { NoticeCard } = sourceModule('src/components/ServiceNotices.tsx', { ...common,
      'react-native': { ...native, useWindowDimensions: () => ({ height: 568 }) }, './DrinkArtwork': { CocktailArtwork: 'CocktailArtwork' },
      '../lib/supabase': { supabase: null }, '../lib/deliveryLinks': { installedDeliveryProviders: async () => [], uberRideLink: () => ({ affiliate: false }) },
      '../lib/drinkDrops': { getDrinkDrop: async () => ({ name: 'Tiny batch', total_spots: 1, claimed_spots: 0, expires_at: new Date(Date.now() + 60_000).toISOString() }), claimDrinkDrop: async () => { claims++; if (claims === 1) await new Promise((resolve, reject) => { finish = () => reject(Error('lost response')); }); } },
      '../lib/activity': { markActivityRead: async () => {} },
    }, { __testExports: ['NoticeCard'] });
    const item = { id: 'a', kind: 'limited-drink', data: { dropId: 'drop' } };
    let tree; await act(async () => { tree = create(React.createElement(NoticeCard, { item, related: [item], dismiss: async () => { reads++; } })); });
    assert.equal(tree.root.findAllByType('View').find(node => node.props.accessibilityViewIsModal).props.style.at(-1).maxHeight, 520);
    assert.equal(tree.root.findByType('ScrollView').props.style.flexGrow, 0);
    const claim = () => tree.root.findAllByType('Pressable').find((n) => n.findAllByType('Text').some((t) => t.children.includes('Claim')));
    await act(async () => { claim().props.onPress(); claim().props.onPress(); }); assert.equal(claims, 1);
    await act(async () => finish()); assert.equal(reads, 0);
    await act(async () => claim().props.onPress()); assert.equal(claims, 2);
    assert.ok(tree.root.findAllByType('Text').some((n) => n.children.includes('Yours. Coming right up.')));
    await act(async () => tree.unmount());
  });
  await test('stock popup selects the installed provider and keeps the alert when the link cannot open', async () => {
    let fail = true, opened = 0, dismissed = 0;
    const { NoticeCard } = sourceModule('src/components/ServiceNotices.tsx', { ...common, './DrinkArtwork': { CocktailArtwork: 'CocktailArtwork' }, '../lib/supabase': { supabase: null },
      '../lib/deliveryLinks': { installedDeliveryProviders: async () => ['DoorDash'], openDeliveryProvider: async (name) => { assert.equal(name, 'DoorDash'); opened++; if (fail) throw Error('offline'); } }, '../lib/drinkDrops': {}, '../lib/activity': {},
    }, { __testExports: ['NoticeCard'] });
    const item = { id: 'a', kind: 'stock-empty', data: { itemName: 'Gin' } };
    let tree; await act(async () => { tree = create(React.createElement(NoticeCard, { item, related: [item], dismiss: async () => { dismissed++; } })); });
    const order = () => tree.root.findAllByType('Pressable').find((n) => n.findAllByType('Text').some((t) => t.children.join('') === 'Order more with DoorDash'));
    await act(async () => order().props.onPress()); assert.equal(dismissed, 0);
    fail = false; await act(async () => order().props.onPress()); assert.equal(opened, 2); assert.equal(dismissed, 1);
    await act(async () => tree.unmount());
  });
};
