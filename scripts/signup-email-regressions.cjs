const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const output = ts.transpileModule(fs.readFileSync('supabase/functions/drink2-signup-email/handler.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const loaded = {}; new Function('exports', output)(loaded);
const { createSignupEmailHandler, signupEmailPayload } = loaded;
const token = 'a'.repeat(64), jobId = '11111111-1111-4111-8111-111111111111', runId = '22222222-2222-4222-8222-222222222222';
const job = { id: jobId,kind:'signup',display_name:'Drew',email:'test@example.invalid',handle:'test_user',total_users:31,occurred_at:'2026-10-17T20:00:00Z',payload:null };
let passed = 0;
const request = (body={action:'drain'}, bearer=token, method='POST') => new Request('https://example.invalid/worker', { method, headers:{ authorization:`Bearer ${bearer}`,'content-type':'application/json' }, ...(method==='POST'?{body:JSON.stringify(body)}:{}) });
function fixture(options={}) {
  const calls=[], emails=[], waits=[];
  const config={enabled:true,from:'DRINK2 <alerts@example.invalid>',to:'wycherleydrew@gmail.com',total_users:31,...options.config};
  const rpc = async (name,args) => {
    calls.push({name,args});
    if(options.failRpc===name)return{data:null,error:Error('database')};
    let data;
    if(name.endsWith('_auth'))data=options.badToken?null:config;
    else if(name.endsWith('_claim'))data=options.busy?null:{run_id:runId,jobs:[{...job,...options.job}],from:config.from,to:config.to};
    else if(name.endsWith('_payload'))data=args.email_payload;
    else if(name.endsWith('_finish'))data=options.lostLease?false:true;
    return{data,error:null};
  };
  const handler=createSignupEmailHandler({rpc,apiKey:()=>options.noKey?undefined:'unit-test-key-not-real',sleep:async(ms)=>waits.push(ms),fetch:async(url,init)=>{emails.push({url,init});if(options.networkError)throw Error('network');return new Response(JSON.stringify(options.providerBody??{id:'provider-test-id'}),{status:options.status??200,headers:{'retry-after':'300'}});}});
  return{handler,calls,emails,waits};
}
async function test(name,run){await run();passed++;console.log('PASS '+name);}
(async()=>{
  await test('unauthenticated requests cannot read counts or send email',async()=>{const f=fixture();assert.equal((await f.handler(request({},'bad'))).status,401);assert.equal(f.calls.length,0);});
  await test('an invalid private callback token is rejected',async()=>{const f=fixture({badToken:true});assert.equal((await f.handler(request())).status,401);assert.equal(f.emails.length,0);});
  await test('health reports a missing provider without claiming jobs',async()=>{const f=fixture({noKey:true});const r=await f.handler(request({action:'health'}));assert.equal((await r.json()).providerConfigured,false);assert.equal(f.calls.length,1);});
  await test('missing provider configuration cannot consume queued jobs',async()=>{for(const opt of [{noKey:true},{config:{from:null}}]){const f=fixture(opt);assert.equal((await f.handler(request())).status,503);assert.equal(f.calls.length,1);}});
  await test('disabled production delivery does not claim or send',async()=>{const f=fixture({config:{enabled:false}});assert.equal((await f.handler(request())).status,200);assert.equal(f.calls.length,1);assert.equal(f.emails.length,0);});
  await test('successful delivery stores its provider ID and releases the lease',async()=>{const f=fixture();assert.equal((await f.handler(request())).status,200);assert.equal(f.emails.length,1);assert.equal(f.emails[0].init.headers['idempotency-key'],'drink2-signup/'+jobId);assert.equal(f.calls.find(x=>x.name.endsWith('_finish')).args.message_id,'provider-test-id');assert.ok(f.calls.some(x=>x.name.endsWith('_release')));assert.deepEqual(f.waits,[650]);});
  await test('request bodies cannot override the destination',async()=>{const f=fixture();await f.handler(request({action:'drain',to:'outsider@example.invalid'}));assert.deepEqual(JSON.parse(f.emails[0].init.body).to,['wycherleydrew@gmail.com']);});
  await test('a stored message is reused unchanged after configuration changes',async()=>{const payload=signupEmailPayload(job,'Original <first@example.invalid>','wycherleydrew@gmail.com');const f=fixture({job:{payload},config:{from:'Changed <second@example.invalid>'}});await f.handler(request());assert.deepEqual(JSON.parse(f.emails[0].init.body),payload);});
  await test('429 and provider outages retain a retryable job and Retry-After',async()=>{for(const status of[429,500,503]){const f=fixture({status,providerBody:{error:'temporary'}});await f.handler(request());const result=f.calls.find(x=>x.name.endsWith('_finish')).args;assert.equal(result.retryable,true);assert.equal(result.retry_after,300);assert.equal(result.message_id,null);}});
  await test('invalid payload responses are marked terminal',async()=>{for(const status of[400,409,422]){const f=fixture({status});await f.handler(request());assert.equal(f.calls.find(x=>x.name.endsWith('_finish')).args.retryable,false);}});
  await test('transport errors retain the same retry key and queue state',async()=>{const f=fixture({networkError:true});await f.handler(request());const result=f.calls.find(x=>x.name.endsWith('_finish')).args;assert.equal(result.error_code,'transport_error');assert.equal(result.retryable,true);assert.equal(result.message_id,null);});
  await test('a failed post-send acknowledgement releases the job for safe retry',async()=>{const f=fixture({failRpc:'drink2_signup_email_finish'});assert.equal((await f.handler(request())).status,500);assert.equal(f.emails.length,1);assert.ok(f.calls.some(x=>x.name.endsWith('_release')));});
  await test('a failed payload save never sends an unrecorded message',async()=>{const f=fixture({failRpc:'drink2_signup_email_payload'});assert.equal((await f.handler(request())).status,500);assert.equal(f.emails.length,0);assert.ok(f.calls.some(x=>x.name.endsWith('_release')));});
  await test('a busy worker cannot claim a second batch',async()=>{const f=fixture({busy:true});assert.equal((await f.handler(request())).status,200);assert.equal(f.emails.length,0);});
  await test('test delivery is explicit, marked, and uses the existing count',async()=>{const f=fixture({config:{enabled:false},job:{kind:'test'}});assert.equal((await f.handler(request({action:'test',job_id:jobId}))).status,200);const payload=JSON.parse(f.emails[0].init.body);assert.match(payload.subject,/TEST/);assert.match(payload.text,/Total registered users: 31/);assert.match(payload.text,/No real account was created/);assert.equal(f.calls.find(x=>x.name.endsWith('_claim')).args.only_test,jobId);});
  await test('names are escaped and email timestamps use New Zealand time',async()=>{const payload=signupEmailPayload({...job,display_name:'<script>\r\nBcc: bad</script>'},'sender@example.invalid','wycherleydrew@gmail.com');assert.doesNotMatch(payload.subject,/[\r\n]/);assert.doesNotMatch(payload.html,/<script>/);assert.match(payload.html,/&lt;script&gt;/);assert.match(payload.text,/18 Oct 2026/);assert.match(payload.text,/New Zealand time/);});
  console.log(`SIGNUP_EMAIL_REGRESSIONS_OK ${passed} passed`);
})().catch(error=>{console.error(error);process.exitCode=1;});
