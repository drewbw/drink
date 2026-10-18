import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  Animated,
  AppState,
  Clipboard,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ViewToken,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { ProfileAvatar } from "./ProfileAvatar";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as Haptics from "expo-haptics";
import {
  getOutingChatState,
  getOutingMessages,
  updateOuting,
  type OutingChatState,
  type OutingMessage,
  type OutingPerson,
} from "../lib/outings";
import { uploadEventPhoto } from "../lib/gallery";
import { newOrderKey } from "../lib/drinks";
import { createCoalescedRefresh } from "../lib/refresh";
import { supabase } from "../lib/supabase";
import { errorText } from "../lib/errors";
import { AppAlert } from "../lib/dialogs";
import { WiggleIcon } from "./Motion";
import { useReducedMotion } from "../lib/motionPreferences";
import { colors } from "../theme";

const time = (value: string) =>
  new Date(value).toLocaleTimeString("en-NZ", {
    hour: "numeric",
    minute: "2-digit",
  });
export function outingChatDay(value: string, now = new Date()) {
  const date = new Date(value);
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  return date.toDateString() === now.toDateString()
    ? "Today"
    : date.toDateString() === yesterday.toDateString()
      ? "Yesterday"
      : date.toLocaleDateString("en-NZ", {
          weekday: "short",
          day: "numeric",
          month: "short",
        });
}
export const chronologicalMessages = (rows: OutingMessage[]) =>
  [...new Map(rows.map((row) => [row.id, row])).values()].sort(
    (a, b) =>
      a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
  );
const tapbacks = ["❤️", "👍", "👎", "😂", "‼️", "❓"];
type Attachment = { uri: string; width: number; height: number };
type Pending = {
  fingerprint: string;
  key: string;
  photo?: { id: string; signed_url: string };
  body?: string;
  attachment?: Attachment | null;
  local?: OutingMessage;
  error?: string;
  busy?: boolean;
};
// Session drafts and retry keys survive tab switches, scoped to both account and outing.
const drafts = new Map<string, string>();
const attachments = new Map<string, Attachment>();
const pending = new Map<string, Pending>();
function trimCache(cache: Map<string, unknown>) {
  while (cache.size > 100) cache.delete(cache.keys().next().value!);
}
const emptyState: OutingChatState = { reactions: [], receipts: [] };
function MessageAppearance({
  animate,
  reduced,
  children,
}: {
  animate: boolean;
  reduced: boolean;
  children: ReactNode;
}) {
  const travel = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!animate || reduced) {
      travel.setValue(1);
      opacity.setValue(1);
      return;
    }
    travel.setValue(0);
    opacity.setValue(0);
    const motion = Animated.parallel([
      Animated.spring(travel, {
        toValue: 1,
        stiffness: 280,
        damping: 22,
        mass: 0.85,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 140,
        useNativeDriver: true,
      }),
    ]);
    motion.start();
    return () => {
      motion.stop();
      travel.stopAnimation();
      opacity.stopAnimation();
    };
  }, [animate, reduced, travel, opacity]);
  return (
    <Animated.View
      style={{
        opacity,
        transform: [
          {
            translateY: travel.interpolate({
              inputRange: [0, 1],
              outputRange: [32, 0],
            }),
          },
          {
            scale: travel.interpolate({
              inputRange: [0, 1],
              outputRange: [0.94, 1],
            }),
          },
        ],
      }}
    >
      {children}
    </Animated.View>
  );
}

export function OutingChat({
  eventId,
  userId,
  people,
  canManage,
  readOnly,
  focused = true,
  header,
}: {
  eventId: string;
  userId: string;
  people: OutingPerson[];
  canManage: boolean;
  readOnly: boolean;
  focused?: boolean;
  header?: ReactNode;
}) {
  const draftKey = userId + ":" + eventId;
  const reduced = useReducedMotion();
  const focusMotion = useRef(new Animated.Value(0)).current;
  const buttonMotion = useRef(new Animated.Value(1)).current;
  const inputFocused = useRef(false);
  useEffect(
    () => () => {
      focusMotion.stopAnimation();
      buttonMotion.stopAnimation();
    },
    [focusMotion, buttonMotion],
  );
  const focusInput = (focused: boolean) => {
    if (inputFocused.current === focused) return;
    inputFocused.current = focused;
    if (focused) void Haptics.selectionAsync().catch(() => undefined);
    focusMotion.stopAnimation();
    if (reduced) focusMotion.setValue(focused ? 1 : 0);
    else
      Animated.spring(focusMotion, {
        toValue: focused ? 1 : 0,
        stiffness: 230,
        damping: 24,
        mass: 0.9,
        useNativeDriver: true,
      }).start();
    if (focused) scrollToLatest();
  };
  const pressSend = (pressed: boolean) => {
    buttonMotion.stopAnimation();
    if (reduced) buttonMotion.setValue(1);
    else
      Animated.spring(buttonMotion, {
        toValue: pressed ? 0.9 : 1,
        stiffness: 380,
        damping: 20,
        mass: 0.6,
        useNativeDriver: true,
      }).start();
  };
  const [messages, setMessages] = useState<OutingMessage[]>([]);
  const [outgoing, setOutgoing] = useState<OutingMessage | null>(
    () => pending.get(draftKey)?.local ?? null,
  );
  const rendered = useMemo(
    () =>
      outgoing &&
      !messages.some(
        (row) =>
          row.sender_id === outgoing.sender_id &&
          row.client_key === outgoing.client_key,
      )
        ? chronologicalMessages([...messages, outgoing])
        : messages,
    [messages, outgoing],
  );
  const renderedRef = useRef(rendered);
  renderedRef.current = rendered;
  const [draft, setDraft] = useState(() => drafts.get(draftKey) ?? "");
  const [attachment, setAttachment] = useState<Attachment | null>(
    () => attachments.get(draftKey) ?? null,
  );
  const [state, setState] = useState<OutingChatState>(emptyState);
  const [loading, setLoading] = useState(true);
  const [older, setOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<OutingMessage | null>(null);
  const [image, setImage] = useState<string | null>(null);
  const [readers, setReaders] = useState<string[] | null>(null);
  const [reacting, setReacting] = useState(false);
  const alive = useRef(focused);
  const lock = useRef(false);
  const sent = useRef(new Set<string>());
  const pickingLock = useRef(false);
  const paging = useRef(false);
  const hasMore = useRef(true);
  const list = useRef<FlatList<OutingMessage>>(null);
  const nearBottom = useRef(true);
  const animateScroll = useRef(false);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const initiallyPositioned = useRef(false);
  const scrollFrame = useRef<number | null>(null);
  const rowsRef = useRef(messages);
  rowsRef.current = messages;
  const scrollToLatest = useCallback(() => {
    if (!nearBottom.current || !renderedRef.current.length) return;
    if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    // Wait for the list's anchor adjustment before moving to the newest bubble.
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = null;
      if (!alive.current || !nearBottom.current) return;
      list.current?.scrollToEnd({ animated: animateScroll.current && !reducedRef.current });
      animateScroll.current = false;
      initiallyPositioned.current = true;
    });
  }, []);
  const visible = useRef<OutingMessage | null>(null);
  const visibleIds = useRef<string[]>([]);
  const acknowledged = useRef<string | null>(null);
  useEffect(() => {
    setDraft(drafts.get(draftKey) ?? "");
    setAttachment(attachments.get(draftKey) ?? null);
  }, [draftKey]);
  const updateDraft = (value: string) => {
    if (value) {
      drafts.set(draftKey, value);
      trimCache(drafts);
    } else drafts.delete(draftKey);
    setDraft(value);
  };
  const metadata = useMemo(
    () =>
      createCoalescedRefresh(async () => {
        const ids = [
          ...new Set([
            ...visibleIds.current,
            ...rowsRef.current.slice(-50).map((m) => m.id),
          ]),
        ].slice(0, 100);
        if (!ids.length || !alive.current || AppState.currentState !== "active")
          return;
        try {
          const result = await getOutingChatState(eventId, ids);
          if (alive.current)
            setState((previous) => ({
              reactions: [
                ...previous.reactions.filter(
                  (r) => !ids.includes(r.message_id),
                ),
                ...result.reactions,
              ],
              receipts: [
                ...previous.receipts.filter((r) => !ids.includes(r.message_id)),
                ...result.receipts,
              ],
            }));
        } catch {
          /* Keep the last confirmed status; the next realtime/poll refresh retries. */
        }
      }, 300),
    [eventId],
  );
  const markRead = useMemo(
    () =>
      createCoalescedRefresh(async () => {
        const message = visible.current;
        if (
          !message ||
          !alive.current ||
          AppState.currentState !== "active" ||
          acknowledged.current === message.id
        )
          return;
        try {
          await updateOuting(eventId, "chat-read", { message_id: message.id });
          if (alive.current) acknowledged.current = message.id;
        } catch {
          /* Do not invent a receipt when offline. */
        }
      }, 250),
    [eventId],
  );
  const viewability = useRef(
    ({ viewableItems }: { viewableItems: ViewToken<OutingMessage>[] }) => {
      const shown = viewableItems
        .filter((token) => token.isViewable && !token.item.local_status)
        .map((token) => token.item);
      visibleIds.current = shown.map((message) => message.id);
      visible.current = chronologicalMessages(shown).at(-1) ?? null;
      readRef.current.schedule();
      metaRef.current.schedule();
    },
  ).current;
  const readRef = useRef(markRead);
  const metaRef = useRef(metadata);
  readRef.current = markRead;
  metaRef.current = metadata;
  const refresh = useMemo(
    () =>
      createCoalescedRefresh(async () => {
        try {
          const rows = await getOutingMessages(eventId);
          if (alive.current) {
            setOutgoing(pending.get(draftKey)?.local ?? null);
            setMessages((previous) => {
              const last = rows.at(-1);
              const retained =
                rows.length === 50 && last
                  ? previous.filter(
                      (row) =>
                        row.created_at < last.created_at ||
                        (row.created_at === last.created_at &&
                          row.id < last.id),
                    )
                  : [];
              return chronologicalMessages([...retained, ...rows]);
            });
            hasMore.current = rows.length === 50;
            setError("");
            metadata.schedule();
          }
        } catch (cause) {
          if (alive.current) setError(errorText(cause));
        } finally {
          if (alive.current) setLoading(false);
        }
      }, 350),
    [eventId, metadata, draftKey],
  );
  useEffect(() => {
    alive.current = focused;
    if (!focused) return;
    void refresh.run();
    let channel = supabase?.channel(`outing-chat-${eventId}`);
    for (const table of [
      "outing_messages",
      "outing_chat_reads",
      "outing_message_reactions",
    ]) {
      channel = channel?.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `event_id=eq.${eventId}`,
        },
        (event) => {
          if (table === "outing_messages") {
            if (event.eventType === "DELETE")
              setMessages((rows) =>
                rows.filter((row) => row.id !== event.old.id),
              );
            refresh.schedule();
          } else metadata.schedule();
        },
      );
    }
    channel?.subscribe((status) => {
      if (status === "SUBSCRIBED") refresh.schedule();
    });
    const poll = setInterval(() => {
      if (AppState.currentState === "active") {
        refresh.schedule();
        metadata.schedule();
        markRead.schedule();
      }
    }, 20_000);
    const app = AppState.addEventListener("change", (status) => {
      if (status === "active") {
        refresh.schedule();
        markRead.schedule();
      }
    });
    return () => {
      alive.current = false;
      clearInterval(poll);
      app.remove();
      refresh.cancelPending();
      metadata.cancelPending();
      markRead.cancelPending();
      if (scrollFrame.current !== null) {
        cancelAnimationFrame(scrollFrame.current);
        scrollFrame.current = null;
      }
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [eventId, focused, refresh, metadata, markRead]);
  useEffect(() => {
    if (focused) metadata.schedule();
  }, [messages, metadata, focused]);
  const loadOlder = useCallback(async () => {
    if (paging.current || !hasMore.current || !rowsRef.current.length) return;
    paging.current = true;
    nearBottom.current = false;
    setOlder(true);
    try {
      const rows = await getOutingMessages(eventId, rowsRef.current[0]);
      if (alive.current) {
        setMessages((previous) =>
          chronologicalMessages([...rows, ...previous]),
        );
        hasMore.current = rows.length === 50;
      }
    } catch (cause) {
      if (alive.current) setError(errorText(cause));
    } finally {
      paging.current = false;
      if (alive.current) setOlder(false);
    }
  }, [eventId]);
  const pickPhoto = async () => {
    if (pickingLock.current || readOnly) return;
    pickingLock.current = true;
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const photo = await ImageManipulator.manipulateAsync(
        asset.uri,
        asset.width > 2048 || asset.height > 2048
          ? [
              {
                resize:
                  asset.width >= asset.height
                    ? { width: 2048 }
                    : { height: 2048 },
              },
            ]
          : [],
        { compress: 0.85, format: ImageManipulator.SaveFormat.JPEG },
      );
      attachments.set(draftKey, photo);
      trimCache(attachments);
      if (alive.current) setAttachment(photo);
    } catch (cause) {
      AppAlert.alert("Could not open photo", errorText(cause));
    } finally {
      pickingLock.current = false;
      if (alive.current) setPicking(false);
    }
  };
  const send = async (retry?: Pending) => {
    const body = retry?.body ?? draft.trim();
    const file = retry ? retry.attachment : attachment;
    if ((!body && !file) || lock.current || readOnly) return;
    const fingerprint = JSON.stringify([body, file?.uri ?? null]);
    let attempt = retry ?? pending.get(draftKey);
    if (attempt?.fingerprint === fingerprint && attempt.busy) return;
    lock.current = true;
    setSending(true);
    setError("");
    if (attempt?.fingerprint !== fingerprint) {
      attempt = { fingerprint, key: newOrderKey() };
      pending.set(draftKey, attempt);
      trimCache(pending);
    }
    attempt.body = body;
    attempt.attachment = file;
    attempt.busy = true;
    const optimistic: OutingMessage = {
      id: "pending:" + attempt.key,
      sender_id: userId,
      body: body || "Photo",
      client_key: attempt.key,
      created_at: attempt.local?.created_at ?? new Date().toISOString(),
      photo_width: file?.width,
      photo_height: file?.height,
      photo_url: file?.uri,
      local_status: "sending",
    };
    attempt.local = optimistic;
    pending.set(draftKey, attempt);
    sent.current.add(optimistic.id);
    nearBottom.current = true;
    animateScroll.current = true;
    setOutgoing(optimistic);
    if (!retry || draft.trim() === body) {
      updateDraft("");
      attachments.delete(draftKey);
      setAttachment(null);
    }
    try {
      if (file && !attempt.photo)
        attempt.photo = await uploadEventPhoto(eventId, file.uri);
      const photo = attempt.photo;
      const result = await updateOuting(
        eventId,
        "chat-send",
        {
          body,
          ...(photo && file
            ? {
                photo_id: photo.id,
                photo_width: file.width,
                photo_height: file.height,
              }
            : {}),
        },
        attempt.key,
      );
      if (!result.id)
        throw new Error(
          "The message could not be confirmed. Tap send to retry.",
        );
      if (pending.get(draftKey) === attempt) pending.delete(draftKey);
      if (alive.current) {
        nearBottom.current = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
          () => undefined,
        );
        sent.current.add(result.id);
        if (sent.current.size > 100)
          sent.current.delete(sent.current.values().next().value!);
        setMessages((rows) =>
          chronologicalMessages([
            ...rows,
            {
              id: result.id!,
              sender_id: userId,
              body: body || "Photo",
              created_at: new Date().toISOString(),
              client_key: attempt.key,
              photo_id: photo?.id,
              photo_width: file?.width,
              photo_height: file?.height,
              photo_url: photo?.signed_url,
            },
          ]),
        );
        setOutgoing(null);
        void refresh.run();
      }
    } catch (cause) {
      if (pending.get(draftKey) !== attempt) return;
      attempt.error = errorText(cause);
      attempt.local = { ...optimistic, local_status: "failed" };
      const restoreDraft = !drafts.get(draftKey);
      if (restoreDraft && body) drafts.set(draftKey, body);
      if (restoreDraft && file && !attachments.get(draftKey)) attachments.set(draftKey, file);
      if (alive.current) {
        setOutgoing(attempt.local);
        if (restoreDraft) {
          setDraft((current) => current || body);
          setAttachment((current) => current ?? file ?? null);
        }
      }
    } finally {
      lock.current = false;
      attempt.busy = false;
      if (alive.current) setSending(false);
    }
  };
  const retryFailed = () => { const attempt = pending.get(draftKey); if (attempt) void send(attempt); };
  const react = async (emoji: string) => {
    if (!selected || reacting || readOnly) return;
    const messageId = selected.id;
    const remove = state.reactions.some(
      (r) => r.message_id === messageId && r.emoji === emoji && r.mine,
    );
    setReacting(true);
    try {
      await updateOuting(eventId, "chat-react", {
        id: messageId,
        emoji: remove ? null : emoji,
      });
      if (alive.current) {
        setSelected(null);
        await metadata.run();
      }
    } catch (cause) {
      AppAlert.alert("Could not react", errorText(cause));
    } finally {
      if (alive.current) setReacting(false);
    }
  };
  const remove = (message: OutingMessage) => {
    setSelected(null);
    AppAlert.alert(
      "Delete message?",
      "This removes it from the group. Photos remain in the shared album.",
      [
        { text: "Keep", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void updateOuting(eventId, "chat-delete", { id: message.id })
              .then(() => {
                if (alive.current)
                  setMessages((rows) =>
                    rows.filter((row) => row.id !== message.id),
                  );
              })
              .catch((cause) =>
                AppAlert.alert("Could not delete message", errorText(cause)),
              );
          },
        },
      ],
    );
  };
  const openMessageActions = (message: OutingMessage) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(
      () => undefined,
    );
    if (message.local_status) {
      if (message.local_status === "failed") retryFailed();
      return;
    }
    setSelected(message);
  };
  const latestMine = [...rendered]
    .reverse()
    .find((m) => m.sender_id === userId)?.id;
  const name = (id: string) =>
    people.find((person) => person.user_id === id)?.name ?? "Former member";
  const showReaders = (messageId: string) =>
    setReaders(
      state.receipts.find((r) => r.message_id === messageId)?.user_ids ?? [],
    );
  return (
    <View style={s.flex}>
      <View style={s.conversation}>
        <FlatList
          ref={list}
          style={s.flex}
          data={rendered}
          keyExtractor={(item) =>
            item.client_key ? item.sender_id + ":" + item.client_key : item.id
          }
          showsVerticalScrollIndicator={false}
          contentContainerStyle={s.messages}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          maintainVisibleContentPosition={{ minIndexForVisible: 1 }}
          onViewableItemsChanged={viewability}
          viewabilityConfig={viewConfig}
          onContentSizeChange={scrollToLatest}
          onLayout={scrollToLatest}
          scrollEventThrottle={100}
          onScroll={({ nativeEvent: e }) => {
            if (!initiallyPositioned.current) return;
            nearBottom.current =
              e.contentSize.height -
                e.layoutMeasurement.height -
                e.contentOffset.y <
              70;
            if (e.contentOffset.y < 50 && !loading) void loadOlder();
          }}
          ListEmptyComponent={
            !loading ? (
              <View style={s.empty}>
                <WiggleIcon
                  name="chatbubbles-outline"
                  size={30}
                  color="#AEAEB2"
                />
                <Text style={s.emptyTitle}>Start the conversation</Text>
                <Text style={s.meta}>
                  Plans, photos and updates. All together.
                </Text>
              </View>
            ) : null
          }
          ListHeaderComponent={
            <View>
              {header}
              {older ? (
                <ActivityIndicator style={s.older} color="#8E8E93" />
              ) : null}
            </View>
          }
          renderItem={({ item, index }) => {
            const mine = item.sender_id === userId;
            const previous = rendered[index - 1];
            const next = rendered[index + 1];
            const newGroup =
              !previous ||
              previous.sender_id !== item.sender_id ||
              Date.parse(item.created_at) - Date.parse(previous.created_at) >
                300_000;
            const tail =
              !next ||
              next.sender_id !== item.sender_id ||
              Date.parse(next.created_at) - Date.parse(item.created_at) >
                300_000;
            const timestamp =
              !previous ||
              Date.parse(item.created_at) - Date.parse(previous.created_at) >
                3_600_000 ||
              new Date(item.created_at).toDateString() !==
                new Date(previous.created_at).toDateString();
            const reactions = state.reactions.filter(
              (r) => r.message_id === item.id,
            );
            const receipt = state.receipts.find(
              (r) => r.message_id === item.id,
            );
            const hasPhoto = !!item.photo_width;
            return (
              <View style={{ marginHorizontal: 23 }}>
                <MessageAppearance
                  animate={sent.current.has(item.id)}
                  reduced={reduced}
                >
                  {timestamp ? (
                    <Text style={s.day}>
                      {outingChatDay(item.created_at)}{" "}
                      <Text style={s.dayTime}>{time(item.created_at)}</Text>
                    </Text>
                  ) : null}
                  <View
                    style={[
                      s.message,
                      mine ? s.mine : s.theirs,
                      newGroup && { marginTop: 12 },
                    ]}
                  >
                    {!mine && newGroup ? (
                      <Text style={s.sender}>{name(item.sender_id)}</Text>
                    ) : null}
                    {!!reactions.length && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="View message reactions"
                        onPress={() => setSelected(item)}
                        style={[
                          s.reactions,
                          mine ? { alignSelf: "flex-end" } : null,
                        ]}
                      >
                        <Text style={s.reactionText}>
                          {reactions
                            .map(
                              (r) =>
                                r.emoji + (r.count > 1 ? " " + r.count : ""),
                            )
                            .join("  ")}
                        </Text>
                      </Pressable>
                    )}
                    <Pressable
                      accessibilityLabel={`${mine ? "You" : name(item.sender_id)}: ${item.body}`}
                      onPress={
                        item.local_status === "failed"
                          ? retryFailed
                          : undefined
                      }
                      onLongPress={() => openMessageActions(item)}
                      delayLongPress={300}
                      style={[
                        s.bubble,
                        mine ? s.blue : s.grey,
                        tail && (mine ? s.blueTail : s.greyTail),
                        hasPhoto && s.photoBubble,
                      ]}
                    >
                      {hasPhoto ? (
                        item.photo_url ? (
                          <Pressable
                            accessibilityLabel="Open shared photo"
                            accessibilityRole="button"
                            onPress={() => setImage(item.photo_url!)}
                            onLongPress={() => openMessageActions(item)}
                          >
                            <Image
                              source={{ uri: item.photo_url }}
                              contentFit="cover"
                              style={[
                                s.photo,
                                {
                                  aspectRatio: Math.max(
                                    0.65,
                                    Math.min(
                                      1.5,
                                      item.photo_width! /
                                        (item.photo_height ||
                                          item.photo_width!),
                                    ),
                                  ),
                                },
                              ]}
                            />
                          </Pressable>
                        ) : (
                          <View style={s.missingPhoto}>
                            <WiggleIcon
                              name="image-outline"
                              size={24}
                              color={mine ? "white" : "#8E8E93"}
                            />
                            <Text style={[s.meta, mine && s.white]}>
                              Photo unavailable
                            </Text>
                          </View>
                        )
                      ) : null}
                      {!hasPhoto || item.body !== "Photo" ? (
                        <Text
                          selectable
                          style={[
                            s.body,
                            mine && s.white,
                            hasPhoto && s.caption,
                          ]}
                        >
                          {item.body}
                        </Text>
                      ) : null}
                    </Pressable>
                    {item.local_status ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={
                          item.local_status === "failed"
                            ? "Retry message"
                            : "Sending message"
                        }
                        disabled={item.local_status !== "failed"}
                        onPress={retryFailed}
                        style={s.receiptTarget}
                      >
                        <Text
                          style={[
                            s.receipt,
                            item.local_status === "failed" && {
                              color: "#C44136",
                            },
                          ]}
                        >
                          {item.local_status === "failed"
                            ? "Not sent · Tap to retry"
                            : "Sending"}
                        </Text>
                      </Pressable>
                    ) : receipt?.user_ids.length ||
                      (mine && item.id === latestMine) ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="View read receipts"
                        onPress={() => showReaders(item.id)}
                        style={[
                          s.receiptTarget,
                          !mine && { alignSelf: "flex-start" },
                        ]}
                      >
                        {receipt?.user_ids.length ? (
                          <View style={s.readerAvatars}>
                            {receipt.user_ids.slice(0, 5).map((id, index) => {
                              const person = people.find(
                                (p) => p.user_id === id,
                              );
                              return (
                                <View
                                  key={id}
                                  style={[
                                    s.readerAvatar,
                                    index > 0 && { marginLeft: -3 },
                                  ]}
                                >
                                  <ProfileAvatar
                                    name={person?.name ?? "Member"}
                                    uri={person?.avatar_url}
                                    size={16}
                                  />
                                </View>
                              );
                            })}
                            {receipt.user_ids.length > 5 ? (
                              <Text style={s.receipt}>
                                +{receipt.user_ids.length - 5}
                              </Text>
                            ) : null}
                          </View>
                        ) : (
                          <Text style={s.receipt}>Sent</Text>
                        )}
                      </Pressable>
                    ) : null}
                  </View>
                </MessageAppearance>
              </View>
            );
          }}
        />
        {loading ? (
          <View pointerEvents="none" style={s.loading}>
            <ActivityIndicator color="#8E8E93" />
          </View>
        ) : null}
        {error ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setError("");
              void refresh.run();
            }}
            style={s.error}
          >
            <Text numberOfLines={3} style={s.errorText}>
              {error}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {readOnly ? (
        <View style={s.ended}>
          <Text style={s.meta}>
            This outing has ended. Your conversation stays here.
          </Text>
        </View>
      ) : (
        <View style={s.composer}>
          {attachment ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Remove attached photo"
              disabled={sending}
              onPress={() => {
                attachments.delete(draftKey);
                setAttachment(null);
              }}
              style={s.attach}
            >
              <Image source={{ uri: attachment.uri }} style={s.thumbnail} />
              <View style={s.removePhoto}>
                <WiggleIcon name="close" size={10} color="white" />
              </View>
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Attach photo"
              disabled={picking || sending}
              onPress={() => void pickPhoto()}
              style={s.attach}
            >
              {picking ? (
                <ActivityIndicator size="small" color="#8E8E93" />
              ) : (
                <WiggleIcon name="add" size={23} color={colors.muted} />
              )}
            </Pressable>
          )}
          <Animated.View
            style={[
              s.inputWrap,
              {
                transform: [
                  {
                    translateY: focusMotion.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, -1],
                    }),
                  },
                  {
                    scale: focusMotion.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, 1.012],
                    }),
                  },
                ],
              },
            ]}
          >
            <LinearGradient
              pointerEvents="none"
              colors={["rgba(255,255,255,0.9)", "rgba(250,251,249,0.45)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 0.8, y: 1 }}
              style={[StyleSheet.absoluteFill, { borderRadius: 22 }]}
            />
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                {
                  opacity: focusMotion,
                  borderRadius: 22,
                  borderWidth: StyleSheet.hairlineWidth,
                  borderColor: "#11110F35",
                },
              ]}
            />
            <TextInput
              accessibilityLabel="Message the outing"
              value={draft}
              onChangeText={updateDraft}
              multiline
              scrollEnabled
              maxLength={2000}
              placeholder={attachment ? "Add a caption" : "Message"}
              placeholderTextColor="#8E8E93"
              style={s.input}
              onFocus={() => focusInput(true)}
              onBlur={() => focusInput(false)}
            />
          </Animated.View>
          <Animated.View style={{ transform: [{ scale: buttonMotion }] }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              accessibilityState={{
                busy: sending,
                disabled: sending || (!draft.trim() && !attachment),
              }}
              disabled={sending || (!draft.trim() && !attachment)}
              onPress={() => void send()}
              onPressIn={() => pressSend(true)}
              onPressOut={() => pressSend(false)}
              style={[s.send, !draft.trim() && !attachment && s.sendDisabled]}
            >
              {sending ? (
                <ActivityIndicator color="white" size="small" />
              ) : (
                <WiggleIcon name="arrow-up" size={22} color="white" />
              )}
            </Pressable>
          </Animated.View>
        </View>
      )}
      <Modal
        visible={!!selected || readers !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setSelected(null);
          setReaders(null);
        }}
      >
        <View style={s.shield}>
          <Pressable
            accessibilityRole="button"
            style={StyleSheet.absoluteFill}
            accessibilityLabel="Close message actions"
            onPress={() => {
              setSelected(null);
              setReaders(null);
            }}
          />
          {readers !== null ? (
            <View style={s.actions}>
              <Text style={s.modalTitle}>Read by</Text>
              <ScrollView style={{ maxHeight: 300 }}>
                {readers.length ? (
                  readers.map((id) => (
                    <View key={id} style={s.actionRow}>
                      <Text style={s.actionText}>{name(id)}</Text>
                      <Text style={s.receipt}>Read</Text>
                    </View>
                  ))
                ) : (
                  <Text style={s.noReaders}>
                    No one else has read this message yet.
                  </Text>
                )}
              </ScrollView>
              <Pressable
                accessibilityRole="button"
                style={s.actionRow}
                onPress={() => setReaders(null)}
              >
                <Text style={s.actionText}>Done</Text>
              </Pressable>
            </View>
          ) : (
            <View style={s.actions}>
              {!readOnly ? (
                <View style={s.tapbacks}>
                  {tapbacks.map((emoji) => (
                    <Pressable
                      key={emoji}
                      accessibilityRole="button"
                      accessibilityLabel={"React " + emoji}
                      accessibilityState={{
                        selected: state.reactions.some(
                          (r) =>
                            r.message_id === selected?.id &&
                            r.emoji === emoji &&
                            r.mine,
                        ),
                        disabled: reacting,
                      }}
                      disabled={reacting}
                      onPress={() => void react(emoji)}
                      style={[
                        s.tapback,
                        state.reactions.some(
                          (r) =>
                            r.message_id === selected?.id &&
                            r.emoji === emoji &&
                            r.mine,
                        ) && s.activeReaction,
                      ]}
                    >
                      <Text style={s.emoji}>{emoji}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              {selected?.body &&
              (!selected.photo_width || selected.body !== "Photo") ? (
                <Pressable
                  accessibilityRole="button"
                  style={s.actionRow}
                  onPress={() => {
                    Clipboard.setString(selected.body);
                    setSelected(null);
                  }}
                >
                  <Text style={s.actionText}>Copy text</Text>
                  <WiggleIcon
                    name="copy-outline"
                    size={19}
                    color={colors.ink}
                  />
                </Pressable>
              ) : null}
              {selected?.sender_id === userId ? (
                <Pressable
                  accessibilityRole="button"
                  style={s.actionRow}
                  onPress={() => {
                    showReaders(selected.id);
                    setSelected(null);
                  }}
                >
                  <Text style={s.actionText}>Read receipts</Text>
                  <WiggleIcon
                    name="checkmark-done-outline"
                    size={19}
                    color={colors.ink}
                  />
                </Pressable>
              ) : null}
              {selected &&
              !readOnly &&
              (selected.sender_id === userId || canManage) ? (
                <Pressable
                  accessibilityRole="button"
                  style={s.actionRow}
                  onPress={() => remove(selected)}
                >
                  <Text style={[s.actionText, { color: "#FF3B30" }]}>
                    Delete message
                  </Text>
                  <WiggleIcon name="trash-outline" size={19} color="#FF3B30" />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                style={s.actionRow}
                onPress={() => setSelected(null)}
              >
                <Text style={s.actionText}>Cancel</Text>
              </Pressable>
            </View>
          )}
        </View>
      </Modal>
      <Modal
        visible={!!image}
        animationType="fade"
        onRequestClose={() => setImage(null)}
      >
        <View style={s.viewer}>
          {image ? (
            <Image
              source={{ uri: image }}
              contentFit="contain"
              style={s.flex}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close photo"
            onPress={() => setImage(null)}
            style={s.closeImage}
          >
            <WiggleIcon name="close" size={25} color="white" />
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}
const viewConfig = { itemVisiblePercentThreshold: 60, minimumViewTime: 500 };
const s = StyleSheet.create({
  flex: { flex: 1, minHeight: 0 },
  conversation: { flex: 1, minHeight: 0, backgroundColor: colors.canvas },
  messages: {
    paddingTop: 0,
    paddingBottom: 84,
    flexGrow: 1,
  },
  day: {
    textAlign: "center",
    fontSize: 11,
    fontWeight: "600",
    color: "#8E8E93",
    marginVertical: 18,
  },
  dayTime: { fontWeight: "400" },
  message: { maxWidth: "82%", marginTop: 3 },
  mine: { alignSelf: "flex-end" },
  theirs: { alignSelf: "flex-start" },
  sender: { fontSize: 11, color: "#8E8E93", marginLeft: 12, marginBottom: 5 },
  bubble: {
    borderRadius: 19,
    paddingHorizontal: 13,
    paddingVertical: 8,
    overflow: "hidden",
  },
  blue: { backgroundColor: "#007AFF" },
  grey: { backgroundColor: "#E9E9EB" },
  blueTail: { borderBottomRightRadius: 5 },
  greyTail: { borderBottomLeftRadius: 5 },
  body: {
    fontSize: 17,
    lineHeight: 22,
    color: "#000000",
    textAlign: "left",
    writingDirection: "auto",
  },
  white: { color: "#FFFFFF" },
  photoBubble: { paddingHorizontal: 0, paddingVertical: 0 },
  photo: { width: 210, maxWidth: "100%", backgroundColor: "#D1D1D6" },
  missingPhoto: {
    minWidth: 150,
    height: 130,
    justifyContent: "center",
    alignItems: "center",
    gap: 8,
  },
  caption: { paddingHorizontal: 13, paddingVertical: 8 },
  reactions: {
    backgroundColor: "#F2F2F7",
    borderWidth: 2,
    borderColor: "#FFFFFF",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 14,
    marginBottom: -4,
    zIndex: 1,
    alignSelf: "flex-start",
  },
  reactionText: { fontSize: 13 },
  receiptTarget: {
    paddingTop: 4,
    paddingBottom: 3,
    paddingHorizontal: 3,
    alignSelf: "flex-end",
    minHeight: 21,
  },
  receipt: {
    fontSize: 10,
    fontWeight: "500",
    color: "#8E8E93",
    textAlign: "right",
  },
  readerAvatars: { flexDirection: "row", alignItems: "center", gap: 2 },
  readerAvatar: {
    borderWidth: 1,
    borderColor: colors.canvas,
    borderRadius: 7,
    overflow: "hidden",
  },
  composer: {
    position: "absolute",
    bottom: 10,
    left: 14,
    right: 14,
    height: 54,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  attach: {
    width: 36,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbnail: { width: 32, height: 32, borderRadius: 7 },
  removePhoto: {
    position: "absolute",
    top: 0,
    right: -3,
    borderRadius: 7,
    backgroundColor: "#636366",
    padding: 2,
  },
  inputWrap: {
    height: 44,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 22,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(80,85,78,0.18)",
    backgroundColor: "rgba(242,245,241,0.64)",
    overflow: "hidden",
  },
  input: {
    flex: 1,
    height: 42,
    paddingHorizontal: 14,
    paddingVertical: 8,
    fontSize: 17,
    lineHeight: 22,
    color: "#000000",
    textAlign: "left",
    writingDirection: "auto",
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  sendDisabled: { backgroundColor: "#B7B9B3" },
  empty: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    paddingVertical: 40,
  },
  emptyTitle: { fontSize: 17, fontWeight: "600", color: "#3A3A3C" },
  meta: { fontSize: 12, color: "#8E8E93" },
  ended: {
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  older: { height: 30 },
  loading: {
    position: "absolute",
    top: 16,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  error: {
    position: "absolute",
    top: 8,
    left: 12,
    right: 12,
    borderRadius: 12,
    padding: 12,
    backgroundColor: "#FFF2F0",
  },
  errorText: { color: "#A3453D", fontSize: 12 },
  shield: {
    flex: 1,
    justifyContent: "center",
    padding: 22,
    backgroundColor: "rgba(0,0,0,0.22)",
  },
  actions: {
    backgroundColor: "#F9F9FB",
    borderRadius: 22,
    overflow: "hidden",
    width: "100%",
    maxWidth: 400,
    alignSelf: "center",
  },
  tapbacks: {
    flexDirection: "row",
    justifyContent: "space-around",
    paddingHorizontal: 7,
    paddingVertical: 13,
  },
  tapback: {
    width: 39,
    height: 44,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  activeReaction: { backgroundColor: "#CDE5FF" },
  emoji: { fontSize: 23 },
  actionRow: {
    minHeight: 49,
    paddingHorizontal: 19,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "#D1D1D6",
  },
  actionText: { fontSize: 16, color: "#1C1C1E" },
  modalTitle: { fontSize: 20, fontWeight: "600", padding: 19 },
  noReaders: { padding: 19, paddingTop: 0, fontSize: 14, color: "#8E8E93" },
  viewer: { flex: 1, backgroundColor: "#000000", paddingVertical: 40 },
  closeImage: {
    position: "absolute",
    top: 48,
    right: 18,
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#333333",
    borderRadius: 22,
  },
});
