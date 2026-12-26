import { AppAlert as Alert } from './src/lib/dialogs';
import { captureInstallReferral, onReferralRedeemed, parseReferralLink, redeemPendingReferral, rememberPendingReferral } from './src/lib/referrals';
import { eventResumeDestination, readEventResume, saveEventResume } from './src/lib/eventResume';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { SLIDE_DOWN } from './src/lib/modalTransition';
import { PAGER, isSidePage, pageTransitionIsQuiet, quietPageTransition } from './src/lib/homeSwipe';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { resumableRoutes, savePageResume, takePageResume, withStripPanel, type ResumeRoute } from './src/lib/pageResume';
import { getFocusedPanel, showPanel, subscribePanelFocus } from './src/lib/pagerStrip';
import { createNavigationContainerRef, NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { Session } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import type { NotificationResponse } from 'expo-notifications';
import { MomentWidgetSync } from './src/components/MomentWidgetSync';
import { PriceRingHost } from './src/components/PriceRingHost';
import { isMarketEnabled } from './src/lib/marketSwitch';
import { PresenceHeartbeat } from './src/lib/presence';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
  useFonts,
} from '@expo-google-fonts/manrope';

import { HomeScreen } from './src/screens/HomeScreen';
import { lazyScreens, warmScreens } from './src/navigation/lazyScreens';
import { clearDataCache, invalidateCached } from './src/lib/dataCache';
import { configurePurchases } from './src/lib/platinum';
import { SignInScreen, SignUpScreen } from './src/screens/AuthScreen';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { GuestWelcome } from './src/components/GuestWelcome';
import { AccountPrompt } from './src/components/AccountPrompt';
import { EventAccessPrompts } from './src/components/EventAccessPrompts';
import { AppUpdatePrompt } from './src/components/AppUpdatePrompt';
import { ServiceNotices } from './src/components/ServiceNotices';
import { NewYearCelebration } from './src/components/NewYearCelebration';
import { acceptGuestUpgradeLink, finishGuestUpgrade } from './src/lib/guestUpgrade';
import { extractInviteRole, extractInviteToken } from './src/lib/invites';
import type { EventRole } from './src/lib/events';
import { isSupabaseConfigured, restorePersistedSession, supabase } from './src/lib/supabase';
import { configureNotificationPresentation, Notifications, registerPushNotifications, subscribePushTokenChanges } from './src/lib/notifications';
import { getNotificationDestination, type NotificationDestination } from './src/lib/notificationDestination';
import { resumeMusicShare, stopMusicShare } from './src/lib/eventMusic';


import { completeAuthFromUrl } from './src/lib/googleAuth';
import type { RootStackParamList } from './src/navigation/types';
import { colors } from './src/theme';
import { withTimeout } from './src/lib/network';
import { LoadFailure } from './src/components/LoadFailure';
import { ServiceUnavailable } from './src/components/ServiceUnavailable';
import { checkServiceStatus } from './src/lib/serviceStatus';
import { BootScreen, LaunchCurtain } from './src/components/BootScreen';
import { loadPreferences, resetPreferences, getPreferences } from './src/lib/preferences';
import { initializeSounds, playSound, releaseSounds } from './src/lib/sounds';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import { openMomentQuickPost, parseMomentQuickPostLink, type MomentQuickPost } from './src/lib/momentQuickPost';
import { AppDialogHost } from './src/components/AppDialogHost';
import { onSharedMoment, takeSharedMoment } from './src/lib/shareToMoments';
import { useReducedMotion } from './src/lib/motionPreferences';
import { ScreenMotionScope } from './src/components/ScreenMotion';
import { CardPage, SheetPage } from './src/components/SwipePage';
import { touchMotionHold } from './src/lib/motionActivity';
import { navigationClock } from './src/navigation/actions';
import { nativeMotionAvailable } from './src/lib/nativeMotion';

// Android: the event slides itself up (EventExitSurfaceNative), starting the instant it exists; the system's own
// slide started late and ran at its own pace.
const EVENT_OWN_ENTRANCE = Platform.OS === 'android' && nativeMotionAvailable;

// Opt-in local Expo QA (start:phone:audit): never part of a normal bundle's work.
const AuditMeter = typeof process !== 'undefined' && process.env.EXPO_PUBLIC_MOTION_AUDIT === '1' ? (require('./src/components/FrameMeter') as typeof import('./src/components/FrameMeter')).FrameMeter : null;

const Stack = createNativeStackNavigator<RootStackParamList>();
/** Each screen knows when it arrived, so its entrances play with the push and never again after it has landed. */
const screenLayout = ({ children, navigation }: { children: React.ReactNode; navigation: { isFocused: () => boolean; addListener: (event: 'focus' | 'blur', callback: () => void) => () => void } }) => <ScreenMotionScope navigation={navigation}>{children}</ScreenMotionScope>;
// Android gets the iOS-style push: the new page glides over while the old one drifts back, rather than a flat slide.
const DEFAULT_PUSH = Platform.OS === 'android' ? 'ios_from_right' as const : 'slide_from_right' as const;
// Android: screens that animate themselves on the UI thread (sheets, cards, the Mix / Moments redirects).
// Transparent so Home stays drawn underneath; no native animation, so nothing native waits on the JS thread.
const SIDE_PAGE = { presentation: 'transparentModal' as const, animation: 'none' as const, gestureEnabled: false, contentStyle: { backgroundColor: 'transparent' } };
// Android: Mix and Moments are panels of the Home strip (HomeScreen). Their routes only redirect: a link, a
// notification or a restored page that opens one slides the strip there and returns to Home underneath.
function StripRedirect({ navigation, route }: NativeStackScreenProps<RootStackParamList, 'MyBar' | 'Moments'>) {
  useEffect(() => {
    quietPageTransition();
    if (navigation.getState().routes.some((item) => item.name === 'Home')) navigation.popTo('Home');
    else navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
    showPanel(route.name, (route.params ?? {}) as Record<string, unknown>);
  }, [navigation, route.key, route.name, route.params]);
  return null;
}
const stripRedirect = () => StripRedirect;
const HOME_PAGES = new Set(['Home', 'MyBar', 'Moments']);
// Android: Join / Create event are sheets that slide themselves up and, on back, all the way down before the pop
// (components/SwipePage SheetPage), with Home drawn underneath the whole time. iOS keeps the native sheet slide.
const SHEET_OPTIONS = Platform.OS === 'android'
  ? SIDE_PAGE
  : { animation: 'slide_from_bottom' as const, animationDuration: 380, gestureEnabled: true, gestureDirection: 'vertical' as const, contentStyle: { backgroundColor: '#FFFFFF' } };
// iOS uses one duration for both directions. Shorten it only after the opening slide lands.
function eventSheetListeners({ navigation }: { navigation: { setOptions: (options: { animationDuration: number }) => void } }) {
  return {
    transitionEnd: ({ data }: { data: { closing: boolean } }) => {
      if (!data.closing) navigation.setOptions({ animationDuration: SLIDE_DOWN.duration });
    },
  };
}
const sheetLayout = Platform.OS === 'android'
  ? ({ children, navigation }: { children: React.ReactNode; navigation: Parameters<typeof SheetPage>[0]['navigation'] }) =>
    <ScreenMotionScope navigation={navigation}><SheetPage navigation={navigation}>{children}</SheetPage></ScreenMotionScope>
  : undefined;
// Android: a profile opened from Home is a JS-driven card (components/SwipePage CardPage): it springs in from
// the right on its first frame, slides off before the pop on any back, and follows an edge swipe. Transparent so
// Home stays drawn and slides beside it, edge to edge; no native animation, so nothing native waits on the JS thread
// before the motion starts. iOS keeps the system push with its edge swipe.
const CARD_OPTIONS = Platform.OS === 'android'
  ? { ...SIDE_PAGE, freezeOnBlur: true }
  : { animation: 'default' as const, gestureEnabled: true, fullScreenGestureEnabled: false, contentStyle: { backgroundColor: '#FFFFFF' }, freezeOnBlur: true };
const cardLayout = Platform.OS === 'android'
  ? ({ children, navigation, route }: { children: React.ReactNode; navigation: Parameters<typeof CardPage>[0]['navigation'] & Parameters<typeof ScreenMotionScope>[0]['navigation']; route: Parameters<typeof CardPage>[0]['route'] }) =>
    <ScreenMotionScope navigation={navigation}><CardPage navigation={navigation} route={route}>{children}</CardPage></ScreenMotionScope>
  : undefined;
const previewRevision = typeof __DEV__ !== 'undefined' && __DEV__ ? process.env.EXPO_PUBLIC_PREVIEW_REVISION : undefined;
const PreviewGate = previewRevision ? (require('./src/components/PreviewLaunchGate') as typeof import('./src/components/PreviewLaunchGate')).PreviewLaunchGate : null;
const navigationRef = createNavigationContainerRef<RootStackParamList>();
configureNotificationPresentation();

const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: '#000000',
    background: colors.canvas,
    card: '#ffffff',
    text: '#000000',
    border: '#e8e8e8',
    notification: '#000000',
  },
};

export default function App() {
  return <AppErrorBoundary>{PreviewGate && previewRevision ? <PreviewGate revision={previewRevision}><DrinkApp /></PreviewGate> : <DrinkApp />}</AppErrorBoundary>;
}

type InitialNavigationState = ComponentProps<typeof NavigationContainer>['initialState'];
// The app shell re-renders on every route change; these only need to when their own props do.
const AccessPrompts = memo(EventAccessPrompts);
const AccountPromptHost = memo(AccountPrompt);
const UpdatePrompt = memo(AppUpdatePrompt);
const ServiceNoticeHost = memo(ServiceNotices);
const NewYearHost = memo(NewYearCelebration);
const PriceRing = memo(PriceRingHost);
/**
 * The navigator, apart from the app shell around it. The shell re-renders whenever the route, a prompt or a pending
 * link changes; memoised with stable props, the navigator and every screen option below are left alone when it does.
 */
const RootNavigator = memo(function RootNavigator({ userId, reducedMotion, initialState, onReady, onStateChange, onAuthenticated }: {
  userId: string | null; reducedMotion: boolean; initialState: InitialNavigationState; onReady: () => void; onStateChange: () => void; onAuthenticated: (next: Session) => void;
}) {
  // Reduced motion: every native transition becomes a quick crossfade (the JS-driven pages fade themselves).
  const quiet = <T extends object>(options: T) => reducedMotion ? { ...options, animation: 'fade' as const, animationDuration: 160 } : options;
  // Signed-out screens (and signing in from inside the app) crossfade gently rather than pushing.
  const AUTH = quiet({ animation: 'fade' as const, animationDuration: 240 });

  return (
      <NavigationContainer initialState={initialState} onReady={onReady} onStateChange={onStateChange} ref={navigationRef} theme={navigationTheme}>
        <StatusBar style="dark" />
        <Stack.Navigator key={userId ?? 'signed-out'} screenLayout={screenLayout} screenOptions={{ headerShown: false, animation: reducedMotion ? 'fade' : DEFAULT_PUSH, animationDuration: 300, freezeOnBlur: true, contentStyle: { backgroundColor: '#FFFFFF' } }}>
          {userId ? (
            <>
              <Stack.Screen name="Home" component={HomeScreen} options={quiet({ animation: 'slide_from_right' as const, animationTypeForReplace: 'pop' as const, freezeOnBlur: false })} />
              <Stack.Screen name="PriceMarket" getComponent={lazyScreens.PriceMarket} options={quiet({ animation: 'slide_from_left' as const })} />
              <Stack.Screen name="PriceHistory" getComponent={lazyScreens.PriceHistory} getId={({ params }) => params.productId} />
              {/* iOS: short system slides, so swipes between Mix, Home and Moments can follow each other quickly. */}
              <Stack.Screen name="Moments" getComponent={Platform.OS === 'android' ? stripRedirect : lazyScreens.Moments} options={Platform.OS === 'android' ? SIDE_PAGE : { animation: reducedMotion ? 'fade' : 'simple_push', animationDuration: reducedMotion ? 160 : 200 }} />
              {/* Mix: the page to the left of Home (Android: finger-driven like Moments; iOS slides in from the left). */}
              <Stack.Screen name="MyBar" getComponent={Platform.OS === 'android' ? stripRedirect : lazyScreens.MyBar} options={Platform.OS === 'android' ? SIDE_PAGE : { animation: reducedMotion ? 'fade' : 'slide_from_left', animationDuration: reducedMotion ? 160 : 220 }} />
              <Stack.Screen name="Cocktail" getComponent={lazyScreens.Cocktail} getId={({ params }) => params.key} layout={cardLayout} options={Platform.OS === 'android' ? CARD_OPTIONS : undefined} />
              <Stack.Screen name="Recipes" getComponent={lazyScreens.Recipes} layout={cardLayout} options={Platform.OS === 'android' ? CARD_OPTIONS : undefined} />
              <Stack.Screen name="BarShelf" getComponent={lazyScreens.BarShelf} layout={cardLayout} options={Platform.OS === 'android' ? CARD_OPTIONS : undefined} />
              <Stack.Screen name="Shopping" getComponent={lazyScreens.Shopping} layout={cardLayout} options={Platform.OS === 'android' ? CARD_OPTIONS : undefined} />
              <Stack.Screen name="MomentCamera" getComponent={lazyScreens.MomentCamera} options={quiet({ animation: 'fade' as const, animationDuration: 220, gestureEnabled: false })} />
              {/* Android: CardPage (same spring both ways, edge swipe, Home sliding beside it); iOS keeps the default system push. */}
              <Stack.Screen name="Profile" getComponent={lazyScreens.Profile} layout={cardLayout} options={Platform.OS === 'android' ? CARD_OPTIONS : undefined} />
              {/* A card like Profile, so it slides in over it (a native push over a JS card shows instantly on Android). */}
              <Stack.Screen name="Settings" getComponent={lazyScreens.Settings} layout={cardLayout} options={Platform.OS === 'android' ? CARD_OPTIONS : undefined} />
              <Stack.Screen name="Guide" getComponent={lazyScreens.Guide} />
              <Stack.Screen name="Platinum" getComponent={lazyScreens.Platinum} />
              <Stack.Screen name="Leaderboard" getComponent={lazyScreens.Leaderboard} />
              <Stack.Screen name="Friends" getComponent={lazyScreens.Friends} />
              <Stack.Screen name="EventHistory" getComponent={lazyScreens.EventHistory} />
              <Stack.Screen name="CreateEvent" getComponent={lazyScreens.CreateEvent} layout={sheetLayout} listeners={Platform.OS === 'ios' && !reducedMotion ? eventSheetListeners : undefined} options={reducedMotion && Platform.OS !== 'android' ? { ...SHEET_OPTIONS, animation: 'fade', animationDuration: 160 } : SHEET_OPTIONS} />
              <Stack.Screen name="JoinEvent" getComponent={lazyScreens.JoinEvent} layout={sheetLayout} listeners={Platform.OS === 'ios' && !reducedMotion ? eventSheetListeners : undefined} options={reducedMotion && Platform.OS !== 'android' ? { ...SHEET_OPTIONS, animation: 'fade', animationDuration: 160 } : SHEET_OPTIONS} />
              <Stack.Screen name="JoinRole" getComponent={lazyScreens.JoinRole} />
              <Stack.Screen name="EventDetails" getComponent={lazyScreens.EventDetails} options={quiet({ presentation: 'transparentModal' as const, contentStyle: { backgroundColor: 'transparent' }, animation: EVENT_OWN_ENTRANCE ? 'none' as const : 'slide_from_bottom' as const, animationDuration: 320, gestureEnabled: false })} />
              <Stack.Screen name="DrinkRequest" getComponent={lazyScreens.DrinkRequest} />
              <Stack.Screen name="BarStock" getComponent={lazyScreens.BarStock} />
              <Stack.Screen name="BarScan" getComponent={lazyScreens.BarScan} options={quiet({ animation: 'fade' as const, animationDuration: 220, gestureEnabled: false })} />
              <Stack.Screen name="PartyGames" getComponent={lazyScreens.PartyGames} options={{ gestureEnabled: false }} />
              <Stack.Screen name="ChaseGame" getComponent={lazyScreens.ChaseGame} options={{ gestureEnabled: false }} />
              <Stack.Screen name="EventWrapped" getComponent={lazyScreens.EventWrapped} options={quiet({ animation: 'fade' as const, animationDuration: 280 })} />
              <Stack.Screen name="Recap" getComponent={lazyScreens.Recap} options={quiet({ animation: 'fade' as const, animationDuration: 320, gestureEnabled: false, contentStyle: { backgroundColor: '#0A0A09' } })} />
              <Stack.Screen name="CrashPad" getComponent={lazyScreens.CrashPad} getId={({ params }) => params.eventId} listeners={Platform.OS === 'ios' && !reducedMotion ? eventSheetListeners : undefined} options={quiet({ animation: 'slide_from_bottom' as const, animationDuration: 320 })} />
              <Stack.Screen name="EventCamera" getComponent={lazyScreens.EventCamera} options={quiet({ animation: 'fade' as const, animationDuration: 220 })} />
            </>
          ) : (
            <>
              <Stack.Screen name="Welcome" component={WelcomeScreen} options={AUTH} />
            </>
          )}
          <Stack.Screen name="SignIn" navigationKey={userId ? 'signed-in' : 'signed-out'} options={AUTH}>
            {(props) => <SignInScreen {...props} onAuthenticated={onAuthenticated} />}
          </Stack.Screen>
          <Stack.Screen name="SignUp" navigationKey={userId ? 'signed-in' : 'signed-out'} options={AUTH}>
            {(props) => <SignUpScreen {...props} onAuthenticated={onAuthenticated} />}
          </Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>
  );
});

function DrinkApp() {
  const reducedMotion = useReducedMotion();
  const [fontsLoaded, fontError] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  const [session, setSession] = useState<Session | null>(null);
  // Google Play purchases belong to a real account (never a guest), so the webhook knows whose Platinum it is.
  const purchaser = session && !session.user.is_anonymous ? session.user.id : null;
  useEffect(() => { void configurePurchases(purchaser); }, [purchaser]);
  // Direct messages have been removed from drink2. Updating closes this account to messages, so people still on
  // an older version can't message someone who can no longer read them (and no "New message" alerts arrive).
  const messageAccount = session && !session.user.is_anonymous ? session.user.id : null;
  useEffect(() => {
    if (!supabase || !messageAccount) return;
    void supabase.from('profiles').update({ message_access: 'off' }).eq('id', messageAccount).neq('message_access', 'off')
      .then(() => undefined, () => undefined);
  }, [messageAccount]);
  const sessionRef = useRef<Session | null>(null);
  const authEpoch = useRef(0);
  const authenticate = useCallback((next: Session) => {
    authEpoch.current += 1;
    sessionRef.current = next;
    setSession(next);
  }, []);
  const [isReady, setIsReady] = useState(!isSupabaseConfigured);
  const [navigationReady, setNavigationReady] = useState(false);
  const [activeRoute, setActiveRoute] = useState<string | undefined>();
  const resumeState = useRef<{ userId: string | null; ready: boolean }>({ userId: null, ready: false });
  // Cold start: the saved event is read before the first screen renders, so the app opens
  // straight into it instead of flashing Home and then jumping.
  // Otherwise the pages you were on (Mix, Moments, a recipe…) are rebuilt above Home, so closing the app never loses your place.
  const [bootResume, setBootResume] = useState<{ checked: boolean; userId: string | null; params: Awaited<ReturnType<typeof readEventResume>>; pages: ResumeRoute[] }>({ checked: false, userId: null, params: null, pages: [] });
  const incomingIntent = useRef(0);
  // Background preloads change navigation state too; only an actual screen change plays the sound.
  const lastRouteKey = useRef<string | undefined>(undefined);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [newYearOpen, setNewYearOpen] = useState(false);
  // Local frame audit only: the meter's label is the route showing (and, on Android, the strip panel).
  const [meterScreen, setMeterScreen] = useState('Home');
  // The boot lockup stays over the first screen while it settles, then fades away (components/BootScreen).
  const [curtain, setCurtain] = useState(true);
  const liftCurtain = useCallback(() => setCurtain(false), []);
  const captureRoute = () => {
    const current = navigationRef.getCurrentRoute();
    setActiveRoute(current?.name);
    if (AuditMeter) setMeterScreen(current?.name === 'Home' && PAGER ? getFocusedPanel() : current?.name ?? '?');
    const userId = sessionRef.current?.user.id;
    const root = navigationRef.isReady() ? navigationRef.getRootState() : undefined;
    if (userId && root) void savePageResume(userId, withStripPanel(resumableRoutes(root)));
    if (userId && resumeState.current.userId === userId && resumeState.current.ready) {
      const params = current?.params && 'eventId' in current.params ? current.params : null;
      if (current?.name === 'Home') void saveEventResume(userId, null).catch(() => undefined);
      else if (params && typeof params.eventId === 'string' && ['EventDetails', 'DrinkRequest', 'BarStock', 'EventCamera', 'PartyGames', 'ChaseGame'].includes(current?.name ?? ''))
        void saveEventResume(userId, { eventId: params.eventId, ...('openTab' in params ? { openTab: params.openTab } : {}) }).catch(() => undefined);
    }
    setActiveEventId(current?.params && 'eventId' in current.params && typeof current.params.eventId === 'string' ? current.params.eventId : null);
  };
  // Android: which strip panel is showing is part of where you are (Home's route doesn't change with it).
  const captureRouteRef = useRef(captureRoute); captureRouteRef.current = captureRoute;
  useEffect(() => PAGER ? subscribePanelFocus(() => { if (navigationRef.isReady()) captureRouteRef.current(); }) : undefined, []);
  const onNavigationReady = useCallback(() => { navigationClock.readyAt = Date.now(); lastRouteKey.current = navigationRef.getCurrentRoute()?.key; setNavigationReady(true); captureRouteRef.current(); warmScreens(); }, []);
  const onNavigationStateChange = useCallback(() => {
    const key = navigationRef.getCurrentRoute()?.key;
    if (key !== lastRouteKey.current) {
      lastRouteKey.current = key;
      if (!pageTransitionIsQuiet()) playSound('transition');
      // Anything opened beyond Home, Mix and Moments may change what Home shows: it reads afresh on the way back.
      if (!HOME_PAGES.has(navigationRef.getCurrentRoute()?.name ?? '')) invalidateCached('home:');
    }
    captureRouteRef.current();
  }, []);
  const sessionUserId = session?.user.id;
  const initialState = useMemo<InitialNavigationState>(() => sessionUserId && bootResume.userId === sessionUserId
    ? bootResume.params ? { index: 1, routes: [{ name: 'Home' }, { name: 'EventDetails', params: bootResume.params }] }
      : bootResume.pages.length ? { index: bootResume.pages.length, routes: [{ name: 'Home' as const }, ...bootResume.pages] } : undefined
    : undefined, [bootResume, sessionUserId]);
  const [accessPromptOpen, setAccessPromptOpen] = useState(false);
  const [accountPromptOpen, setAccountPromptOpen] = useState(false);
  const [updatePromptOpen, setUpdatePromptOpen] = useState(false);
  const [serviceNoticeOpen, setServiceNoticeOpen] = useState(false);
  const accountEvent = useRef<string | null>(null);
  const openAccount = useCallback((screen: 'SignIn' | 'SignUp') => {
    const current = navigationRef.getCurrentRoute();
    accountEvent.current = current?.params && 'eventId' in current.params && typeof current.params.eventId === 'string' ? current.params.eventId : null;
    navigationRef.navigate(screen);
  }, []);
  const openSignIn = useCallback(() => openAccount('SignIn'), [openAccount]);
  const openSignUp = useCallback(() => openAccount('SignUp'), [openAccount]);
  const viewPrice = useCallback((productId?: string) => { if (navigationRef.isReady()) navigationRef.navigate('PriceMarket', { productId, requestKey: Date.now() }); }, []);
  const leaveRemovedEvent = useCallback((eventId: string) => {
    const current = navigationRef.getCurrentRoute();
    if (current?.params && 'eventId' in current.params && current.params.eventId === eventId) navigationRef.reset({ index: 0, routes: [{ name: 'Home' }] });
  }, []);
  const orderRound = useCallback((eventId: string, eventTitle: string, roundId: string) => navigationRef.navigate('DrinkRequest', { eventId, eventTitle, roundId }), []);
  const [pendingInvite, setPendingInvite] = useState<{ token: string; role: EventRole | null; accountRequired: boolean } | null>(null);
  const [pendingNotification, setPendingNotification] = useState<NotificationDestination | null>(null);
  const [pendingQuickPost, setPendingQuickPost] = useState<{ action: MomentQuickPost; at: number } | null>(null);
  const handledNotificationResponses = useRef(new Set<string>());
  const [wantsSignIn, setWantsSignIn] = useState(false);

  const [startupError, setStartupError] = useState(false);
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [fontWaitExpired, setFontWaitExpired] = useState(false);
  // Supabase gone (billing restriction, paused, removed): the whole app gives way to one calm page. Checked at
  // launch alongside the normal start (it never delays it), and again on returning to the app.
  const [serviceDown, setServiceDown] = useState(false);
  const serviceCheckedAt = useRef(0);
  const serviceDownRef = useRef(false);
  const checkService = useCallback(async () => {
    serviceCheckedAt.current = Date.now();
    const status = await checkServiceStatus().catch(() => 'available' as const);
    if (status === 'offline') return;
    // Back up: start the app afresh rather than trusting anything read while it was down.
    if (serviceDownRef.current && status === 'available') { setStartupError(false); setIsReady(false); setStartupAttempt((value) => value + 1); }
    serviceDownRef.current = status === 'unavailable';
    setServiceDown(serviceDownRef.current);
  }, []);
  useEffect(() => {
    void checkService();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active' && (serviceDownRef.current || Date.now() - serviceCheckedAt.current > 10 * 60_000)) void checkService();
    });
    return () => listener.remove();
  }, [checkService]);
  const completePermanentAuth = useCallback((next: Session) => {
    if (!next.user.is_anonymous) {
      authenticate(next);
      if (navigationRef.isReady() && navigationRef.getRootState()?.routeNames.includes('Home')) navigationRef.resetRoot({ index: 0, routes: [{ name: 'Home' }] });
    }
  }, [authenticate]);
  useEffect(() => {
    if (!session || session.user.is_anonymous) return;
    // Import Google defaults once; profile edits always win on later sign-ins.
    if (supabase) void withTimeout(supabase.rpc('sync_google_profile_defaults')).catch(() => undefined);
    if (pendingInvite) return;
    // Auth callbacks cannot await Supabase calls while its session lock is held.
    const timer = setTimeout(() => { void finishGuestUpgrade().then(() => {
      if (!navigationRef.isReady()) return;
      if (accountEvent.current) {
        const eventId = accountEvent.current;
        accountEvent.current = null;
        navigationRef.resetRoot({ index: 1, routes: [{ name: 'Home' }, { name: 'EventDetails', params: { eventId } }] });
      } else if (['SignIn','SignUp'].includes(navigationRef.getCurrentRoute()?.name ?? '')) navigationRef.resetRoot({ index: 0, routes: [{ name: 'Home' }] });
    }).catch(() => Alert.alert('Could not move your guest history', 'Your account is signed in. Reopen the invitation to rejoin; your guest history has been kept.')); }, 0);
    return () => clearTimeout(timer);
  }, [pendingInvite, session?.user.id, session?.user.is_anonymous]);
  useEffect(() => {
    initializeSounds();
    const timer = setTimeout(() => setFontWaitExpired(true), 8_000);
    const listener = AppState.addEventListener('change', (state) => { if (state !== 'active') releaseSounds(); });
    return () => { clearTimeout(timer); listener.remove(); releaseSounds(); };
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    const restoreEpoch = authEpoch.current;
    setStartupError(false);
    withTimeout(restorePersistedSession(), 18_000)
      .then((restored) => {
        if (!active || restoreEpoch !== authEpoch.current) return;
        if (restored) {
          sessionRef.current = sessionRef.current ?? restored;
          setSession((current) => current ?? restored);
        }
      })
      // A late startup read must never erase a session created by a login already in flight.
      .catch(() => { if (active && restoreEpoch === authEpoch.current && !sessionRef.current) setStartupError(true); })
      .finally(() => { if (active) setIsReady(true); });

    const { data } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setStartupError(false);
      if (nextSession) {
        authEpoch.current += 1;
        sessionRef.current = nextSession;
        setSession(nextSession);
      } else if (event === 'SIGNED_OUT') {
        if (sessionRef.current) void saveEventResume(sessionRef.current.user.id, null).catch(() => undefined);
        authEpoch.current += 1;
        sessionRef.current = null;
        setSession(null);
      }
      setIsReady(true);
    });

    return () => { active = false; data.subscription.unsubscribe(); };
  }, [startupAttempt]);

  useEffect(() => {
    const captureLink = async (url: string | null | undefined) => {
      if (!url) return;
      // Referral links (drink2.co/?ref=CODE): keep the code until an account can redeem it.
      const referral = parseReferralLink(url);
      if (referral) { await rememberPendingReferral(referral); if (!extractInviteToken(url)) return; }
      const quickPost = parseMomentQuickPostLink(url);
      if (quickPost) { incomingIntent.current++; setPendingQuickPost({ action: quickPost, at: Date.now() }); return; }
      const momentLink = /^drink2:\/\/moments(?:\/([0-9a-f-]{36}))?\/?(?:\?.*)?$/i.exec(url);
      if (momentLink) {
        const postId = momentLink[1];
        if (postId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(postId)) return;
        incomingIntent.current++;
        setPendingNotification({ screen: 'Moments', postId });
        return;
      }
      if (url.includes('auth/callback')) {
        void completeAuthFromUrl(url).catch(() => {
          Alert.alert('Sign-in failed', 'The account link was invalid or expired. Please try again.');
        });
        return;
      }
      const token = extractInviteToken(url);
      if (!token) return;
      incomingIntent.current++;
      await acceptGuestUpgradeLink(url);
      setWantsSignIn(false);
      const params = new URL(url).searchParams;
      setPendingInvite({ token, role: extractInviteRole(url), accountRequired: /^[a-f0-9]{64}$/.test(params.get('guest_link') ?? '') || params.get('account') === '1' });
    };

    void captureInstallReferral();
    void Linking.getInitialURL().then(captureLink).catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => { void captureLink(url).catch(() => Alert.alert('Could not open invitation', 'Please open the invitation again.')); });
    return () => subscription.remove();
  }, []);

  // A guest invite opens the name-only door instead. Host and bartender invites still need a
  // real account, because those roles come back to the app and rely on push.
  const guestArriving = Boolean(pendingInvite && !pendingInvite.accountRequired && (!pendingInvite.role || pendingInvite.role === 'guest') && !session && !wantsSignIn);

  useEffect(() => {
    if (!navigationReady || !pendingInvite) return;
    if (!session || (pendingInvite.accountRequired && session.user.is_anonymous)) {
      if (guestArriving) return;
      if (navigationRef.getCurrentRoute()?.name !== 'SignIn') navigationRef.navigate('SignIn');
      return;
    }

    let active = true;
    const { token, role } = pendingInvite;
    // Complete the identity transfer before creating a membership for the permanent account.
    void finishGuestUpgrade().then(() => {
      if (!active || !navigationRef.isReady()) return;
      setPendingInvite(null);
      // A repeated URL gets a fresh join screen, even if a prior request is still mounted.
      navigationRef.resetRoot({ index: 1, routes: [{ name: 'Home' }, { name: 'JoinRole', key: `invite-${incomingIntent.current}-${Date.now()}`, params: { token, role: role ?? 'guest', autoJoin: true } }] });
    }).catch(() => {
      if (active) Alert.alert('Could not link your guest profile', 'Please try opening the invitation again. Your guest orders have been kept.');
    });
    return () => { active = false; };
  }, [guestArriving, navigationReady, pendingInvite, session]);

  useEffect(() => {
    const userId = session?.user.id ?? null;
    clearDataCache();
    resetPreferences(userId);
    if (!userId) { releaseSounds(); void stopMusicShare(); return; }
    // A host who was sharing their music with an event keeps sharing after the app restarts.
    void resumeMusicShare();
    let active = true;
    void loadPreferences().catch(() => undefined).then(() => {
      if (active && getPreferences().push_enabled) void registerPushNotifications(true);
    });
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // Only a refreshed token is news: re-setting the same session on every foreground re-ran every session effect.
        void restorePersistedSession().then((restored) => {
          if (active && restored && restored.user.id === sessionRef.current?.user.id && restored.access_token !== sessionRef.current?.access_token) authenticate(restored);
        }).catch(() => undefined);
        void loadPreferences().catch(() => undefined);
        if (getPreferences().push_enabled) void registerPushNotifications(false, { ifStale: true });
      }
    });
    const tokenListener = subscribePushTokenChanges(() => { void registerPushNotifications(); });
    return () => { active = false; listener.remove(); tokenListener.remove(); };
  }, [authenticate, session?.user.id]);

  useEffect(() => {
    const sdk = Notifications;
    if (!sdk) return;
    const captureNotification = (response: NotificationResponse | null) => {
      if (!response) return;
      const key = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (handledNotificationResponses.current.has(key)) return;
      handledNotificationResponses.current.add(key);
      if (handledNotificationResponses.current.size > 50) handledNotificationResponses.current.delete(handledNotificationResponses.current.values().next().value!);
      const data = response.notification.request.content.data;
      const destination = getNotificationDestination(data ?? {});
      if (destination) { incomingIntent.current++; setPendingNotification(destination); }
      void sdk.clearLastNotificationResponseAsync().catch(() => undefined);
    };
    try { captureNotification(sdk.getLastNotificationResponse()); } catch { /* Unsupported host. */ }
    const subscription = sdk.addNotificationResponseReceivedListener(captureNotification);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!navigationReady || !session || !pendingNotification) return;
    if (pendingNotification.screen === 'Moments') navigationRef.navigate('Moments', { postId: pendingNotification.postId, mode: pendingNotification.mode, comments: pendingNotification.comments, commentId: pendingNotification.commentId, refreshKey: Date.now() });
    else if (pendingNotification.screen === 'PriceMarket') { if (isMarketEnabled()) navigationRef.navigate('PriceMarket', { productId: pendingNotification.productId, requestKey: Date.now() }); }
    else if (pendingNotification.screen === 'EventWrapped') navigationRef.navigate('EventWrapped', { eventId: pendingNotification.eventId });
    else if (pendingNotification.screen === 'CrashPad') navigationRef.navigate('CrashPad', { eventId: pendingNotification.eventId });
    else if (pendingNotification.screen === 'ChaseGame') navigationRef.navigate('ChaseGame', { eventId: pendingNotification.eventId, eventTitle: '' });
    else if (pendingNotification.screen === 'DrinkRequest') navigationRef.navigate('DrinkRequest', { eventId: pendingNotification.eventId, eventTitle: pendingNotification.eventTitle, roundId: pendingNotification.roundId });
    else if (pendingNotification.screen === 'EventDetails') navigationRef.navigate('EventDetails', { eventId: pendingNotification.eventId, openTab: pendingNotification.openTab, notificationRequestId: pendingNotification.notificationRequestId });
    else navigationRef.navigate(pendingNotification.screen);
    setPendingNotification(null);
  }, [navigationReady, pendingNotification, session]);

  // Moments quick post widget: Camera / Upload. Waits for sign-in (a cold start or a
  // signed-out tap shows sign-in first) and goes stale after 5 minutes; guests skip it.
  useEffect(() => {
    if (!navigationReady || !session || !pendingQuickPost) return;
    setPendingQuickPost(null);
    if (session.user.is_anonymous || Date.now() - pendingQuickPost.at > 5 * 60_000) return;
    void openMomentQuickPost(pendingQuickPost.action, (params) => { if (navigationRef.isReady()) navigationRef.navigate('MomentCamera', params); });
  }, [navigationReady, pendingQuickPost, session]);

  // A friend's referral code (from the install link, a drink2.co link or typed in) is redeemed once a
  // real account is signed in. Waits a moment so it never races sign-up's own profile setup.
  useEffect(() => onReferralRedeemed((referrer) => {
    Alert.alert('Welcome to drink2', `You joined with ${referrer}’s invite. Cheers!`);
  }), []);
  useEffect(() => {
    if (!session || session.user.is_anonymous) return;
    const timer = setTimeout(() => { void redeemPendingReferral(); }, 2500);
    return () => clearTimeout(timer);
  }, [session?.user.id, session?.user.is_anonymous]);

  // Photos and videos shared from other apps open in Moments as a draft, ready to send.
  useEffect(() => {
    if (!navigationReady || !session || session.user.is_anonymous) return;
    let active = true;
    const open = () => {
      void takeSharedMoment().then((shared) => {
        if (!active || !shared || !navigationRef.isReady()) return;
        incomingIntent.current++;
        navigationRef.navigate('MomentCamera', { shared: { uri: shared.uri, kind: shared.kind, mimeType: shared.mimeType } });
      }).catch(() => Alert.alert('Couldn’t open what you shared', 'Try sharing it to drink2 again.'));
    };
    open();
    const unsubscribe = onSharedMoment(open);
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') open(); });
    return () => { active = false; unsubscribe(); appState.remove(); };
  }, [navigationReady, session?.user.id, session?.user.is_anonymous]);

  useEffect(() => {
    if (bootResume.checked || !isReady) return;
    const userId = session?.user.id ?? null;
    if (!userId) { setBootResume({ checked: true, userId: null, params: null, pages: [] }); return; }
    let active = true;
    const timer = setTimeout(() => { if (active) { active = false; setBootResume({ checked: true, userId, params: null, pages: [] }); } }, 1_500);
    void Promise.all([readEventResume(userId).catch(() => null), takePageResume(userId)])
      .then(([params, pages]) => {
        if (!active) return;
        // An event wins; otherwise Mix / Moments come back already on screen (Android pager), not sliding in.
        let reopen = params ? [] : pages;
        // Android: Mix / Moments are panels of the Home strip, put back in place rather than reopened as routes.
        if (PAGER) {
          for (const page of reopen) if (isSidePage(page.name)) showPanel(page.name, page.params ?? {}, true);
          reopen = reopen.filter((page) => !isSidePage(page.name));
        }
        setBootResume({ checked: true, userId, params, pages: reopen });
      })
      .catch(() => { if (active) setBootResume({ checked: true, userId, params: null, pages: [] }); })
      .finally(() => { active = false; clearTimeout(timer); });
    return () => { active = false; clearTimeout(timer); };
  }, [bootResume.checked, isReady, session?.user.id]);

  useEffect(() => {
    if (!navigationReady || !session) return;
    const userId = session.user.id;
    const intent = incomingIntent.current;
    const startingRoute = navigationRef.getCurrentRoute()?.key;
    resumeState.current = { userId, ready: false };
    let active = true;
    void readEventResume(userId).then(async (saved) => {
      let destination: Awaited<ReturnType<typeof eventResumeDestination>> = null;
      if (saved) {
        try { destination = await withTimeout(eventResumeDestination(saved), 6_000); }
        catch { destination = { name: 'EventDetails', params: saved }; }
      }
      if (!active || !navigationRef.isReady()) return;
      resumeState.current.ready = true;
      const current = navigationRef.getCurrentRoute();
      const currentEventId = current?.params && 'eventId' in current.params ? current.params.eventId : null;
      if (saved && currentEventId === saved.eventId && bootResume.userId === userId && bootResume.params?.eventId === saved.eventId) {
        // Already opened straight into this event at launch; only correct it if the recheck disagrees.
        if (!destination) { navigationRef.resetRoot({ index: 0, routes: [{ name: 'Home' }] }); void saveEventResume(userId, null).catch(() => undefined); }
        else if (destination.name === 'EventWrapped') navigationRef.resetRoot({ index: 1, routes: [{ name: 'Home' }, destination] });
        captureRoute();
        return;
      }
      // An invitation, notification or user's tap always wins over a startup restore.
      if (intent !== incomingIntent.current || startingRoute !== navigationRef.getCurrentRoute()?.key || pendingInvite || pendingNotification) { captureRoute(); return; }
      if (destination) navigationRef.resetRoot({ index: 1, routes: [{ name: 'Home' }, destination] });
      else if (saved) void saveEventResume(userId, null).catch(() => undefined);
      captureRoute();
    }).catch(() => { if (active) { resumeState.current.ready = true; captureRoute(); } });
    return () => { active = false; };
  }, [navigationReady, session?.user.id]);

  if (serviceDown) {
    if (!fontsLoaded && !fontError && !fontWaitExpired) return <BootScreen />;
    return <SafeAreaProvider><ServiceUnavailable onRetry={checkService} /><AppDialogHost /></SafeAreaProvider>;
  }

  if (startupError) return <SafeAreaProvider><LoadFailure onRetry={() => { setIsReady(false); setStartupError(false); setStartupAttempt((value) => value + 1); }} /></SafeAreaProvider>;

  // The wordmark is drawn from outlines, so this matches the native splash before (or without) Manrope loading.
  if (!isReady || !bootResume.checked || (!fontsLoaded && !fontError && !fontWaitExpired)) return <BootScreen />;

  return (
    <SafeAreaProvider {...touchMotionHold}>
      <AppDialogHost />
      {session ? <PriceRing onView={viewPrice} /> : null}
      {AuditMeter ? <AuditMeter screen={meterScreen} /> : null}
      <MomentWidgetSync userId={session?.user.id ?? null} />
      <PresenceHeartbeat userId={session?.user.id ?? null} />
      <RootNavigator userId={session?.user.id ?? null} reducedMotion={reducedMotion} initialState={initialState} onReady={onNavigationReady} onStateChange={onNavigationStateChange} onAuthenticated={completePermanentAuth} />
      {/* The invite is kept, so signing in instead still drops them straight into the event. */}
      {guestArriving ? <GuestWelcome onSignIn={() => setWantsSignIn(true)} /> : null}
      {session ? <AccessPrompts onVisibleChange={setAccessPromptOpen} key={`access-${session.user.id}`} userId={session.user.id} enabled={navigationReady && !serviceNoticeOpen && !newYearOpen && !accountPromptOpen && !updatePromptOpen && activeRoute !== 'SignIn' && activeRoute !== 'SignUp'} onRemoved={leaveRemovedEvent} /> : null}
      {session?.user.is_anonymous ? <AccountPromptHost onVisibleChange={setAccountPromptOpen} key={`account-${session.user.id}`} userId={session.user.id} enabled={navigationReady && !serviceNoticeOpen && !newYearOpen && !accessPromptOpen && !updatePromptOpen && !pendingInvite && ['Home','EventDetails','Profile'].includes(activeRoute ?? '')} onSignIn={openSignIn} onSignUp={openSignUp} /> : null}
      <UpdatePrompt onVisibleChange={setUpdatePromptOpen} enabled={navigationReady && !serviceNoticeOpen && !newYearOpen && !accessPromptOpen && !accountPromptOpen && activeRoute !== 'DrinkRequest' && activeRoute !== 'MomentCamera' && activeRoute !== 'SignIn' && activeRoute !== 'SignUp'} />
      {session ? <ServiceNoticeHost onOrderRound={orderRound} key={`service-${session.user.id}`} userId={session.user.id} enabled={navigationReady && !newYearOpen && !accessPromptOpen && !accountPromptOpen && !updatePromptOpen && !pendingInvite && ['Home','EventDetails','Profile'].includes(activeRoute ?? '')} onVisibleChange={setServiceNoticeOpen} /> : null}
      {session ? <NewYearHost key={`newyear-${session.user.id}`} userId={session.user.id} eventId={activeEventId} enabled={navigationReady && !serviceNoticeOpen && !accessPromptOpen && !accountPromptOpen && !updatePromptOpen && !pendingInvite && activeRoute !== 'SignIn' && activeRoute !== 'SignUp'} onVisibleChange={setNewYearOpen} /> : null}
      {curtain ? <LaunchCurtain lift={navigationReady} onLifted={liftCurtain} /> : null}
    </SafeAreaProvider>
  );
}
