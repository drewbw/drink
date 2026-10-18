import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ProfileAvatar } from "./ProfileAvatar";
import { IconButton, WiggleIcon } from "./Motion";
import { LiquidSegmentedControl } from "./LiquidSegmentedControl";
import { AppAlert } from "../lib/dialogs";
import type { OutingItem, OutingSnapshot } from "../lib/outings";
import { colors, fonts } from "../theme";

type Props = {
  snapshot: OutingSnapshot;
  busy: boolean;
  onResponse: (response: "yes" | "maybe" | "no") => void;
  onLocation: () => void;
  onEdit: () => void;
  onProfile: (id: string) => void;
  onRecap: () => void;
  onAdd: (kind: "bring" | "shopping") => void;
  onUpdate: (id: string, update: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
};
const responses = { yes: "Coming", maybe: "Maybe", no: "Not coming" };
export function visibleOutingItems(
  items: OutingItem[],
  kind: "bring" | "shopping",
  mine: boolean,
  hideDone: boolean,
  userId: string,
) {
  return items
    .filter(
      (item) =>
        item.kind === kind &&
        (!mine || item.claimed_by === userId) &&
        (!hideDone || !item.done),
    )
    .sort((a, b) => Number(a.done) - Number(b.done));
}
export function OutingOverview({
  snapshot,
  busy,
  onResponse,
  onLocation,
  onEdit,
  onProfile,
  onRecap,
  onAdd,
  onUpdate,
  onDelete,
}: Props) {
  const [kind, setKind] = useState<"bring" | "shopping">("bring");
  const [mine, setMine] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const {
    event,
    people,
    items,
    user_id: userId,
    can_manage: manage,
    details,
  } = snapshot;
  const active = ["upcoming", "live"].includes(event.status);
  const going = people.filter((p) => p.response === "yes");
  const maybe = people.filter((p) => p.response === "maybe");
  const declined = people.filter((p) => p.response === "no");
  const list = items.filter((item) => item.kind === kind);
  const done = list.filter((item) => item.done).length;
  const shown = visibleOutingItems(items, kind, mine, hideDone, userId);
  const add = () => {
    setMine(false);
    onAdd(kind);
  };
  const meeting = new Date(event.starts_at);
  const itemActions = (item: OutingItem) =>
    AppAlert.alert(
      item.name,
      item.quantity || "Shared with everyone in this outing",
      [
        ...(!item.claimed_by || item.claimed_by === userId
          ? [
              {
                text:
                  item.claimed_by === userId
                    ? "Release item"
                    : kind === "bring"
                      ? "I’ll bring this"
                      : "I’ll buy this",
                onPress: () =>
                  onUpdate(item.id, { claim: item.claimed_by !== userId }),
              },
            ]
          : []),
        {
          text: item.done ? "Mark incomplete" : "Mark complete",
          onPress: () => onUpdate(item.id, { done: !item.done }),
        },
        ...(manage || item.created_by === userId
          ? [
              {
                text: "Remove item",
                style: "destructive" as const,
                onPress: () => onDelete(item.id),
              },
            ]
          : []),
        { text: "Cancel", style: "cancel" },
      ],
    );
  return (
    <View>
      <View style={s.planHead}>
        <Text style={s.section}>The plan</Text>
        {manage && active ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit plan"
            onPress={onEdit}
            style={s.textAction}
          >
            <Text style={s.actionText}>Edit</Text>
            <WiggleIcon name="create-outline" size={14} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
      <View style={s.plan}>
        <View style={s.time}>
          <Text style={s.label}>
            {meeting.toLocaleDateString("en-NZ", {
              weekday: "short",
              day: "numeric",
              month: "short",
            })}
          </Text>
          <Text style={s.meetingTime}>
            {meeting.toLocaleTimeString("en-NZ", {
              hour: "numeric",
              minute: "2-digit",
            })}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="View meeting point"
          onPress={onLocation}
          style={s.place}
        >
          <Text style={s.label}>Meeting point</Text>
          <View style={s.inline}>
            <Text numberOfLines={2} style={s.placeName}>
              {details.place_name || "Choose a place"}
            </Text>
            <WiggleIcon name="chevron-forward" size={14} color={colors.muted} />
          </View>
        </Pressable>
      </View>
      {details.description ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            expanded ? "Collapse plan notes" : "Expand plan notes"
          }
          onPress={() => setExpanded(!expanded)}
          style={s.notes}
        >
          <Text numberOfLines={expanded ? undefined : 2} style={s.noteText}>
            {details.description}
          </Text>
          {details.description.length > 70 ? (
            <Text style={s.more}>{expanded ? "Show less" : "Read more"}</Text>
          ) : null}
        </Pressable>
      ) : null}
      {!active ? (
        <Pressable accessibilityRole="button" onPress={onRecap} style={s.recap}>
          <Text style={s.recapText}>View outing recap</Text>
          <WiggleIcon name="arrow-forward" size={17} color={colors.inverse} />
        </Pressable>
      ) : null}
      <Text style={[s.section, { marginTop: 22, marginBottom: 12 }]}>
        Who’s coming
      </Text>
      {[...going, ...maybe, ...declined].map((person) => {
        const me = person.user_id === userId;
        return (
          <Pressable
            key={person.id}
            accessibilityRole="button"
            accessibilityLabel={
              me && active
                ? "Change attendance"
                : person.name + ", " + responses[person.response]
            }
            disabled={busy || !person.user_id}
            onPress={() => {
              if (me && active)
                AppAlert.alert("Are you coming?", "", [
                  ...(["yes", "maybe", "no"] as const).map((response) => ({
                    text: responses[response],
                    onPress: () => onResponse(response),
                  })),
                  { text: "Cancel", style: "cancel" },
                ]);
              else if (person.user_id) onProfile(person.user_id);
            }}
            style={[
              s.person,
              person.response === "yes" && s.yes,
              person.response === "no" && s.no,
            ]}
          >
            <ProfileAvatar
              name={person.name}
              uri={person.avatar_url}
              size={32}
            />
            <Text style={[s.personName, { flex: 1 }]}>
              {person.name}
              {me ? " · You" : ""}
            </Text>
            <Text style={s.personStatus}>{responses[person.response]}</Text>
            {me && active ? (
              <WiggleIcon name="chevron-down" size={12} color={colors.muted} />
            ) : null}
          </Pressable>
        );
      })}
      <View style={s.listHead}>
        <View>
          <Text style={s.section}>Shared lists</Text>
        </View>
        {active ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              kind === "bring" ? "Add item to bring" : "Add shopping item"
            }
            onPress={add}
            style={s.add}
          >
            <WiggleIcon name="add" size={15} color={colors.ink} />
            <Text style={s.addText}>Add item</Text>
          </Pressable>
        ) : null}
      </View>
      <LiquidSegmentedControl
        accessibilityLabel="Shared list"
        options={[
          { value: "bring", label: "Bring along" },
          { value: "shopping", label: "Shopping" },
        ]}
        value={kind}
        onChange={setKind}
        height={39}
        radius={12}
        fontSize={11}
        thumbColor={colors.canvas}
        activeColor={colors.ink}
      />
      <View style={s.filters}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={mine ? "Show all items" : "Show my items"}
          onPress={() => setMine(!mine)}
          style={s.filter}
        >
          <WiggleIcon
            name={mine ? "person-circle" : "person-circle-outline"}
            size={15}
            color={mine ? colors.ink : colors.muted}
          />
          <Text style={[s.filterText, mine && { color: colors.ink }]}>
            {mine ? "Assigned to me" : "All items"}
          </Text>
          <WiggleIcon name="chevron-down" size={10} color={colors.muted} />
        </Pressable>
        {done ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setHideDone(!hideDone)}
            style={s.filter}
          >
            <Text style={s.filterText}>
              {hideDone ? "Show completed" : "Hide completed"}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {shown.map((item) => {
        const owner = people.find((p) => p.user_id === item.claimed_by);
        return (
          <View key={item.id} style={s.item}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={`Mark ${item.name} ${item.done ? "incomplete" : "complete"}`}
              accessibilityState={{
                checked: item.done,
                disabled: busy || !active,
              }}
              disabled={busy || !active}
              onPress={() => onUpdate(item.id, { done: !item.done })}
              style={s.checkTarget}
            >
              <View style={[s.check, item.done && s.checkDone]}>
                {item.done ? (
                  <WiggleIcon name="checkmark" size={12} color={colors.ink} />
                ) : null}
              </View>
            </Pressable>
            <View style={s.itemBody}>
              <Text style={[s.itemName, item.done && s.done]}>{item.name}</Text>
              <Text style={s.caption}>
                {[
                  item.quantity,
                  item.cost !== null ? `$${Number(item.cost).toFixed(2)}` : "",
                  owner
                    ? owner.user_id === userId
                      ? "Assigned to you"
                      : owner.name
                    : "Unclaimed",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
            {owner ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Claimed by ${owner.name}`}
                onPress={() => {
                  if (owner.user_id) onProfile(owner.user_id);
                }}
                style={{ marginHorizontal: 5 }}
              >
                <ProfileAvatar
                  name={owner.name}
                  uri={owner.avatar_url}
                  size={27}
                />
              </Pressable>
            ) : null}
            {active && !item.done && !item.claimed_by ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Claim ${item.name}`}
                disabled={busy}
                onPress={() => onUpdate(item.id, { claim: true })}
                style={s.claim}
              >
                <Text style={s.claimText}>
                  {kind === "bring" ? "I’ll bring" : "I’ll buy"}
                </Text>
              </Pressable>
            ) : null}
            {active ? (
              <IconButton
                name="ellipsis-horizontal"
                color={colors.muted}
                size={17}
                accessibilityLabel={`Options for ${item.name}`}
                onPress={() => {
                  if (!busy) itemActions(item);
                }}
                style={s.itemMore}
              />
            ) : null}
          </View>
        );
      })}
      {!shown.length ? (
        <View style={s.empty}>
          <WiggleIcon
            name={
              mine
                ? "checkmark-circle-outline"
                : kind === "bring"
                  ? "bag-handle-outline"
                  : "cart-outline"
            }
            size={23}
            color={colors.faint}
          />
          <Text style={s.emptyTitle}>
            {mine
              ? "Nothing assigned to you"
              : hideDone && list.length
                ? "Everything is done"
                : kind === "bring"
                  ? "What should we bring?"
                  : "What do we need?"}
          </Text>
          <Text style={s.caption}>
            {mine
              ? "Claim an item from the shared list."
              : hideDone && list.length
                ? "You’re all set."
                : kind === "bring"
                  ? "Add the essentials and let people claim them."
                  : "A single shopping list for the whole group."}
          </Text>
          {active && !mine ? (
            <Pressable
              accessibilityRole="button"
              onPress={add}
              style={s.textAction}
            >
              <Text style={s.actionText}>
                {list.length ? "Add another item" : "Add the first item"}
              </Text>
              <WiggleIcon name="arrow-forward" size={13} color={colors.ink} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {kind === "shopping" && list.some((i) => i.cost !== null) ? (
        <View style={s.total}>
          <Text style={s.caption}>Estimated total</Text>
          <Text style={s.totalValue}>
            $
            {list
              .reduce((sum, item) => sum + Number(item.cost ?? 0), 0)
              .toFixed(2)}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
const s = StyleSheet.create({
  planHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 7,
  },
  section: {
    fontFamily: fonts.semibold,
    fontSize: 16,
    letterSpacing: -0.35,
    color: colors.ink,
  },
  textAction: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  actionText: { fontFamily: fonts.medium, fontSize: 11, color: colors.muted },
  plan: { flexDirection: "row", paddingVertical: 14 },
  time: {
    width: "40%",
    borderRightWidth: 1,
    borderColor: colors.line,
    paddingRight: 15,
  },
  label: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.muted,
    lineHeight: 16,
  },
  meetingTime: {
    fontFamily: fonts.regular,
    fontSize: 25,
    letterSpacing: -1,
    color: colors.ink,
    marginTop: 5,
  },
  place: { flex: 1, paddingLeft: 20, justifyContent: "center" },
  inline: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 5 },
  placeName: {
    flex: 1,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 18,
    color: colors.ink,
  },
  notes: { paddingTop: 8, paddingBottom: 15 },
  noteText: {
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 20,
    color: colors.muted,
  },
  more: {
    fontFamily: fonts.medium,
    fontSize: 10,
    color: colors.ink,
    marginTop: 7,
  },
  yes: { backgroundColor: "#EFF6F0" },
  no: { backgroundColor: "#FBF0EE" },
  caption: {
    fontFamily: fonts.regular,
    fontSize: 10,
    lineHeight: 17,
    color: colors.muted,
  },
  listHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginTop: 24,
    marginBottom: 15,
  },
  add: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  addText: { fontFamily: fonts.medium, fontSize: 10, color: colors.ink },
  filters: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 6,
  },
  filter: { minHeight: 43, flexDirection: "row", alignItems: "center", gap: 5 },
  filterText: { fontFamily: fonts.medium, fontSize: 10, color: colors.muted },
  item: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
  },
  checkTarget: { width: 36, minHeight: 50, justifyContent: "center" },
  check: {
    width: 21,
    height: 21,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: "#CFD0C9",
    justifyContent: "center",
    alignItems: "center",
  },
  checkDone: { backgroundColor: "#E7F0E6", borderColor: "#C6D5C2" },
  itemBody: { flex: 1, gap: 4, paddingVertical: 13 },
  itemName: { fontFamily: fonts.medium, fontSize: 12, color: colors.ink },
  done: { color: colors.faint, textDecorationLine: "line-through" },
  claim: {
    paddingHorizontal: 9,
    minHeight: 33,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    marginLeft: 5,
  },
  claimText: { fontFamily: fonts.medium, fontSize: 9, color: colors.ink },
  itemMore: {
    width: 32,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  empty: { paddingVertical: 28, alignItems: "center", gap: 9 },
  emptyTitle: { fontFamily: fonts.medium, fontSize: 13, color: colors.ink },
  total: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 20,
  },
  totalValue: { fontFamily: fonts.semibold, fontSize: 15, color: colors.ink },
  recap: {
    backgroundColor: colors.ink,
    borderRadius: 14,
    minHeight: 47,
    paddingHorizontal: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
  },
  recapText: { fontFamily: fonts.medium, fontSize: 12, color: colors.inverse },
  person: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 12,
    marginBottom: 7,
    borderRadius: 14,
    minHeight: 60,
  },
  personName: { fontFamily: fonts.medium, fontSize: 12, color: colors.ink },
  personStatus: { fontFamily: fonts.medium, fontSize: 9, color: colors.muted },
});
