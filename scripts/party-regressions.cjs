const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ts = require('typescript');
const cache = new Map();
function load(file) {
  file = path.resolve(file);
  if (cache.has(file)) return cache.get(file);
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:id=>load(path.resolve(path.dirname(file),id+'.ts')),console,Date,Math,Set,Error});
  cache.set(file,exports); return exports;
}
const api = load('src/lib/partyEngine.ts');
let checks = 0, games = 0, rounds = 0;
const check = (condition,message) => {assert.ok(condition,message);checks++;};
for (const names of [['A','a','B'],['A','','B'],['A','B'],Array.from({length:17},(_,i)=>'Player '+i),['A','B','C'.repeat(25)]]) {assert.throws(()=>api.createLocalParty('likely','light',names,5));checks++;}
assert.throws(()=>api.createLocalParty('never','spicy',['A','B','C'],5),/supported question pack/);checks++;
for (const kind of ['likely','never','imposter']) for (const pack of ['light']) {
  const content=api.contentFor(kind,pack);check(new Set(content.map(x=>x.text)).size===content.length,'no duplicate content');
  check(content.length>=40,'substantial prompt deck');
  for (let size=3;size<=16;size++) for (const length of [5,10,15]) {
    let state=api.createLocalParty(kind,pack,Array.from({length:size},(_,i)=>'Friend '+i),length);
    const seen=new Set();
    for (let round=1;round<=length;round++) {
      check(state.round===round,'one round at a time');
      const text=kind==='imposter'?state.secret.word:state.prompt;
      check(!seen.has(text),'no repeated prompts in a game');seen.add(text);
      if (kind==='imposter') {
        const imp=state.secret.imposter;
        for(const player of state.players) {
          const role=api.localRole(state,player.id);
          check(role.role===(player.id===imp?'imposter':'crew'),'correct secret role');
          check(player.id===imp ? !role.word : role.word===text,'imposter never receives word');
          state=api.readyLocalPlayer(state,player.id);
        }
        check(state.phase==='clues','all roles before clues');
        state=api.openLocalVote(state);
        assert.throws(()=>api.submitLocalVote(state,imp,imp));checks++;
      }
      for(const [index,player] of state.players.entries()) {
        const vote=kind==='never' ? ['yes','no','skip'][index%3] : kind==='imposter' ? player.id===state.secret.imposter ? state.players.find(p=>p.id!==player.id).id : state.secret.imposter : state.players[0].id;
        const before=state;
        state=api.submitLocalVote(state,player.id,vote);
        check(before.ballots[player.id]===undefined,'updates do not mutate prior state');
        assert.throws(()=>api.submitLocalVote(state,player.id,vote));checks++;
      }
      check(state.phase==='reveal','all votes reveal');
      if(kind==='never') {check(state.result.yes+state.result.no+state.result.skipped===size,'confession tally conserves answers');check(state.players.every(p=>p.score===0),'confessions have no identifying score');}
      if(kind==='imposter') check(state.result.caught,'majority catches the imposter');
      if(kind==='likely') check(state.players.every(p=>p.score===round),'correct predictors earn one per round');
      state=api.nextLocalRound(state);rounds++;
    }
    check(state.phase==='finished','round cap ends game');games++;
  }
}
const players=['a','b','c','d'].map(id=>({id,name:id,score:0}));
check(!api.tallyParty('imposter',players,{a:'b',b:'a',c:'a',d:'b'},{imposter:'a',word:'test'}).caught,'a tie never catches the imposter');
check(api.tallyParty('likely',players,{a:'b',b:'a',c:'a',d:'b'}).winners.length===2,'likely supports tied winners');
check(api.tallyParty('likely',players,{a:'skip',b:'skip',c:'skip',d:'skip'}).winners.length===0,'all skips has no winner');
console.log(`PARTY_REGRESSIONS_OK ${checks} assertions, ${games} complete games, ${rounds} rounds`);
const library=load('src/lib/partyLibrary.ts');
let catalogueCount=0;
for(const kind of library.GAME_KINDS){
  const cards=api.contentFor(kind);catalogueCount+=cards.length;
  check(new Set(cards.map(c=>library.normalisePartyAnswer(c.text))).size===cards.length,kind+' unique cards');
  for(const card of cards){check(!!card.text&&!!card.category,'usable card');if(kind==='rather')check(card.choices.length===2&&card.choices.every(Boolean),'two real choices');if(kind==='taboo')check(card.forbidden.length===5&&card.forbidden.every(Boolean),'five forbidden clues');}
  const deck=api.balancedDeck(kind);check(new Set(deck).size===cards.length,'complete non-repeating deck');
}
check(library.GAME_KINDS.length===7,'seven curated games');check(catalogueCount===990,'edited question decks and retained word games are complete');
for(const retired of ['takes','charades','mindmeld']){assert.throws(()=>api.createLocalParty(retired,'light',['A','B','C'],5),/current games/);checks++;}
for(const kind of ['rather'])for(let size=2;size<=16;size++){
 let state=api.createLocalParty(kind,'light',Array.from({length:size},(_,i)=>'P'+i),5);
 for(let round=1;round<=5;round++){
  for(const [i,p]of state.players.entries())state=api.submitLocalVote(state,p.id,kind==='mindmeld'?i%2?'  Green   apple  ':'green apple':i%2?'a':'b');
  check(state.phase==='reveal','new private game reveals');
  check(Object.keys(state.ballots).length===0,'erase private answers after reveal');
  if(kind==='mindmeld')check(state.players.every(p=>p.score===round*(size-1)),'matching answers score once per other player');
  else check(state.players.every(p=>p.score===0),'opinion games never identify answers through scores');
  state=api.nextLocalRound(state);rounds++;
 }
 check(state.phase==='finished','new game finishes');games++;
}
for(const kind of ['quickfire','taboo'])for(let size=2;size<=16;size++)for(const turns of [1,2,3]){
 let state=api.createLocalParty(kind,'light',Array.from({length:size},(_,i)=>'P'+i),turns);
 let now=Date.now();const appearances=new Map();
 for(let i=0;i<size*turns;i++){
  check(state.phase==='perform-ready','private handoff before timed turn');const actor=state.performer;appearances.set(actor,(appearances.get(actor)??0)+1);
  state=api.performLocalAction(state,'perform-start',state.cursor,now);
  assert.throws(()=>api.performLocalAction(state,'perform-start',state.cursor,now));checks++;
  const cursor=state.cursor;now+=4000;
  state=api.performLocalAction(state,'perform-hit',cursor,now);
  if(kind!=='quickfire'){
   assert.throws(()=>api.performLocalAction(state,'perform-hit',cursor,now));checks++;
   state=api.performLocalAction(state,'perform-skip',state.cursor,now);
   const before=state.turn_points;now+=61000;
   state=api.performLocalAction(state,'perform-hit',state.cursor,now);check(state.result.points===before,'expired timer cannot earn points');
  }
  check(state.phase==='reveal'&&state.result.points===1,'timed score tallied exactly once');
  assert.throws(()=>api.performLocalAction(state,'perform-end',state.cursor,now));checks++;
  state=api.nextLocalRound(state);rounds++;
 }
 check(state.phase==='finished','timed game finishes');check([...appearances.values()].every(n=>n===turns),'everyone receives equal turns');check(state.players.every(p=>p.score===turns),'per-player score across rotations');games++;
}
const heist=load('src/lib/partyHeist.ts');
for(let size=3;size<=16;size++){
 const crew=Array.from({length:size},(_,i)=>({id:'p'+i}));const duty=new Map();
 for(let round=1;round<=size*2;round++){const cops=heist.heistCops(crew,round);check(cops.length===Math.max(1,Math.floor(size/3))&&cops.length<size,'one cop per three players, always a robber');for(const id of cops)duty.set(id,(duty.get(id)??0)+1);}
 check(duty.size===size&&new Set(duty.values()).size===1,'the badge rotates evenly');
 for(const length of [5,10,15]){
  let state=api.createLocalParty('heist','light',crew.map(p=>p.id),length);const seen=new Set();
  for(let round=1;round<=length;round++){
   check(state.phase==='vote'&&state.choices.length===4&&!seen.has(state.prompt),'a fresh four-target district each round');seen.add(state.prompt);
   assert.throws(()=>api.submitLocalVote(state,state.players[0].id,'4'));assert.throws(()=>api.submitLocalVote(state,state.players[0].id,state.players[1].id));checks+=2;
   const before=state.players.map(p=>p.score);
   for(const [i,p] of state.players.entries())state=api.submitLocalVote(state,p.id,i%5===4?'skip':String((i+round)%4));
   const r=state.result;check(state.phase==='reveal'&&Object.keys(state.ballots).length===0,'heist reveals once everyone has picked');
   check(r.skipped+Object.keys(r.picks).length===size,'every player is accounted for');
   for(const [i,p] of state.players.entries()){
    const pick=r.picks[p.id],cop=r.cops.includes(p.id),gain=r.gains[p.id]??0;
    check(p.score===before[i]+gain,'loot is banked exactly once');
    if(!pick)check(gain===0,'lying low earns nothing');
    else if(cop)check(gain===(Number(pick)+1)*(r.counts[pick]??0),'cops earn the loot for each robber busted');
    else check(gain===(r.guarded.includes(pick)?0:Number(pick)+1+Number(r.counts[pick]>=2)),'robbers bank unguarded loot plus the crew bonus');
   }
   state=api.nextLocalRound(state);rounds++;
  }
  check(state.phase==='finished','heist finishes');games++;
 }
}
const beat=['a','b','c','d'].map(id=>({id}));
let night=heist.tallyHeist(beat,{a:'3',b:'3',c:'3',d:'0'},1);
check(night.cops.join()==='a'&&night.gains.a===8&&night.gains.b===0&&night.gains.c===0&&night.gains.d===1&&night.guarded.join()==='3','a stakeout busts everyone at the target');
night=heist.tallyHeist(beat,{a:'0',b:'2',c:'2'},2);
check(night.cops.join()==='b'&&night.gains.b===3&&night.gains.c===0&&night.gains.a===1&&night.skipped===1&&night.gains.d===undefined,'missing answers lie low; the badge moves on');
night=heist.tallyHeist(beat,{a:'1',b:'3',c:'3',d:'skip'},1);
check(night.gains.a===0&&night.gains.b===5&&night.gains.c===5&&night.winners.length===2,'an unguarded crew splits nothing and earns the bonus');
const sip=load('src/lib/partySipRules.ts');
check(sip.sipInstruction({phase:'reveal',kind:'heist',players,result:heist.tallyHeist(players,{a:'3',b:'3',c:'0',d:'0'},1)})==='Busted: b, one sip.','busted robbers sip');
check(sip.sipInstruction({phase:'reveal',kind:'heist',players,result:heist.tallyHeist(players,{a:'3',b:'2',c:'0',d:'0'},1)})==='a caught nobody: one sip.','an empty stakeout sips');
let sample={phase:'reveal',players,kind:'likely',result:{counts:{},winners:['a','b'],skipped:0}};check(sip.sipInstruction(sample)==='a & b: one sip.','tied nominations share one sip each');sample={...sample,kind:'never',result:{counts:{},winners:[],skipped:0,yes:2}};check(!sip.sipInstruction(sample).includes('a:'),'confession sip rules never name individual answers');for(const kind of ['rather','quickfire','taboo','imposter'])check(!!sip.sipInstruction({...sample,kind}),'sip rule for '+kind);check(sip.sipInstruction({...sample,phase:'vote'})===null,'no premature drinking prompt');
const proto=api.tallyParty('mindmeld',players,{a:'__proto__',b:'__proto__',c:'ＡＰＰＬＥ',d:'apple'});
check(proto.matches.length===2&&proto.matches.every(x=>x.players.length===2),'matching normalises Unicode and accepts prototype-like text safely');
let marathon=api.createLocalParty('taboo','light',['A','B'],1);marathon.deck=marathon.deck.slice(0,2);marathon=api.performLocalAction(marathon,'perform-start',marathon.cursor);
for(let i=0;i<5;i++)marathon=api.performLocalAction(marathon,'perform-skip',marathon.cursor);
check(marathon.cursor===5&&marathon.phase==='perform','exhausted cards cycle without interrupting equal turns or resetting cursor');
console.log(`PARTY_LIBRARY_REGRESSIONS_OK ${checks} assertions, ${games} games, ${rounds} rounds, ${catalogueCount} play cards`);
