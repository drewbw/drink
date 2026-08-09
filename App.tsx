import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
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
import { isSupabaseConfigured, supabase } from './src/lib/supabase';
import { configureNotificationPresentation, Notifications, registerPushNotifications } from './src/lib/notifications';
import type { RootStackParamList } from './src/navigation/types';
import { colors } from './src/theme';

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
  const [fontsLoaded] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  const [session, setSession] = useState<Session | null>(null);
  const [isReady, setIsReady] = useState(!isSupabaseConfigured);
  const [navigationReady, setNavigationReady] = useState(false);
  const [pendingInvite, setPendingInvite] = useState<{ token: string; role: EventRole | null } | null>(null);
  const [wantsSignIn, setWantsSignIn] = useState(false);

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setIsReady(true);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setIsReady(true);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    const captureInvite = (url: string | null) => {
      if (!url) return;
      const token = extractInviteToken(url);
      if (!token) return;
      setWantsSignIn(false);
      setPendingInvite({ token, role: extractInviteRole(url) });
    };

    void Linking.getInitialURL().then(captureInvite);
    const subscription = Linking.addEventListener('url', ({ url }) => captureInvite(url));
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
    if (session) void registerPushNotifications();
  }, [session]);

  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const eventId = response.notification.request.content.data?.eventId;
      if (navigationRef.isReady() && typeof eventId === 'string') {
        navigationRef.navigate('EventDetails', { eventId });
      }
    });
    return () => subscription.remove();
  }, []);

  if (!isReady || !fontsLoaded) {
    return (
      <View style={styles.loadingScreen}>
        <StatusBar style="dark" />
        <ActivityIndicator color="#000000" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <NavigationContainer onReady={() => setNavigationReady(true)} ref={navigationRef} theme={navigationTheme}>
        <StatusBar style="dark" />
        <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }}>
          {session ? (
            <>
              <Stack.Screen name="Home" component={HomeScreen} />
              <Stack.Screen name="Profile" component={ProfileScreen} />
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
              <Stack.Screen name="SignIn" component={SignInScreen} />
              <Stack.Screen name="SignUp" component={SignUpScreen} />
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
