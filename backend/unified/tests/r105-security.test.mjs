// R105 (security review), the Edge half: one report = quantity 1, nothing about the open quiz answer in `me`, one IPv6 network =
// one rate-limit bucket, operator writes need a fresh second factor. No DB, no network. The DB half: candidates/tests/r105_test.sql.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {createAbuseGuard,campaignApiRoute,ipBucket} from '../supabase/functions/_shared/abuse-guard.mjs';
import {playerState} from '../supabase/functions/_shared/live-quiz.mjs';

const src=p=>stripTypeScriptTypes(readFileSync(new URL('../supabase/functions/'+p,import.meta.url),'utf8').replace(/^import .*;$/gm,''),{mode:'strip'});
const actor='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',origin='https://app.givemitz.test';
const id=(c,i)=>`${c.repeat(8)}-${c.repeat(4)}-4${c.repeat(3)}-8${c.repeat(3)}-${c.repeat(11)}${i}`;

function api(){
 let handler;const calls=[];
 const sdk={auth:{getUser:async()=>({data:{user:null},error:{}})},rpc:async(name,args)=>{calls.push({name,args});
  if(name==='gm_submit_batch')return {data:args.p_reports.map(r=>({client_request_id:r.client_request_id,status:'accepted',submission_id:id('f',1)})),error:null};
  return {data:name==='gm_submit'?id('f',1):name==='gm_r62_rate_take'?{allowed:true}:null,error:null};}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:origin,GIVEMITZ_RECOVERY_DERIVATION_SECRET:'s'.repeat(40)};
 runInNewContext(src('campaign-api/index.ts'),{createAbuseGuard,campaignApiRoute,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console:{...console,error(){}},fetch:async()=>{throw Error('Unexpected network')}});
 return {calls,run:body=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin,'content-type':'application/json','cf-connecting-ip':'203.0.113.7'},body:JSON.stringify(body)}))};
}
const report=(i,quantity)=>({campaign_id:campaign,run_id:campaign,mission_id:campaign,profile_id:id('c',i),client_request_id:id('e',i),device_token:'a'.repeat(64),quantity,answers:{quantity}});

test('1: a single report with any quantity but 1 never reaches the database; 1 does',async()=>{
 for(const q of [2,5000,0.5,1.01,0,-1,'1',null]){const h=api(),r=await h.run({action:'submit-report',...report(1,q)});assert.ok(r.status>=400,`quantity ${q}`);assert.ok(!h.calls.some(c=>/submit/.test(c.name)),`quantity ${q}`);}
 const h=api(),r=await h.run({action:'submit-report',...report(1,1)});assert.equal(r.status,200);assert.equal(h.calls.find(c=>c.name==='gm_submit').args.p_quantity,1);
});
test('1: in a batch only the forged report is refused, the others are saved',async()=>{
 const h=api(),r=await h.run({action:'submit-report-batch',reports:[report(1,1),report(2,5000),report(3,1)]});assert.equal(r.status,200);
 assert.deepEqual(Array.from(h.calls.find(c=>c.name==='gm_submit_batch').args.p_reports,x=>x.client_request_id),[id('e',1),id('e',3)]);
 assert.match(await r.text(),new RegExp(`"${id('e',2)}","status":"rejected","code":"INVALID_INPUT"`));
});

const NOW=1_800_000_000_000;
function quiz(state,correct){
 const prev={q:0,choice:['o1'],correct:true,points:900,at_ms:1};
 return {now:NOW,players:3,public:{state,competition:'solo',question:{index:1,total:3},endsAt:NOW+9000},
  me:{player:{name:'n',avatar:'a',removed:false},rank:2,answers:[prev,{q:1,choice:['o1'],correct,points:correct?800:0,at_ms:5}],standing:{score:900+(correct?800:0),correct:1+(correct?1:0),answered:2}}};
}
test('5: before the reveal a right and a wrong answer give the same `me`; after it the count is right',()=>{
 for(const st of ['QUESTION_OPEN','QUESTION_LOCKED']){
  const a=playerState(quiz(st,true)).me,b=playerState(quiz(st,false)).me;
  assert.deepEqual(a,b,st);assert.equal(a.correctCount,1);assert.equal(a.score,900);
 }
 assert.equal(playerState(quiz('ANSWER_REVEAL',true)).me.correctCount,2);assert.equal(playerState(quiz('ANSWER_REVEAL',false)).me.correctCount,1);
});

test('10: an IPv6 network is one bucket (/64), IPv4 stays as it is, odd values are not merged',()=>{
 assert.equal(ipBucket('2001:db8:1:2::1'),ipBucket('2001:0DB8:0001:0002:ffff:1:2:3'));
 assert.notEqual(ipBucket('2001:db8:1:2::1'),ipBucket('2001:db8:1:3::1'));
 assert.equal(ipBucket('::ffff:203.0.113.7'),'203.0.113.7');assert.equal(ipBucket('::ffff:cb00:7107'),'203.0.113.7');
 assert.equal(ipBucket('fe80::1%eth0'),'fe80:0:0:0::/64');assert.equal(ipBucket('[2001:db8:1:2::1]:443'),'2001:db8:1:2::/64');assert.equal(ipBucket('203.0.113.7'),'203.0.113.7');
 for(const odd of [null,'','x:y','1:2:3','1::2::3','1:2:3:4:5:6:7:8:9'])assert.equal(ipBucket(odd),odd);
});
test('10: changing the address inside one /64 no longer buys more tries, in memory and in the database key',async()=>{
 const tries=async ip=>{const keys=new Set();const g=createAbuseGuard({env:k=>k==='GIVEMITZ_RATE_LIMIT_SECRET'?'s'.repeat(40):'',rpc:async(_n,a)=>{keys.add(a.p_ip_key);return {data:{allowed:true}}},now:()=>NOW,cryptoImpl:webcrypto});
  let ok=0;for(let i=0;i<100;i++)if(!await g.check({headers:new Headers({'cf-connecting-ip':ip(i)})},'recover',null))ok++;return [ok,keys.size];};
 assert.deepEqual(await tries(i=>'2001:db8:1:3::'+(i+1).toString(16)),[30,1]);
 assert.deepEqual(await tries(i=>`2001:db8:1:${(i+1).toString(16)}::1`),[100,100]);
});

const WRITES={'price-save':{},'discount-save':{},grant:{},'account-suspend':{},extend:{},'raffle-approve':{},'raffle-daily-approve':{},'raffle-final-approve':{},'kind-defaults-set':{kind:'school',addons:[]},'style-library-save':{},setting:{},'asset-save':{}};
function workspace(amr){
 let handler;const calls=[];const token='h.'+Buffer.from(JSON.stringify({sub:actor,role:'authenticated',aud:'authenticated',exp:Date.now()/1000+600,aal:'aal2',amr})).toString('base64url')+'.s';
 const sdk={auth:{getUser:async()=>({data:{user:{id:actor,email_confirmed_at:'yes',factors:[{status:'verified'}]}}})},rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return {data:true};calls.push({name,args});return {data:{ok:true}};}};
 const e={SUPABASE_URL:'https://db.test',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:origin};
 runInNewContext(src('campaign-workspace/index.ts'),{createClient:()=>sdk,Deno:{env:{get:k=>e[k]},serve:f=>handler=f},Request,Response,Headers,TextEncoder,TextDecoder,Uint8Array,crypto:webcrypto,atob,AbortSignal,fetch:async()=>{throw Error('Unexpected network')}});
 return {calls,post:body=>handler(new Request('https://edge.test',{method:'POST',headers:{origin,authorization:'Bearer '+token},body:JSON.stringify({campaign_id:campaign,...body})}))};
}
test('11: every operator write needs a second factor from the last 10 minutes; reads do not',async()=>{
 const t=Date.now()/1000;
 for(const amr of [undefined,[],[{method:'password',timestamp:t}],[{method:'totp',timestamp:t-700}],[{method:'totp',timestamp:t+3600}],['totp']])
  for(const [a,b] of Object.entries(WRITES)){const h=workspace(amr),r=await h.post({action:'control-'+a,...b});assert.equal(r.status,403,a);assert.match(await r.text(),/REAUTH_REQUIRED/);assert.equal(h.calls.length,0,a);}
 for(const a of Object.keys(WRITES)){const h=workspace([{method:'password',timestamp:t-9000},{method:'totp',timestamp:t-60}]),r=await h.post({action:'control-'+a,...WRITES[a]});assert.notEqual(r.status,403,a);}
 for(const a of ['overview','prices','campaign','kind-defaults']){const h=workspace([{method:'totp',timestamp:t-7000}]);assert.equal((await h.post({action:'control-'+a})).status,200,a);}
});
