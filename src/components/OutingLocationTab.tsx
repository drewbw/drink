import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from "react-native";
import * as Location from "expo-location";
import { OutingMap } from "./OutingMap";
import { ProfileAvatar } from "./ProfileAvatar";
import { WiggleIcon } from "./Motion";
import { LiquidSegmentedControl } from "./LiquidSegmentedControl";
import { AppAlert } from "../lib/dialogs";
import {
  getOutingLocations,
  locationIsFresh,
  outingArrival,
  updateOuting,
  type OutingLocation,
  type OutingSnapshot,
  type TravelMode,
} from "../lib/outings";
import {
  sharingSession,
  startOutingSharing,
  stopOutingSharing,
} from "../lib/outingLocation";
import { createCoalescedRefresh } from "../lib/refresh";
import { supabase } from "../lib/supabase";
import { errorText } from "../lib/errors";
import { colors, fonts } from "../theme";
export function OutingLocationTab({
  snapshot,
  onChange,
  header,
}: {
  snapshot: OutingSnapshot;
  onChange: () => void;
  header?: ReactNode;
}) {
  const [locations, setLocations] = useState<OutingLocation[]>([]);
  const { height: screenHeight } = useWindowDimensions();
  const [sharing, setSharing] = useState(false);
  const [background, setBackground] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [mode, setMode] = useState<TravelMode>("driving");
  const [place, setPlace] = useState(snapshot.details.place_name);
  const [point, setPoint] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  const { event, details, people, user_id: userId } = snapshot;
  const active = ["upcoming", "live"].includes(event.status);
  const going = people.filter((p) => p.response === "yes");
  const mine = going.some((p) => p.user_id === userId);
  useEffect(() => {
    setPlace(details.place_name);
    setPoint(null);
  }, [details.updated_at]);
  useEffect(() => {
    alive.current = true;
    const refresh = createCoalescedRefresh(async () => {
      try {
        const [rows, session] = await Promise.all([
          getOutingLocations(event.id),
          sharingSession(),
        ]);
        if (alive.current) {
          setLocations(rows.filter((row) => locationIsFresh(row)));
          setSharing(session?.eventId === event.id);
          setBackground(Boolean(session?.background));
          if (session?.eventId === event.id) setMode(session.mode);
        }
      } catch (cause) {
        if (alive.current) setError(errorText(cause));
      }
    }, 350);
    void refresh.run();
    const poll = setInterval(() => {
      if (AppState.currentState === "active") refresh.schedule();
    }, 15_000);
    const channel = supabase
      ?.channel("outing-map-" + event.id)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "outing_locations",
          filter: "event_id=eq." + event.id,
        },
        () => refresh.schedule(),
      )
      .subscribe();
    return () => {
      alive.current = false;
      clearInterval(poll);
      refresh.cancelPending();
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [event.id]);
  const run = async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (cause) {
      if (alive.current) setError(errorText(cause));
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const begin = () =>
    AppAlert.alert(
      "Allow live location?",
      "Your outing members can see your live position, including in the background. Google Maps displays the map. Your coordinates and meeting point are sent to FOSSGIS/OpenStreetMap to estimate travel time. Sharing stops after 12 hours, when you stop it, or when the outing ends.",
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Allow location",
          onPress: () =>
            void run(async () => {
              const result = await startOutingSharing(event.id, mode);
              if (alive.current) {
                setSharing(true);
                setBackground(result.background);
                if (!result.background)
                  setError(
                    "Background sharing is unavailable or was not allowed. Location is shared only while this app is open.",
                  );
              }
            }),
        },
      ],
    );
  const currentSpot = () =>
    run(async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted)
        throw Error("Allow location to use your current spot.");
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      if (alive.current)
        setPoint({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        });
    });
  const findPlace = () =>
    run(async () => {
      if (!place.trim()) throw Error("Enter an address or place name.");
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted)
        throw Error(
          "Location permission is needed to search places on this phone.",
        );
      const results = await Location.geocodeAsync(place.trim());
      if (!results.length)
        throw Error(
          "No match found. Try a fuller address or hold the map to drop a pin.",
        );
      if (alive.current)
        setPoint({
          latitude: results[0].latitude,
          longitude: results[0].longitude,
        });
    });
  const savePlace = () =>
    run(async () => {
      await updateOuting(event.id, "details", {
        ...details,
        place_name: place.trim(),
        latitude: point?.latitude ?? details.latitude,
        longitude: point?.longitude ?? details.longitude,
      });
      onChange();
      if (alive.current) setEditing(false);
    });
  const destination =
    point ??
    (details.latitude !== null && details.longitude !== null
      ? { latitude: details.latitude, longitude: details.longitude }
      : null);
  const navigate = () => {
    if (!destination) return;
    void Linking.openURL(
      `https://www.google.com/maps/dir/?api=1&destination=${destination.latitude},${destination.longitude}&travelmode=${mode === "cycling" ? "bicycling" : mode}`,
    ).catch((cause) => setError(errorText(cause)));
  };
  const shared = going.filter((person) =>
    locations.some(
      (row) => row.user_id === person.user_id && locationIsFresh(row),
    ),
  ).length;
  return (
    <ScrollView
      contentContainerStyle={{ paddingBottom: 35 }}
      keyboardShouldPersistTaps="handled"
    >
      {header}
      <View style={s.content}>
        <View style={s.meetingHead}>
          <View style={{ flex: 1 }}>
            <Text style={s.label}>Meeting point</Text>
            <Text accessibilityRole="header" style={s.placeTitle}>
              {details.place_name || "No meeting point yet"}
            </Text>
            <Text style={s.caption}>
              Meet at{" "}
              {new Date(event.starts_at).toLocaleTimeString("en-NZ", {
                hour: "numeric",
                minute: "2-digit",
              })}
            </Text>
          </View>
          {snapshot.can_manage && active ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                editing ? "Cancel meeting point edit" : "Edit meeting point"
              }
              onPress={() => {
                setEditing(!editing);
                setPoint(null);
                setPlace(details.place_name);
              }}
              style={s.textAction}
            >
              <Text style={s.actionText}>{editing ? "Cancel" : "Edit"}</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={s.map}>
          <OutingMap
            height={Math.max(210, Math.min(290, screenHeight * 0.34))}
            details={{
              ...details,
              latitude: destination?.latitude ?? null,
              longitude: destination?.longitude ?? null,
            }}
            people={going}
            locations={locations}
            editable={snapshot.can_manage && active && editing}
            onChoose={(latitude, longitude) =>
              setPoint({ latitude, longitude })
            }
          />
        </View>
        {editing ? (
          <View style={s.editor}>
            <Text style={s.caption}>
              Search an address, use your location, or hold the map to place a
              pin.
            </Text>
            <View style={s.search}>
              <TextInput
                accessibilityLabel="Meeting place or address"
                value={place}
                onChangeText={setPlace}
                placeholder="Place or address"
                placeholderTextColor={colors.faint}
                style={s.input}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Find meeting place"
                disabled={busy}
                onPress={() => void findPlace()}
                style={s.circle}
              >
                <WiggleIcon
                  name="search-outline"
                  size={19}
                  color={colors.ink}
                />
              </Pressable>
            </View>
            <View style={s.editorActions}>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => void currentSpot()}
                style={s.textAction}
              >
                <WiggleIcon
                  name="locate-outline"
                  size={15}
                  color={colors.muted}
                />
                <Text style={s.actionText}>Use my location</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busy || (!point && place === details.place_name)}
                onPress={() => void savePlace()}
                style={[
                  s.save,
                  !point && place === details.place_name && { opacity: 0.4 },
                ]}
              >
                <Text style={s.saveText}>Save place</Text>
              </Pressable>
            </View>
          </View>
        ) : destination ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Get directions"
            onPress={navigate}
            style={s.directions}
          >
            <WiggleIcon name="navigate-outline" size={17} color={colors.ink} />
            <Text style={s.directionText}>Get directions</Text>
            <WiggleIcon
              name="arrow-up-right-box-outline"
              size={14}
              color={colors.muted}
            />
          </Pressable>
        ) : (
          <Text style={s.emptyNote}>
            {snapshot.can_manage
              ? "Add a meeting point to enable directions and arrival estimates."
              : "Your organizer hasn’t set a meeting point yet."}
          </Text>
        )}
        {error ? (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        ) : null}
        {active ? (
          <View style={s.sharingBlock}>
            <View style={s.sectionHead}>
              <Text style={s.sectionTitle}>Your live location</Text>
              <View style={s.status}>
                <View
                  style={[
                    s.dot,
                    { backgroundColor: sharing ? "#729E7B" : "#D3D4CE" },
                  ]}
                />
                <Text style={s.caption}>{sharing ? "Sharing" : "Off"}</Text>
              </View>
            </View>
            {!sharing ? (
              <LiquidSegmentedControl
                accessibilityLabel="Travel mode"
                options={[
                  { value: "driving", label: "Drive", icon: "car-outline" },
                  { value: "walking", label: "Walk", icon: "walk-outline" },
                  { value: "cycling", label: "Cycle", icon: "bicycle-outline" },
                ]}
                value={mode}
                onChange={setMode}
                disabled={busy}
                height={37}
                radius={12}
                fontSize={10}
                iconSize={14}
                thumbColor={colors.canvas}
                activeColor={colors.ink}
              />
            ) : (
              <Text style={s.caption}>
                {mode === "driving"
                  ? "Driving"
                  : mode === "walking"
                    ? "Walking"
                    : "Cycling"}{" "}
                ·{" "}
                {background
                  ? "Updates in the background"
                  : "Updates while this app is open"}
              </Text>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                sharing ? "Stop sharing location" : "Share my live location"
              }
              accessibilityState={{
                busy,
                disabled: busy || (!mine && !sharing),
              }}
              disabled={busy || (!mine && !sharing)}
              onPress={() =>
                sharing
                  ? void run(async () => {
                      await stopOutingSharing();
                      setSharing(false);
                      setLocations((rows) =>
                        rows.filter((row) => row.user_id !== userId),
                      );
                    })
                  : begin()
              }
              style={[
                s.share,
                sharing && s.stop,
                !mine && !sharing && { opacity: 0.4 },
              ]}
            >
              {busy ? (
                <ActivityIndicator
                  color={sharing ? colors.ink : colors.inverse}
                />
              ) : (
                <>
                  <WiggleIcon
                    name={sharing ? "stop-circle-outline" : "location-outline"}
                    size={17}
                    color={sharing ? colors.ink : colors.inverse}
                  />
                  <Text style={[s.shareText, sharing && { color: colors.ink }]}>
                    {sharing ? "Stop sharing" : "Share location"}
                  </Text>
                </>
              )}
            </Pressable>
          </View>
        ) : null}
        <View style={s.sectionHead}>
          <Text style={s.sectionTitle}>On the way</Text>
          <Text style={s.caption}>
            {shared} of {going.length} sharing
          </Text>
        </View>
        {going.length ? (
          going.map((person) => {
            const position = locations.find(
              (row) => row.user_id === person.user_id && locationIsFresh(row),
            );
            const arrival = outingArrival(position, details.updated_at);
            const atPoint = Boolean(
              position && arrival && position.eta_seconds === 0,
            );
            const late = Boolean(
              arrival &&
                !atPoint &&
                arrival.getTime() > Date.parse(event.starts_at) + 60000,
            );
            const minutes = arrival
              ? Math.max(1, Math.ceil((arrival.getTime() - Date.now()) / 60000))
              : null;
            return (
              <View key={person.id} style={s.person}>
                <ProfileAvatar
                  name={person.name}
                  uri={person.avatar_url}
                  size={34}
                />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={s.personName}>
                    {person.name}
                    {person.user_id === userId ? " · You" : ""}
                  </Text>
                  <Text style={s.caption}>
                    {position
                      ? "Updated " +
                        (Date.now() - Date.parse(position.recorded_at) < 60000
                          ? "just now"
                          : Math.floor(
                              (Date.now() - Date.parse(position.recorded_at)) /
                                60000,
                            ) + "m ago")
                      : "Not sharing location"}
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end", gap: 3 }}>
                  <Text style={[s.eta, late && s.late]}>
                    {atPoint
                      ? "Arrived"
                      : minutes
                        ? minutes + " min"
                        : position
                          ? "—"
                          : ""}
                  </Text>
                  {arrival && !atPoint ? (
                    <Text style={[s.caption, late && s.late]}>
                      {late ? "Late · " : "Arrives "}
                      {arrival.toLocaleTimeString("en-NZ", {
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </Text>
                  ) : position && !arrival ? (
                    <Text style={s.caption}>ETA unavailable</Text>
                  ) : null}
                </View>
              </View>
            );
          })
        ) : (
          <Text style={s.emptyNote}>
            People who RSVP Coming will appear here.
          </Text>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: privacyOpen }}
          onPress={() => setPrivacyOpen(!privacyOpen)}
          style={s.privacyToggle}
        >
          <WiggleIcon
            name="shield-checkmark-outline"
            size={14}
            color={colors.muted}
          />
          <Text style={s.caption}>Location & privacy</Text>
          <WiggleIcon
            name={privacyOpen ? "chevron-up" : "chevron-down"}
            size={12}
            color={colors.muted}
          />
        </Pressable>
        {privacyOpen ? (
          <Text style={s.privacyDetails}>
            Sharing is optional and stops after 12 hours or when the outing
            ends. Positions disappear after three minutes without an update.
            Road estimates use OpenStreetMap/FOSSGIS and exclude live traffic.
          </Text>
        ) : null}
        <Pressable
          accessibilityRole="link"
          onPress={() =>
            void Linking.openURL(
              "https://www.openstreetmap.org/fixthemap",
            ).catch(() => undefined)
          }
          style={s.credit}
        >
          <Text style={s.creditText}>
            © OpenStreetMap contributors · Fix the map
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
const s = StyleSheet.create({
  content: { padding: 24, paddingTop: 23, paddingBottom: 35 },
  meetingHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginBottom: 17,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.muted,
    marginBottom: 6,
  },
  placeTitle: {
    fontFamily: fonts.semibold,
    fontSize: 17,
    lineHeight: 23,
    letterSpacing: -0.4,
    color: colors.ink,
    marginBottom: 5,
  },
  caption: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 16,
    color: colors.muted,
  },
  textAction: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  actionText: { fontFamily: fonts.medium, fontSize: 11, color: colors.muted },
  map: {
    overflow: "hidden",
    borderRadius: 17,
    backgroundColor: colors.surface,
  },
  directions: {
    flexDirection: "row",
    gap: 9,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 13,
    marginTop: 12,
  },
  directionText: { fontFamily: fonts.medium, fontSize: 11, color: colors.ink },
  editor: { marginTop: 15 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderColor: colors.line,
    marginTop: 7,
  },
  input: {
    flex: 1,
    minHeight: 50,
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.ink,
  },
  circle: {
    width: 40,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  editorActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 9,
  },
  save: {
    backgroundColor: colors.ink,
    paddingHorizontal: 16,
    minHeight: 38,
    justifyContent: "center",
    borderRadius: 11,
  },
  saveText: { fontFamily: fonts.medium, fontSize: 11, color: colors.inverse },
  sharingBlock: {
    marginTop: 26,
    marginBottom: 27,
    paddingBottom: 24,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 13,
    gap: 10,
  },
  sectionTitle: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    letterSpacing: -0.2,
    color: colors.ink,
  },
  status: { flexDirection: "row", alignItems: "center", gap: 5 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  share: {
    minHeight: 46,
    marginTop: 13,
    borderRadius: 13,
    backgroundColor: colors.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  stop: {
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.line,
  },
  shareText: { fontFamily: fonts.medium, fontSize: 11, color: colors.inverse },
  privacyHint: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 15,
    color: colors.muted,
    textAlign: "center",
    marginTop: 9,
  },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    minHeight: 70,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  personName: { fontFamily: fonts.medium, fontSize: 12, color: colors.ink },
  eta: { fontFamily: fonts.semibold, fontSize: 14, color: colors.ink },
  late: { color: "#A56358" },
  privacyToggle: {
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    minHeight: 47,
    marginTop: 15,
  },
  privacyDetails: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 18,
    color: colors.muted,
    paddingBottom: 12,
  },
  credit: { paddingVertical: 7 },
  creditText: { fontFamily: fonts.regular, fontSize: 8, color: colors.faint },
  emptyNote: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 19,
    color: colors.muted,
    paddingVertical: 15,
  },
  error: {
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 18,
    color: "#A3453D",
    marginTop: 12,
  },
});
