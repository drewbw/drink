// Read-only checks under one disposable identity. Never creates a watch or publishes anything.
const fs=require('node:fs'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{createClient}=require('@supabase/supabase-js');
const env=fs.readFileSync('.env','utf8'),read=name=>env.match(new RegExp('^'+name+'=(.*)$','m'))?.[1].trim().replace(/^['"]|['"]$/g,'');
const checked=async work=>{const{data,error}=await work;if(error)throw Error(error.message);return data;};
(async()=>{
 const client=createClient(read('EXPO_PUBLIC_SUPABASE_URL'),read('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});const run=randomUUID();
 try{
  const denied=await client.rpc('get_bottle_price_history',{bottle:randomUUID()});assert(denied.error);
  const auth=await checked(client.auth.signInAnonymously({options:{data:{display_name:'Private History QA',price_history_qa:run}}}));
  fs.writeFileSync('.codex-audit/full-price-history-identity.json',JSON.stringify({id:auth.user.id,run}));
  const catalogue=await checked(client.rpc('get_price_catalogue'));assert(catalogue.length>=555);let observations=0;const starts=[];
  for(let i=0;i<catalogue.length;i+=5){
   await Promise.all(catalogue.slice(i,i+5).map(async bottle=>{
    const page=await checked(client.rpc('get_bottle_price_history',{bottle:bottle.id}));
    assert.equal(page.product.id,bottle.id);assert.equal(page.period,'all');assert(page.summary.count>=1,bottle.name+' missing history');
    assert(page.observations.length>=1);assert(page.series.length>=1);assert(page.series.some(s=>s.points.length>=1));
    assert.equal(page.summary.count>=200?200:page.summary.count,page.observations.length);observations+=page.summary.count;starts.push(page.summary.first_at);
   }));
  }
  const market=await checked(client.rpc('get_price_market',{market_country:'NZ'}));assert.equal(market.watches.length,0);
  const result={bottles:catalogue.length,verified_records:observations,oldest_record:starts.sort()[0],default_period:'all',created_watches:0};
  fs.writeFileSync('.codex-audit/full-price-history-live-proof.json',JSON.stringify(result,null,2));console.log('FULL_PRICE_HISTORY_LIVE_OK',JSON.stringify(result));
 }finally{await client.auth.signOut();}
})().catch(error=>{console.error(error.message);process.exitCode=1;});
