import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Linking, StyleSheet, View } from 'react-native';
import { createNavigationContainerRef, NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import type { Session } from '@supabase/supabase-js';
import { StatusBar } from 'expo-status-bar';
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
import { ProfileScreen } from './src/screens/ProfileScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { FriendsScreen } from './src/screens/FriendsScreen';
import { EventHistoryScreen } from './src/screens/EventHistoryScreen';
import { SignInScreen, SignUpScreen } from './src/screens/AuthScreen';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { CreateEventScreen } from './src/screens/CreateEventScreen';
import { EventDetailsScreen } from './src/screens/EventDetailsScreen';
import { JoinEventScreen } from './src/screens/JoinEventScreen';
import { JoinRoleScreen } from './src/screens/JoinRoleScreen';
import { EventWrappedScreen } from './src/screens/EventWrappedScreen';
import { EventGalleryScreen } from './src/screens/EventGalleryScreen';
import { EventCameraScreen } from './src/screens/EventCameraScreen';
import { DrinkRequestScreen } from './src/screens/DrinkRequestScreen';
import { BarStockScreen } from './src/screens/BarStockScreen';
import { GuestWelcome } from './src/components/GuestWelcome';
import { extractInviteRole, extractInviteToken } from './src/lib/invites';
import type { EventRole } from './src/lib/events';
import { isSupabaseConfigured, restorePersistedSession, supabase } from './src/lib/supabase';
import { configureNotificationPresentation, Notifications, registerPushNotifications } from './src/lib/notifications';
import { getPendingFriendRequests } from './src/lib/friends';
import { getMyProfile } from './src/lib/profile';
import { completeAuthFromUrl } from './src/lib/googleAuth';
import type { RootStackParamList } from './src/navigation/types';
import { colors } from './src/theme';
import { withTimeout } from './src/lib/network';
import { LoadFailure } from './src/components/LoadFailure';
import { loadPreferences, resetPreferences, getPreferences } from './src/lib/preferences';
import { initializeSounds, playSound, releaseSounds } from './src/lib/sounds';
import { AppErrorBoundary } from './src/components/AppErrorBoundary';

const Stack = createNativeStackNavigator<RootStackParamList>();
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
  return <AppErrorBoundary><DrinkApp /></AppErrorBoundary>;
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
  const sessionRef = useRef<Session | null>(null);
  const authEpoch = useRef(0);
  const authenticate = useCallback((next: Session) => {
    authEpoch.current += 1;
    sessionRef.current = next;
    setSession(next);
  }, []);
  const [isReady, setIsReady] = useState(!isSupabaseConfigured);
  const [navigationReady, setNavigationReady] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<{ token: string; role: EventRole | null } | null>(null);
  const [pendingNotificationEventId, setPendingNotificationEventId] = useState<string | null>(null);
  const [pendingNotificationScreen, setPendingNotificationScreen] = useState<'Home' | 'Friends' | null>(null);
  const [wantsSignIn, setWantsSignIn] = useState(false);
  const friendPromptedUserId = useRef<string | null>(null);
  const [startupError, setStartupError] = useState(false);
  const [startupAttempt, setStartupAttempt] = useState(0);
  const [fontWaitExpired, setFontWaitExpired] = useState(false);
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
        authEpoch.current += 1;
        sessionRef.current = null;
        setSession(null);
      }
      setIsReady(true);
    });

    return () => { active = false; data.subscription.unsubscribe(); };
  }, [startupAttempt]);

  useEffect(() => {
    const captureLink = (url: string | null) => {
      if (!url) return;
      if (url.includes('auth/callback')) {
        void completeAuthFromUrl(url).catch(() => {
          Alert.alert('Sign-in failed', 'The account link was invalid or expired. Please try again.');
        });
        return;
      }
      const token = extractInviteToken(url);
      if (!token) return;
      setWantsSignIn(false);
      setPendingInvite({ token, role: extractInviteRole(url) });
    };

    void Linking.getInitialURL().then(captureLink).catch(() => undefined);
    const subscription = Linking.addEventListener('url', ({ url }) => captureLink(url));
    return () => subscription.remove();
  }, []);

  // A guest invite opens the name-only door instead. Host and bartender invites still need a
  // real account, because those roles come back to the app and rely on push.
  const guestArriving = Boolean(pendingInvite && pendingInvite.role === 'guest' && !session && !wantsSignIn);

  useEffect(() => {
    if (!navigationReady || !pendingInvite) return;
    if (!session) {
      if (guestArriving) return;
      if (navigationRef.getCurrentRoute()?.name !== 'SignIn') navigationRef.navigate('SignIn');
      return;
    }

    const { token, role } = pendingInvite;
    setPendingInvite(null);
    navigationRef.navigate('JoinRole', { token, role: role ?? undefined, autoJoin: Boolean(role) });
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
    const tokenListener = Notifications.addPushTokenListener(() => { void registerPushNotifications(); });
    return () => { active = false; listener.remove(); tokenListener.remove(); };
  }, [authenticate, session?.user.id]);

  useEffect(() => {
    const captureNotification = (response: ReturnType<typeof Notifications.getLastNotificationResponse>) => {
      if (!response) return;
      const data = response.notification.request.content.data;
      if (data?.screen === 'Friends' || data?.screen === 'Home') setPendingNotificationScreen(data.screen);
      else if (typeof data?.eventId === 'string') setPendingNotificationEventId(data.eventId);
      void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    };
    try { captureNotification(Notifications.getLastNotificationResponse()); } catch { /* Unsupported host. */ }
    const subscription = Notifications.addNotificationResponseReceivedListener(captureNotification);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!navigationReady || !session || !pendingNotificationEventId) return;
    const eventId = pendingNotificationEventId;
    setPendingNotificationEventId(null);
    navigationRef.navigate('EventDetails', { eventId });
  }, [navigationReady, pendingNotificationEventId, session]);

  useEffect(() => {
    if (!navigationReady || !session || !pendingNotificationScreen) return;
    navigationRef.navigate(pendingNotificationScreen);
    setPendingNotificationScreen(null);
  }, [navigationReady, session, pendingNotificationScreen]);

  useEffect(() => {
    const userId = session?.user.id;
    if (!navigationReady || !userId || pendingInvite || pendingNotificationEventId || friendPromptedUserId.current === userId) return;
    friendPromptedUserId.current = userId;
    let active = true;
    void Promise.all([getPendingFriendRequests(), getMyProfile()]).then(([requests, { profile }]) => {
      if (!active || profile?.friend_request_alerts === false || !getPreferences().friend_requests || !requests.length) return;
      const first = requests[0];
      const title = requests.length === 1 ? 'New friend request' : `${requests.length} friend requests`;
      const message = requests.length === 1
        ? `${first.display_name} wants to be friends.`
        : `${first.display_name} and ${requests.length - 1} more are waiting.`;
      Alert.alert(title, message, [
        { text: 'Later', style: 'cancel' },
        { text: 'View requests', onPress: () => navigationRef.navigate('Friends') },
      ]);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [navigationReady, pendingInvite, pendingNotificationEventId, session?.user.id]);

  if (startupError) return <SafeAreaProvider><LoadFailure onRetry={() => { setIsReady(false); setStartupError(false); setStartupAttempt((value) => value + 1); }} /></SafeAreaProvider>;

  if (!isReady || (!fontsLoaded && !fontError && !fontWaitExpired)) {
    return (
      <View style={styles.loadingScreen}>
        <StatusBar style="dark" />
        <ActivityIndicator color="#000000" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer onReady={() => setNavigationReady(true)} onStateChange={() => playSound('transition')} ref={navigationRef} theme={navigationTheme}>
        <StatusBar style="dark" />
        <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
          {session ? (
            <>
              <Stack.Screen name="Home" component={HomeScreen} />
              <Stack.Screen name="Profile" component={ProfileScreen} />
              <Stack.Screen name="Settings" component={SettingsScreen} />
              <Stack.Screen name="Friends" component={FriendsScreen} />
              <Stack.Screen name="EventHistory" component={EventHistoryScreen} />
              <Stack.Screen name="CreateEvent" component={CreateEventScreen} />
              <Stack.Screen name="JoinEvent" component={JoinEventScreen} />
              <Stack.Screen name="JoinRole" component={JoinRoleScreen} />
              <Stack.Screen name="EventDetails" component={EventDetailsScreen} />
              <Stack.Screen name="DrinkRequest" component={DrinkRequestScreen} />
              <Stack.Screen name="BarStock" component={BarStockScreen} />
              <Stack.Screen name="EventWrapped" component={EventWrappedScreen} options={{ animation: 'fade' }} />
              <Stack.Screen name="EventGallery" component={EventGalleryScreen} />
              <Stack.Screen name="EventCamera" component={EventCameraScreen} options={{ animation: 'fade' }} />
            </>
          ) : (
            <>
              <Stack.Screen name="Welcome" component={WelcomeScreen} />
              <Stack.Screen name="SignIn">
                {(props) => <SignInScreen {...props} onAuthenticated={authenticate} />}
              </Stack.Screen>
              <Stack.Screen name="SignUp">
                {(props) => <SignUpScreen {...props} onAuthenticated={authenticate} />}
              </Stack.Screen>
            </>
          )}
        </Stack.Navigator>
      </NavigationContainer>
      {/* The invite is kept, so signing in instead still drops them straight into the event. */}
      {guestArriving ? <GuestWelcome onSignIn={() => setWantsSignIn(true)} /> : null}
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
