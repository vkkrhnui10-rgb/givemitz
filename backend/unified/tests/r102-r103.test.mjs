// R102 account deletion + hourly clean-up, R103 phone line: everything that needs no database.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {accountRoute} from '../supabase/functions/_shared/account.mjs'
import {housekeeping} from '../supabase/functions/_shared/housekeeping.mjs'
import {phoneRequest,render,read,talk} from '../supabase/functions/_shared/quiz-phone.mjs'
import {signedDelete,signedPut} from '../supabase/functions/campaign-media/core.mjs'
const U='11111111-1111-4111-8111-111111111111',respond=(d,st)=>({status:st,body:d});
const ok={pending:true,cancellable:true,due_at:'2027-01-06T00:00:00Z',blocker:null,campaigns:2,participants:5};

test('account deletion: needs the account email again; blockers and a missing R102 have their own codes',async()=>{
  const calls=[];const go=(b,r={data:ok})=>accountRoute({action:'account-deletion',...b},{id:U,email:'Me@X.co'},{respond,rpc:async(n,a)=>{calls.push([n,a]);return r}});
  assert.equal(await accountRoute({action:'other'},{},{}),null);
  assert.equal((await go({op:'now'})).status,400);
  for(const email of [undefined,'','you@x.co'])assert.equal((await go({op:'request',email})).body.code,'EMAIL_MISMATCH');
  assert.equal(calls.length,0);
  assert.deepEqual(await go({op:'request',email:' me@x.co '}),{status:200,body:ok});
  assert.deepEqual(calls,[['gm_r102_account',{p_actor:U,p_action:'request'}]]);
  assert.equal((await go({op:'status'},{error:{code:'PGRST202'}})).body.code,'MODULE_LOCKED');
  assert.equal((await go({op:'request',email:'me@x.co'},{error:{code:'23514',message:'RUNNING_CAMPAIGN'}})).body.code,'RUNNING_CAMPAIGN');
  assert.equal((await go({op:'request',email:'me@x.co'},{error:{code:'23514',message:'OPERATOR'}})).body.code,'OPERATOR');
});

const job=(over={},db={})=>{const log=[];const steps=[{more:true},{emptied:U},{idle:true}];
  return {log,run:()=>housekeeping({rpc:async(n,a)=>{log.push(n);if(n in db)return db[n];return {data:{gm_r102_account_step:()=>steps.shift(),gm_r102_account_done:()=>true,gm_r102_media_claim:()=>['a','b'],gm_r102_media_done:()=>true,gm_r62_rate_cleanup:()=>3,gm_r66_mcp_cleanup:()=>0}[n]()}},
    closeAccount:async()=>true,deletePicture:async k=>k==='a',sweepProofs:async()=>null,...over})}};
test('clean-up: every part runs, and one that fails does not stop the others',async()=>{
  assert.deepEqual(await job().run(),{proofs:'off',accounts:{closed:1,bites:3},pictures:{deleted:1,failed:1},rate:3,claude_log:0});
  const x=await job({sweepProofs:async()=>{throw Error('x')}},{gm_r102_media_claim:{error:{code:'PGRST202'}}}).run();
  assert.equal(x.proofs,'failed');assert.equal(x.pictures,'not applied');assert.equal(x.accounts.closed,1);
});
test('clean-up: an account that Auth did not close is never marked as done',async()=>{
  const j=job({closeAccount:async()=>false});assert.equal((await j.run()).accounts,'failed');assert.ok(!j.log.includes('gm_r102_account_done'));
});
test('the publisher wakes the clean-up only behind its switch',()=>{
  const s=readFileSync(new URL('../supabase/functions/snapshot-publisher/index.ts',import.meta.url),'utf8');
  assert.match(s,/GIVEMITZ_HOUSEKEEPING_ENABLED'\)==='true'&&new Date\(\)\.getUTCMinutes\(\)===7\)/); // once an hour
  assert.ok(s.indexOf('equalSecret(req.headers')<s.indexOf('functions/v1/housekeeping'));
});
test('a public picture is deleted with a signed DELETE, and only a campaign picture',async()=>{
  const cfg={account:'a'.repeat(32),bucket:'b',access:'A'.repeat(20),secret:'s'.repeat(40)},key=`campaigns/${U}/cover-${U}.png`;
  const d=await signedDelete(cfg,key);assert.match(d.headers.authorization,/SignedHeaders=host;x-amz-content-sha256;x-amz-date,/);assert.equal(d.headers['content-type'],undefined);
  assert.match((await signedPut(cfg,key,new Uint8Array([1]),'image/png')).headers.authorization,/SignedHeaders=cache-control;content-type;host/);
  await assert.rejects(signedDelete(cfg,`proofs/${U}/${U}.png`));await assert.rejects(signedPut(cfg,key,new Uint8Array(),'text/html'));
});

const K='k'.repeat(40),env=o=>k=>({GIVEMITZ_PHONE_ENABLED:'true',GIVEMITZ_PHONE_KEY:K,...o})[k];
const call=(p,o,rpc=async()=>({data:{step:'NO_GAME'}}))=>phoneRequest(new URLSearchParams(p),{env:env(o),rpc});
test('phone line: closed until configured, and only for the phone company',async()=>{
  assert.equal((await call({key:K},{GIVEMITZ_PHONE_ENABLED:''})).status,503);assert.equal((await call({key:'short'},{GIVEMITZ_PHONE_KEY:'short'})).status,503);
  assert.equal((await call({})).status,403);assert.equal((await call({key:K+'x'})).status,403);
});
test('phone line: the number never leaves as a number, and three wrong codes end the call',async()=>{
  const seen=[];const rpc=async(n,a)=>{seen.push(a);return {data:{step:'NO_GAME'}}};
  const r=await call({key:K,ApiPhone:'0501234567',code:'312345'},{},rpc);
  assert.match(r.text,/=code2,,6,6,/);assert.match(seen[0].p_phone,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(seen),/0501234567|501234567/);
  assert.match((await call([['key',K],['ApiPhone','0501234567'],['code','312345'],['code2','1'],['code3','222222']],{},rpc)).text,/go_to_folder=hangup$/);
  assert.equal((await call({key:K,ApiPhone:'0501234567',hangup:'yes'},{},rpc)).text,'noop=bye');
});
test('phone line: text of an organiser cannot change the command',()=>{
  const s=render({say:['שלום & go_to_folder=/1 , a.b-c "ד" ח\u05b8כ'],ask:{name:'a0',max:1,min:1,sec:5,keys:'12',optional:true}});
  assert.equal(s,'read=t-שלום go_to_folder /1 a b c ד חכ=a0,,1,1,5,No,yes,,,12,1,Ok,N,,no');
  assert.equal(render({say:[],ask:{name:'w_x',max:1,min:1,sec:5,optional:true}},'gm_wait').split('=')[1],'f-gm_wait');
  assert.equal(render({say:[],ask:{name:'w_x',max:1,min:1,sec:5,optional:true}},'../x').split('=')[1],'t-ממתינים');
});
test('phone line: the last key of a question counts, and odd keys are not an answer',()=>{
  const p=q=>read(new URLSearchParams(q));
  assert.deepEqual([p('a0=1&a3=2&a3=4').q,p('a0=1&a3=2&a3=4').digits],[3,[4]]);assert.deepEqual(p('a1=133').digits,[1,3]);
  assert.equal(p('a1=N').digits,null);assert.equal(p('a1=N').badKeys,false);assert.equal(p('a1=9').badKeys,true);
  assert.match(talk(p(''),{step:'CLOSED',reason:'FULL'}).say[0],/מלא/);
});

test('the outside clock is accepted only through the hash of its value', () => {
  const s = readFileSync(new URL('../supabase/functions/snapshot-publisher/index.ts', import.meta.url), 'utf8')
  assert.match(s, /GIVEMITZ_SNAPSHOT_CLOCK_SHA256/)
  assert.match(s, /!equalSecret\(sent,SECRET\)&&!await fromClock\(sent\)\)return json\(\{error:'Forbidden'\},403\)/)
})
