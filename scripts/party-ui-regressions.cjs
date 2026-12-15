const assert=require('node:assert/strict');
module.exports=async({test,sourceModule,React,create,act,common,native,pause})=>{
  const players=['Drew','Olivia','Noah'].map((name,i)=>({id:'u'+i,name,score:0}));
  const snap={user_id:'u0',title:'Friday',event_open:true,members:players,room:null};
  let appListeners=[];
  const dependencies=(extra={})=>({...common,
    'react-native':{...native,AppState:{currentState:'active',addEventListener:(_event,fn)=>{appListeners.push(fn);return{remove(){appListeners=appListeners.filter(x=>x!==fn);}}}}},
    '@react-navigation/native':{useIsFocused:()=>true},
    'expo-haptics':{selectionAsync:async()=>{},notificationAsync:async()=>{},NotificationFeedbackType:{Success:1}},
    '../lib/sounds':{playSound(){}},'../lib/supabase':{supabase:null},
    '../lib/partyGames':{getPartySnapshot:async()=>snap,partyAction:async()=>snap},
    '../components/ProfileAvatar':{ProfileAvatar:'ProfileAvatar'},'../components/NativeActionSheet':{NativeActionSheet:'NativeActionSheet'},...extra});
  const navigation={addListener:()=>()=>{},canGoBack:()=>true,goBack(){},dispatch(){}};
  const textOf=value=>typeof value==='string'||typeof value==='number'?String(value):Array.isArray(value)?value.map(textOf).join(''):value?.props?textOf(value.props.children):'';
  const find=(tree,text)=>tree.root.findAll(n=>typeof n.type==='string'&&typeof n.props.onPress==='function'&&textOf(n.props.children).includes(text))[0];
  const press=async(tree,text)=>{const button=find(tree,text);assert.ok(button,'button exists: '+text);await act(async()=>button.props.onPress());};
  const mount=async(extra={})=>{const {PartyGamesScreen}=sourceModule('src/screens/PartyGamesScreen.tsx',dependencies(extra));let tree;await act(async()=>{tree=create(React.createElement(PartyGamesScreen,{navigation,route:{params:{eventId:'e',eventTitle:'Friday'}}}));await pause(1);});return tree;};
  const setup=async(tree,title)=>{const button=tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityLabel?.startsWith('Play '+title+'.'))[0];await act(async()=>button.props.onPress());await press(tree,'Use event names');await press(tree,'Let’s play');};
  await test('party voting seals one answer per player and never carries a selection to the next handoff',async()=>{
    const tree=await mount();await setup(tree,'Most Likely To');
    for(let i=0;i<3;i++) {
      assert.match(JSON.stringify(tree.toJSON()),new RegExp(players[i].name));await press(tree,'I’m ready');
      const choices=tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityLabel==='Vote for Olivia');
      await act(async()=>choices[0].props.onPress());
      const button=find(tree,'Lock in my vote');await act(async()=>{button.props.onPress();button.props.onPress();});
      if(i<2){const text=JSON.stringify(tree.toJSON());assert.ok(text.includes('Pass the phone to'));assert.ok(!text.includes('Lock in my vote'));}
    }
    const text=JSON.stringify(tree.toJSON());assert.ok(text.includes('Results'));assert.ok(text.includes('Olivia'));assert.ok(text.includes('Next round'));
    await act(async()=>tree.unmount());
  });
  await test('imposter hides each role before the next player and covers the screen on app switching',async()=>{
    const tree=await mount();await setup(tree,'Imposter');await press(tree,'Show my role');
    const text=JSON.stringify(tree.toJSON());assert.ok(text.includes('Your secret word')||text.includes('You are the imposter'));
    await act(async()=>appListeners.slice().forEach(fn=>fn('background')));assert.ok(JSON.stringify(tree.toJSON()).includes('Back with the group?'));
    await act(async()=>appListeners.slice().forEach(fn=>fn('active')));await press(tree,'Continue playing');assert.ok(JSON.stringify(tree.toJSON()).includes('Show my role'));
    for(let i=0;i<3;i++){await press(tree,'Show my role');await press(tree,'Hide & pass the phone');}
    assert.ok(JSON.stringify(tree.toJSON()).includes('Give your clues.'));await press(tree,'We’re ready to vote');
    await act(async()=>tree.unmount());
  });
  await test('confessions reveal only totals and allow skips without a score',async()=>{
    const tree=await mount();await setup(tree,'Never Have I Ever');
    for(let i=0;i<3;i++){await press(tree,'I’m ready');if(i===2)await press(tree,'Skip this one');else{await press(tree,i===0?'I have':'I haven’t');await press(tree,'Seal my answer');}}
    const text=JSON.stringify(tree.toJSON());assert.ok(text.includes('Names stay private'));assert.ok(text.includes('Results'));assert.ok(!text.includes('ProfileAvatar'));
    await act(async()=>tree.unmount());
  });
  await test('a failed online answer remains retryable and a busy press cannot duplicate the write',async()=>{
    const room={id:'r',kind:'likely',pack:'light',host:'u0',phase:'vote',round:1,rounds:5,players,prompt:'start karaoke',category:'',submitted:[],version:2};
    let writes=0,reject;
    const online={...snap,room};
    const tree=await mount({'../lib/partyGames':{getPartySnapshot:async()=>online,partyAction:async()=>{writes++;return new Promise((_resolve,r)=>reject=r);}}});
    await press(tree,'Most Likely To is on');
    const choose=()=>tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityLabel==='Vote for Olivia')[0];await act(async()=>choose().props.onPress());
    const button=find(tree,'Lock in my vote');await act(async()=>{button.props.onPress();button.props.onPress();});assert.equal(writes,1);
    await act(async()=>{reject(Error('Offline'));await pause(1);});
    await act(async()=>choose().props.onPress());await press(tree,'Lock in my vote');assert.equal(writes,2);
    await act(async()=>{reject(Error('Offline'));await pause(1);tree.unmount();});
  });
  await test('heist hands each player a private pick and reveals the night together',async()=>{
    const tree=await mount();await setup(tree,'Heist');
    for(let i=0;i<3;i++){
      assert.ok(!JSON.stringify(tree.toJSON()).includes('Tonight you’re'),'role and targets stay covered during the handoff');await press(tree,'I’m ready');
      const text=JSON.stringify(tree.toJSON());assert.ok(text.includes(i===0?'A cop':'A robber'));assert.ok(text.includes('On the beat: Drew'));
      const targets=tree.root.findAll(n=>typeof n.type==='string'&&typeof n.props.onPress==='function'&&/, [1-4] loot$/.test(n.props.accessibilityLabel??''));
      assert.equal(targets.length,4);assert.ok(targets.every(n=>!n.props.accessibilityState?.selected),'no pick carries over from the previous player');
      await act(async()=>targets[3].props.onPress());
      const button=find(tree,i===0?'Lock in my stakeout':'Lock in my target');await act(async()=>{button.props.onPress();button.props.onPress();});
    }
    const text=JSON.stringify(tree.toJSON());assert.ok(text.includes('The night’s report'));assert.ok(text.includes('Everybody’s busted.'));assert.ok(text.includes('+8'));assert.ok(text.includes('Busted: Olivia & Noah, one sip.'));assert.ok(text.includes('Next round'));
    await press(tree,'Next round');await press(tree,'I’m ready');assert.ok(JSON.stringify(tree.toJSON()).includes('A robber'),'the badge moves on');assert.ok(JSON.stringify(tree.toJSON()).includes('On the beat: Olivia'));
    await act(async()=>tree.unmount());
  });
  await test('the library offers exactly seven games without redundant copy or filters',async()=>{
    const tree=await mount();const buttons=tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityLabel?.startsWith('Play '));assert.equal(buttons.length,7);assert.ok(buttons.some(n=>n.props.accessibilityLabel.startsWith('Play Taboo.')));assert.ok(!buttons.some(n=>n.props.accessibilityLabel.startsWith('Play Charades.')));const text=JSON.stringify(tree.toJSON());assert.ok(!text.includes('Good company.'));assert.ok(!text.includes('All games'));assert.ok(!text.includes('play cards'));await act(async()=>tree.unmount());
  });
  await test('two-player online games enable the host start action at their advertised minimum',async()=>{
    for(const [kind,title]of [['rather','Would You Rather'],['takes','Hot Takes'],['quickfire','Quickfire'],['charades','Charades'],['taboo','Taboo'],['mindmeld','Mind Meld']]){
      const room={id:'r',kind,pack:'light',host:'u0',phase:'lobby',round:0,rounds:5,players:players.slice(0,2),prompt:'',category:'',submitted:[],version:1};let writes=0;
      const online={...snap,room};const tree=await mount({'../lib/partyGames':{getPartySnapshot:async()=>online,partyAction:async()=>{writes++;return online;}}});await press(tree,title+' is on');
      const start=find(tree,'Everyone’s here. Let’s go');assert.equal(start.props.disabled,false,kind+' starts with two');await press(tree,'Everyone’s here. Let’s go');assert.equal(writes,1);await act(async()=>tree.unmount());
    }
  });
  await test('binary rounds keep individual choices private and reveal the group split',async()=>{
    const tree=await mount();await setup(tree,'Would You Rather');
    for(let i=0;i<3;i++){await press(tree,'I’m ready');const options=tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityState?.selected===false&&typeof n.props.onPress==='function');assert.ok(options.length>=2);await act(async()=>options[i%2].props.onPress());await press(tree,'Lock in my choice');}
    const text=JSON.stringify(tree.toJSON());assert.ok(text.includes('The split'));assert.ok(text.includes('Hear from each side'));await act(async()=>tree.unmount());
  });
  await test('timed Taboo keeps the clue-giver curtain and prevents a double tap scoring two cards',async()=>{
    const tree=await mount();await setup(tree,'Taboo');assert.ok(!JSON.stringify(tree.toJSON()).includes('DON’T SAY'));await press(tree,'Show my card');assert.ok(JSON.stringify(tree.toJSON()).includes('DON’T SAY'));await press(tree,'Start my 60 seconds');
    const button=find(tree,'Got it · +1');await act(async()=>{button.props.onPress();button.props.onPress();});await press(tree,'Finish this turn');const text=JSON.stringify(tree.toJSON());assert.match(tree.root.findAll(n=>n.type==='Text').map(n=>textOf(n.props.children)).join(' '),/1 point on the board/);await press(tree,'Next round');assert.ok(JSON.stringify(tree.toJSON()).includes('Pass the phone to'));await act(async()=>tree.unmount());
  });
  await test('a newly synchronised live timer never displays more than its turn duration',async()=>{
    const online={...snap,room:{id:'r',kind:'charades',pack:'light',host:'u0',phase:'perform',round:1,rounds:3,players,prompt:'A dancing robot',category:'Act',submitted:[],performer:'u0',cursor:0,version:1,deadline:new Date(Date.now()+60200).toISOString()}};
    const tree=await mount({'../lib/partyGames':{getPartySnapshot:async()=>online,partyAction:async()=>online}});await press(tree,'Charades is on');await press(tree,'Resume my turn');
    const text=tree.root.findAll(n=>n.type==='Text').map(n=>textOf(n.props.children)).join(' ');assert.ok(!text.includes('1:01'));assert.ok(text.includes('1:00')||text.includes('0:59'));await act(async()=>tree.unmount());
  });
  // Cops & Robbers chase. Values cross a vm boundary, so they are compared by shape.
  const same=(actual,expected,message)=>assert.equal(JSON.stringify(actual),JSON.stringify(expected),message);
  const chaseDeps=(server,alerts,extra={})=>dependencies({
    '../lib/chaseApi':{getChaseSnapshot:async()=>server.snapshot(),chaseAction:async(_event,operation,payload)=>server.act(operation,payload)},
    '../lib/chaseLocation':{useChaseLocation:()=>({access:'granted',fix:{lat:0,lng:0,accuracy:6,at:server.fixAt},heading:0,request:async()=>true})},
    '../components/ChaseRadar':{ChaseRadar:'ChaseRadar'},'../lib/dialogs':{AppAlert:{alert:(...args)=>alerts.push(args)}},
    'expo-keep-awake':{activateKeepAwakeAsync:async()=>{},deactivateKeepAwake:async()=>{}},...extra});
  const mountChase=async deps=>{const {ChaseGameScreen}=sourceModule('src/screens/ChaseGameScreen.tsx',deps);let tree;await act(async()=>{tree=create(React.createElement(ChaseGameScreen,{navigation,route:{params:{eventId:'e',eventTitle:'Friday'}}}));});await act(async()=>{await pause(260);});return tree;};
  const chasePlayers=roles=>[['u0','Drew'],['u1','Olivia']].map(([id,name],i)=>({id,name,avatar:null,role:roles[i],caught_at:null,caught_by:null}));
  const chaseRoom=(over={})=>({id:'r1',host:'u0',phase:'lobby',head_start:300,ping_every:300,duration:1800,cops:1,recruit:true,players:chasePlayers([null,null]),started_at:null,hunt_at:null,ends_at:null,ended_at:null,outcome:null,version:1,role:null,ping_no:null,ping_at:null,next_ping_at:null,pings:[],reported_at:null,...over});
  const iso=ms=>new Date(Date.now()+ms).toISOString();
  const liveRoom=(role,over={})=>chaseRoom({phase:'live',players:chasePlayers(role==='cop'?['cop','robber']:['robber','cop']),started_at:iso(-400000),hunt_at:iso(-100000),ends_at:iso(1700000),role,ping_no:0,ping_at:iso(-100000),next_ping_at:iso(200000),version:2,...over});
  await test('a chase runs from setup to lobby to a cop reading the ping and making the last catch',async()=>{
    const calls=[],alerts=[];let room=null;
    const server={fixAt:Date.now(),snapshot:()=>({user_id:'u0',title:'Friday',event_open:true,server_now:new Date().toISOString(),room}),act(operation,payload){calls.push([operation,payload]);
      if(operation==='create')room=chaseRoom();
      if(operation==='start')room=liveRoom('cop',{pings:[{id:'u1',lat:.001,lng:0,accuracy:8,seen_at:iso(-101000)}]});
      if(operation==='caught')room={...room,phase:'finished',outcome:'cops',ended_at:new Date().toISOString(),version:3,pings:[],players:room.players.map(p=>p.id===payload.player?{...p,caught_at:new Date().toISOString(),caught_by:'u0'}:p)};
      return this.snapshot();}};
    const tree=await mountChase(chaseDeps(server,alerts));
    let text=JSON.stringify(tree.toJSON());assert.ok(text.includes('Robbers get a head start'));assert.ok(text.includes('Cops get a ping'));
    await press(tree,'Open the lobby');await act(async()=>{await pause(20);});
    same(calls[0],['create',{id:undefined,head_start:300,ping_every:300,duration:1800,cops:1,recruit:true}]);
    text=JSON.stringify(tree.toJSON());assert.ok(text.includes('Waiting for the crew'));assert.ok(text.includes('Olivia'));
    await press(tree,'Start the chase · 1 cop, 1 robber');await act(async()=>{await pause(20);});
    text=JSON.stringify(tree.toJSON());assert.ok(text.includes('on the run'));assert.ok(text.includes('110 m · north'),'the ping is read as a distance and direction from the cop');assert.ok(text.includes('Next ping in '));
    const radar=tree.root.findAll(n=>n.type==='ChaseRadar')[0];assert.equal(radar.props.pings.length,1);same(radar.props.me.lat,0);
    assert.ok(!calls.some(([operation])=>operation==='report'),'a cop never uploads a location');
    const mark=tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityLabel==='Mark Olivia as caught'&&typeof n.props.onPress==='function')[0];await act(async()=>mark.props.onPress());
    assert.equal(alerts.length,1);assert.match(alerts[0][1],/last robber/);assert.ok(!calls.some(([operation])=>operation==='caught'),'a catch is confirmed first');
    await act(async()=>{alerts[0][2].find(button=>button.text==='Caught').onPress();await pause(20);});
    same(calls.at(-1),['caught',{id:'r1',player:'u1'}]);
    text=JSON.stringify(tree.toJSON());assert.ok(text.includes('Cops win.'));assert.ok(text.includes('You won'));assert.ok(text.includes('1 catch'));assert.ok(text.includes('Set up another chase'));
    await act(async()=>tree.unmount());
  });
  await test('a robber reports their location, sees no radar and can turn themselves in',async()=>{
    const calls=[],alerts=[];let room=liveRoom('robber');
    const server={fixAt:Date.now(),snapshot:()=>({user_id:'u0',title:'Friday',event_open:true,server_now:new Date().toISOString(),room}),act(operation,payload){calls.push([operation,payload]);return this.snapshot();}};
    const tree=await mountChase(chaseDeps(server,alerts));
    const text=JSON.stringify(tree.toJSON());assert.ok(text.includes('You’re on the run'));assert.ok(text.includes('Location live'));assert.ok(text.includes('1 of 1'));
    assert.equal(tree.root.findAll(n=>n.type==='ChaseRadar').length,0,'robbers get no radar');
    same(calls.filter(([operation])=>operation==='report'),[['report',{id:'r1',lat:0,lng:0,accuracy:6}]],'one report per new fix');
    await press(tree,'I’ve been caught');
    const sheet=tree.root.findAll(n=>n.type==='NativeActionSheet'&&n.props.title==='Who caught you?')[0];assert.ok(sheet.props.visible);assert.equal(sheet.props.actions[0].label,'Olivia');
    await act(async()=>{sheet.props.actions[0].onPress();await pause(20);});same(calls.at(-1),['caught',{id:'r1',player:'u1'}]);
    await act(async()=>tree.unmount());
  });
  await test('the head start shows each player their role and keeps the radar away from waiting cops',async()=>{
    const alerts=[];let room=liveRoom('cop',{hunt_at:iso(200000),ping_no:null,ping_at:null,next_ping_at:null});
    const server={fixAt:Date.now(),snapshot:()=>({user_id:'u0',title:'Friday',event_open:true,server_now:new Date().toISOString(),room}),act(){return this.snapshot();}};
    let tree=await mountChase(chaseDeps(server,alerts));
    let text=JSON.stringify(tree.toJSON());assert.ok(text.includes('A cop'));assert.ok(text.includes('until you’re released'));assert.ok(text.includes('The cop: Drew'));assert.equal(tree.root.findAll(n=>n.type==='ChaseRadar').length,0);
    await act(async()=>tree.unmount());
    room=liveRoom('robber',{hunt_at:iso(200000),ping_no:null,ping_at:null,next_ping_at:null});
    tree=await mountChase(chaseDeps(server,alerts));text=JSON.stringify(tree.toJSON());assert.ok(text.includes('A robber'));assert.ok(text.includes('until the cops are released'));
    await act(async()=>tree.unmount());
  });
  await test('the games room leads into the chase',async()=>{
    const opened=[];const {PartyGamesScreen}=sourceModule('src/screens/PartyGamesScreen.tsx',dependencies({'../lib/chaseApi':{getChaseSnapshot:async()=>({user_id:'u0',title:'Friday',event_open:true,room:chaseRoom()}),chaseAction:async()=>null}}));
    let tree;await act(async()=>{tree=create(React.createElement(PartyGamesScreen,{navigation:{...navigation,navigate:(...args)=>opened.push(args)},route:{params:{eventId:'e',eventTitle:'Friday'}}}));});await act(async()=>{await pause(260);});
    assert.ok(JSON.stringify(tree.toJSON()).includes('Lobby open · 2 in'));
    const card=tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityLabel?.startsWith('Cops & Robbers, the real-world chase.')&&typeof n.props.onPress==='function')[0];await act(async()=>card.props.onPress());
    same(opened,[['ChaseGame',{eventId:'e',eventTitle:'Friday'}]]);await act(async()=>tree.unmount());
  });
};
