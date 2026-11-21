// Creates disposable anonymous QA identities; remove using the emitted fixture IDs.
// Uses only the public client key. Never uses a service-role key.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
const env=fs.readFileSync('.env','utf8');
const read=name=>env.match(new RegExp('^'+name+'=(.*)$','m'))?.[1].trim().replace(/^['"]|['"]$/g,'');
const url=read('EXPO_PUBLIC_SUPABASE_URL'),key=read('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
const file='.codex-audit/party-live-fixture.json';
const clients=[];let fixture;
const checked=async promise=>{const {data,error}=await promise;if(error)throw Error(error.message);return data;};
if(process.argv.includes('--prepare')) {
  fixture={url,key,users:[]};
  fs.writeFileSync(file,JSON.stringify(fixture));
  for(const name of ['Drew','Olivia','Noah','Outsider']) {
    const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const data=await checked(client.auth.signInAnonymously({options:{data:{display_name:name}}}));
    await checked(client.from('profiles').update({display_name:name}).eq('id',data.user.id));
    fixture.users.push({id:data.user.id,name,session:{access_token:data.session.access_token,refresh_token:data.session.refresh_token}});
    fs.writeFileSync(file,JSON.stringify(fixture));clients.push(client);
  }
  const event=await checked(clients[0].rpc('create_event_atomic',{input_title:'DRINK2 Games QA · disposable',input_event_type:'party',input_starts_at:new Date(Date.now()+3600000).toISOString(),input_visibility:'private',input_own_role:'host',input_people:fixture.users.slice(1,3).map(u=>({user_id:u.id,name:u.name,role:'guest'})),input_time_zone:'Pacific/Auckland'}));
  fixture.eventId=event.id;fs.writeFileSync(file,JSON.stringify(fixture));
  console.log('PARTY_FIXTURE_READY',event.id,fixture.users.map(u=>u.id).join(','));
} else {
  fixture=JSON.parse(fs.readFileSync(file,'utf8'));
  for(const user of fixture.users) {const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});await checked(client.auth.setSession(user.session));clients.push(client);}
}
const call=(index,op,payload={})=>checked(clients[index].rpc('party_action',{target_event_id:fixture.eventId,operation:op,payload}));
const snapshot=index=>checked(clients[index].rpc('party_snapshot',{target_event_id:fixture.eventId}));
for(const kind of ['likely','imposter','never','rather','quickfire','taboo']) {
  let s=await snapshot(0);if(s.room&&s.room.phase!=='finished')await call(0,'end',{id:s.room.id});
  const performance=['quickfire','charades','taboo'].includes(kind);
  const created=await Promise.all([call(0,'create',{kind,pack:'light',rounds:performance?1:5}),call(1,'create',{kind,pack:'light',rounds:performance?1:5})]);
  assert.equal(created[0].room.id,created[1].room.id,'simultaneous create shares one room');
  const id=created[0].room.id;const host=fixture.users.findIndex(u=>u.id===created[0].room.host);
  await Promise.all([0,1,2].map(i=>call(i,'join',{id})));
  s=await call(host,'start',{id,round:0});
  if(performance){
    assert.equal(s.room.rounds,3,'all players get one turn');
    const actor=fixture.users.findIndex(u=>u.id===s.room.performer),other=[0,1,2].find(i=>i!==actor);
    const view=await snapshot(other);assert.equal(view.room.prompt,'');assert.equal(view.room.forbidden.length,0,'secret clues never sent to other clients');
    s=await call(actor,'perform-start',{id,round:1,cursor:s.room.cursor});
    if(kind==='quickfire')await new Promise(resolve=>setTimeout(resolve,3200));
    const cursor=s.room.cursor;
    await Promise.all([call(actor,'perform-hit',{id,round:1,cursor}),call(actor,'perform-hit',{id,round:1,cursor})]);
    s=await snapshot(actor);assert.equal(s.room.turn_points,1,'concurrent retries score once');
    if(kind!=='quickfire')s=await call(actor,'perform-end',{id,round:1,cursor:s.room.cursor});
    assert.equal(s.room.phase,'reveal');assert.equal(s.room.result.points,1);
    s=await call(host,'next',{id,round:1});assert.notEqual(s.room.performer,fixture.users[actor].id,'rotation advances actor');
    await call(host,'end',{id});console.log('PASS real API:',kind,'private actor cards, equal turns, concurrent scoring retry, timer and actor rotation');continue;
  }
  if(kind==='imposter') {
    const views=await Promise.all([0,1,2].map(snapshot));
    assert.equal(views.filter(v=>v.room.role==='imposter').length,1);
    assert.equal(views.find(v=>v.room.role==='imposter').room.word,null);
    await Promise.all([0,1,2].map(i=>call(i,'ready',{id,round:1})));
    assert.equal((await snapshot(host)).room.phase,'clues');await call(host,'vote-open',{id,round:1});
  }
  await Promise.all([0,1,2].map(async i=>{
    const answer=kind==='never'?['yes','no','skip'][i]:kind==='imposter'?fixture.users[(i+1)%3].id:kind==='mindmeld'?['  Green   apple  ','green apple','pear'][i]:['rather','takes'].includes(kind)?['a','b','skip'][i]:fixture.users[1].id;
    await call(i,'answer',{id,round:1,answer});
  }));
  s=await snapshot(host);assert.equal(s.room.phase,'reveal');assert.ok(s.room.result);
  if(kind==='likely')assert.equal(s.room.result.counts[fixture.users[1].id],3);
  if(kind==='never')assert.deepEqual([s.room.result.yes,s.room.result.no,s.room.result.skipped],[1,1,1]);
  if(['rather','takes'].includes(kind))assert.deepEqual(s.room.result.counts,{a:1,b:1});
  if(kind==='mindmeld'){assert.equal(s.room.result.matches.length,2);assert.equal(s.room.result.matches[0].players.length,2);assert.equal(s.room.players.reduce((sum,p)=>sum+p.score,0),2);}
  assert.equal(s.room.mine,null,'individual answers erased after tally');
  const outsider=await clients[3].rpc('party_snapshot',{target_event_id:fixture.eventId});assert.ok(outsider.error);
  await call(host,'end',{id});
  console.log('PASS real API:',kind,'concurrent creation, joins, private state, concurrent ballots, one reveal, outsider denial');
}
console.log('PARTY_LIVE_SMOKE_OK');
await Promise.all(clients.map(c=>c.removeAllChannels()));
