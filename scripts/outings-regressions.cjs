const assert = require("node:assert/strict");
module.exports = async ({
  test,
  sourceModule,
  React,
  create,
  act,
  common,
  native,
  pause,
}) => {
  await test("outing notifications open the appropriate tab and never accept an arbitrary event URL", async () => {
    const { getNotificationDestination } = sourceModule(
      "src/lib/notificationDestination.ts",
    );
    for (const [kind, tab] of [
      ["outing-chat", "chat"],
      ["outing-plan", "overview"],
      ["outing-late", "location"],
    ]) {
      const result = getNotificationDestination({
        notificationKind: kind,
        eventId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      });
      assert.equal(result.outingTab, tab);
      assert.equal(result.screen, "EventDetails");
    }
    assert.equal(
      getNotificationDestination({
        notificationKind: "outing-late",
        eventId: "https://evil.invalid",
      }),
      null,
    );
  });
  await test("location freshness and distance handle stale samples and invalid coordinates", async () => {
    const api = sourceModule("src/lib/outings.ts", { "./supabase": {} });
    assert.equal(api.coordinatesValid(NaN, 174), false);
    assert.equal(api.coordinatesValid(-36.8, 174.7), true);
    assert.equal(api.coordinatesValid(-91, 180), false);
    assert.ok(
      api.distanceMetres(
        { latitude: 0, longitude: 0 },
        { latitude: 0, longitude: 1 },
      ) > 111000,
    );
    assert.equal(
      api.locationIsFresh(
        {
          recorded_at: new Date(0).toISOString(),
          expires_at: new Date(9999999).toISOString(),
        },
        200000,
      ),
      false,
    );
  });
  await test("division gate waits for event type and mounts only the outing experience", async () => {
    let resolve;
    const { EventDivisionGate } = sourceModule(
      "src/components/EventDivisionGate.tsx",
      {
        ...common,
        "../lib/outings": {
          getEventDivision: () => new Promise((r) => (resolve = r)),
        },
      },
    );
    let drinks = 0,
      outings = 0;
    function Drinks() {
      drinks++;
      return React.createElement("DrinkView");
    }
    function Outing() {
      outings++;
      return React.createElement("OutingView");
    }
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(EventDivisionGate, {
          eventId: "e",
          drinks: React.createElement(Drinks),
          outing: React.createElement(Outing),
          onBack() {},
        }),
      );
    });
    assert.equal(drinks, 0);
    assert.equal(outings, 0);
    await act(async () => resolve("outings"));
    assert.equal(drinks, 0);
    assert.equal(outings, 1);
    await act(async () => tree.unmount());
  });
  await test("cached routes keep their original arrival time and expire instead of drifting forward", async () => {
    const { outingArrival } = sourceModule("src/lib/outings.ts", {
      "./supabase": {},
    });
    const row = {
      recorded_at: new Date(90000).toISOString(),
      expires_at: new Date(280000).toISOString(),
      meeting_version: "v",
      eta_seconds: 600,
      eta_recorded_at: new Date(0).toISOString(),
    };
    assert.equal(outingArrival(row, "v", 100000).getTime(), 600000);
    assert.equal(outingArrival(row, "changed", 100000), null);
    assert.equal(outingArrival(row, "v", 200000), null);
  });
  await test("a hidden outing conversation never fetches or marks messages read", async () => {
    let reads = 0;
    const { OutingChat } = sourceModule("src/components/OutingChat.tsx", {
      ...common,
      "expo-image-manipulator": {},
      "../lib/gallery": {},
      "../lib/outings": {
        getOutingMessages: async () => {
          reads++;
          return [];
        },
        updateOuting: async () => {
          reads++;
        },
      },
      "../lib/drinks": {},
      "../lib/supabase": { supabase: null },
    });
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(OutingChat, {
          eventId: "e",
          userId: "u",
          people: [],
          canManage: false,
          readOnly: false,
          focused: false,
        }),
      );
    });
    assert.equal(reads, 0);
    await act(async () => tree.unmount());
  });
  const makeLocation = (options = {}) => {
    let stored = null;
    let updates = 0,
      stops = 0;
    const writes = [];
    let routeResolve;
    const snapshot = {
      event: { status: "upcoming" },
      people: [{ user_id: "u", response: "yes" }],
      details: { latitude: 1, longitude: 1, updated_at: "version" },
    };
    const mock = {
      ...common,
      "react-native": {
        ...native,
        Platform: { OS: "android" },
        AppState: { currentState: "active" },
      },
      "@react-native-async-storage/async-storage": {
        getItem: async () => stored,
        setItem: async (_k, v) => {
          stored = v;
        },
        removeItem: async () => {
          stored = null;
        },
      },
      "expo-task-manager": {
        isTaskDefined: () => false,
        defineTask() {},
        isAvailableAsync: async () => true,
      },
      "expo-location": {
        Accuracy: { Balanced: 3 },
        requestForegroundPermissionsAsync: async () => ({
          granted: options.permission !== false,
        }),
        requestBackgroundPermissionsAsync: async () => ({ granted: true }),
        hasServicesEnabledAsync: async () => true,
        hasStartedLocationUpdatesAsync: async () => updates > 0,
        startLocationUpdatesAsync: async () => {
          updates++;
        },
        stopLocationUpdatesAsync: async () => {
          updates = 0;
          stops++;
        },
        getCurrentPositionAsync: async () => ({
          timestamp: Date.now(),
          coords: { latitude: 0, longitude: 0, accuracy: 10 },
        }),
      },
      "./supabase": {
        getSessionUser: async () => ({ data: { user: { id: "u" } } }),
      },
      "./network": { withTimeout: async (p) => p },
      "./outings": {
        coordinatesValid: (a, b) => Number.isFinite(a) && Number.isFinite(b),
        distanceMetres: () => 1000,
        getOuting: async () => snapshot,
        updateOuting: async (e, op, p) => {
          writes.push({ op, p });
          if (options.fail && op === "location") throw Error("offline");
          return {};
        },
      },
    };
    const api = sourceModule("src/lib/outingLocation.ts", mock, {
      process: { env: {} },
      fetch: options.slow
        ? () => new Promise((r) => (routeResolve = r))
        : async () => ({
            ok: true,
            json: async () => ({ code: "Ok", routes: [{ duration: 600 }] }),
          }),
    });
    return {
      api,
      writes,
      snapshot,
      get stored() {
        return stored;
      },
      get updates() {
        return updates;
      },
      get stops() {
        return stops;
      },
      resolveRoute: () =>
        routeResolve?.({
          ok: true,
          json: async () => ({ code: "Ok", routes: [{ duration: 600 }] }),
        }),
    };
  };
  await test("background sharing is opt-in, starts native tracking and stops on account change", async () => {
    const f = makeLocation();
    assert.equal(f.stored, null);
    const result = await f.api.startOutingSharing("event", "walking");
    assert.equal(result.background, true);
    assert.equal(f.updates, 1);
    assert.equal(JSON.parse(f.stored).eventId, "event");
    assert.equal(f.writes[0].op, "location-start");
    assert.equal(f.writes[1].op, "location");
    await f.api.reconcileOutingSharing("other-user");
    assert.equal(f.stored, null);
    assert.equal(f.updates, 0);
    assert.equal(f.writes.at(-1).op, "location-stop");
  });
  await test("denied permission and failed initial upload never report successful location sharing", async () => {
    const denied = makeLocation({ permission: false });
    await assert.rejects(
      denied.api.startOutingSharing("event", "driving"),
      /Allow location/,
    );
    assert.equal(denied.stored, null);
    const failed = makeLocation({ fail: true });
    await assert.rejects(
      failed.api.startOutingSharing("event", "driving"),
      /offline/,
    );
    assert.equal(failed.stored, null);
    assert.equal(failed.updates, 0);
  });
  await test("stopping while a route is in flight cannot publish a late location afterward", async () => {
    const f = makeLocation({ slow: true });
    const start = f.api.startOutingSharing("event", "driving");
    await pause(5);
    await f.api.stopOutingSharing();
    f.resolveRoute();
    await assert.rejects(start, /stopped/);
    assert.equal(f.writes.filter((x) => x.op === "location").length, 0);
    assert.equal(f.stored, null);
    assert.equal(f.updates, 0);
  });
  await test("chat captures its retry key before a deferred state updater and retains failed drafts", async () => {
    let fail = true;
    const keys = [];
    let rows = [];
    const { OutingChat } = sourceModule("src/components/OutingChat.tsx", {
      ...common,
      "expo-image-manipulator": {},
      "../lib/gallery": {},
      "../lib/outings": {
        getOutingMessages: async () => rows,
        getOutingChatState: async () => ({ reactions: [], receipts: [] }),
        updateOuting: async (_e, _op, p, key) => {
          if (_op === "chat-read") return {};
          keys.push(key);
          if (fail) throw Error("offline");
          rows = [
            {
              id: "message",
              sender_id: "u",
              body: p.body,
              created_at: new Date().toISOString(),
              client_key: key,
            },
          ];
          return { id: "message" };
        },
      },
      "../lib/drinks": { newOrderKey: () => String(Math.random()) },
      "../lib/supabase": { supabase: null },
      "../lib/errors": { errorText: (e) => e.message },
    });
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(OutingChat, {
          eventId: "e",
          userId: "u",
          people: [],
          canManage: false,
          readOnly: false,
        }),
      );
    });
    const input = () =>
      tree.root.findByProps({ accessibilityLabel: "Message the outing" });
    const send = () =>
      tree.root.findByProps({ accessibilityLabel: "Send message" });
    await act(async () => input().props.onChangeText("Hello"));
    await act(async () => send().props.onPress());
    assert.equal(input().props.value, "Hello");
    fail = false;
    await act(async () => send().props.onPress());
    assert.equal(keys[0], keys[1]);
    assert.equal(input().props.value, "");
    assert.equal(tree.root.findByType("FlatList").props.data.length, 1);
    await act(async () => tree.unmount());
  });
};
