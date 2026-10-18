import { useEffect, useRef, useState } from "react";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useIsFocused } from "@react-navigation/native";
import {
  ActivityIndicator,
  AppState,
  Modal,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { IconButton, WiggleIcon } from "../components/Motion";
import { OutingOverview } from "../components/OutingOverview";
import {
  EventSectionTabs,
  type EventSectionOption,
} from "../components/EventSectionTabs";
import { NativeActionSheet } from "../components/NativeActionSheet";
import { LoadFailure } from "../components/LoadFailure";
import { InlineEventGallery } from "../components/InlineEventGallery";
import { OutingChat } from "../components/OutingChat";
import { OutingLocationTab } from "../components/OutingLocationTab";
import {
  getOuting,
  updateOuting,
  type OutingSnapshot,
  type OutingTab,
} from "../lib/outings";
import { sharingSession, stopOutingSharing } from "../lib/outingLocation";
import { createCoalescedRefresh } from "../lib/refresh";
import { supabase } from "../lib/supabase";
import {
  getEventPhotos,
  uploadEventPhoto,
  type EventPhoto,
} from "../lib/gallery";
import { createInviteUrl, getEventInvites } from "../lib/invites";
import { leaveEvent } from "../lib/events";
import { AppAlert } from "../lib/dialogs";
import { errorText } from "../lib/errors";
import { goBackSafely, goHomeSafely } from "../navigation/actions";
import type { RootStackParamList } from "../navigation/types";
import { colors, fonts } from "../theme";
import { MiniCalendar, TimePicker } from "./CreateEventScreen";
type Props = NativeStackScreenProps<RootStackParamList, "EventDetails">;
const tabs: EventSectionOption<OutingTab>[] = [
  { value: "overview", label: "Overview", icon: "grid-outline" },
  { value: "location", label: "Location", icon: "location-outline" },
  { value: "chat", label: "Chat", icon: "chatbubble-outline" },
  { value: "photos", label: "Photos", icon: "images-outline" },
];
const actionKey = () =>
  `outing-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export function OutingScreen({ navigation, route }: Props) {
  const focused = useIsFocused();
  const [overviewHeight, setOverviewHeight] = useState(0);
  const eventId = route.params.eventId;
  const [snapshot, setSnapshot] = useState<OutingSnapshot | null>(null);
  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [tab, setTab] = useState<OutingTab>(
    route.params.outingTab ??
      (route.params.openTab === "gallery" ? "photos" : "overview"),
  );
  const [failed, setFailed] = useState(false);
  const previousTab = useRef(tab);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState<"bring" | "shopping" | null>(null);
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [cost, setCost] = useState("");
  const [editing, setEditing] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [description, setDescription] = useState("");
  const [meetingDate, setMeetingDate] = useState(() => new Date());
  const [uploadProgress, setUploadProgress] = useState("");
  const alive = useRef(true);
  const lock = useRef(false);
  const refresh = useRef<ReturnType<typeof createCoalescedRefresh> | null>(
    null,
  );
  const addKey = useRef<string | null>(null);
  useEffect(() => {
    if (route.params.outingTab) setTab(route.params.outingTab);
    else if (route.params.openTab === "gallery") setTab("photos");
  }, [
    route.params.outingTab,
    route.params.galleryRefreshKey,
    route.params.openTab,
  ]);
  useEffect(() => {
    alive.current = true;
    setFailed(false);
    const loader = createCoalescedRefresh(async () => {
      try {
        const value = await getOuting(eventId);
        if (alive.current) {
          setSnapshot(value);
          setFailed(false);
        }
      } catch (cause) {
        if (alive.current) {
          setFailed(true);
          setError(errorText(cause));
        }
      }
    }, 300);
    refresh.current = loader;
    void loader.run();
    let channel = supabase?.channel("outing-plan-" + eventId);
    for (const table of [
      "outing_details",
      "outing_rsvps",
      "outing_items",
      "outing_messages",
      "event_photos",
      "event_people",
      "events",
    ])
      channel = channel?.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: (table === "events" ? "id" : "event_id") + "=eq." + eventId,
        },
        () => loader.schedule(),
      );
    channel?.subscribe();
    const focus = navigation.addListener("focus", () => loader.schedule());
    const state = AppState.addEventListener("change", (value) => {
      if (value === "active") loader.schedule();
    });
    const poll = setInterval(() => {
      if (AppState.currentState === "active") loader.schedule();
    }, 30000);
    return () => {
      alive.current = false;
      loader.cancelPending();
      focus();
      state.remove();
      clearInterval(poll);
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [eventId, navigation, attempt]);
  useEffect(() => {
    if (tab !== "photos" || !focused) return;
    let active = true;
    const loader = createCoalescedRefresh(async () => {
      try {
        const rows = await getEventPhotos(eventId, 18);
        if (active) setPhotos(rows);
      } catch (cause) {
        if (active) setError(errorText(cause));
      }
    }, 350);
    void loader.run();
    const channel = supabase
      ?.channel("outing-photos-" + eventId)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "event_photos",
          filter: "event_id=eq." + eventId,
        },
        () => loader.schedule(),
      )
      .subscribe();
    const poll = setInterval(() => {
      if (AppState.currentState === "active") loader.schedule();
    }, 30000);
    return () => {
      active = false;
      loader.cancelPending();
      clearInterval(poll);
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [eventId, tab, route.params.galleryRefreshKey, focused]);
  const run = async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await task();
      refresh.current?.schedule();
    } catch (cause) {
      if (alive.current) setError(errorText(cause));
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  };
  const mutate = (operation: string, payload: Record<string, unknown>) =>
    run(async () => {
      await updateOuting(eventId, operation, payload);
    });
  const stopMine = async () => {
    if ((await sharingSession())?.eventId === eventId)
      await stopOutingSharing();
  };
  const invite = () =>
    run(async () => {
      const invites = await getEventInvites(eventId);
      const token = invites.find((i) => i.role === "guest")?.token;
      if (!token) throw Error("The invitation link is unavailable. Try again.");
      await Share.share({
        message: `Join ${snapshot?.event.title} on DRINK2 Outings\n${createInviteUrl(token, "guest")}`,
      });
    });
  const finish = () =>
    AppAlert.alert(
      "Finish this outing?",
      "Live location sharing stops and your outing recap becomes available.",
      [
        { text: "Keep open", style: "cancel" },
        {
          text: "Finish outing",
          onPress: () =>
            void run(async () => {
              await updateOuting(eventId, "finish");
              await stopMine();
              navigation.replace("EventWrapped", { eventId });
            }),
        },
      ],
    );
  const leave = () =>
    AppAlert.alert(
      "Leave outing?",
      "You will leave the group and stop sharing your location.",
      [
        { text: "Stay", style: "cancel" },
        {
          text: "Leave",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              await leaveEvent(eventId);
              await stopMine();
              goHomeSafely(navigation);
            }),
        },
      ],
    );
  const upload = () =>
    run(async () => {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: 10,
        quality: 0.9,
        exif: true,
      });
      if (picked.canceled) return;
      let done = 0;
      try {
        for (const asset of picked.assets) {
          if (alive.current)
            setUploadProgress(
              `Uploading ${done + 1} of ${picked.assets.length}`,
            );
          const converted = await ImageManipulator.manipulateAsync(
            asset.uri,
            [{ resize: { width: Math.min(asset.width || 2400, 2400) } }],
            { compress: 0.9, format: ImageManipulator.SaveFormat.JPEG },
          );
          await uploadEventPhoto(eventId, converted.uri);
          done++;
        }
      } catch (cause) {
        throw Error(
          `${done} photo${done === 1 ? "" : "s"} uploaded. ${errorText(cause)}`,
        );
      } finally {
        if (alive.current) {
          setUploadProgress("");
          try {
            const rows = await getEventPhotos(eventId, 18);
            if (alive.current) setPhotos(rows);
          } catch (cause) {
            if (alive.current)
              setError((current) => current || errorText(cause));
          }
        }
      }
    });
  if (!snapshot)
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
  const {
    event,
    people,
    items,
    user_id: userId,
    can_manage: manage,
  } = snapshot;
  const active = ["live", "upcoming"].includes(event.status);
  const openEdit = () => {
    const at = new Date(event.starts_at);
    setDescription(snapshot.details.description);
    setMeetingDate(at);
    setEditing(true);
    setError("");
  };
  const addItem = () =>
    run(async () => {
      if (!name.trim()) throw Error("Give this item a name.");
      if (cost && (!Number.isFinite(Number(cost)) || Number(cost) < 0))
        throw Error("Enter a valid cost.");
      addKey.current ??= actionKey();
      await updateOuting(
        eventId,
        "item-add",
        {
          kind: adding,
          name: name.trim(),
          quantity: quantity.trim(),
          cost: adding === "shopping" && cost ? Number(cost) : null,
        },
        addKey.current,
      );
      if (alive.current) {
        setAdding(null);
        setName("");
        setQuantity("");
        setCost("");
        addKey.current = null;
      }
    });
  const changeTab = (value: OutingTab) => {
    previousTab.current = tab;
    setTab(value);
    navigation.setParams({ outingTab: value });
  };
  const openAdd = (kind: "bring" | "shopping") => {
    setAdding(kind);
    setName("");
    setQuantity("");
    setCost("");
    setError("");
    addKey.current = null;
  };
  const sharePlan = () =>
    void run(async () => {
      await Share.share({
        message: [
          event.title,
          new Date(event.starts_at).toLocaleString("en-NZ", {
            weekday: "long",
            day: "numeric",
            month: "long",
            hour: "numeric",
            minute: "2-digit",
          }),
          snapshot.details.place_name,
          snapshot.details.description,
          ...(["bring", "shopping"] as const).flatMap((kind) => {
            const rows = items.filter((i) => i.kind === kind && !i.done);
            return rows.length
              ? [
                  "",
                  kind === "bring" ? "Bring along" : "Shopping",
                  ...rows.map(
                    (i) =>
                      "• " + i.name + (i.quantity ? " · " + i.quantity : ""),
                  ),
                ]
              : [];
          }),
        ]
          .filter(Boolean)
          .join("\n"),
      });
    });
  const pageHeader = (
    <View style={s.eventTop}>
      <View style={s.header}>
        <IconButton
          name="arrow-back"
          color={colors.ink}
          accessibilityLabel="Back"
          onPress={() => goBackSafely(navigation)}
          style={s.icon}
        />
        <Text numberOfLines={1} style={s.headerLabel}>
          OUTING
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {manage && active ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Invite people"
              disabled={busy}
              onPress={() => void invite()}
              style={s.invite}
            >
              <WiggleIcon
                name="person-add-outline"
                size={16}
                color={colors.ink}
              />
              <Text style={s.inviteText}>Invite</Text>
            </Pressable>
          ) : null}
          <IconButton
            name="ellipsis-horizontal"
            color={colors.ink}
            accessibilityLabel="Outing options"
            onPress={() => setOptionsOpen(true)}
            style={s.icon}
          />
        </View>
      </View>
      <View style={s.eventHead}>
        <Text style={s.eventMeta}>
          {active
            ? new Date(event.starts_at).toLocaleDateString("en-NZ", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })
            : "Completed outing"}
        </Text>
        <Text accessibilityRole="header" numberOfLines={1} style={s.eventTitle}>
          {event.title}
        </Text>
      </View>
      <View style={s.eventBody}>
        <EventSectionTabs
          options={tabs.map((option) =>
            option.value === "chat" &&
            tab !== "chat" &&
            snapshot.stats.unread_messages
              ? {
                  ...option,
                  label:
                    "Chat · " + Math.min(snapshot.stats.unread_messages, 99),
                }
              : option,
          )}
          value={tab}
          fromValue={previousTab.current}
          onChange={changeTab}
        />
      </View>
    </View>
  );
  return (
    <KeyboardAvoidingView
      style={s.screen}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      <SafeAreaView style={s.screen} edges={["top", "bottom"]}>
        <NativeActionSheet
          visible={optionsOpen}
          title={event.title}
          onClose={() => setOptionsOpen(false)}
          actions={[
            ...(manage && active
              ? [
                  {
                    label: "Invite people",
                    icon: "person-add-outline" as const,
                    onPress: () => void invite(),
                  },
                ]
              : []),
            ...(manage && active
              ? [
                  {
                    label: "Edit plan",
                    icon: "create-outline" as const,
                    onPress: openEdit,
                  },
                ]
              : []),
            {
              label: "Share plan",
              detail: "Time, meeting point and outstanding list items",
              icon: "share-outline" as const,
              onPress: sharePlan,
            },
            ...(!active
              ? [
                  {
                    label: "View outing recap",
                    icon: "sparkles-outline" as const,
                    onPress: () =>
                      navigation.navigate("EventWrapped", { eventId }),
                  },
                ]
              : []),
            ...(active
              ? [
                  {
                    label: manage ? "Finish outing" : "Leave outing",
                    icon: manage
                      ? ("checkmark-circle-outline" as const)
                      : ("exit-outline" as const),
                    destructive: !manage,
                    onPress: manage ? finish : leave,
                  },
                ]
              : []),
          ]}
        />
        {error && !adding && !editing ? (
          <Pressable onPress={() => setError("")} style={s.errorWrap}>
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          </Pressable>
        ) : null}
        <View style={s.tabContent}>
          {tab === "chat" ? (
            <OutingChat
              header={pageHeader}
              eventId={eventId}
              userId={userId}
              people={people}
              canManage={manage}
              readOnly={!active}
              focused={focused}
            />
          ) : tab === "location" ? (
            <OutingLocationTab
              header={pageHeader}
              snapshot={snapshot}
              onChange={() => refresh.current?.schedule()}
            />
          ) : tab === "photos" ? (
            <ScrollView>
              {pageHeader}
              <View style={s.content}>
                {uploadProgress ? (
                  <Text style={s.small}>{uploadProgress}</Text>
                ) : null}
                <InlineEventGallery
                  eventId={eventId}
                  title={event.title}
                  initialPhotos={photos}
                  userId={userId}
                  manage={manage}
                  canUpload={active && !busy}
                  onUpload={() => void upload()}
                  onCamera={() =>
                    navigation.navigate("EventCamera", { eventId })
                  }
                />
              </View>
            </ScrollView>
          ) : (
            <ScrollView
              contentContainerStyle={{ minHeight: overviewHeight }}
              onContentSizeChange={(_width, height) =>
                setOverviewHeight((previous) => Math.max(previous, height))
              }
              refreshControl={
                <RefreshControl
                  refreshing={false}
                  onRefresh={() => refresh.current?.schedule()}
                />
              }
              keyboardShouldPersistTaps="handled"
            >
              {pageHeader}
              <View style={s.content}>
                <OutingOverview
                  snapshot={snapshot}
                  busy={busy}
                  onResponse={(response) =>
                    void run(async () => {
                      await updateOuting(eventId, "rsvp", { response });
                      if (response !== "yes") await stopMine();
                    })
                  }
                  onLocation={() => changeTab("location")}
                  onEdit={openEdit}
                  onProfile={(profileId) =>
                    navigation.navigate("Profile", { profileId })
                  }
                  onRecap={() =>
                    navigation.navigate("EventWrapped", { eventId })
                  }
                  onAdd={openAdd}
                  onUpdate={(id, update) =>
                    void mutate("item-update", { id, ...update })
                  }
                  onDelete={(id) =>
                    AppAlert.alert(
                      "Remove item?",
                      "This removes it from the list for everyone.",
                      [
                        { text: "Keep", style: "cancel" },
                        {
                          text: "Remove",
                          style: "destructive",
                          onPress: () => void mutate("item-delete", { id }),
                        },
                      ],
                    )
                  }
                />
              </View>
            </ScrollView>
          )}
        </View>
        <Modal
          transparent
          visible={Boolean(adding) || editing}
          animationType="fade"
          onRequestClose={() => {
            if (!busy) {
              setAdding(null);
              setEditing(false);
            }
          }}
        >
          <KeyboardAvoidingView
            style={s.shield}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss editor"
              style={StyleSheet.absoluteFill}
              onPress={() => {
                if (!busy) {
                  setEditing(false);
                  setAdding(null);
                }
              }}
            />
            <View style={s.sheet}>
              <View style={s.sectionRow}>
                <Text style={s.section}>
                  {editing
                    ? "Edit plan"
                    : adding === "bring"
                      ? "Bring something"
                      : "Add to shopping"}
                </Text>
                <IconButton
                  name="close"
                  color={colors.ink}
                  accessibilityLabel="Close"
                  style={s.icon}
                  onPress={() => {
                    if (!busy) {
                      setAdding(null);
                      setEditing(false);
                    }
                  }}
                />
              </View>
              <ScrollView
                style={{ flexShrink: 1 }}
                keyboardShouldPersistTaps="handled"
              >
                {editing ? (
                  <>
                    <Text style={s.small}>Meeting time · your local time</Text>
                    <MiniCalendar
                      selected={meetingDate}
                      onSelect={setMeetingDate}
                    />
                    <TimePicker
                      selected={meetingDate}
                      onChange={setMeetingDate}
                    />
                    <TextInput
                      accessibilityLabel="Outing plan"
                      value={description}
                      onChangeText={setDescription}
                      placeholder="The plan, useful details, what to expect…"
                      multiline
                      maxLength={2000}
                      style={[s.input, { minHeight: 100 }]}
                    />
                  </>
                ) : (
                  <>
                    <TextInput
                      accessibilityLabel="Item name"
                      value={name}
                      onChangeText={(value) => {
                        setName(value);
                        addKey.current = null;
                      }}
                      placeholder="What do we need?"
                      maxLength={120}
                      style={s.input}
                    />
                    <TextInput
                      accessibilityLabel="Quantity"
                      value={quantity}
                      onChangeText={(value) => {
                        setQuantity(value);
                        addKey.current = null;
                      }}
                      placeholder="Quantity · optional"
                      maxLength={40}
                      style={s.input}
                    />
                    {adding === "shopping" ? (
                      <TextInput
                        accessibilityLabel="Estimated cost"
                        value={cost}
                        onChangeText={(value) => {
                          setCost(value);
                          addKey.current = null;
                        }}
                        placeholder="Estimated cost · optional"
                        keyboardType="decimal-pad"
                        maxLength={9}
                        style={s.input}
                      />
                    ) : null}
                  </>
                )}
                {error ? (
                  <Text accessibilityRole="alert" style={s.error}>
                    {error}
                  </Text>
                ) : null}
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() =>
                  editing
                    ? void run(async () => {
                        const startsAt = meetingDate.toISOString();
                        await updateOuting(eventId, "details", {
                          ...snapshot.details,
                          description,
                          starts_at: startsAt,
                        });
                        if (alive.current) setEditing(false);
                      })
                    : void addItem()
                }
                style={s.primary}
              >
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={s.primaryText}>
                    {editing ? "Save plan" : "Add item"}
                  </Text>
                )}
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}
const s = StyleSheet.create({
  headerLabel: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 9,
    letterSpacing: 1.6,
    color: colors.muted,
    marginLeft: 9,
  },
  invite: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 7,
  },
  inviteText: { fontFamily: fonts.medium, fontSize: 11, color: colors.ink },
  eventTop: { backgroundColor: colors.surface },
  eventBody: {
    backgroundColor: colors.canvas,
    paddingTop: 15,
    paddingBottom: 8,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
  },
  tabContent: { flex: 1, minHeight: 0, backgroundColor: colors.canvas },
  eventHead: { paddingHorizontal: 23, paddingTop: 15, paddingBottom: 19 },
  eventMeta: {
    fontFamily: fonts.medium,
    fontSize: 8,
    color: colors.muted,
    marginBottom: 8,
  },
  eventTitle: {
    fontFamily: fonts.medium,
    fontSize: 28,
    lineHeight: 34,
    letterSpacing: -1.2,
    color: colors.ink,
  },
  albumMeta: {
    fontFamily: fonts.regular,
    fontSize: 10,
    color: colors.muted,
    marginBottom: 4,
  },
  screen: { flex: 1, backgroundColor: colors.surface },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.canvas,
  },
  header: {
    height: 58,
    paddingHorizontal: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  icon: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  content: { padding: 23, paddingBottom: 40 },
  small: {
    fontFamily: fonts.regular,
    fontSize: 9,
    lineHeight: 16,
    color: colors.muted,
  },
  section: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    color: colors.ink,
    marginTop: 0,
    marginBottom: 12,
  },
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  primary: {
    height: 53,
    borderRadius: 18,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 20,
  },
  primaryText: { fontFamily: fonts.semibold, fontSize: 12, color: "#fff" },
  shield: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,.25)",
    justifyContent: "center",
    padding: 23,
  },
  sheet: {
    borderRadius: 25,
    backgroundColor: colors.canvas,
    padding: 23,
    maxHeight: "90%",
  },
  input: {
    minHeight: 53,
    borderBottomWidth: 1,
    borderColor: colors.line,
    fontFamily: fonts.medium,
    fontSize: 12,
    color: colors.ink,
    paddingVertical: 15,
  },
  errorWrap: { paddingHorizontal: 23, paddingVertical: 8 },
  error: {
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 18,
    color: "#A3453D",
    marginTop: 8,
  },
});
