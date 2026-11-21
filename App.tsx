import { AppAlert as Alert } from './src/lib/dialogs';
import { showPriceMarketUnavailable } from './src/lib/priceMarketAvailability';
import { eventResumeDestination, readEventResume, saveEventResume } from './src/lib/eventResume';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Platform, StyleSheet, View } from 'react-native';
import { createNavigationContainerRef, NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { Session } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
import type { NotificationResponse } from 'expo-notifications';
import { MomentsScreen } from './src/screens/MomentsScreen';
import { MomentCameraScreen } from './src/screens/MomentCameraScreen';
import { MomentWidgetSync } from './src/components/MomentWidgetSync';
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
import { ChatsScreen, ChatScreen } from './src/screens/ChatScreen';
import { PriceMarketScreen } from './src/screens/PriceMarketScreen';
import { PriceHistoryScreen } from './src/screens/PriceHistoryScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { LeaderboardScreen } from './src/screens/LeaderboardScreen';
import { FriendsScreen } from './src/screens/FriendsScreen';
import { EventHistoryScreen } from './src/screens/EventHistoryScreen';
import { SignInScreen, SignUpScreen } from './src/screens/AuthScreen';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { CreateEventScreen } from './src/screens/CreateEventScreen';
import { EventDetailsScreen } from './src/screens/EventDetailsScreen';
import { JoinEventScreen } from './src/screens/JoinEventScreen';
import { JoinRoleScreen } from './src/screens/JoinRoleScreen';
import { EventWrappedScreen } from './src/screens/EventWrappedScreen';
import { EventCameraScreen } from './src/screens/EventCameraScreen';
import { DrinkRequestScreen } from './src/screens/DrinkRequestScreen';
import { BarStockScreen } from './src/screens/BarStockScreen';
import { PartyGamesScreen } from './src/screens/PartyGamesScreen';
import { GuestWelcome } from './src/components/GuestWelcome';
import { AccountPrompt } from './src/components/AccountPrompt';
import { EventAccessPrompts } from './src/components/EventAccessPrompts';
import { AppUpdatePrompt } from './src/components/AppUpdatePrompt';
import { RateAppPrompt } from './src/components/RateAppPrompt';
import { ServiceNotices } from './src/components/ServiceNotices';
import { NewYearCelebration } from './src/components/NewYearCelebration';
import { acceptGuestUpgradeLink, finishGuestUpgrade } from './src/lib/guestUpgrade';
import { extractInviteRole, extractInviteToken } from './src/lib/invites';
import type { EventRole } from './src/lib/events';
import { isSupabaseConfigured, restorePersistedSession, supabase } from './src/lib/supabase';
import { configureNotificationPresentation, Notifications, registerPushNotifications, subscribePushTokenChanges } from './src/lib/notifications';
import { getNotificationDestination, type NotificationDestination } from './src/lib/notificationDestination';


import { completeAuthFromUrl } from './src/lib/googleAuth';
import type { RootStackParamList } from './src/navigation/types';
import { colors } from './src/theme';
import { withTimeout } from './src/lib/network';
import { LoadFailure } from './src/components/LoadFailure';
import { loadPreferences, resetPreferences, getPreferences } from './src/lib/preferences';
import { initializeSounds, playMessageSound, playSound, releaseSounds } from './src/lib/sounds';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import { AppDialogHost } from './src/components/AppDialogHost';
import { onSharedMoment, takeSharedMoment } from './src/lib/shareToMoments';

const Stack = createNativeStackNavigator<RootStackParamList>();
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

function DrinkApp() {
  const [fontsLoaded, fontError] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  const [session, setSession] = useState<Session | null>(null);
  const chatAccount = session?.user.id;
  useEffect(() => {
    if (!supabase || !chatAccount) return;
    const client = supabase;
    const channel = client.channel(`chat-alerts-${chatAccount}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${chatAccount}` },
        ({ new: row }) => playMessageSound(row.id)).subscribe();
    return () => { void client.removeChannel(channel); };
  }, [chatAccount]);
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
  const [bootResume, setBootResume] = useState<{ checked: boolean; userId: string | null; params: Awaited<ReturnType<typeof readEventResume>> }>({ checked: false, userId: null, params: null });
  const incomingIntent = useRef(0);
  // Background preloads change navigation state too; only an actual screen change plays the sound.
  const lastRouteKey = useRef<string | undefined>(undefined);
  const [activeEventId, setActiveEventId] = useState<string | null>(null);
  const [newYearOpen, setNewYearOpen] = useState(false);
  const captureRoute = () => {
    const current = navigationRef.getCurrentRoute();
    setActiveRoute(current?.name);
    const userId = sessionRef.current?.user.id;
    if (userId && resumeState.current.userId === userId && resumeState.current.ready) {
      const params = current?.params && 'eventId' in current.params ? current.params : null;
      if (current?.name === 'Home') void saveEventResume(userId, null).catch(() => undefined);
      else if (params && typeof params.eventId === 'string' && ['EventDetails', 'DrinkRequest', 'BarStock', 'EventCamera', 'PartyGames'].includes(current?.name ?? ''))
        void saveEventResume(userId, { eventId: params.eventId, ...('openTab' in params ? { openTab: params.openTab } : {}) }).catch(() => undefined);
    }
    setActiveEventId(current?.params && 'eventId' in current.params && typeof current.params.eventId === 'string' ? current.params.eventId : null);
  };
  const [accessPromptOpen, setAccessPromptOpen] = useState(false);
  const [accountPromptOpen, setAccountPromptOpen] = useState(false);
  const [updatePromptOpen, setUpdatePromptOpen] = useState(false);
  const [serviceNoticeOpen, setServiceNoticeOpen] = useState(false);
  const [ratingOpen, setRatingOpen] = useState(false);
  const accountEvent = useRef<string | null>(null);
  const openAccount = (screen: 'SignIn' | 'SignUp') => {
    const current = navigationRef.getCurrentRoute();
    accountEvent.current = current?.params && 'eventId' in current.params && typeof current.params.eventId === 'string' ? current.params.eventId : null;
    navigationRef.navigate(screen);
  };
  const [pendingInvite, setPendingInvite] = useState<{ token: string; role: EventRole | null; accountRequired: boolean } | null>(null);
  const [pendingNotification, setPendingNotification] = useState<NotificationDestination | null>(null);
  const handledNotificationResponses = useRef(new Set<string>());
  const [wantsSignIn, setWantsSignIn] = useState(false);

  const [startupError, setStartupError] = useState(false);
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [fontWaitExpired, setFontWaitExpired] = useState(false);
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
    resetPreferences(userId);
    if (!userId) { releaseSounds(); return; }
    let active = true;
    void loadPreferences().catch(() => undefined).then(() => {
      if (active && getPreferences().push_enabled) void registerPushNotifications(true);
    });
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void restorePersistedSession().then((restored) => { if (active && restored) authenticate(restored); }).catch(() => undefined);
        void loadPreferences().catch(() => undefined);
        if (getPreferences().push_enabled) void registerPushNotifications();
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
    if (pendingNotification.screen === 'Moments') navigationRef.navigate('Moments', { postId: pendingNotification.postId, mode: pendingNotification.mode, refreshKey: Date.now() });
    else if (pendingNotification.screen === 'Chat') navigationRef.navigate('Chat', { peerId: pendingNotification.peerId });
    else if (pendingNotification.screen === 'PriceMarket') showPriceMarketUnavailable();
    else if (pendingNotification.screen === 'EventWrapped') navigationRef.navigate('EventWrapped', { eventId: pendingNotification.eventId });
    else if (pendingNotification.screen === 'DrinkRequest') navigationRef.navigate('DrinkRequest', { eventId: pendingNotification.eventId, eventTitle: pendingNotification.eventTitle, roundId: pendingNotification.roundId });
    else if (pendingNotification.screen === 'EventDetails') navigationRef.navigate('EventDetails', { eventId: pendingNotification.eventId, openTab: pendingNotification.openTab, notificationRequestId: pendingNotification.notificationRequestId });
    else navigationRef.navigate(pendingNotification.screen);
    setPendingNotification(null);
  }, [navigationReady, pendingNotification, session]);

  // Photos and videos shared from other apps open in Moments as a draft, ready to send.
  useEffect(() => {
    if (!navigationReady || !session || session.user.is_anonymous) return;
    let active = true;
    const open = () => {
      void takeSharedMoment().then((shared) => {
        if (!active || !shared || !navigationRef.isReady()) return;
        incomingIntent.current++;
        navigationRef.navigate('MomentCamera', { shared: { uri: shared.uri, kind: shared.kind, mimeType: shared.mimeType } });
      }).catch(() => Alert.alert('Couldn’t open what you shared', 'Try sharing it to DRINK2 again.'));
    };
    open();
    const unsubscribe = onSharedMoment(open);
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') open(); });
    return () => { active = false; unsubscribe(); appState.remove(); };
  }, [navigationReady, session?.user.id, session?.user.is_anonymous]);

  useEffect(() => {
    if (bootResume.checked || !isReady) return;
    const userId = session?.user.id ?? null;
    if (!userId) { setBootResume({ checked: true, userId: null, params: null }); return; }
    let active = true;
    const timer = setTimeout(() => { if (active) { active = false; setBootResume({ checked: true, userId, params: null }); } }, 1_500);
    void readEventResume(userId)
      .then((params) => { if (active) setBootResume({ checked: true, userId, params }); })
      .catch(() => { if (active) setBootResume({ checked: true, userId, params: null }); })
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

  if (startupError) return <SafeAreaProvider><LoadFailure onRetry={() => { setIsReady(false); setStartupError(false); setStartupAttempt((value) => value + 1); }} /></SafeAreaProvider>;

  if (!isReady || !bootResume.checked || (!fontsLoaded && !fontError && !fontWaitExpired)) {
    return (
      <View style={styles.loadingScreen}>
        <StatusBar style="dark" />
        <ActivityIndicator color="#000000" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <AppDialogHost />
      <MomentWidgetSync userId={session?.user.id ?? null} />
      <NavigationContainer initialState={bootResume.params && session && bootResume.userId === session.user.id ? { index: 1, routes: [{ name: 'Home' }, { name: 'EventDetails', params: bootResume.params }] } : undefined} onReady={() => { lastRouteKey.current = navigationRef.getCurrentRoute()?.key; setNavigationReady(true); captureRoute(); }} onStateChange={() => { const key = navigationRef.getCurrentRoute()?.key; if (key !== lastRouteKey.current) { lastRouteKey.current = key; playSound('transition'); } captureRoute(); }} ref={navigationRef} theme={navigationTheme}>
        <StatusBar style="dark" />
        <Stack.Navigator key={session?.user.id ?? 'signed-out'} screenOptions={{ headerShown: false, animation: 'slide_from_right', animationDuration: 300, freezeOnBlur: true, contentStyle: { backgroundColor: '#FFFFFF' } }}>
          {session ? (
            <>
              <Stack.Screen name="Home" component={HomeScreen} options={{ animation: 'slide_from_right', animationTypeForReplace: 'pop', freezeOnBlur: false }} />
              <Stack.Screen name="PriceMarket" component={PriceMarketScreen} options={{ animation: 'slide_from_left' }} />
              <Stack.Screen name="PriceHistory" component={PriceHistoryScreen} getId={({ params }) => params.productId} options={{ animation: 'slide_from_right' }} />
              <Stack.Screen name="Moments" component={MomentsScreen} options={{ animation: Platform.OS === 'ios' ? 'simple_push' : 'ios_from_right', animationDuration: 150 }} />
              <Stack.Screen name="MomentCamera" component={MomentCameraScreen} options={{ animation: 'fade', gestureEnabled: false }} />
              <Stack.Screen name="Chats" component={ChatsScreen} options={({ route }) => ({ animation: route.params?.swipe ? (Platform.OS === 'ios' ? 'simple_push' : 'ios_from_left') : 'slide_from_bottom', animationDuration: route.params?.swipe ? 150 : 320 })} />
              <Stack.Screen name="Chat" component={ChatScreen} getId={({ params }) => params.peerId} />
              <Stack.Screen name="Profile" component={ProfileScreen} />
              <Stack.Screen name="Settings" component={SettingsScreen} />
              <Stack.Screen name="Leaderboard" component={LeaderboardScreen} />
              <Stack.Screen name="Friends" component={FriendsScreen} />
              <Stack.Screen name="EventHistory" component={EventHistoryScreen} />
              <Stack.Screen name="CreateEvent" component={CreateEventScreen} />
              <Stack.Screen name="JoinEvent" component={JoinEventScreen} />
              <Stack.Screen name="JoinRole" component={JoinRoleScreen} />
              <Stack.Screen name="EventDetails" component={EventDetailsScreen} options={{ presentation: 'transparentModal', contentStyle: { backgroundColor: 'transparent' }, animation: 'slide_from_bottom', animationDuration: 420, gestureEnabled: false }} />
              <Stack.Screen name="DrinkRequest" component={DrinkRequestScreen} />
              <Stack.Screen name="BarStock" component={BarStockScreen} />
              <Stack.Screen name="PartyGames" component={PartyGamesScreen} options={{ animation: 'slide_from_right', gestureEnabled: false }} />
              <Stack.Screen name="EventWrapped" component={EventWrappedScreen} options={{ animation: 'fade' }} />
              <Stack.Screen name="EventCamera" component={EventCameraScreen} options={{ animation: 'fade' }} />
            </>
          ) : (
            <>
              <Stack.Screen name="Welcome" component={WelcomeScreen} />
            </>
          )}
          <Stack.Screen name="SignIn" navigationKey={session ? 'signed-in' : 'signed-out'}>
            {(props) => <SignInScreen {...props} onAuthenticated={completePermanentAuth} />}
          </Stack.Screen>
          <Stack.Screen name="SignUp" navigationKey={session ? 'signed-in' : 'signed-out'}>
            {(props) => <SignUpScreen {...props} onAuthenticated={completePermanentAuth} />}
          </Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>
      {/* The invite is kept, so signing in instead still drops them straight into the event. */}
      {guestArriving ? <GuestWelcome onSignIn={() => setWantsSignIn(true)} /> : null}
      {session ? <EventAccessPrompts onVisibleChange={setAccessPromptOpen} key={`access-${session.user.id}`} userId={session.user.id} enabled={navigationReady && !ratingOpen && !serviceNoticeOpen && !newYearOpen && !accountPromptOpen && !updatePromptOpen && activeRoute !== 'SignIn' && activeRoute !== 'SignUp'} onRemoved={(eventId) => {
        const current = navigationRef.getCurrentRoute();
        if (current?.params && 'eventId' in current.params && current.params.eventId === eventId) navigationRef.reset({ index: 0, routes: [{ name: 'Home' }] });
      }} /> : null}
      {session?.user.is_anonymous ? <AccountPrompt onVisibleChange={setAccountPromptOpen} key={`account-${session.user.id}`} userId={session.user.id} enabled={navigationReady && !ratingOpen && !serviceNoticeOpen && !newYearOpen && !accessPromptOpen && !updatePromptOpen && !pendingInvite && ['Home','EventDetails','Profile'].includes(activeRoute ?? '')} onSignIn={() => openAccount('SignIn')} onSignUp={() => openAccount('SignUp')} /> : null}
      <AppUpdatePrompt onVisibleChange={setUpdatePromptOpen} enabled={navigationReady && !ratingOpen && !serviceNoticeOpen && !newYearOpen && !accessPromptOpen && !accountPromptOpen && activeRoute !== 'DrinkRequest' && activeRoute !== 'MomentCamera' && activeRoute !== 'SignIn' && activeRoute !== 'SignUp'} />
      {session ? <RateAppPrompt key={`rating-${session.user.id}`} userId={session.user.id} enabled={navigationReady && !serviceNoticeOpen && !newYearOpen && !accessPromptOpen && !accountPromptOpen && !updatePromptOpen && !pendingInvite && ['Home', 'EventWrapped'].includes(activeRoute ?? '')} onVisibleChange={setRatingOpen} /> : null}
      {session ? <ServiceNotices onOrderRound={(eventId, eventTitle, roundId) => navigationRef.navigate('DrinkRequest', { eventId, eventTitle, roundId })} key={`service-${session.user.id}`} userId={session.user.id} enabled={navigationReady && !ratingOpen && !newYearOpen && !accessPromptOpen && !accountPromptOpen && !updatePromptOpen && !pendingInvite && ['Home','EventDetails','Profile'].includes(activeRoute ?? '')} onVisibleChange={setServiceNoticeOpen} /> : null}
      {session ? <NewYearCelebration key={`newyear-${session.user.id}`} userId={session.user.id} eventId={activeEventId} enabled={navigationReady && !ratingOpen && !serviceNoticeOpen && !accessPromptOpen && !accountPromptOpen && !updatePromptOpen && !pendingInvite && activeRoute !== 'SignIn' && activeRoute !== 'SignUp'} onVisibleChange={setNewYearOpen} /> : null}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.canvas,
  },
});
