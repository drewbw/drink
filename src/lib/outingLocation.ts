import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { AppState, Platform } from "react-native";
import { getSessionUser } from "./supabase";
import {
  coordinatesValid,
  distanceMetres,
  getOuting,
  updateOuting,
  type TravelMode,
} from "./outings";
import { withTimeout } from "./network";
const TASK = "drink2-outing-location-v1";
const KEY = "drink2:outing-location-session";
type Sharing = {
  eventId: string;
  userId: string;
  until: number;
  mode: TravelMode;
  background: boolean;
};
let foreground: Location.LocationSubscription | null = null;
let sending = false;
let starting = false;
let generation = 0;
let lastPublishedAt = 0;
let routeCache: {
  signature: string;
  seconds: number | null;
  at: number;
  measuredAt: number;
} | null = null;
export async function sharingSession(): Promise<Sharing | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const value = raw ? JSON.parse(raw) : null;
    return value &&
      typeof value.eventId === "string" &&
      typeof value.userId === "string" &&
      Number.isFinite(value.until)
      ? value
      : null;
  } catch {
    return null;
  }
}
export async function routeSeconds(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
  mode: TravelMode,
  measuredAt = Date.now(),
): Promise<number | null> {
  if (
    !coordinatesValid(from.latitude, from.longitude) ||
    !coordinatesValid(to.latitude, to.longitude)
  )
    return null;
  if (distanceMetres(from, to) < 70) return 0;
  const signature = `${to.latitude},${to.longitude}:${mode}`;
  if (
    routeCache?.signature === signature &&
    Date.now() - routeCache.at < 120_000
  )
    return routeCache.seconds;
  const profile =
    mode === "walking" ? "foot" : mode === "cycling" ? "bike" : "car";
  const base = (
    process.env.EXPO_PUBLIC_OUTINGS_ROUTING_URL ||
    `https://routing.openstreetmap.de/routed-${profile}/route/v1/driving`
  ).replace("{profile}", profile);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  let seconds: number | null = null;
  try {
    const response = await fetch(
      `${base.replace(/\/$/, "")}/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=false&alternatives=false&steps=false`,
      {
        signal: controller.signal,
        headers: { "User-Agent": "DRINK2Outings/1.0 (+https://drink2.co)" },
      },
    );
    const data = response.ok ? await response.json() : null;
    const duration = data?.routes?.[0]?.duration;
    if (
      data?.code === "Ok" &&
      Number.isFinite(duration) &&
      duration >= 0 &&
      duration <= 172800
    )
      seconds = Math.ceil(duration);
  } catch {
    /* Missing routes stay unknown; never substitute a straight-line lateness claim. */
  } finally {
    clearTimeout(timer);
  }
  routeCache = { signature, seconds, at: Date.now(), measuredAt };
  return seconds;
}
export async function publishOutingPosition(
  position: Location.LocationObject,
  strict = false,
) {
  if (!strict && Date.now() - lastPublishedAt < 25_000) return;
  if (sending) {
    if (strict)
      throw new Error("A location update is already in progress. Try again.");
    return;
  }
  sending = true;
  const epoch = generation;
  try {
    const session = await sharingSession();
    if (!session) return;
    const user = (await withTimeout(getSessionUser())).data.user;
    if (!user || user.id !== session.userId || session.until <= Date.now()) {
      await stopOutingSharing();
      return;
    }
    const snapshot = await getOuting(session.eventId);
    if (
      !["upcoming", "live"].includes(snapshot.event.status) ||
      snapshot.people.find((p) => p.user_id === user.id)?.response !== "yes"
    ) {
      await stopOutingSharing();
      return;
    }
    const from = position.coords;
    if (
      !coordinatesValid(from.latitude, from.longitude) ||
      Date.now() - position.timestamp > 180_000
    )
      return;
    const details = snapshot.details;
    const seconds =
      details.latitude !== null && details.longitude !== null
        ? await routeSeconds(
            from,
            { latitude: details.latitude, longitude: details.longitude },
            session.mode,
            position.timestamp,
          )
        : null;
    const etaRecordedAt =
      seconds === null
        ? null
        : new Date(
            seconds === 0
              ? position.timestamp
              : (routeCache?.measuredAt ?? position.timestamp),
          ).toISOString();
    // A stop, account switch, or different outing wins over a slow route response.
    if (
      epoch !== generation ||
      (await sharingSession())?.eventId !== session.eventId
    )
      return;
    await updateOuting(session.eventId, "location", {
      latitude: from.latitude,
      longitude: from.longitude,
      accuracy: from.accuracy ?? 10000,
      recorded_at: new Date(position.timestamp).toISOString(),
      eta_seconds: seconds,
      eta_recorded_at: etaRecordedAt,
      meeting_version: details.updated_at,
      travel_mode: session.mode,
    });
    lastPublishedAt = Date.now();
  } catch (error) {
    const message =
      typeof error === "object" && error && "message" in error
        ? String(error.message)
        : "";
    if (
      /Join this outing|outing has ended|RSVP to Coming|Outing not found|Location sharing is off/.test(
        message,
      )
    )
      await stopOutingSharing();
    if (strict) throw error;
  } finally {
    sending = false;
  }
}
if (Platform.OS !== "web" && !TaskManager.isTaskDefined(TASK))
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(
    TASK,
    async ({ data, error }) => {
      if (error || !data?.locations?.length) return;
      await publishOutingPosition(data.locations[data.locations.length - 1]);
    },
  );
export async function stopOutingSharing() {
  generation++;
  routeCache = null;
  lastPublishedAt = 0;
  const previous = await sharingSession();
  await AsyncStorage.removeItem(KEY);
  foreground?.remove();
  foreground = null;
  if (
    Platform.OS !== "web" &&
    (await Location.hasStartedLocationUpdatesAsync(TASK).catch(() => false))
  )
    await Location.stopLocationUpdatesAsync(TASK);
  if (previous)
    await updateOuting(previous.eventId, "location-stop").catch(
      () => undefined,
    );
}
export async function startOutingSharing(eventId: string, mode: TravelMode) {
  if (starting) throw new Error("Location sharing is already starting.");
  starting = true;
  try {
    return await beginOutingSharing(eventId, mode);
  } finally {
    starting = false;
  }
}
async function beginOutingSharing(eventId: string, mode: TravelMode) {
  const user = (await withTimeout(getSessionUser())).data.user;
  if (!user) throw new Error("Please sign in again.");
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted)
    throw new Error(
      "Allow location in your phone settings to share your position.",
    );
  if (!(await Location.hasServicesEnabledAsync()))
    throw new Error("Turn on your phone’s location services.");
  const snapshot = await getOuting(eventId);
  if (!["live", "upcoming"].includes(snapshot.event.status))
    throw new Error("This outing has ended.");
  if (snapshot.people.find((p) => p.user_id === user.id)?.response !== "yes")
    throw new Error("Set your RSVP to Coming before sharing location.");
  await stopOutingSharing();
  const canBackground =
    Platform.OS !== "web" && (await TaskManager.isAvailableAsync());
  const background =
    canBackground &&
    (await Location.requestBackgroundPermissionsAsync()).granted;
  if ((await withTimeout(getSessionUser())).data.user?.id !== user.id)
    throw new Error("Your account changed. Start sharing again.");
  await AsyncStorage.setItem(
    KEY,
    JSON.stringify({
      eventId,
      userId: user.id,
      mode,
      background,
      until: Date.now() + 12 * 60 * 60 * 1000,
    } satisfies Sharing),
  );
  try {
    await updateOuting(eventId, "location-start");
    const position = await withTimeout(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }),
      18_000,
    );
    await publishOutingPosition(position, true);
    if ((await sharingSession())?.eventId !== eventId)
      throw new Error("Location sharing was stopped.");
    if (background)
      await Location.startLocationUpdatesAsync(TASK, {
        accuracy: Location.Accuracy.Balanced,
        distanceInterval: 0,
        timeInterval: 30_000,
        deferredUpdatesInterval: 30_000,
        pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: {
          notificationTitle: "DRINK2 Outings",
          notificationBody:
            "Live location is shared with your outing. Open DRINK2 to stop.",
          killServiceOnDestroy: false,
        },
      });
    else
      foreground = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          distanceInterval: 0,
          timeInterval: 30_000,
        },
        (position) => {
          if (AppState.currentState === "active")
            void publishOutingPosition(position);
        },
      );
    return { background };
  } catch (error) {
    await stopOutingSharing();
    throw error;
  }
}
/** Called on auth changes as well as foreground; sharing never crosses account boundaries. */
export async function reconcileOutingSharing(userId: string | null) {
  const session = await sharingSession();
  if (!session) return;
  if (
    session.userId !== userId ||
    session.until <= Date.now() ||
    (!session.background && !foreground)
  ) {
    await stopOutingSharing();
    return;
  }
  try {
    const outing = await getOuting(session.eventId);
    if (
      !["live", "upcoming"].includes(outing.event.status) ||
      outing.people.find((p) => p.user_id === userId)?.response !== "yes"
    )
      await stopOutingSharing();
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : String((error as { message?: unknown })?.message ?? "");
    if (/Join this outing|Outing not found/.test(message))
      await stopOutingSharing();
  }
}
