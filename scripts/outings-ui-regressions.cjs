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
  const overview = () =>
    sourceModule("src/components/OutingOverview.tsx", {
      ...common,
      "./LiquidSegmentedControl": {
        LiquidSegmentedControl: (props) =>
          React.createElement("ListSegments", props),
      },
    });
  await test("outing lists filter ownership and completion independently without changing shared data", async () => {
    const { visibleOutingItems } = overview();
    const rows = [
      { id: "done", kind: "bring", claimed_by: "u", done: true },
      { id: "mine", kind: "bring", claimed_by: "u", done: false },
      { id: "other", kind: "bring", claimed_by: "other", done: false },
      { id: "shopping", kind: "shopping", claimed_by: null, done: false },
    ];
    assert.equal(
      visibleOutingItems(rows, "bring", true, true, "u")
        .map((r) => r.id)
        .join(","),
      "mine",
    );
    assert.equal(
      visibleOutingItems(rows, "shopping", false, true, "u")[0].id,
      "shopping",
    );
    assert.equal(
      visibleOutingItems(rows, "bring", false, false, "u").at(-1).id,
      "done",
    );
    assert.equal(rows[0].id, "done");
  });
  await test("adding an outing item uses the chosen list and clears the ownership filter so the new item is visible", async () => {
    const { OutingOverview } = overview();
    const adds = [];
    let tree;
    const snapshot = {
      event: { starts_at: new Date().toISOString(), status: "upcoming" },
      details: { place_name: "Beach", description: "" },
      people: [{ id: "u", user_id: "u", name: "Sam", response: "yes" }],
      items: [],
      user_id: "u",
      can_manage: true,
    };
    await act(async () => {
      tree = create(
        React.createElement(OutingOverview, {
          snapshot,
          busy: false,
          onAdd: (kind) => adds.push(kind),
          onResponse() {},
          onLocation() {},
          onEdit() {},
          onProfile() {},
          onRecap() {},
          onUpdate() {},
          onDelete() {},
        }),
      );
    });
    await act(async () =>
      tree.root.findByType("ListSegments").props.onChange("shopping"),
    );
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Show my items" })
        .props.onPress(),
    );
    assert.equal(
      tree.root.findByProps({ accessibilityLabel: "Show all items" }).props
        .accessibilityRole,
      "button",
    );
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Add shopping item" })
        .props.onPress(),
    );
    assert.equal(adds[0], "shopping");
    assert.ok(tree.root.findByProps({ accessibilityLabel: "Show my items" }));
    await act(async () => tree.unmount());
  });
  await test("outing chat retains drafts between tabs and isolates accounts", async () => {
    let writes = 0;
    const { OutingChat, outingChatDay } = sourceModule(
      "src/components/OutingChat.tsx",
      {
        ...common,
        "expo-image-manipulator": {},
        "../lib/gallery": {},
        "../lib/outings": {
          getOutingMessages: async () => [],
          updateOuting: async () => {
            writes++;
          },
        },
        "../lib/drinks": {},
        "../lib/supabase": { supabase: null },
      },
    );
    let tree;
    const props = {
      eventId: "draft-event",
      userId: "account-one",
      people: [],
      canManage: false,
      readOnly: false,
    };
    await act(async () => {
      tree = create(React.createElement(OutingChat, props));
    });
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Message the outing" })
        .props.onChangeText("I’m on my way"),
    );
    assert.equal(writes, 0);
    assert.equal(
      tree.root.findByProps({ accessibilityLabel: "Message the outing" }).props
        .value,
      "I’m on my way",
    );
    await act(async () => tree.unmount());
    await act(async () => {
      tree = create(React.createElement(OutingChat, props));
    });
    assert.equal(
      tree.root.findByProps({ accessibilityLabel: "Message the outing" }).props
        .value,
      "I’m on my way",
    );
    await act(async () =>
      tree.update(
        React.createElement(OutingChat, { ...props, userId: "account-two" }),
      ),
    );
    assert.equal(
      tree.root.findByProps({ accessibilityLabel: "Message the outing" }).props
        .value,
      "",
    );
    await act(async () => tree.unmount());
    assert.equal(
      outingChatDay("2026-10-17T11:00:00", new Date("2026-10-18T12:00:00")),
      "Yesterday",
    );
  });
  await test("overview lists people directly and retains attendance through the current user's row", async () => {
    let choices;
    const changed = [];
    const { OutingOverview } = sourceModule(
      "src/components/OutingOverview.tsx",
      {
        ...common,
        "./LiquidSegmentedControl": { LiquidSegmentedControl: "ListSegments" },
        "../lib/dialogs": {
          AppAlert: { alert: (_title, _body, buttons) => (choices = buttons) },
        },
      },
    );
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(OutingOverview, {
          snapshot: {
            event: { starts_at: new Date().toISOString(), status: "upcoming" },
            details: {},
            people: [
              { id: "one", user_id: "me", name: "Sam", response: "yes" },
              { id: "two", user_id: "other", name: "Jo", response: "no" },
            ],
            items: [],
            user_id: "me",
          },
          busy: false,
          onResponse: (value) => changed.push(value),
        }),
      );
    });
    const text = tree.root
      .findAllByType("Text")
      .map((node) =>
        node.children.filter((x) => typeof x === "string").join(""),
      )
      .join("|");
    assert.ok(text.includes("Sam") && text.includes("Jo"));
    assert.ok(!text.includes("Your RSVP") && !text.includes("1 coming"));
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Change attendance" })
        .props.onPress(),
    );
    assert.equal(changed.length, 0);
    choices.find((choice) => choice.text === "Maybe").onPress();
    assert.deepEqual(changed, ["maybe"]);
    await act(async () => tree.unmount());
  });
  await test("chat uses chronological untransformed rows and only acknowledges actually visible messages", async () => {
    const writes = [];
    const rows = [
      {
        id: "new",
        sender_id: "other",
        body: "Newer",
        created_at: "2026-10-18T02:00:00Z",
      },
      {
        id: "old",
        sender_id: "other",
        body: "Older",
        created_at: "2026-10-18T01:00:00Z",
      },
    ];
    const { OutingChat } = sourceModule("src/components/OutingChat.tsx", {
      ...common,
      "expo-image-manipulator": {},
      "../lib/gallery": {},
      "../lib/supabase": { supabase: null },
      "../lib/outings": {
        getOutingMessages: async () => rows,
        getOutingChatState: async () => ({ reactions: [], receipts: [] }),
        updateOuting: async (_event, op, payload) => {
          writes.push({ op, payload });
          return {};
        },
      },
    });
    const props = {
      eventId: "view-test",
      userId: "me",
      people: [],
      canManage: false,
      readOnly: false,
    };
    let tree;
    await act(async () => {
      tree = create(React.createElement(OutingChat, props));
    });
    const list = () => tree.root.findByType("FlatList");
    assert.equal(
      list()
        .props.data.map((row) => row.id)
        .join(","),
      "old,new",
    );
    assert.ok(!list().props.inverted);
    assert.equal(writes.length, 0, "fetching must not acknowledge unseen rows");
    await act(async () => {
      list().props.onViewableItemsChanged({
        viewableItems: [{ item: rows[1], isViewable: true }],
      });
      await pause(350);
    });
    assert.equal(writes.length, 1);
    assert.equal(writes[0].payload.message_id, "old");
    const before = tree.root.findByProps({
      accessibilityLabel: "Message the outing",
    }).props.style.height;
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Message the outing" })
        .props.onChangeText("Long\nmultiline\nmessage"),
    );
    assert.equal(
      tree.root.findByProps({ accessibilityLabel: "Message the outing" }).props
        .style.height,
      before,
    );
    await act(async () =>
      tree.update(
        React.createElement(OutingChat, { ...props, focused: false }),
      ),
    );
    await act(async () => {
      list().props.onViewableItemsChanged({
        viewableItems: [{ item: rows[0], isViewable: true }],
      });
      await pause(350);
    });
    assert.equal(
      writes.length,
      1,
      "a hidden chat must not acknowledge new rows",
    );
    await act(async () => tree.unmount());
  });
  await test("photo message retries reuse the uploaded image and action key across tab switches", async () => {
    let uploads = 0,
      fail = true;
    const sends = [];
    const { OutingChat } = sourceModule("src/components/OutingChat.tsx", {
      ...common,
      "../lib/supabase": { supabase: null },
      "expo-image-picker": {
        launchImageLibraryAsync: async () => ({
          canceled: false,
          assets: [{ uri: "picked", width: 400, height: 300 }],
        }),
      },
      "expo-image-manipulator": {
        SaveFormat: { JPEG: "jpeg" },
        manipulateAsync: async () => ({ uri: "jpeg", width: 400, height: 300 }),
      },
      "../lib/gallery": {
        uploadEventPhoto: async () => {
          uploads++;
          return { id: "photo", signed_url: "private-photo" };
        },
      },
      "../lib/drinks": { newOrderKey: () => "stable-message-key" },
      "../lib/outings": {
        getOutingMessages: async () => [],
        getOutingChatState: async () => ({ reactions: [], receipts: [] }),
        updateOuting: async (_event, op, payload, key) => {
          if (op !== "chat-send") return {};
          sends.push({ payload, key });
          if (fail) throw Error("offline");
          return { id: "confirmed" };
        },
      },
    });
    const props = {
      eventId: "photo-test",
      userId: "me",
      people: [],
      canManage: false,
      readOnly: false,
    };
    let tree;
    await act(async () => {
      tree = create(React.createElement(OutingChat, props));
    });
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Attach photo" })
        .props.onPress(),
    );
    assert.equal(uploads, 0, "choosing is not uploading");
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Send message" })
        .props.onPress(),
    );
    assert.equal(uploads, 1);
    assert.ok(
      tree.root.findByProps({ accessibilityLabel: "Remove attached photo" }),
    );
    await act(async () => tree.unmount());
    fail = false;
    await act(async () => {
      tree = create(React.createElement(OutingChat, props));
    });
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "Send message" })
        .props.onPress(),
    );
    assert.equal(
      uploads,
      1,
      "a lost send response must not duplicate the album upload",
    );
    assert.equal(sends.length, 2);
    assert.equal(sends[0].key, sends[1].key);
    assert.equal(sends[1].payload.photo_id, "photo");
    assert.equal(sends[1].payload.photo_width, 400);
    assert.equal(
      tree.root.findAllByProps({ accessibilityLabel: "Remove attached photo" })
        .length,
      0,
    );
    await act(async () => tree.unmount());
  });
  await test("Tapbacks set or remove one explicit reaction and read receipts identify real readers", async () => {
    let ownReaction = false;
    const writes = [];
    const message = {
      id: "tapback",
      sender_id: "me",
      body: "Hello",
      created_at: new Date().toISOString(),
    };
    const { OutingChat } = sourceModule("src/components/OutingChat.tsx", {
      ...common,
      "expo-image-manipulator": {},
      "../lib/gallery": {},
      "../lib/supabase": { supabase: null },
      "../lib/outings": {
        getOutingMessages: async () => [message],
        getOutingChatState: async () => ({
          reactions: ownReaction
            ? [{ message_id: "tapback", emoji: "❤️", count: 1, mine: true }]
            : [],
          receipts: [{ message_id: "tapback", user_ids: ["jo"] }],
        }),
        updateOuting: async (_event, op, payload) => {
          if (op === "chat-react") {
            writes.push(payload);
            ownReaction = !!payload.emoji;
          }
          return {};
        },
      },
    });
    let tree;
    await act(async () => {
      tree = create(
        React.createElement(OutingChat, {
          eventId: "reaction-test",
          userId: "me",
          people: [{ user_id: "jo", name: "Jo" }],
          canManage: false,
          readOnly: false,
        }),
      );
      await pause(400);
    });
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "You: Hello" })
        .props.onLongPress(),
    );
    await act(async () =>
      tree.root.findByProps({ accessibilityLabel: "React ❤️" }).props.onPress(),
    );
    assert.equal(writes[0].emoji, "❤️");
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "View message reactions" })
        .props.onPress(),
    );
    assert.equal(
      tree.root.findByProps({ accessibilityLabel: "React ❤️" }).props
        .accessibilityState.selected,
      true,
    );
    await act(async () =>
      tree.root.findByProps({ accessibilityLabel: "React ❤️" }).props.onPress(),
    );
    assert.equal(writes[1].emoji, null);
    await act(async () =>
      tree.root
        .findByProps({ accessibilityLabel: "View read receipts" })
        .props.onPress(),
    );
    assert.ok(
      tree.root
        .findAllByType("Text")
        .some((node) => node.children.includes("Jo")),
    );
    await act(async () => tree.unmount());
  });
  await test('sending appears immediately, keeps the list key after confirmation and preserves the next draft', async () => {
    let finish; let rows=[]; const haptics=[];
    const {OutingChat}=sourceModule('src/components/OutingChat.tsx',{
      ...common, 'expo-image-manipulator':{}, '../lib/gallery':{}, '../lib/supabase':{supabase:null},
      'expo-haptics':{ImpactFeedbackStyle:{Light:'light',Medium:'medium'},impactAsync:async style=>haptics.push(style),selectionAsync:async()=>haptics.push('selection')},
      '../lib/drinks':{newOrderKey:()=> 'optimistic-key'},
      '../lib/outings':{getOutingMessages:async()=>rows,getOutingChatState:async()=>({reactions:[],receipts:[]}),
        updateOuting:async(_e,op,p,key)=>{if(op!=='chat-send')return {};await new Promise(resolve=>finish=resolve);rows=[{id:'confirmed',client_key:key,sender_id:'me',body:p.body,created_at:new Date().toISOString()}];return{id:'confirmed'};}},
    });
    let tree;
    await act(async()=>{tree=create(React.createElement(OutingChat,{eventId:'instant',userId:'me',people:[],canManage:false,readOnly:false}));});
    const input=()=>tree.root.findByProps({accessibilityLabel:'Message the outing'});
    await act(async()=>input().props.onFocus());
    assert.ok(haptics.includes('selection'));
    await act(async()=>input().props.onChangeText('First message'));
    await act(async()=>tree.root.findByProps({accessibilityLabel:'Send message'}).props.onPress());
    let list=tree.root.findByType('FlatList');
    assert.equal(list.props.data.length,1);
    assert.equal(list.props.data[0].local_status,'sending');
    const identity=list.props.keyExtractor(list.props.data[0]);
    assert.equal(input().props.value,'');
    await act(async()=>input().props.onChangeText('Next message'));
    await act(async()=>finish());
    list=tree.root.findByType('FlatList');
    assert.equal(list.props.data.length,1,'confirmation must replace the optimistic message');
    assert.equal(list.props.data[0].id,'confirmed');
    assert.equal(list.props.keyExtractor(list.props.data[0]),identity,'confirmation must not remount the message');
    assert.equal(input().props.value,'Next message');
    assert.ok(haptics.includes('light'));
    await act(async()=>tree.root.findByProps({accessibilityLabel:'You: First message'}).props.onLongPress());
    assert.ok(haptics.includes('medium'));
    await act(async()=>tree.unmount());
  });
  await test('the event liquid slider animates from the previous tab when its scroll container changes',async()=>{
    const targets=[];
    const {LiquidSegmentedControl}=sourceModule('src/components/LiquidSegmentedControl.tsx',{
      ...common,'../lib/motionPreferences':{useReducedMotion:()=>false},
      'react-native':{...native,Animated:{...native.Animated,timing:(_value,config)=>{targets.push(config.toValue);return {start(){},stop(){}};}}},
    });
    let tree;await act(async()=>{tree=create(React.createElement(LiquidSegmentedControl,{options:[{value:'overview',label:'Overview'},{value:'chat',label:'Chat'}],value:'chat',fromValue:'overview',onChange(){},accessibilityLabel:'Event sections'}));});
    assert.ok(targets.includes(1),'the indicator must travel to the newly selected tab');
    await act(async()=>tree.unmount());
  });
};
