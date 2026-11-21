// Disposable private QA identities; never posts to Everyone or a real user's feed.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto'),ts=require('typescript'),{createClient}=require('@supabase/supabase-js');
const env=fs.readFileSync('.env','utf8'),read=name=>env.match(new RegExp('^'+name+'=(.*)$','m'))?.[1].trim().replace(/^['"]|['"]$/g,'');
const url=read('EXPO_PUBLIC_SUPABASE_URL'),key=read('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
const checked=async work=>{const {data,error}=await work;if(error)throw Error(error.message);return data;};
const withTimeout=async(work,ms=15000,message='Timed out')=>{let timer;try{return await Promise.race([work,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error(message)),ms))]);}finally{clearTimeout(timer);}};
function load(file,deps){const module={exports:{}};vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{module,exports:module.exports,require:name=>{if(name in deps)return deps[name];if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'),deps);return require(name);},setTimeout,clearTimeout,Date,Intl,URL,console});return module.exports;}
(async()=>{
 const run=randomUUID(),clients=[],identities=[];let staged,id,monitor;
 const fixture='.codex-audit/market-moment-smoke-identities.json';
 try{
  for(const role of ['Author','Reader']){
   const c=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});clients.push(c);
   const result=await checked(c.auth.signInAnonymously({options:{data:{display_name:'Private Upload QA '+role,market_moment_qa:run}}}));
   identities.push(result.user.id);fs.writeFileSync(fixture,JSON.stringify({run,ids:identities}));
  }
  const [author,reader]=clients;const relationship=await checked(author.rpc('send_friend_request',{target_user_id:identities[1]}));
  await checked(reader.rpc('respond_friend_request',{target_friendship_id:(Array.isArray(relationship)?relationship[0]:relationship).friendship_id,accept_request:true}));
  const catalogue=await checked(author.rpc('get_price_catalogue'));assert.equal(catalogue.length,350);assert(catalogue.every(p=>p.image_url));
  const initial=await checked(author.rpc('get_price_market',{market_country:'NZ'}));assert.equal(initial.watches.length,0);assert.equal(initial.products.length,0);
  const home=await checked(author.rpc('get_home_price_market'));assert.equal(home.drops.length,0);assert(home.sales.length>0);
  monitor=catalogue.find(p=>p.name==='Smirnoff Vodka 1L');assert(monitor);
  await checked(author.rpc('set_price_monitor',{watched_product:monitor.id,price_target:1500,alert_style:'ringtone'}));
  let market=await checked(author.rpc('get_price_market',{market_country:'NZ'}));assert.equal(market.watches[0].alert_mode,'ringtone');assert(market.products[0].offers.length>=2);
  await checked(author.from('price_watches').delete().eq('product_id',monitor.id));monitor=null;
  market=await checked(author.rpc('get_price_market',{market_country:'NZ'}));assert.equal(market.watches.length,0);
  console.log('PASS live API: empty start, 350 bottle icons, actual shared sales, bottle monitor with multiple chains, saved ringtone, removal');
  id=randomUUID();let uploads=0,lost=false;
  const proxy={rpc:async(name,args)=>{const result=await author.rpc(name,args);if(name==='moments_api'&&args.operation==='prepare')staged=result.data;if(name==='moments_api'&&args.operation==='publish'&&!result.error&&!lost){lost=true;return{data:null,error:{message:'Simulated lost publish response'}};}return result;},storage:{from:bucket=>({upload:async(...args)=>{uploads++;return author.storage.from(bucket).upload(...args);}})}};
  const photo=path.resolve('assets/price-products/smirnoff-red-700.jpg');
  const moments=load('src/lib/moments.ts',{'./supabase':{supabase:proxy,getSessionUser:()=>author.auth.getUser()},'./network':{withTimeout},'@react-native-async-storage/async-storage':{},'expo-media-library/legacy':{},'react-native':{Platform:{OS:'android',Version:35}},'expo-file-system':{File:class{constructor(uri){this.uri=uri;}get size(){return fs.statSync(this.uri).size;}async arrayBuffer(){const data=fs.readFileSync(this.uri);return data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength);}}}});
  const draft={id,ownerId:identities[0],recipients:[identities[1]],audience:'friends',kind:'photo',mime:'image/jpeg',bytes:fs.statSync(photo).size,duration:0,uri:photo,thumbnail:photo,caption:'Private upload verification',preset:'custom'};
  await assert.rejects(moments.publishMoment(draft,()=>{}),/Simulated lost publish response/);
  assert.equal((await moments.publishMoment(draft,()=>{})).id,id);assert.equal(uploads,2,'Retry repeated uploads after successful publish');
  const feed=await checked(reader.rpc('moments_api',{operation:'feed',payload:{}}));assert.equal(feed.posts.filter(p=>p.id===id).length,1);
  const signed=await checked(reader.storage.from('moments').createSignedUrl(staged.media_path,60));const response=await fetch(signed.signedUrl);assert.equal(response.status,200);assert.equal((await response.arrayBuffer()).byteLength,draft.bytes);
  console.log('PASS live photo pipeline: real bytes to private Storage, atomic publish, recipient feed, signed download, lost-response retry without duplicate post or uploads');
 }finally{
  if(clients[0]){
   if(monitor)await clients[0].from('price_watches').delete().eq('product_id',monitor.id);
   if(id)await clients[0].rpc('moments_api',{operation:'delete',payload:{id}});
   if(staged)await clients[0].storage.from('moments').remove([staged.media_path,staged.thumbnail_path]);
  }
  await Promise.allSettled(clients.map(c=>c.auth.signOut()));
 }
 console.log('MARKET_MOMENT_LIVE_SMOKE_OK private test post and uploaded objects removed');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
