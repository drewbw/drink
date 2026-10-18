import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { captureRef } from "react-native-view-shot";
import * as MediaLibrary from "expo-media-library/legacy";
import * as Sharing from "expo-sharing";
import { IconButton } from "../components/Motion";
import { LoadFailure } from "../components/LoadFailure";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { getOuting, type OutingSnapshot } from "../lib/outings";
import { AppAlert } from "../lib/dialogs";
import { errorText } from "../lib/errors";
import { goBackSafely } from "../navigation/actions";
import type { RootStackParamList } from "../navigation/types";
import { colors, fonts } from "../theme";
export function OutingRecapScreen({
  navigation,
  route,
}: NativeStackScreenProps<RootStackParamList, "EventWrapped">) {
  const [data, setData] = useState<OutingSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const poster = useRef<View>(null);
  useEffect(() => {
    let active = true;
    setFailed(false);
    void getOuting(route.params.eventId)
      .then((value) => {
        if (active) setData(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [route.params.eventId, attempt]);
  const exportPoster = async (share: boolean) => {
    if (lock.current || !poster.current) return;
    lock.current = true;
    setBusy(true);
    try {
      const uri = await captureRef(poster, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });
      if (share) {
        if (!(await Sharing.isAvailableAsync()))
          throw Error("Sharing is unavailable on this device.");
        await Sharing.shareAsync(uri, {
          mimeType: "image/png",
          dialogTitle: "Our outing",
        });
      } else {
        if (
          Platform.OS === "ios" ||
          (Platform.OS === "android" && Number(Platform.Version) < 33)
        ) {
          const permission = await MediaLibrary.requestPermissionsAsync(
            true,
            [],
          );
          if (!permission.granted)
            throw Error("Allow DRINK2 to save your recap in Settings.");
        }
        await MediaLibrary.saveToLibraryAsync(uri);
        AppAlert.alert("Saved", "Your outing recap is in your photos.");
      }
    } catch (cause) {
      AppAlert.alert("Could not export recap", errorText(cause));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (!data)
    return failed ? (
      <LoadFailure
        onBack={() => goBackSafely(navigation)}
        onRetry={() => setAttempt((a) => a + 1)}
      />
    ) : (
      <View style={s.loading}>
        <ActivityIndicator color={colors.ink} />
      </View>
    );
  const coming = data.people.filter((p) => p.response === "yes");
  return (
    <SafeAreaView style={s.screen}>
      <View style={s.header}>
        <IconButton
          name="arrow-back"
          color={colors.ink}
          accessibilityLabel="Back"
          style={s.icon}
          onPress={() => goBackSafely(navigation)}
        />
        <Text style={s.label}>YOUR OUTING RECAP</Text>
        <View style={s.icon} />
      </View>
      <ScrollView contentContainerStyle={s.content}>
        <View ref={poster} collapsable={false} style={s.poster}>
          <Text style={s.wordmark}>
            drink2 <Text style={s.outings}>OUTINGS</Text>
          </Text>
          <Text style={s.date}>
            {new Date(data.event.starts_at).toLocaleDateString("en-NZ", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </Text>
          <Text style={s.title}>{data.event.title}</Text>
          <Text style={s.place}>
            {data.details.place_name || "Good company. Great memories."}
          </Text>
          <View style={s.avatars}>
            {coming.slice(0, 8).map((person) => (
              <ProfileAvatar
                key={person.id}
                name={person.name}
                uri={person.avatar_url}
                size={37}
              />
            ))}
          </View>
          <View style={s.stats}>
            {[
              [coming.length, "coming"],
              [data.stats.photos, "photos shared"],
              [data.stats.messages, "messages"],
              [
                `${data.stats.items_done}/${data.stats.items_total}`,
                "list items done",
              ],
            ].map(([value, label]) => (
              <View key={label} style={s.stat}>
                <Text style={s.number}>{value}</Text>
                <Text style={s.statLabel}>{label}</Text>
              </View>
            ))}
          </View>
          {data.stats.shopping_total > 0 ? (
            <Text style={s.spend}>
              ${Number(data.stats.shopping_total).toFixed(2)} on the shopping
              list
            </Text>
          ) : null}
        </View>
        <View style={s.actions}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void exportPoster(false)}
            style={s.secondary}
          >
            <Text style={s.buttonText}>Save recap</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void exportPoster(true)}
            style={s.primary}
          >
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={[s.buttonText, { color: "#fff" }]}>Share recap</Text>
            )}
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            navigation.navigate("EventDetails", {
              eventId: data.event.id,
              outingTab: "photos",
            })
          }
          style={s.album}
        >
          <Text style={s.buttonText}>Back to the shared album →</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.canvas },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 13,
    height: 60,
  },
  icon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 9,
    letterSpacing: 1.3,
    color: colors.muted,
  },
  content: { padding: 23, paddingBottom: 40 },
  poster: {
    backgroundColor: "#F7F7F3",
    borderRadius: 27,
    padding: 27,
    minHeight: 500,
  },
  wordmark: {
    fontFamily: fonts.semibold,
    fontSize: 27,
    letterSpacing: -1,
    color: colors.ink,
  },
  outings: { fontSize: 9, letterSpacing: 1.5 },
  date: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.muted,
    marginTop: 30,
  },
  title: {
    fontFamily: fonts.regular,
    fontSize: 32,
    lineHeight: 39,
    letterSpacing: -1.6,
    color: colors.ink,
    marginTop: 10,
  },
  place: {
    fontFamily: fonts.regular,
    fontSize: 11,
    lineHeight: 18,
    color: colors.muted,
    marginTop: 12,
  },
  avatars: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 25 },
  stats: { flexDirection: "row", flexWrap: "wrap", marginTop: 22 },
  stat: { width: "50%", paddingVertical: 16 },
  number: {
    fontFamily: fonts.regular,
    fontSize: 35,
    letterSpacing: -1.5,
    color: colors.ink,
  },
  statLabel: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.muted,
    marginTop: 3,
  },
  spend: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.muted,
    marginTop: 16,
  },
  actions: { flexDirection: "row", gap: 10, marginTop: 19 },
  primary: {
    flex: 1,
    minHeight: 52,
    borderRadius: 17,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  secondary: {
    flex: 1,
    minHeight: 52,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontFamily: fonts.semibold, fontSize: 11, color: colors.ink },
  album: { minHeight: 60, alignItems: "center", justifyContent: "center" },
});
