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
  await test('the library offers exactly six games without redundant copy or filters',async()=>{
    const tree=await mount();const buttons=tree.root.findAll(n=>typeof n.type==='string'&&n.props.accessibilityLabel?.startsWith('Play '));assert.equal(buttons.length,6);assert.ok(buttons.some(n=>n.props.accessibilityLabel.startsWith('Play Taboo.')));assert.ok(!buttons.some(n=>n.props.accessibilityLabel.startsWith('Play Charades.')));const text=JSON.stringify(tree.toJSON());assert.ok(!text.includes('Good company.'));assert.ok(!text.includes('All games'));assert.ok(!text.includes('play cards'));await act(async()=>tree.unmount());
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
};
