// R59 (ws-participant): static candidate checks, mission-rules helpers, campaign-api routes (participant-missions,
// admin-mission-rules) and campaign-proof retention/policy actions. No DB, no network.
// DB behaviour: tests/r59_participant_proof_pg17.sql (rolled back).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto,createHash} from 'node:crypto';
import * as rules from '../supabase/functions/_shared/mission-rules.mjs';
import * as shopCore from '../supabase/functions/_shared/reward-shop.mjs';
import * as proofCore from '../supabase/functions/campaign-proof/core.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('supabase/candidates/r59_participant_proof_candidate.sql').replace(/--.*$/gm,'');
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',C='cccccccc-cccc-4ccc-8ccc-cccccccccccc',D='dddddddd-dddd-4ddd-8ddd-dddddddddddd',E='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

test('R59 candidate: drift guard, no redefinition of any existing function, service-role only, verify block',()=>{
 assert.match(sql,/^BEGIN;/m);assert.match(sql,/COMMIT;\s*$/);
 assert.match(sql,/R59_VERSION_DRIFT: R3\/R54 not applied/);assert.match(sql,/R59_VERSION_DRIFT: already applied/);
 assert.doesNotMatch(sql,/CREATE OR REPLACE FUNCTION/i,'R59 must not redefine existing functions');
 for(const f of [...sql.matchAll(/CREATE FUNCTION public\.(\w+)/g)].map(m=>m[1]))assert.match(f,/^gm_r59_/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.gm_r59_proof_policy\(\)/);
 assert.doesNotMatch(sql,/GRANT [^;]*TO (anon|authenticated)/);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY[\s\S]*REVOKE ALL ON public\.gm_r59_mission_rules FROM PUBLIC,anon,authenticated/);
 // one engine: no points written here
 assert.doesNotMatch(sql,/INSERT INTO public\.(score_ledger|reward_ledger|impact_ledger)/);
 assert.match(sql,/CREATE TRIGGER gm_r59_mission_rules_before_insert BEFORE INSERT ON public\.submissions/);
 assert.match(sql,/'retention_days_after_end',30|"retention_days_after_end":30/);
 assert.match(sql,/FOR UPDATE OF e SKIP LOCKED/);assert.match(sql,/p_limit NOT BETWEEN 1 AND 50/);
});

test('missionRulesInput: strict shape, bounds, lower-cased ids',()=>{
 assert.deepEqual(rules.missionRulesInput({kind:'SOLO',steps:3}),{kind:'SOLO',steps:3,target:null,requires:[]});
 assert.deepEqual(rules.missionRulesInput({requires:[A.toUpperCase()]}),{kind:'SOLO',steps:1,target:null,requires:[A]});
 assert.deepEqual(rules.missionRulesInput({kind:'GROUP',target:20}),{kind:'GROUP',steps:1,target:20,requires:[]});
 for(const bad of [null,[],{kind:'TEAM'},{steps:0},{steps:11},{steps:2.5},{kind:'SOLO',target:3},{kind:'GROUP'},{kind:'GROUP',target:200000},{kind:'SHARED',target:5,steps:2},
  {requires:[A,A]},{requires:[A,B,C,D]},{requires:['x']},{extra:1}])assert.equal(rules.missionRulesInput(bad),null,JSON.stringify(bad));
});

test('participantMissions/adminMissionRules/savedMissionRules: field allowlists, refuse unknown shapes',()=>{
 const row={mission_id:A,kind:'GROUP',steps:1,target:5,requires:[B],done:1,pending:0,unlocked:true,complete:false,group_done:3,shared_done:null,alias:'leak',version:2};
 const p=rules.participantMissions({group_id:C,rules:[row]});
 assert.deepEqual(p,{group_id:C,rules:[{mission_id:A,kind:'GROUP',steps:1,target:5,requires:[B],done:1,pending:0,unlocked:true,complete:false,group_done:3,shared_done:null}]});
 assert.throws(()=>rules.participantMissions({group_id:null,rules:[{...row,unlocked:'yes'}]}));
 assert.throws(()=>rules.participantMissions({group_id:null,rules:[{...row,kind:'SOLO'}]}),'SOLO with a target');
 const a=rules.adminMissionRules({policy:{retention_days_after_end:30},rules:[{...row,done:null,groups:[{group_id:C,done:4,name:'x'}]}]});
 assert.deepEqual(a.rules[0].groups,[{group_id:C,done:4}]);assert.equal(a.retention_days_after_end,30);assert.equal(a.rules[0].version,2);
 assert.deepEqual(rules.savedMissionRules({mission_id:A,configured:false,version:0,changed:true},A),{mission_id:A,configured:false,version:0,changed:true});
 assert.throws(()=>rules.savedMissionRules({mission_id:B,configured:false,version:0,changed:true},A));
});

// ---- campaign-api routes ----
const apiJs=stripTypeScriptTypes(read('supabase/functions/campaign-api/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
const token='f'.repeat(64);
function api({data=null,error=null}={}){
 let handler;const calls=[];
 const sdk={auth:{getUser:async()=>({data:{user:{id:A}},error:null})},rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return {data:true,error:null};calls.push({name,args});return {data,error}}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test'};
 runInNewContext(apiJs,{...shopCore,...rules,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}});
 const jwt='Bearer h.'+Buffer.from(JSON.stringify({sub:A,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s';
 return {calls,run:(action,body={},auth=true)=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json',...(auth?{authorization:jwt}:{})},body:JSON.stringify({action,...body})}))};
}
test('participant-missions: credential hashed, allowlisted answer, MODULE_LOCKED before R59',async()=>{
 const h=api({data:{group_id:null,rules:[{mission_id:B,kind:'SOLO',steps:3,target:null,requires:[],done:1,pending:1,unlocked:true,complete:false,group_done:null,shared_done:null,secret:'x'}]}});
 const r=await h.run('participant-missions',{run_id:C,profile_id:D,device_token:token},false);assert.equal(r.status,200);
 const j=await r.json();assert.equal(j.missions.rules[0].done,1);assert.ok(!JSON.stringify(j).includes('secret'));
 assert.equal(h.calls[0].name,'gm_r59_participant_missions');assert.equal(h.calls[0].args.p_credential_hash,createHash('sha256').update(token).digest('hex'));
 assert.ok(!JSON.stringify(h.calls).includes(token));
 assert.equal((await api().run('participant-missions',{run_id:C,profile_id:D,device_token:'bad'},false)).status,400);
 const m=await api({error:{code:'PGRST202'}}).run('participant-missions',{run_id:C,profile_id:D,device_token:token},false);assert.equal(m.status,409);assert.equal((await m.json()).code,'MODULE_LOCKED');
 assert.equal((await api({data:{group_id:null,rules:[{mission_id:'x'}]}}).run('participant-missions',{run_id:C,profile_id:D,device_token:token},false)).status,503);
});
test('admin-mission-rules: verified owner bound, input validated before the RPC, read and save shapes',async()=>{
 let h=api({data:{mission_id:B,kind:'SOLO',steps:3,target:null,requires:[],version:1,configured:true,changed:true}});
 let r=await h.run('admin-mission-rules',{campaign_id:C,op:'save',mission_id:B,expected_version:0,rules:{kind:'SOLO',steps:3},p_owner:E});
 assert.equal(r.status,200);assert.equal((await r.json()).mission_rule.steps,3);
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].args)),{p_owner:A,p_campaign:C,p_mission:B,p_version:0,p_rules:{kind:'SOLO',steps:3,target:null,requires:[]}});
 for(const bad of [{op:'drop'},{op:'save',mission_id:'x'},{op:'save',expected_version:-1},{op:'save',rules:{steps:99}}]){
  const x=api();assert.equal((await x.run('admin-mission-rules',{campaign_id:C,op:'save',mission_id:B,expected_version:0,rules:{steps:2},...bad})).status,400);assert.equal(x.calls.length,0);
 }
 assert.equal((await api().run('admin-mission-rules',{campaign_id:C,op:'read'},false)).status,401);
 h=api({data:{policy:{retention_days_after_end:30},rules:[]}});r=await h.run('admin-mission-rules',{campaign_id:C,op:'read'});
 assert.deepEqual(await r.json(),{mission_rules:{retention_days_after_end:30,rules:[]}});assert.equal(h.calls[0].name,'gm_r59_admin_mission_rules');
 const stale=await api({error:{code:'23505',message:'Version conflict'}}).run('admin-mission-rules',{campaign_id:C,op:'save',mission_id:B,expected_version:1,rules:{steps:2}});
 assert.equal(stale.status,409);
});

// ---- campaign-proof retention + policy ----
const proofJs=stripTypeScriptTypes(read('supabase/functions/campaign-proof/index.ts').replace(/^import .*;\s*$/gm,''),{mode:'strip'});
const KEY='k'.repeat(40),origin='https://app.givemitz.test';
const penv={GIVEMITZ_PRIVATE_PROOF_ENABLED:'true',GIVEMITZ_R2_ACCOUNT_ID:'a'.repeat(32),GIVEMITZ_R2_PRIVATE_BUCKET:'givemitz-private',GIVEMITZ_R2_PUBLIC_BUCKET:'givemitz-public',GIVEMITZ_R2_PRIVATE_ACCESS_KEY_ID:'a'.repeat(32),GIVEMITZ_R2_PRIVATE_SECRET_ACCESS_KEY:'b'.repeat(64),GIVEMITZ_ALLOWED_ORIGINS:origin,SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_PROOF_RETENTION_KEY:KEY};
function proof(opts={}){
 const calls=[],net=[];let handler,claims=0;
 const sdk={auth:{getUser:async()=>({data:{user:{id:A,email_confirmed_at:'2026-01-01'}},error:null})},rpc:async(name,args)=>{calls.push({name,args});
  if(name==='gm_r59_proof_retention_claim'){claims++;return {data:claims===1?(opts.rows??[{id:B,key:`proofs/${C}/${B}.png`},{id:D,key:`proofs/${C}/${E}.png`}]):[]}}
  if(name==='gm_r59_proof_retention_finish')return {data:true};
  if(name==='gm_r59_proof_settings')return {data:{retention_days_after_end:30,unattached_grace_hours:1,delete_on_reject:args.p_delete_on_reject??false,version:args.p_version===null?0:args.p_version+1,changed:args.p_delete_on_reject!==null}};
  throw Error(name)}};
 runInNewContext(proofJs,{...proofCore,Deno:{env:{get:k=>({...penv,...opts.env})[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,TextEncoder,TextDecoder,AbortSignal,Uint8Array,crypto,
  fetch:async(url,o)=>{net.push({url,method:o.method});if(o.method==='DELETE')return new Response(null,{status:204});return new Response(null,{status:opts.stillThere?200:404})}});
 const jwt='h.'+Buffer.from(JSON.stringify({sub:A,role:'authenticated',aud:'authenticated',exp:Date.now()/1000+600})).toString('base64url')+'.s';
 return {calls,net,run:(action,headers={})=>handler(new Request('https://project.supabase.co/functions/v1/campaign-proof',{method:'POST',headers:{'x-proof-action':action,...headers}})),
  owner:(headers={})=>handler(new Request('https://project.supabase.co/functions/v1/campaign-proof',{method:'POST',headers:{origin,authorization:`Bearer ${jwt}`,'x-proof-action':'policy','x-campaign-id':C,...headers}}))};
}
test('campaign-proof retention: private key only, deletes the object and verifies 404 before DELETED, skips a malformed row',async()=>{
 assert.equal(proofCore.retentionKeyOk(KEY,KEY),true);assert.equal(proofCore.retentionKeyOk('k'.repeat(39)+'x',KEY),false);assert.equal(proofCore.retentionKeyOk('short','short'),false);
 for(const h of [{},{'x-retention-key':'nope'}]){const x=proof();assert.equal((await x.run('retention',h)).status,403);assert.equal(x.calls.length,0);}
 assert.equal((await proof({env:{GIVEMITZ_PROOF_RETENTION_KEY:''}}).run('retention',{'x-retention-key':''})).status,403);
 const h=proof();const r=await h.run('retention',{'x-retention-key':KEY});assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{deleted:1,failed:1,more:false});
 assert.deepEqual(h.calls.filter(c=>c.name==='gm_r59_proof_retention_finish').map(c=>c.args.p_id),[B]);
 assert.deepEqual(h.net.map(n=>n.method),['DELETE','GET']);assert.ok(h.net[0].url.endsWith(`/givemitz-private/proofs/${C}/${B}.png`));
 const kept=proof({rows:[{id:B,key:`proofs/${C}/${B}.png`}],stillThere:true});const k=await kept.run('retention',{'x-retention-key':KEY});
 assert.deepEqual(await k.json(),{deleted:0,failed:1,more:false});assert.equal(kept.calls.filter(c=>c.name==='gm_r59_proof_retention_finish').length,0);
});
test('campaign-proof policy: owner read and versioned set, strict headers',async()=>{
 let h=proof();let r=await h.owner();assert.equal(r.status,200);assert.deepEqual(await r.json(),{policy:{delete_on_reject:false,version:0,retention_days_after_end:30,changed:false}});
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].args)),{p_actor:A,p_campaign:C,p_delete_on_reject:null,p_version:null});
 h=proof();r=await h.owner({'x-delete-on-reject':'true','x-policy-version':'0'});assert.equal((await r.json()).policy.delete_on_reject,true);
 for(const bad of [{'x-delete-on-reject':'yes','x-policy-version':'0'},{'x-delete-on-reject':'true'},{'x-delete-on-reject':'true','x-policy-version':'-1'}]){const x=proof();assert.equal((await x.owner(bad)).status,400);assert.equal(x.calls.length,0);}
});

// ---- F1: the owner's photo setting has its own client gate ----
import {resolveCapabilities,routeAllowed} from '../integration/feature-policy.mjs';
test('feature-policy: proofMode opens only the owner mission-save with a photo mode; proof still needs reportRecovery',()=>{
 const save=c=>routeAllowed(c,'campaign',['admin-save-draft-mission',{spec:{proof_mode:'REQUIRED'}}]);
 assert.equal(save(resolveCapabilities({})),false);
 assert.equal(save(resolveCapabilities({proofMode:true})),true);
 assert.equal(resolveCapabilities({proofMode:true}).proof,false);
 assert.equal(resolveCapabilities({proof:true}).proof,false);
 assert.equal(resolveCapabilities({proof:true,reportRecovery:true}).proof,true);
 assert.equal(routeAllowed(resolveCapabilities({}),'campaign',['admin-save-draft-mission',{spec:{proof_mode:'NONE'}}]),true);
});
