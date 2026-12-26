const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { create, act } = require('react-test-renderer');
global.IS_REACT_ACT_ENVIRONMENT = true;
const reanimatedChain = () => new Proxy(function chain() { return chain; }, { get: (target, key) => key === 'then' ? undefined : reanimatedChain() });
const reanimatedHost = { View: 'AnimatedView', Text: 'AnimatedText', Image: 'AnimatedImage', ScrollView: 'AnimatedScrollView', createAnimatedComponent: (component) => component };
const reanimatedStub = new Proxy({
  __esModule: true, default: reanimatedHost, ...reanimatedHost,
  Easing: { bezier: () => 'bezier', out: (value) => value, in: (value) => value, inOut: (value) => value, cubic: 'cubic', quad: 'quad', linear: 'linear', ease: 'ease', sin: 'sin', exp: 'exp', back: () => 'back' },
  ReduceMotion: { System: 'system', Always: 'always', Never: 'never' },
  useSharedValue: (value) => ({ value }), useAnimatedStyle: () => ({}), useAnimatedProps: () => ({}), useDerivedValue: (make) => ({ value: make() }),
  useAnimatedReaction: () => {}, useAnimatedScrollHandler: () => () => {}, useReducedMotion: () => false,
  withTiming: (value) => value, withSpring: (value) => value, withDelay: (_delay, value) => value, withSequence: (...values) => values[values.length - 1], withRepeat: (value) => value,
  cancelAnimation: () => {}, interpolate: (_value, _input, output) => output[0], interpolateColor: (_value, _input, output) => output[0], runOnJS: (fn) => fn, runOnUI: (fn) => fn,
}, { get: (target, key) => key in target ? target[key] : reanimatedChain() });
function load(file, deps = {}, globals = {}) {
  const exports = {};
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(compiled, { exports, module: { exports }, require(id) {
    if (id in deps) return deps[id];
    // Reanimated's ESM build can't load under Node: components that only animate get an inert stand-in.
    if (id === 'react-native-reanimated') return reanimatedStub;
    if (id === 'react-native-worklets') return { scheduleOnRN: (fn, ...args) => fn(...args), scheduleOnUI: (fn, ...args) => fn(...args), runOnJS: (fn) => fn };
    if (id.startsWith('.')) {
      const root = path.resolve(path.dirname(file), id);
      // Bundled media (sounds, images) resolve to their path, as Metro's asset ids would.
      if (/\.(wav|mp3|m4a|png|jpe?g|webp|gif|mp4)$/.test(id)) { assert.ok(fs.existsSync(root), `Missing bundled asset: ${root}`); return root; }
      const source = [root + '.ts', root + '.tsx', root + '/index.ts', root + '/index.tsx'].find((candidate) => fs.existsSync(candidate));
      if (source) return load(source, deps, globals);
    }
    try { return require(id); } catch (error) {
      // Native-only SDKs whose ESM builds can't load under Node: components become host views, the rest inert.
      if (!/^(expo-|@expo\/|react-native-)/.test(id)) throw error;
      return new Proxy({ __esModule: true }, { get: (target, key) => key in target ? target[key] : typeof key === 'string' && /^[A-Z]/.test(key) ? key : reanimatedChain() });
    }
  }, console, fetch: globalThis.fetch, setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: (callback) => setTimeout(callback, 0), URL, Intl, process: { env: {} }, __DEV__: false, ...globals }, { filename: file });
  return exports;
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let passed = 0;
// A failing test is reported and the rest still run, so one stale test can't hide the ones after it.
const failures = [];
async function test(name, run) {
  try { await run(); passed++; console.log(`PASS ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n  ${String(error?.stack ?? error).split('\n').slice(0, 4).join('\n  ')}`); }
}
const native = { View: 'View', Text: 'Text', Pressable: 'Pressable', TextInput: 'TextInput', ActivityIndicator: 'ActivityIndicator', ScrollView: 'ScrollView', FlatList: ({ data, renderItem }) => React.createElement('List', null, data.map((item, index) => React.createElement(React.Fragment, { key: index }, renderItem({ item, index })))),
  TurboModuleRegistry: { get: () => null }, AccessibilityInfo: { isScreenReaderEnabled: async () => true, addEventListener: () => ({ remove() {} }) },
  PixelRatio: { get: () => 3 }, StyleSheet: { create: (value) => value, flatten: (value) => value, absoluteFill: {} }, BackHandler: { addEventListener: () => ({ remove() {} }) }, Platform: { OS: 'android', Version: 35, select: (options) => options.android ?? options.native ?? options.default }, AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } };
native.useWindowDimensions = () => ({ width: 360, height: 720, fontScale: 1 });
native.Dimensions = native.Dimensions ?? { get: () => ({ width: 360, height: 720, scale: 3, fontScale: 1 }), addEventListener: () => ({ remove() {} }) };
native.Modal = native.Modal ?? 'Modal';
native.Easing = native.Easing ?? { bezier: () => 'bezier', out: (v) => v, in: (v) => v, inOut: (v) => v, cubic: 'cubic', linear: 'linear', ease: 'ease', quad: 'quad' };
native.Animated = { Value: class { constructor(value) { this.value = value; } setValue(value) { this.value = value; } interpolate() { return this.value; } stopAnimation(callback) { callback?.(this.value); } }, View: 'AnimatedView', FlatList: native.FlatList, event: () => () => {}, spring: () => ({ start() {}, stop() {} }), timing: () => ({ start() {}, stop() {} }), parallel: () => ({ start() {}, stop() {} }) };
// Moments sheets measure the keyboard themselves (useKeyboardInset).
native.Keyboard = { addListener: () => ({ remove() {} }), dismiss() {} };
// A build without the optional Drink2SystemBars module (Expo Go, older binaries): setNavigationBarContrast is a no-op.
native.NativeModules = {};
native.PanResponder = { create: handlers => ({ panHandlers: handlers }) };
const base = { '../components/MotionSurface': {MotionSurface:'View'}, '../components/MomentEmojiPicker': {MomentEmojiPicker:'EmojiPicker'}, react: React, 'expo-status-bar': { StatusBar: 'StatusBar' }, '../components/SmoothModal': { ModalPresence: ({ children }) => children }, 'expo-image': { Image: { prefetch: async () => true } }, '../lib/motionPreferences': { useReducedMotion: () => true, isReducedMotionEnabled: () => true }, '../components/MomentUploadProgress': { MomentUploadProgress: 'UploadProgress' }, '../components/MomentSendCelebration': { MomentSendCelebration: 'Celebration' }, '../components/MomentReactionBurst': { MomentReactionBurst: 'ReactionBurst' }, '../components/MomentGallery': { MomentGallery: 'Gallery' }, 'expo-linear-gradient': { LinearGradient: 'Gradient' }, 'react-native': native, '@expo/vector-icons': { Ionicons: 'Icon', MaterialCommunityIcons: 'MaterialIcon' }, 'react-native-safe-area-context': { SafeAreaView: 'SafeArea', useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }, '@react-navigation/native': { useIsFocused: () => true, useFocusEffect: (cb) => React.useEffect(cb, [cb]), useRoute: () => ({ key: 'moments-route', name: 'Moments' }), StackActions: { pop: (count = 1) => ({ type: 'POP', payload: { count } }) } }, 'expo-haptics': { impactAsync: async () => {}, ImpactFeedbackStyle: { Light: 'light' } }, '../components/ProfileAvatar': { ProfileAvatar: 'Avatar' }, '../components/MomentSheets': { MomentActivitySheet: 'ActivitySheet', MomentSettingsSheet: 'SettingsSheet', MomentSheet: 'Sheet', momentSheetStyles: {} }, '../lib/momentWidget': { syncMomentWidget: async () => {} }, '../lib/friends': { getFriends: async () => [] }, '../lib/supabase': { supabase: null, getSessionUser: async () => ({ data: { user: { id: 'reader' } } }) }, '../lib/dialogs': { AppAlert: { alert() {} } } };
// Moments is a page in the Android Mix · Home · Moments pager (SwipePage): it listens for focus and removal, checks
// focus on mount (preloading when parked) and reads the stack. By default it sits directly on Home.
const momentsNavigation = (overrides = {}) => ({ addListener: () => () => {}, isFocused: () => true, canGoBack: () => true, dispatch() {}, goBack() {}, navigate() {},
  getState: () => ({ key: 'stack', index: 1, routes: [{ key: 'home-route', name: 'Home' }, { key: 'moments-route', name: 'Moments' }], routeNames: ['Home', 'Moments'] }), ...overrides });
// Reaction buttons launch their burst from the tapped point, so presses carry the touch position.
const tap = { nativeEvent: { pageX: 320, pageY: 480 } };
const post = { id: 'post-1', author_id: 'author', author_name: 'Friend', kind: 'photo', media_url: 'https://media', thumbnail_url: 'https://thumb', published_at: new Date().toISOString(), expires_at: new Date(Date.now() + 100000).toISOString(), caption: 'Right here', preset: 'here', is_mine: false, can_react: true, seen_at: null, my_reaction: null };
(async () => {
  await test('cached film resources become ready without an SVG load event', async () => {
    let ready = 0;
    const svg = Object.fromEntries(['Svg','Defs','FeColorMatrix','Filter','RadialGradient','Rect','Stop'].map(name=>[name,name]));
    const { MomentFilmPhoto } = load('src/components/MomentFilmPhoto.tsx', {
      react: React, 'react-native': {...native, Image:'NativeImage'}, 'expo-image':{Image:'ExpoImage'},
      'react-native-svg':{...svg,__esModule:true,default:'Svg',Image:'SvgPhoto'}, '../../assets/moments/film-grain.png':1,
    });
    let tree;
    await act(async()=>{tree=create(React.createElement(MomentFilmPhoto,{uri:'cached-photo',film:true,onReady:()=>ready++,onError:()=>assert.fail('Unexpected image error')}));});
    const images=tree.root.findAllByType('NativeImage');
    await act(async()=>images.find(n=>n.props.source.uri==='cached-photo').props.onLoad());
    assert.equal(ready,0,'grain must also be ready');
    await act(async()=>images.find(n=>n.props.source===1).props.onLoad());
    assert.equal(ready,1,'native cached image readiness does not require SVG onLoad');
    await act(async()=>tree.unmount());
  });
  await test('temporary failures retry finitely and permanent errors stop immediately', async () => {
    const {retryMomentUpload}=load('src/lib/momentUploadRetry.ts');let tries=0;const waits=[];
    assert.equal(await retryMomentUpload(async()=>{if(++tries<3)throw Error('Network request failed');return 'posted';},async ms=>waits.push(ms)),'posted');
    assert.equal(tries,3);assert.deepEqual(waits,[800,2000]);
    tries=0;await assert.rejects(retryMomentUpload(async()=>{tries++;throw Error('Network request failed');},async()=>{}),/Network/);assert.equal(tries,3);
    tries=0;await assert.rejects(retryMomentUpload(async()=>{tries++;throw Object.assign(Error('Not authorized'),{statusCode:403});},async()=>{}),/authorized/);assert.equal(tries,1);
  });
  await test('draft files survive cache eviction, repeated saves do not recopy, and clear is ordered', async () => {
    const disk=new Map([['cache/photo.jpg',100],['cache/thumb.jpg',10]]),store=new Map();let copies=0;
    class MockFile {
      constructor(...parts){this.uri=parts.map(p=>typeof p==='string'?p:p.uri).join('/').replace(/\/{2,}/g,'/');}
      get exists(){return disk.has(this.uri);}get size(){return disk.get(this.uri)??0;}get name(){return this.uri.split('/').at(-1);}
      copy(target){copies++;disk.set(target.uri,this.size);}delete(){disk.delete(this.uri);}
    }
    class MockDirectory {constructor(...parts){this.uri=parts.map(p=>typeof p==='string'?p:p.uri).join('/')+'/';}get exists(){return [...disk.keys()].some(k=>k.startsWith(this.uri));}create(){}delete(){for(const k of disk.keys())if(k.startsWith(this.uri))disk.delete(k);}}
    const storage={getItem:async k=>store.get(k)??null,setItem:async(k,v)=>{await pause(2);store.set(k,v);},removeItem:async k=>store.delete(k)};
    const {rememberMomentDraft,releaseMomentDraftFiles}=load('src/lib/moments.ts',{'./supabase':{},'expo-file-system':{File:MockFile,Directory:MockDirectory,Paths:{document:'documents'}},'expo-media-library/legacy':{},'react-native':native,'@react-native-async-storage/async-storage':storage});
    const draft={ownerId:'owner',id:'stable',uri:'cache/photo.jpg',thumbnail:'cache/thumb.jpg'};
    const saved=await rememberMomentDraft(draft);assert.equal(copies,2);assert.ok(saved.uri.startsWith('documents/moment-drafts/owner/stable/'));
    disk.delete('cache/photo.jpg');disk.delete('cache/thumb.jpg');
    const restored=JSON.parse(store.get('drink2-moments:owner:draft'));assert.equal(new MockFile(restored.uri).exists,true);assert.equal(new MockFile(restored.thumbnail).exists,true);
    const savedAgain=await rememberMomentDraft(restored);assert.equal(savedAgain.uri,saved.uri);assert.equal(copies,2);
    const writing=rememberMomentDraft({...restored,caption:'late caption'});const clearing=rememberMomentDraft(null,'owner',true);await Promise.all([writing,clearing]);
    assert.equal(store.has('drink2-moments:owner:draft'),false);assert.equal(new MockFile(saved.uri).exists,true,'celebration keeps its thumbnail until finished');
    releaseMomentDraftFiles(saved);assert.equal(new MockFile(saved.uri).exists,false);
  });
  await test('high-resolution photos bound native decode, upload bytes and release image handles', async () => {
    const options = [], qualities = [], deleted = [], released = [];
    const { prepareMomentPhoto } = load('src/lib/momentMedia.ts', {
      'expo-modules-core': { requireOptionalNativeModule() {} }, './network': { withTimeout: work => work },
      'expo-file-system': { File: class { constructor(uri) { this.uri = uri; } get size() { return this.uri === 'photo-1' ? 7 * 1024 * 1024 : this.uri === 'thumb' ? 100000 : 3 * 1024 * 1024; } exists = true; delete() { deleted.push(this.uri); } } },
      'expo-image-manipulator': { SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate(uri, bounds) {
        options.push(bounds); const thumbnail = String(uri).startsWith('photo-');
        return { crop() {}, resize() { throw Error('decoder should already be bounded'); }, release() { released.push('context'); }, async renderAsync() { return {
          width: thumbnail ? 240 : 1024, height: thumbnail ? 480 : 2048,
          async saveAsync({ compress }) { if (!thumbnail) qualities.push(compress); return { uri: thumbnail ? 'thumb' : 'photo-' + qualities.length }; }, release() { released.push('image'); },
        }; } };
      } } },
    });
    const photo = await prepareMomentPhoto('108-megapixel-sensor');
    assert.equal(photo.width, 1024); assert.equal(photo.height, 2048);
    assert.equal(photo.uri, 'photo-2'); assert.deepEqual(qualities, [.9, .78]);
    assert.deepEqual(deleted, ['photo-1']); assert.equal(photo.bytes, 3 * 1024 * 1024); assert.equal(photo.photoBudgetVersion, 1);
    assert.equal(JSON.stringify(options), JSON.stringify([{maxWidth:2048,maxHeight:2048},{maxWidth:480,maxHeight:480}]));
    assert.equal(released.filter(item => item === 'context').length, 2);
    assert.equal(released.filter(item => item === 'image').length, 2);
  });
  await test('48 MP and 108 MP frames and camera selection stay inside memory budgets', async () => {
    const budget = load('src/lib/momentImageBudget.ts');
    for (const [w,h] of [[8000,6000],[12000,9000],[9000,12000],[3024,6048],[640,480]]) {
      const size = budget.boundedMomentSize(w,h);
      assert.ok(Math.max(size.width,size.height)<=2048); assert.ok(size.width<=w && size.height<=h);
      assert.ok(Math.abs(size.width/size.height-w/h)<.002);
    }
    assert.equal(budget.momentCameraPictureSize(['8000x6000','4032x3024','3264x2448','1920x1080']),'3264x2448');
    assert.equal(budget.momentCameraPictureSize(['8000x6000','4032x3024']),'4032x3024');
  });
  await test('a stalled native decoder times out, releases context and cleans a late image', async () => {
    let complete, contexts=0, images=0;
    const {prepareMomentPhoto}=load('src/lib/momentMedia.ts',{
      'expo-modules-core':{requireOptionalNativeModule(){}},'expo-file-system':{},
      './network':{withTimeout:work=>Promise.race([work,pause(5).then(()=>{throw Error('Preparing this photo took too long');})])},
      'expo-image-manipulator':{ImageManipulator:{manipulate:()=>({renderAsync:()=>new Promise(resolve=>{complete=resolve;}),release(){contexts++;}})}}
    });
    await assert.rejects(prepareMomentPhoto('huge'),/too long/); assert.equal(contexts,1);
    complete({release(){images++;}}); await pause(1); assert.equal(images,1);
  });
  await test('Moments right swipe pops to Home, replaces a deep-link root and safely handles auth history', async () => {
    const { slideHomeFromMoments } = load('src/navigation/actions.ts');
    const calls = [];
    const navigation = (routes, index) => ({ getState: () => ({ routes: routes.map(name => ({ name })), index, routeNames: ['Home', 'Moments'] }), popTo: name => calls.push(['pop', name]), replace: name => calls.push(['replace', name]), reset: state => calls.push(['reset', state.routes[0].name]) });
    slideHomeFromMoments(navigation(['Home', 'Profile', 'Moments'], 2));
    slideHomeFromMoments(navigation(['Moments'], 0));
    slideHomeFromMoments(navigation(['SignIn', 'Moments'], 1));
    assert.deepEqual(calls, [['pop', 'Home'], ['replace', 'Home'], ['reset', 'Home']]);
  });
  await test('native counters continue from their current value on data refresh and replay on profile focus', async () => {
    const shared = { value: 0 }; const starts = [];
    const { CountUpNative } = load('src/components/CountUpNative.tsx', { react: React, 'react-native': native,
      'react-native-reanimated': { __esModule: true, default: { createAnimatedComponent: () => 'AnimatedInput' }, cancelAnimation() {}, Easing: { out: value => value, cubic: 'cubic', bezier: () => 'bezier' }, ReduceMotion: { System: 'system' }, useSharedValue: () => shared, useAnimatedProps: callback => callback(), useAnimatedReaction: () => {}, withTiming: (target, config) => { starts.push({ from: shared.value, target, config }); return target; } },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(CountUpNative, { value: 10, replay: 0 })); });
    shared.value = 7;
    await act(async () => tree.update(React.createElement(CountUpNative, { value: 20, replay: 0 })));
    await act(async () => tree.update(React.createElement(CountUpNative, { value: 20, replay: 1 })));
    assert.deepEqual(starts.map(item => item.from), [0, 7, 0]);
    // Small counts tick evenly; bigger ones run a little longer, capped at 1.4 s.
    assert.ok(starts.every(item => item.config.duration === Math.min(1400, 500 + Math.min(item.target, 30) * 32) && item.config.reduceMotion === 'system'));
    const input = tree.root.findByType('AnimatedInput');
    assert.equal(input.props.allowFontScaling, false, 'font scaling is accounted for in the fitted font size');
    assert.equal(tree.root.findByType('View').props.style.alignSelf, 'stretch', 'digits get the full stat cell rather than hidden Text width');
    await act(async () => tree.root.findByType('View').props.onLayout({ nativeEvent: { layout: { width: 64 } } }));
    await act(async () => tree.update(React.createElement(CountUpNative, { value: 123456, replay: 1, style: { fontFamily: 'Manrope_400Regular', fontSize: 28, lineHeight: 34, letterSpacing: -1.3 } })));
    const fitted = tree.root.findByType('AnimatedInput').props.style.at(-1);
    assert.ok(fitted.fontSize * 6 * .7 <= 52.01, 'large counts fit inside the cell with horizontal breathing room');
    assert.ok(fitted.lineHeight >= fitted.fontSize, 'vertical line box accommodates the digit height');
    const restoredType = Object.assign({}, ...tree.root.findByType('AnimatedInput').props.style);
    assert.equal(restoredType.fontFamily, 'Manrope_400Regular'); assert.equal(restoredType.letterSpacing, -1.3);
    assert.equal(restoredType.fontVariant, undefined, 'original numeral shapes are restored');
    await act(async () => tree.unmount());
  });
  await test('camera pinch and buttons clamp zoom, stop during capture and reset for a switched camera', async () => {
    const { MomentCameraZoom } = load('src/components/MomentCameraZoom.tsx', { ...base, 'expo-camera': { CameraView: 'Camera' } });
    let tree;
    const render = (key = 'back', zoomDisabled = false) => React.createElement(MomentCameraZoom, { key, zoomDisabled });
    await act(async () => { tree = create(render()); });
    const cameraZoom = () => tree.root.findByType('Camera').props.zoom;
    const button = name => tree.root.findByProps({ accessibilityLabel: name });
    assert.equal(cameraZoom(), 0);
    await act(async () => button('Zoom camera in').props.onPress());
    assert.equal(cameraZoom(), .1);
    for (let i = 0; i < 15; i++) await act(async () => button('Zoom camera in').props.onPress());
    assert.equal(cameraZoom(), 1);
    await act(async () => tree.root.findAllByType('Pressable').find(node => node.props.accessibilityLabel?.startsWith('Reset camera zoom')).props.onPress());
    const root = tree.root.findAllByType('View')[0];
    const touch = distance => ({ nativeEvent: { touches: [{ pageX: 0, pageY: 0 }, { pageX: distance, pageY: 0 }] } });
    assert.equal(root.props.onMoveShouldSetPanResponder(touch(100)), true);
    assert.equal(root.props.onMoveShouldSetPanResponder({ nativeEvent: { touches: [{}] } }), false);
    await act(async () => { root.props.onPanResponderGrant(touch(100)); root.props.onPanResponderMove(touch(200)); });
    assert.ok(cameraZoom() > .2 && cameraZoom() < .3);
    await act(async () => tree.update(render('back', true)));
    const held = cameraZoom();
    await act(async () => button('Zoom camera in').props.onPress()); assert.equal(cameraZoom(), held);
    assert.equal(root.props.onMoveShouldSetPanResponder(touch(100)), false);
    await act(async () => tree.update(render('front'))); assert.equal(cameraZoom(), 0);
    await act(async () => tree.unmount());
  });
  await test('emoji selection supports joined families, tones, flags and keycaps without accepting words or multiple emoji', async () => {
    const { validMomentEmoji, mergeRecentEmoji } = load('src/lib/momentDesign.ts');
    for (const value of ['❤️', '👩🏽‍💻', '🇳🇿', '1️⃣', '👨‍👩‍👧‍👦', '🫶']) assert.equal(validMomentEmoji(value), true, value);
    for (const value of ['hey', '', 'hi 😍', '🔥🔥', 'a', '\n']) assert.equal(validMomentEmoji(value), false, value);
    assert.equal(JSON.stringify(mergeRecentEmoji(['🔥', '😂', '🥹'], '😂')), JSON.stringify(['😂', '🔥', '🥹']));
  });
  await test('moment notification routing accepts only UUID post identifiers', async () => {
    const { getNotificationDestination } = load('src/lib/notificationDestination.ts');
    // A bad or missing id still opens Moments, but the id itself is never passed on.
    assert.deepEqual({ ...getNotificationDestination({ screen: 'Moments', postId: 'https://evil.example' }) }, { screen: 'Moments', mode: 'friends' });
    assert.deepEqual({ ...getNotificationDestination({ notificationKind: 'moment-post' }) }, { screen: 'Moments', mode: 'friends' });
    assert.deepEqual({ ...getNotificationDestination({ notificationKind: 'moment-reaction', postId: '../x' }) }, { screen: 'Moments', mode: 'mine' });
    assert.equal(getNotificationDestination({ screen: 'Moments', postId: '12345678-1234-1234-1234-123456789012' }).screen, 'Moments');
  });
  await test('Moment downloads use the supported legacy media methods and remove their temporary file', async () => {
    const saved = []; const paths = [], urls = []; let removed = false;
    const deps = { './supabase': { supabase: { storage: { from: () => ({ createSignedUrl: async (path) => { paths.push(path); return { data: { signedUrl: 'https://media/baked-film.jpg' } }; } }) } } },
      './network': { withTimeout: (work) => work, uploadDeadline: () => 45000 }, '@react-native-async-storage/async-storage': {},
      'react-native': native, 'expo-file-system': { Paths: { cache: 'cache' }, File: class { uri = 'file://moment.jpg'; exists = true; static async downloadFileAsync(url) { urls.push(url); } delete() { removed = true; } } },
      'expo-media-library/legacy': { saveToLibraryAsync: async (uri) => saved.push(uri) },
    };
    Object.defineProperty(deps, 'expo-media-library', { get() { throw Error('ExpoMediaLibraryNext is not available in this client'); } });
    const { downloadMoment } = load('src/lib/moments.ts', deps);
    await downloadMoment({ id: 'post', media_path: 'post/media.jpg' });
    assert.deepEqual(paths, ['post/media.jpg']); assert.deepEqual(urls, ['https://media/baked-film.jpg']); assert.deepEqual(saved, ['file://moment.jpg']); assert.equal(removed, true);
  });
  await test('a lost publish response retries the same draft and skips already-published object uploads', async () => {
    const writes = []; let published = false, lose = true;
    const client = { rpc: async (_name, args) => {
      writes.push(args);
      if (args.operation === 'prepare') return { data: { media_path: 'media', thumbnail_path: 'thumb', published_at: published ? 'now' : null }, error: null };
      published = true;
      if (lose) { lose = false; return { data: null, error: { message: 'Response lost' } }; }
      return { data: { id: args.payload.id }, error: null };
    }, storage: { from: () => ({ upload: async () => { uploads++; return { error: null }; } }) } };
    let uploads = 0;
    const { publishMoment } = load('src/lib/moments.ts', { './supabase': { supabase: client, getSessionUser: async () => ({ data: { user: { id: 'author' } } }) }, './network': { withTimeout: (work) => work, uploadDeadline: () => 45000 }, '@react-native-async-storage/async-storage': {}, 'expo-file-system': { File: class { size = 1; async arrayBuffer() { return new ArrayBuffer(1); } } }, 'expo-media-library/legacy': {}, 'react-native': native });
    const draft = { id: 'stable', recipients: ['friend'], bytes: 1, duration: 0, uri: 'photo', thumbnail: 'thumb', kind: 'photo', mime: 'image/jpeg', caption: 'hey', preset: 'custom' };
    assert.equal((await publishMoment(draft, () => {})).id, 'stable', 'lost response recovers automatically');
    assert.equal(uploads, 2, 'published retry did not upload bytes again');
    assert.ok(writes.every((args) => args.payload.id === 'stable'));
  });
  await test('partial storage failure retries the same post and keeps visible progress monotonic', async () => {
    const operations=[],progress=[],uploads=[];let fail=true;
    const client={rpc:async(_name,args)=>{operations.push(args);return {data:args.operation==='prepare'?{media_path:'media',thumbnail_path:'thumb',published_at:null}:{id:args.payload.id},error:null};},storage:{from:()=>({upload:async(path)=>{uploads.push(path);if(path==='thumb'&&fail){fail=false;return {error:{message:'Network request failed',statusCode:503}};}return {error:null};}})}};
    const {publishMoment}=load('src/lib/moments.ts',{'./supabase':{supabase:client,getSessionUser:async()=>({data:{user:{id:'author'}}})},'./network':{withTimeout:work=>work,uploadDeadline:()=>45000},'expo-file-system':{File:class{size=1;async arrayBuffer(){return new ArrayBuffer(1);}}},'expo-media-library/legacy':{},'react-native':native,'@react-native-async-storage/async-storage':{}});
    assert.equal((await publishMoment({id:'one-post',ownerId:'author',audience:'everyone',recipients:[],bytes:1,kind:'photo',uri:'photo',thumbnail:'thumb',mime:'image/jpeg'},v=>progress.push(v))).id,'one-post');
    assert.equal(uploads.join(','),'media,thumb,media,thumb');assert.equal(operations.filter(o=>o.operation==='publish').length,1);assert.ok(operations.every(o=>o.payload.id==='one-post'));assert.ok(progress.every((v,i)=>i===0||v>=progress[i-1]));assert.equal(progress.at(-1),1);
  });
  await test('oversized and overlong videos are rejected before any network request', async () => {
    let calls = 0;
    const { publishMoment } = load('src/lib/moments.ts', { './supabase': { supabase: { rpc() { calls++; } }, getSessionUser: async () => ({ data: { user: { id: 'author' } } }) }, './network': { withTimeout: (work) => work, uploadDeadline: () => 45000 }, '@react-native-async-storage/async-storage': {}, 'expo-file-system': {}, 'expo-media-library/legacy': {}, 'react-native': native });
    const draft = { recipients: ['friend'], kind: 'video', bytes: 25 * 1024 * 1024 + 1, duration: 1 };
    await assert.rejects(publishMoment(draft, () => {}), /25 MB/);
    await assert.rejects(publishMoment({ ...draft, bytes: 1, duration: 31 }, () => {}), /30 seconds/);
    assert.equal(calls, 0);
  });
  await test('photo file-size mismatch is rejected before allocating bytes or uploading', async () => {
    let reads=0,uploads=0;
    const client={rpc:async()=>({data:{media_path:'main',thumbnail_path:'thumb'},error:null}),storage:{from:()=>({upload:async()=>{uploads++;}})}};
    const {publishMoment}=load('src/lib/moments.ts',{'./supabase':{supabase:client,getSessionUser:async()=>({data:{user:{id:'author'}}})},'./network':{withTimeout:work=>work,uploadDeadline:()=>45000},'@react-native-async-storage/async-storage':{},'expo-media-library/legacy':{},'react-native':native,'expo-file-system':{File:class{size=40*1024*1024;async arrayBuffer(){reads++;return new ArrayBuffer(1);}}}});
    const draft={id:'same-post',recipients:['friend'],bytes:100,kind:'photo',duration:0,uri:'large',thumbnail:'thumb',mime:'image/jpeg'};
    await assert.rejects(publishMoment(draft,()=>{}),/prepared again/);assert.equal(reads,0);assert.equal(uploads,0);
  });
  await test('a stalled photo read exits with a retry message and never starts storage upload', async () => {
    let uploads=0;
    const client={rpc:async()=>({data:{media_path:'main',thumbnail_path:'thumb'},error:null}),storage:{from:()=>({upload:async()=>{uploads++;}})}};
    const {publishMoment}=load('src/lib/moments.ts',{'./supabase':{supabase:client,getSessionUser:async()=>({data:{user:{id:'author'}}})},'./network':{withTimeout:(work,ms,message)=>ms===10000?Promise.race([work,pause(5).then(()=>{throw Error(message);})]):work},'@react-native-async-storage/async-storage':{},'expo-media-library/legacy':{},'react-native':native,'expo-file-system':{File:class{size=100;arrayBuffer(){return new Promise(()=>{});}}}});
    const draft={id:'kept-id',recipients:['friend'],bytes:100,kind:'photo',duration:0,uri:'photo',thumbnail:'thumb',mime:'image/jpeg'};
    await assert.rejects(publishMoment(draft,()=>{}),/draft is safe/);assert.equal(uploads,0);assert.equal(draft.id,'kept-id');
  });
  await test('Everyone publishing accepts zero friends and preserves its audience through retry', async () => {
    const writes = [];
    const client = { rpc: async (_name, args) => { writes.push(args); return { data: args.operation === 'prepare' ? { published_at: 'already-published', audience: 'everyone' } : { id: args.payload.id } }; } };
    const { publishMoment } = load('src/lib/moments.ts', { './supabase': { supabase: client, getSessionUser: async () => ({ data: { user: { id: 'author' } } }) }, './network': { withTimeout: (work) => work, uploadDeadline: () => 45000 }, '@react-native-async-storage/async-storage': {}, 'expo-file-system': {}, 'expo-media-library/legacy': {}, 'react-native': native });
    const draft = { id: 'public-retry', audience: 'everyone', recipients: [], bytes: 100, kind: 'photo', caption: 'Hello ✨', preset: 'here' };
    await publishMoment(draft, () => {});
    assert.equal(writes.at(-1).payload.audience, 'everyone');
    await assert.rejects(publishMoment({ ...draft, audience: 'friends' }, () => {}), /Choose at least one friend/);
    await assert.rejects(publishMoment({ ...draft, audience: 'friends', recipients: ['friend'] }, () => {}), /already shared with everyone/);
  });
  await test('Home unread badge shows a capped count and clears when deliveries are read', async () => {
    let unread = 234, refresh, foreground;
    const { HomeMomentsEntry } = load('src/components/HomeMomentsEntry.tsx', { ...base, 'react-native': { ...native, AppState: { addEventListener: (_event, callback) => { foreground = callback; return { remove() {} }; } } }, '../lib/moments': { getMomentSummary: async () => ({ unseen: unread }) }, './Motion': { SpringPressable: 'Pressable' } }, { setInterval: (callback) => { refresh = callback; return 1; }, clearInterval() {} });
    let tree;
    await act(async () => { tree = create(React.createElement(HomeMomentsEntry, { onPress() {} })); await pause(5); });
    assert.ok(tree.root.findAllByType('Text').some((node) => node.props.children === '99+'));
    assert.ok(tree.root.findAllByType('Pressable')[0].props.accessibilityLabel.includes('234 unseen'));
    unread = 0; await act(async () => { refresh(); await pause(5); });
    assert.equal(tree.root.findAllByType('Text').length, 0, 'the header entry is an icon without a text row');
    unread = 3; await act(async () => { foreground('active'); await pause(5); });
    assert.equal(tree.root.findByType('Text').props.children, 3);
    assert.equal(tree.root.findAllByType('Pressable')[0].props.style.flexDirection, 'row', 'count sits beside the ring');
    await act(async () => tree.unmount());
  });
  await test('Android video preparation waits for metadata after replaceAsync resolves', async () => {
    const listeners = new Map(); let released = false, removed = 0;
    const player = { duration: 0, addListener(name, cb) { listeners.set(name, cb); return { remove() { removed++; } }; },
      async replaceAsync() { setTimeout(() => { player.duration = 3; listeners.get('sourceLoad')({ duration: 3 }); }, 10); },
      generateThumbnailsAsync: async () => [{ release() {} }], release() { released = true; } };
    const { prepareMomentVideo } = load('src/lib/momentMedia.ts', {
      'expo-modules-core': { requireOptionalNativeModule: () => ({}) },
      'expo-file-system': { Paths: { document: 'files' }, File: class { size = 1000; uri = 'file://clip.mp4'; copy() {} delete() { throw Error('A valid video must be retained'); } } },
      'expo-video': { createVideoPlayer: () => player },
      'expo-image-manipulator': { SaveFormat: { JPEG: 'jpeg' }, ImageManipulator: { manipulate: () => ({ renderAsync: async () => ({ saveAsync: async () => ({ uri: 'thumb' }), release() {} }), release() {} }) } },
      './network': { withTimeout: (work) => work, uploadDeadline: () => 45000 },
    });
    const result = await prepareMomentVideo('content://picked');
    assert.equal(result.duration, 3); assert.equal(result.thumbnail, 'thumb'); assert.equal(released, true); assert.ok(removed >= 2);
  });
  await test('widget links switch an existing author feed to friends once without locking the tabs', async () => {
    const requests = [];
    const moments = { getMoments: async (mode) => { requests.push(mode); return { posts: [], hasMore: false }; }, getMomentSettings: async () => ({ recent_emoji: [], relations: [] }), getMomentSummary: async () => ({ streak: 0, unseen: 0 }) };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', { ...base, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: 'Media' } });
    const resets = [];
    // The link opened Moments over an unrelated screen (no Home beneath it): Home resets to a fresh Home root.
    const unrelated = () => { throw Error('Home must not pop an unrelated previous screen'); };
    const navigation = momentsNavigation({ goBack: unrelated, popTo: unrelated, replace: unrelated, reset: (state) => resets.push(state),
      getState: () => ({ key: 'stack', index: 1, routes: [{ key: 'profile-route', name: 'Profile' }, { key: 'moments-route', name: 'Moments' }], routeNames: ['Home', 'Moments'] }) }); let tree;
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation, route: { params: { mode: 'library' } } })); await pause(5); });
    await act(async () => { tree.update(React.createElement(MomentsScreen, { navigation, route: { params: { postId: 'friend-post', refreshKey: 1 } } })); await pause(5); });
    assert.equal(requests.at(-1), 'feed');
    assert.ok(tree.root.findAll((node) => node.props.accessibilityLabel === 'Add moment').length, 'camera is available in the friends feed');
    await act(async () => { tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === 'Your moments archive').props.onPress(); await pause(5); });
    assert.equal(requests.at(-1), 'library');
    assert.ok(tree.root.findAll((node) => node.props.accessibilityLabel === 'Add moment').length, 'camera is available from your own feed');
    await act(async () => { tree.root.findByProps({ accessibilityLabel: 'Home' }).props.onPress(); });
    assert.equal(JSON.stringify(resets), JSON.stringify([{ index: 0, routes: [{ name: 'Home' }] }]));
    await act(async () => tree.unmount());
  });
  await test('offscreen and unloaded posts never emit a seen receipt; loaded visible media does', async () => {
    let receipts = 0, mediaReady, viewable;
    const moments = { getMoments: async () => ({ posts: [post], hasMore: false }), getMomentSettings: async () => ({ recent_emoji: [], relations: [] }), getMomentSummary: async () => ({ streak: 0, unseen: 1 }), markMomentSeen: async () => { receipts++; } };
    const listNative = { ...native, FlatList: (props) => { viewable = props.onViewableItemsChanged; return React.createElement('List', null, props.data.map((item) => React.createElement(React.Fragment, { key: item.id }, props.renderItem({ item })))); } };
    listNative.Animated = { ...native.Animated, FlatList: listNative.FlatList };
    const deps = { ...base, 'react-native': listNative, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: (props) => { mediaReady = props.onReady; return React.createElement('Media', props); } } };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', deps);
    let tree;
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation: momentsNavigation(), route: { params: {} } })); await pause(5); });
    await act(async () => { const layout = tree.root.findAll((node) => node.props.onLayout)[0]; layout.props.onLayout({ nativeEvent: { layout: { height: 600 } } }); });
    await act(async () => { viewable({ viewableItems: [] }); await pause(950); });
    assert.equal(receipts, 0, 'unloaded media cannot mark seen');
    await act(async () => { mediaReady(); viewable({ viewableItems: [] }); });
    await act(async () => { await pause(950); }); assert.equal(receipts, 0, 'loaded media between pages cannot mark seen');
    await act(async () => { viewable({ viewableItems: [{ item: post, isViewable: true }] }); });
    await act(async () => { await pause(950); }); assert.equal(receipts, 1);
    await act(async () => { await pause(950); }); assert.equal(receipts, 1, 'receipt is not emitted repeatedly');
    await act(async () => tree.unmount());
  });
  await test('feed authors open the correct existing profile screen, including your own profile', async () => {
    const own = { ...post, id: 'own-post', is_mine: true, author_id: 'reader', author_name: 'You', can_react: false };
    const calls = [];
    const moments = { getMoments: async () => ({ posts: [post, own], hasMore: false }), getMomentSettings: async () => ({ recent_emoji: [], relations: [] }), getMomentSummary: async () => ({ streak: 0, unseen: 1 }) };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', { ...base, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: 'Media' } });
    let tree;
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation: momentsNavigation({ navigate: (...args) => calls.push(args) }), route: { params: {} } })); await pause(5); });
    await act(async () => tree.root.findAll((node) => node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 600 } } }));
    await act(async () => tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === "Open Friend's profile").props.onPress());
    // Each sender line rides on its own card (offscreen with its post); the fixed top header carries no author at all.
    const author = (label) => tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === label);
    const topHeader = tree.root.findByProps({ accessibilityLabel: 'Home' }).parent;
    assert.equal(topHeader.findAll((node) => /^Open .*profile/.test(node.props.accessibilityLabel ?? '')).length, 0, 'offscreen authors do not appear in the top header');
    const cardOf = (node) => { for (let at = node.parent; at; at = at.parent) if (at.props.post && 'height' in at.props) return at.props.post.id; return null; };
    assert.equal(cardOf(author("Open Friend's profile")), post.id, 'a sender line belongs to its own post');
    assert.equal(cardOf(author('Open your profile')), own.id, 'your own name only appears on your own (offscreen) card');
    await act(async () => tree.root.findAll((node) => typeof node.props.onViewableItemsChanged === 'function')[0].props.onViewableItemsChanged({ viewableItems: [{ item: own, isViewable: true }] }));
    await act(async () => tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === 'Open your profile').props.onPress());
    assert.equal(calls[0][0], 'Profile'); assert.equal(calls[0][1].profileId, 'author');
    assert.deepEqual(calls[1], ['Profile', undefined]);
    assert.equal(tree.root.findAllByType('Pressable').filter((node) => node.props.accessibilityRole === 'tab').length, 0);
    assert.equal(tree.root.findAllByType('Pressable').filter((node) => node.props.accessibilityLabel === 'Add moment').length, 1);
    await act(async () => tree.unmount());
  });
  await test('archive gallery opens an expired own post and returns to the same gallery without creating read receipts', async () => {
    const activeOwn = { ...post, id: 'active-own', is_mine: true, can_react: false };
    const expiredOwn = { ...activeOwn, id: 'expired-own', expires_at: new Date(Date.now() - 1000).toISOString() };
    let receipts = 0;
    const modes = [];
    const moments = { getMoments: async (mode) => { modes.push(mode); return { posts: [activeOwn, expiredOwn], hasMore: true }; }, getMomentSettings: async () => ({ recent_emoji: [], relations: [] }), getMomentSummary: async () => ({ streak: 1, unseen: 0 }), markMomentSeen: async () => { receipts++; } };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', { ...base, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: 'Media' } });
    let tree;
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation: momentsNavigation(), route: { params: { mode: 'archive' } } })); await pause(5); });
    await act(async () => tree.root.findAll((node) => node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 600 } } }));
    assert.equal(modes[0], 'library');
    const gallery = tree.root.findByType('Gallery');
    assert.equal(gallery.props.posts.length, 2);
    gallery.props.onOffset(240);
    assert.equal(tree.root.findAllByType('Media').length, 0, 'grid does not mount video players');
    await act(async () => gallery.props.onOpen(expiredOwn));
    const media = tree.root.findByType('Media');
    assert.equal(media.props.active, true);
    // Load first, then wait in a separate act: updates inside one act only commit when it ends, so the view timer
    // would otherwise never start before the check.
    await act(async () => media.props.onReady());
    await act(async () => { await pause(950); });
    assert.equal(receipts, 0, 'your own archived post never creates a read receipt');
    await act(async () => tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === 'Back to archive').props.onPress());
    assert.equal(tree.root.findByType('Gallery').props.posts.length, 2);
    assert.equal(tree.root.findByType('Gallery').props.initialOffset, 240, 'returning preserves the gallery scroll position');
    await act(async () => tree.unmount());
  });
  await test('reaction failures restore the previous value and rapid taps write once', async () => {
    let calls = 0, reject;
    const moments = { getMoments: async () => ({ posts: [post], hasMore: false }), getMomentSettings: async () => ({ recent_emoji: ['❤️', '🫶'], relations: [] }), getMomentSummary: async () => ({ streak: 0, unseen: 1 }), reactToMoment: () => { calls++; return new Promise((_r, fail) => { reject = fail; }); } };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', { ...base, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: 'Media' } });
    let tree;
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation: momentsNavigation(), route: { params: {} } })); await pause(5); });
    await act(async () => tree.root.findAll((node) => node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 600 } } }));
    // Two quick emoji sit beside the heart (the comments button took the third slot); the heart never takes one of them.
    assert.deepEqual(tree.root.findAllByType('Pressable').map((node) => node.props.accessibilityLabel).filter((label) => label?.startsWith('React ')), ['React 🫶', 'React 😂'], 'the separate heart never consumes a recent emoji slot');
    const heart = tree.root.findAll((node) => node.props.accessibilityLabel === 'Send heart reaction')[0];
    await act(async () => { heart.props.onPress(tap); heart.props.onPress(tap); }); assert.equal(calls, 1);
    assert.equal(tree.root.findByType('ReactionBurst').props.emoji, '❤️', 'a guarded tap launches one matching burst');
    await act(async () => { reject(new Error('Network failed')); await pause(1); });
    assert.ok(tree.root.findAll((node) => node.props.accessibilityLabel === 'Send heart reaction').length);
    assert.equal(tree.root.findAllByType('ReactionBurst').length, 0, 'failed reactions cancel the burst');
    await act(async () => tree.unmount());
  });
  await test('reaction bursts follow the selected emoji and stale completion cannot dismiss a newer burst', async () => {
    const writes = []; let seenAfterReaction = 0;
    const moments = { getMoments: async () => ({ posts: [post], hasMore: false }), getMomentSettings: async () => ({ recent_emoji: ['🔥'], relations: [] }), getMomentSummary: async () => ({ streak: 0, unseen: 1 }), reactToMoment: async (_id, value) => { writes.push(value); }, markMomentSeen: async () => { seenAfterReaction++; } };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', { ...base, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: 'Media' } });
    let tree;
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation: momentsNavigation(), route: { params: {} } })); await pause(5); });
    await act(async () => tree.root.findAll((node) => node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 600 } } }));
    await act(async () => { tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === 'React 🔥').props.onPress(tap); });
    const first = tree.root.findByType('ReactionBurst').props;
    assert.equal(first.emoji, '🔥');
    await act(async () => { tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === 'Send heart reaction').props.onPress(tap); });
    const second = tree.root.findByType('ReactionBurst').props;
    assert.equal(second.emoji, '❤️');
    await act(async () => first.onFinished(first.id));
    assert.equal(tree.root.findByType('ReactionBurst').props.id, second.id);
    await act(async () => { tree.root.findAllByType('Pressable').find((node) => node.props.accessibilityLabel === 'Remove heart reaction').props.onPress(tap); });
    assert.equal(tree.root.findAllByType('ReactionBurst').length, 0, 'removing a reaction does not celebrate');
    assert.deepEqual(writes, ['🔥', '❤️', null]);
    assert.equal(seenAfterReaction, 1, 'reacting counts as having seen the post, once');
    await act(async () => tree.unmount());
  });
  await test('fallback paging stays silent, aligned and limited to one interval', async () => {
    let ticks = 0, listProps, transformWrites = 0, springs = 0;
    const second = { ...post, id: 'post-2' };
    const listNative = { ...native, FlatList: (props) => { listProps = props; return React.createElement('List'); } };
    listNative.Animated = { ...native.Animated, FlatList: listNative.FlatList,
      Value: class extends native.Animated.Value { setValue(value) { transformWrites++; super.setValue(value); } },
      spring: () => { springs++; return { start() {}, stop() {} }; },
    };
    const moments = { getMoments: async () => ({ posts: [post, second], hasMore: false }), getMomentSettings: async () => ({ recent_emoji: [], relations: [] }), getMomentSummary: async () => ({ streak: 0, unseen: 2 }) };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', { ...base, 'react-native': listNative, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: 'Media' }, '../lib/motionPreferences': { useReducedMotion: () => false, isReducedMotionEnabled: () => false }, 'react-native-safe-area-context': { SafeAreaView: 'SafeArea', useSafeAreaInsets: () => ({ top: 30, bottom: 0 }) }, 'expo-haptics': { selectionAsync: async () => { ticks++; }, impactAsync: async () => { ticks++; } } });
    let tree;
    const offset = (y) => ({ nativeEvent: { contentOffset: { y } } });
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation: momentsNavigation(), route: { params: {} } })); await pause(5); });
    await act(async () => tree.root.findAll((node) => node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 600 } } }));
    const beforeWrites = transformWrites;
    assert.equal(listProps.onScroll, undefined, 'scrolling has no per-frame JavaScript listener or transform graph');
    assert.equal(listProps.onMomentumScrollEnd, undefined, 'native landing cannot start a second animation');
    assert.equal(listProps.disableIntervalMomentum, true, 'fallback never permits multi-page momentum');
    assert.equal(listProps.decelerationRate, 'normal');
    assert.equal(listProps.snapToInterval, 600, 'one post fills exactly one viewport');
    assert.equal(listProps.contentContainerStyle.paddingTop, 0, 'media extends behind the overlaid header');
    assert.equal(listProps.progressViewOffset, 78, 'refresh progress stays below the header');
    assert.equal(listProps.ItemSeparatorComponent.props.style.height, 0, 'full-screen posts have no intervening gap');
    const firstCell = listProps.getItemLayout(null, 0), nextCell = listProps.getItemLayout(null, 1);
    assert.equal(firstCell.length, 600, 'the photo fills the viewport');
    assert.equal(nextCell.offset, 600, 'the next photo starts at the next viewport');
    assert.equal(firstCell.offset + firstCell.length - listProps.snapToInterval, 0, 'the previous post ends exactly at the viewport edge');
    assert.equal(nextCell.offset, 600, 'the next post begins exactly below the viewport');
    const contentHeight = nextCell.offset + nextCell.length;
    assert.equal(contentHeight - 600, listProps.snapToInterval, 'the final post aligns without a trailing blank page');
    await act(async () => {
      listProps.onScrollBeginDrag(offset(0));
      listProps.onViewableItemsChanged({ viewableItems: [{ item: second, isViewable: true }] });
    });
    await act(async () => {
      listProps.onScrollBeginDrag(offset(600));
      listProps.onViewableItemsChanged({ viewableItems: [{ item: post, isViewable: true }] });
    });
    assert.equal(ticks, 0, 'both directions stay completely silent');
    assert.equal(transformWrites, beforeWrites, 'settling never jumps a transform value');
    assert.equal(springs, 0, 'scrolling never starts a competing spring');
    await act(async () => tree.unmount());
  });
  await test('cube release matches finger velocity and bounds fast or reversed releases', async () => {
    const {momentReleaseSlope}=load('src/lib/momentPaging.ts');
    assert.equal(momentReleaseSlope(360,-500,720),1);
    assert.equal(momentReleaseSlope(-360,500,720),1);
    assert.equal(momentReleaseSlope(360,500,720),0);
    assert.equal(momentReleaseSlope(1,-100000,720),3);
    assert.equal(momentReleaseSlope(0,-500,720),0);
    assert.equal(momentReleaseSlope(360,NaN,720),0);
  });
  await test('native hinge transforms share an edge in upward and downward cube turns', async () => {
    const {momentCubeHinge}=load('src/lib/momentCube.ts'),h=780,P=h*3;
    const project=(pose,y)=>{const local=y-pose.pivotY,z=local*Math.sin(pose.rotation);return pose.hingeY+local*Math.cos(pose.rotation)/(1-z/P);};
    for(let step=0;step<=100;step++){
      const offset=h*step/100,a=momentCubeHinge(0,offset,h),b=momentCubeHinge(1,offset,h);
      assert.ok(Math.abs(project(a,h/2)-project(b,-h/2))<1e-6,'faces meet without a changing native scroll origin');
      assert.ok(Number.isFinite(project(a,-h/2)));assert.ok(Number.isFinite(project(b,h/2)));
      const gap=b.clipShift-(h+a.clipShift);
      assert.ok(gap>=-1e-6 && gap<=6.000001,'clipped faces never overlap');
      assert.ok(Math.abs(gap-6*Math.sin(Math.PI*step/100))<1e-6,'the gap opens and closes continuously');
    }
    for(const index of [0,1,5]){const rest=momentCubeHinge(index,index*h,h);assert.equal(rest.rotation,0);assert.equal(rest.hingeY-rest.pivotY,0);assert.equal(rest.shade,0);}
    const flat=momentCubeHinge(1,h/2,h,true);assert.equal(flat.rotation,0);assert.equal(flat.hingeY,h/2);
  });
  await test('swipe policy cannot skip posts even with extreme distance or velocity', async () => {
    const { momentSwipeOffset, momentSwipeTarget } = load('src/lib/momentPaging.ts');
    for (let anchor = 0; anchor < 8; anchor++) for (const distance of [-50000, -500, -180, -3, 0, 3, 180, 500, 50000]) for (const velocity of [-100000, -800, 0, 800, 100000]) {
      const offset = momentSwipeOffset(anchor * 500, -distance, anchor, 500, 8);
      assert.ok(offset >= Math.max(0, anchor - 1) * 500 && offset <= Math.min(7, anchor + 1) * 500);
      const target = momentSwipeTarget(anchor, offset - anchor * 500, velocity, 500, 8, false);
      assert.ok(Math.abs(target - anchor) <= 1 && target >= 0 && target < 8);
      assert.equal(momentSwipeTarget(anchor, distance, velocity, 500, 8, true), anchor, 'canceling always returns to the gesture origin');
    }
    assert.equal(momentSwipeTarget(3, 40, 0, 500, 8, false), 3, 'a short slow drag returns to its post');
    assert.equal(momentSwipeTarget(3, 40, -900, 500, 8, false), 4, 'a deliberate short flick advances exactly one');
  });
  await test('cube viewport lands upward without native scrolling or recycled-cell handoff', async () => {
    let gesture, starts=0, refreshes=0;const timings=[],completions=[],visible=[],shared=[],ends=[];
    const reanimated={__esModule:true,default:{View:'MotionView'},Easing:{bezier:()=> 'ease'},
      useSharedValue:value=>{const box=React.useRef({value}).current;if(!shared.includes(box))shared.push(box);return box;},
      useDerivedValue:callback=>({get value(){return callback();}}),useAnimatedStyle:callback=>callback(),cancelAnimation(){},withTiming:(target,options,completion)=>{timings.push({target,...options});completions.push(completion);return target;}};
    const {MomentFeedPagerNative}=load('src/components/MomentFeedPagerNative.tsx',{react:React,'react-native':native,'react-native-reanimated':reanimated,'react-native-worklets':{scheduleOnUI:(cb,...args)=>cb(...args),scheduleOnRN:(cb,...args)=>cb(...args)},'react-native-gesture-handler':{GestureHandlerRootView:'GestureRoot',GestureDetector:'GestureDetector',usePanGesture:config=>{gesture=config;return config;}}});
    const ref=React.createRef(),data=Array.from({length:8},(_,i)=>({...post,id:String(i)}));
    const props={ref,pageHeight:500,headerHeight:78,enabled:true,reduced:false,data,renderItem:({item})=>React.createElement('Card',{id:item.id}),onSwipeStart:()=>starts++,onRefresh:()=>refreshes++,onViewableItemsChanged:event=>visible.push(event.viewableItems[0].item.id),onEndReached:event=>ends.push(event)};
    let tree;await act(async()=>{tree=create(React.createElement(MomentFeedPagerNative,props));});
    assert.equal(visible.at(-1),'0');assert.equal(tree.root.findAllByType('MotionList').length,0,'there is no native scroll offset to race the cube');
    await act(async()=>ref.current.scrollToOffset({offset:1000,animated:false}));assert.equal(visible.at(-1),'2');assert.equal(tree.root.findAllByType('Card').length,5,'window is bounded');
    await act(async()=>{gesture.onActivate({translationY:0});gesture.onUpdate({translationY:-50000});gesture.onDeactivate({translationY:-50000,velocityY:-100000,canceled:false});});
    assert.equal(shared[0].value,1500);assert.equal(visible.at(-1),'2','active post only changes after landing');assert.deepEqual(timings.at(-1),{target:1500,duration:720,easing:'ease'});
    await act(async()=>completions.at(-1)(false));assert.equal(visible.at(-1),'2','interrupted completion cannot land');
    await act(async()=>completions.at(-1)(true));assert.equal(visible.at(-1),'3');
    const active=tree.root.findAllByType('MotionView').filter(n=>n.props.testID&&n.props.pointerEvents==='auto');assert.equal(active.length,1);assert.equal(active[0].props.testID,'moment-cube-slot-3');
    await act(async()=>{gesture.onActivate({translationY:0});gesture.onUpdate({translationY:250});gesture.onDeactivate({translationY:250,velocityY:500,canceled:true});});assert.equal(timings.at(-1).target,1500);assert.equal(timings.at(-1).duration,360);
    await act(async()=>tree.update(React.createElement(MomentFeedPagerNative,{...props,pageHeight:420})));assert.equal(shared[0].value,1260,'resize keeps the same post');
    await act(async()=>{ref.current.scrollToOffset({offset:0,animated:false});gesture.onActivate({translationY:0});gesture.onUpdate({translationY:120});gesture.onDeactivate({translationY:120,velocityY:0,canceled:false});});assert.equal(refreshes,1);
    await act(async()=>tree.update(React.createElement(MomentFeedPagerNative,{...props,pageHeight:420,reduced:true})));
    await act(async()=>{gesture.onActivate({translationY:0});gesture.onUpdate({translationY:-250});gesture.onDeactivate({translationY:-250,velocityY:-900,canceled:false});completions.at(-1)(true);});assert.equal(timings.at(-1).duration,0);assert.equal(timings.at(-1).target,420);assert.equal(starts,4);
    await act(async()=>ref.current.scrollToOffset({offset:7*420,animated:false}));assert.equal(ends.length,1);assert.equal(tree.root.findAllByType('Card').length,3);assert.equal(visible.at(-1),'7');
    await act(async()=>tree.unmount());
  });
  await test('crossing a page boundary does not rerender untouched offscreen photos', async () => {
    let viewable; const renders = new Map();
    // Different people, so each is its own page (one person's posts within 10 minutes share a story page).
    const second = { ...post, id: 'post-2', author_id: 'sam', author_name: 'Sam', media_url: 'media-2' };
    const third = { ...post, id: 'post-3', author_id: 'third', media_url: 'media-3' };
    const listNative = { ...native, FlatList: (props) => { viewable = props.onViewableItemsChanged; return native.FlatList(props); } };
    const moments = { getMoments: async () => ({ posts: [post, second, third], hasMore: false }), getMomentSettings: async () => ({ recent_emoji: [], relations: [] }), getMomentSummary: async () => ({ streak: 0, unseen: 3 }) };
    const { MomentsScreen } = load('src/screens/MomentsScreen.tsx', { ...base, 'react-native': listNative, '../lib/moments': moments, '../components/MomentMedia': { MomentMedia: (props) => { renders.set(props.uri, (renders.get(props.uri) ?? 0) + 1); return React.createElement('Media', props); } } });
    let tree;
    await act(async () => { tree = create(React.createElement(MomentsScreen, { navigation: momentsNavigation(), route: { params: {} } })); await pause(5); });
    await act(async () => tree.root.findAll((node) => node.props.onLayout)[0].props.onLayout({ nativeEvent: { layout: { height: 600 } } }));
    const initialThird = renders.get('media-3');
    await act(async () => viewable({ viewableItems: [] }));
    await act(async () => viewable({ viewableItems: [{ item: second, isViewable: true }] }));
    assert.equal(renders.get('media-3'), initialThird);
    assert.ok(renders.get('media-2') > 1, 'the newly visible media still activates');
    await act(async () => viewable({ viewableItems: [] }));
    assert.ok(tree.root.findAllByType('Pressable').some(node => node.props.accessibilityLabel === "Open Sam's profile"), 'the top header retains the last sender between pages');
    await act(async () => tree.unmount());
  });
  await test('a signed moment URL is reused across refreshes and re-signed only when it is stale or a card asks', async () => {
    const batches = [];
    let now = 1_000_000;
    {
      const feed = [{ ...post, id: 'p1', media_path: 'a/photo.jpg', thumbnail_path: 'a/thumb.jpg' }];
      const client = { rpc: async () => ({ data: { posts: feed, user_id: 'me' }, error: null }), storage: { from: () => ({ createSignedUrls: async (paths) => { batches.push(paths); return { data: paths.map((path) => ({ path, signedUrl: `signed:${path}:${batches.length}` })) }; } }) } };
      const { getMoments } = load('src/lib/moments.ts', { './supabase': { supabase: client }, './network': { withTimeout: (work) => work, uploadDeadline: () => 45000 }, '@react-native-async-storage/async-storage': {}, 'expo-file-system': {}, 'expo-media-library/legacy': {}, 'react-native': native }, { Date: { now: () => now, parse: Date.parse } });
      const first = await getMoments('friends');
      const second = await getMoments('friends');
      assert.equal(batches.length, 1, 'a refresh inside the reuse window signs nothing');
      assert.equal(second.posts[0].media_url, first.posts[0].media_url);
      assert.ok(first.posts[0].thumbnail_url.startsWith('signed:a/thumb.jpg'));
      const forced = await getMoments('friends', undefined, 'p1', true);
      assert.equal(batches.length, 2, 'a card whose media failed gets fresh URLs');
      assert.notEqual(forced.posts[0].media_url, first.posts[0].media_url);
      now += 201_000;
      await getMoments('friends');
      assert.equal(batches.length, 3, 'a stale URL is signed again before it can expire');
    }
  });
  await test('native capture locks double taps, keeps the draft after upload failure, and retries with one post ID', async () => {
    let captures = 0, finishCapture, publishes = 0, filterExports = 0, cameraWindowHeight = 720, filterFrame;
    const keys = [], publishedMedia = [];
    const cameraNative = { ...native, useWindowDimensions: () => ({ width: 360, height: cameraWindowHeight }), KeyboardAvoidingView: 'Keyboard', Keyboard: native.Keyboard, BackHandler: { addEventListener: () => ({ remove() {} }) }, Linking: { openSettings() {} }, Animated: { Value: class { setValue() {} interpolate() { return 1; } }, View: 'Animated', timing: () => ({ start() {} }), spring: () => ({ start() {} }) } };
    const settings = { audience: ['friend'], recent_emoji: [], relations: [], circles: [], timezone_set: true };
    const momentDeps = { releaseMomentDraftFiles() {}, getMomentSettings: async () => settings, getMomentSummary: async () => ({ streak: 1 }), momentLocalKey: async () => 'draft-key', rememberMomentDraft: async () => {}, saveMomentPreferences: async () => settings,
      publishMoment: async (draft) => { assert.equal(draft.preset, 'custom'); assert.equal(draft.caption, ''); publishes++; keys.push(draft.id); publishedMedia.push(draft.uri); if (publishes <= 2) throw new Error('Upload failed'); return { id: draft.id }; } };
    const Camera = React.forwardRef((props, ref) => React.createElement('Camera', { ...props, ref }));
    const { MomentCameraScreen } = load('src/screens/MomentCameraScreen.tsx', {
      ...base, 'react-native-view-shot': { captureRef: async (_view, options) => { filterExports++; filterFrame = options; return 'filtered'; } }, '../components/MomentFilmPhoto': { MomentFilmPhoto: 'FilmPhoto' }, 'react-native': cameraNative, 'expo-camera': { CameraView: Camera, useCameraPermissions: () => [{ granted: true, canAskAgain: true }, async () => {}] },
      'expo-image-picker': {}, 'expo-crypto': { randomUUID: () => 'one-post-id' }, 'expo-file-system': { File: class { exists = true; } },
      'expo-status-bar': { StatusBar: 'StatusBar' },
      '@react-native-async-storage/async-storage': { getItem: async () => null, removeItem: async () => {} },
      '../lib/moments': momentDeps, '../lib/friends': { getFriends: async () => [{ profile_id: 'friend', display_name: 'Ava' }] },
      '../lib/momentMedia': { prepareMomentDraft: async draft => draft, prepareMomentPhoto: async (uri) => ({ uri: uri === 'filtered' ? 'baked-film' : 'photo', thumbnail: 'thumb', bytes: 100, duration: 0, mime: 'image/jpeg', kind: 'photo', width: 1024, height: 2048 }) },
      '../lib/motionPreferences': { useReducedMotion: () => true, isReducedMotionEnabled: () => true }, '../components/MomentMedia': { MomentMedia: 'Media' },
      'expo-haptics': { selectionAsync: async () => {}, impactAsync: async () => {}, notificationAsync: async () => {}, ImpactFeedbackStyle: { Medium: 'medium' }, NotificationFeedbackType: { Success: 'success' } },
    });
    const destinations = [];
    const navigation = { addListener: () => () => {}, goBack() {}, popTo: (...args) => destinations.push(args) };
    let tree;
    await act(async () => { tree = create(React.createElement(MomentCameraScreen, { navigation }), { createNodeMock: (element) => element.type === 'Camera' ? { getAvailablePictureSizesAsync: async () => ['1920x1080', '4032x3024', '4000x3000'], takePictureAsync(options) { assert.equal(options.quality, .9); captures++; return new Promise((resolve) => { finishCapture = resolve; }); } } : element.type === 'View' ? { nativeTarget: true } : null }); await pause(5); });
    const liveCamera = tree.root.findByType('Camera');
    assert.equal(liveCamera.props.children, undefined, 'native CameraView must have no unsupported children');
    assert.ok(tree.root.findAll(node => node.props.accessibilityLabel === 'Take a moment photo').length, 'capture controls are in an independent overlay');
    assert.ok(tree.root.findAll(node => node.props.accessibilityLabel === 'Switch camera').length);
    await act(async () => { liveCamera.props.onCameraReady(); await pause(5); });
    assert.equal(tree.root.findByType('Camera').props.pictureSize, '1920x1080');
    const shutter = tree.root.findAll((node) => node.props.accessibilityLabel === 'Take a moment photo')[0];
    await act(async () => { shutter.props.onPress(); shutter.props.onPress(); }); assert.equal(captures, 1);
    await act(async () => { finishCapture({ uri: 'captured', width: 1080, height: 1920 }); await pause(5); });
    assert.equal(tree.root.findByType('TextInput').props.value, '', 'new photos start without a preset caption');
    await act(async () => tree.root.findByType('FilmPhoto').props.onReady());
    let send = tree.root.findAll((node) => node.props.accessibilityLabel === 'Send moment to 1 friend')[0];
    await act(async () => { send.props.onPress(); await pause(5); }); assert.equal(publishes, 1);
    assert.equal(tree.root.findByType('FilmPhoto').props.uri, 'photo', 'failed upload keeps the captured photo');
    await act(async () => tree.root.findByProps({ accessibilityLabel: 'Disposable film filter' }).props.onPress());
    assert.equal(tree.root.findByType('FilmPhoto').props.film, true);
    cameraWindowHeight = 420;
    await act(async () => tree.update(React.createElement(MomentCameraScreen, { navigation }))); 
    await act(async () => tree.root.findByType('FilmPhoto').props.onReady());
    send = tree.root.findAll((node) => node.props.accessibilityLabel === 'Send moment to 1 friend')[0];
    await act(async () => { send.props.onPress(); send.props.onPress(); await pause(5); });
    assert.equal(publishes, 1, 'publishing waits for the bounded film canvas');
    await act(async () => { tree.root.findAllByType('FilmPhoto')[1].props.onReady(); await pause(20); }); assert.equal(publishes, 2);
    assert.equal(tree.root.findByType('FilmPhoto').props.uri, 'photo', 'the film preview retains the unprocessed original');
    send = tree.root.findAll((node) => node.props.accessibilityLabel === 'Send moment to 1 friend')[0];
    await act(async () => { send.props.onPress(); await pause(5); }); assert.equal(publishes, 3);
    assert.equal(filterExports, 1, 'an upload retry never bakes the filter twice');
    assert.equal(filterFrame.width, 1024, 'film export uses the bounded source resolution');
    assert.equal(filterFrame.quality, .9);
    assert.equal(filterFrame.height, 2048, 'opening the keyboard never shortens the exported photograph');
    assert.deepEqual(publishedMedia, ['photo', 'baked-film', 'baked-film']);
    assert.ok(keys.every(key => key === keys[0]));
    await act(async () => tree.root.findByType('Celebration').props.onFinished());
    assert.equal(destinations[0][0], 'Moments');
    assert.equal(destinations[0][1].mode, 'feed', 'send returns to the existing feed instead of stacking a second Moments screen');
    await act(async () => tree.unmount());
  });

  await test('gallery intent opens with a restored draft and stalled settings, and cancellation keeps the draft', async () => {
    let picks = 0, transition;
    const draft = { ownerId: 'reader', id: 'kept', uri: 'saved-photo', thumbnail: 'saved-thumb', kind: 'photo', film: false, recipients: [], caption: 'Keep me', preset: 'custom' };
    const { MomentCameraScreen } = load('src/screens/MomentCameraScreen.tsx', {
      ...base, 'react-native-view-shot': { captureRef() {} }, '../components/MomentFilmPhoto': { MomentFilmPhoto: 'FilmPhoto' },
      'react-native': { ...native, KeyboardAvoidingView: 'Keyboard', Keyboard: native.Keyboard, Animated: { ...native.Animated, timing: () => ({ start() {}, stop() {} }) } },
      'expo-camera': { CameraView: 'Camera', useCameraPermissions: () => [{ granted: true }, async () => {}] },
      'expo-image-picker': { launchImageLibraryAsync: async () => { picks++; return { canceled: true, assets: [] }; } },
      'expo-crypto': { randomUUID: () => 'new-id' }, 'expo-file-system': { File: class { exists = true; } },
      '@react-native-async-storage/async-storage': { getItem: async () => JSON.stringify(draft), setItem: async () => {}, removeItem: async () => {} },
      '../lib/momentMedia': { prepareMomentDraft: async draft => draft, prepareMomentPhoto() {}, prepareMomentVideo() {} },
      '../lib/moments': { getMomentSettings: () => new Promise(() => {}), momentLocalKey: async () => 'draft-key', rememberMomentDraft: async () => {} },
    });
    const navigation = { addListener: (_name, callback) => { transition = callback; return () => {}; }, goBack() {} };
    let tree; await act(async () => { tree = create(React.createElement(MomentCameraScreen, { navigation, route: { params: { pick: true } } })); await pause(5); });
    assert.equal(tree.root.findByType('FilmPhoto').props.uri, 'saved-photo');
    await act(async () => { transition({ data: { closing: false } }); await pause(5); });
    assert.equal(picks, 1, 'metadata never resolves but the system picker still opens');
    assert.equal(tree.root.findByType('FilmPhoto').props.uri, 'saved-photo', 'cancel preserves the previous draft');
    await act(async () => { transition({ data: { closing: false } }); await pause(5); });
    assert.equal(picks, 1, 'one navigation intent cannot open multiple pickers');
    await act(async () => tree.unmount());
  });
  await test('camera cropping matches tall phone viewports without stretching or exceeding the source', async () => {
    const { momentPhotoCrop } = load('src/lib/momentFraming.ts');
    for (const [width, height] of [[4000,3000], [3000,4000], [1920,1080], [1080,1920]]) for (const aspect of [9/16, 390/844, 320/568]) {
      const crop = momentPhotoCrop(width, height, aspect);
      assert.ok(crop.originX >= 0 && crop.originY >= 0);
      assert.ok(crop.originX + crop.width <= width && crop.originY + crop.height <= height);
      assert.ok(Math.abs(crop.width / crop.height - aspect) < .002);
      assert.ok(Math.abs(crop.originX - (width - crop.width) / 2) <= 1);
      assert.ok(Math.abs(crop.originY - (height - crop.height) / 2) <= 1);
    }
    assert.throws(() => momentPhotoCrop(0, 100, .5), /invalid photo dimensions/);
    assert.throws(() => momentPhotoCrop(100, 100, NaN), /invalid photo dimensions/);
    const source = fs.readFileSync('src/screens/MomentCameraScreen.tsx', 'utf8');
    assert.ok(!source.includes('ratio="16:9"'), 'Expo ratio forces FIT letterboxing, so the full-frame preview retains FILL');
  });
  await test('Activity shows each seen viewer with their reaction and leaves unseen recipients hidden', async () => {
    const people = [
      { id: 'a', name: 'Olivia', seen_at: 'now', reaction: '🔥' },
      { id: 'b', name: 'Noah', seen_at: 'now', reaction: null },
      // A reaction counts as a view (the feed marks a reacted post seen; that receipt can land just after the reaction).
      { id: 'd', name: 'Quick reactor', seen_at: null, reaction: '🫶', reacted_at: 'now' },
      // Received but never opened or reacted to: never listed, by name or avatar.
      { id: 'c', name: 'Unseen person', seen_at: null, reaction: null },
    ];
    const { MomentActivitySheet } = load('src/components/MomentSheets.tsx', { ...base,
      '../lib/moments': { getMomentActivity: async () => ({ people }) }, './SmoothModal': { SmoothModal: 'Modal' },
      './MotionSurface': { MotionSurface: 'View' }, './ProfileAvatar': { ProfileAvatar: 'Avatar' }, './useKeyboardInset': { useKeyboardInset: () => 0 },
    });
    let tree;
    await act(async () => { tree = create(React.createElement(MomentActivitySheet, { post, close() {} })); await pause(5); });
    const labels = tree.root.findAllByType('Text').map(node => node.props.children);
    assert.ok(labels.includes('Olivia')); assert.ok(labels.includes('Noah')); assert.ok(labels.includes('🔥'));
    assert.ok(labels.includes('Quick reactor')); assert.equal(tree.root.findAllByProps({ accessibilityLabel: 'Reaction: 🫶' }).length, 1);
    assert.ok(!labels.includes('Unseen person'));
    assert.deepEqual(tree.root.findAllByType('Avatar').map((node) => node.props.name).sort(), ['Noah', 'Olivia', 'Quick reactor'], 'unseen recipients get no row at all');
    assert.equal(tree.root.findAllByProps({ accessibilityLabel: 'Reaction: 🔥' }).length, 1);
    await act(async () => tree.unmount());
  });
  await test('Moments sheets leave keyboard space and keep their input content scrollable', async () => {
    const { MomentSheet } = load('src/components/MomentSheets.tsx', { ...base, '../lib/moments': {}, './SmoothModal': { SmoothModal: 'Modal' }, './ProfileAvatar': { ProfileAvatar: 'Avatar' }, './useKeyboardInset': { useKeyboardInset: () => 300 } });
    let tree; await act(async () => { tree = create(React.createElement(MomentSheet, { title: 'React', close() {} }, React.createElement('TextInput'))); });
    const panel = tree.root.findAllByType('View').find(node => node.props.accessibilityViewIsModal);
    assert.equal(panel.props.style.at(-1).maxHeight, 392);
    assert.equal(panel.props.style.at(-1).marginBottom, 12, 'the sheet floats above the keyboard, not joined to it');
    const viewport = tree.root.findAllByType('View').find(node => node.props.style?.at?.(-1)?.paddingBottom === 300);
    assert.ok(viewport, 'the sheet is raised clear of the native keyboard');
    assert.equal(tree.root.findByType('ScrollView').props.keyboardShouldPersistTaps, 'handled');
    await act(async () => tree.unmount());
  });

  if (failures.length) { console.log(`MOMENTS_REGRESSIONS_FAILED ${failures.length} failed, ${passed} passed`); process.exit(1); }
  console.log(`MOMENTS_REGRESSIONS_OK ${passed} passed`);
})().catch((error) => { console.error(error); process.exit(1); });



