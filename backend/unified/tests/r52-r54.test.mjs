// R52 (proof type in snapshot v2), R53 (studio history schema 1), R54 (daily challenge, flash, quiz, shop exposure):
// static candidate checks + campaign-api route behaviour. No DB, no network.
// DB behaviour: tests/r52_snapshot_proof_type_pg17.sql, r53_studio_history_schema1_pg17.sql, r54_modules_pg17.sql (rolled back).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto,createHash} from 'node:crypto';
import * as shopCore from '../supabase/functions/_shared/reward-shop.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const strip=s=>s.replace(/--.*$/gm,'');
const r52=strip(read('supabase/candidates/r52_snapshot_proof_type_candidate.sql'));
const r53=strip(read('supabase/candidates/r53_studio_history_schema1_candidate.sql'));
const r54=strip(read('supabase/candidates/r54_game_modules_candidate.sql'));
const fn=(code,name)=>{const i=code.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`));assert.ok(i>=0,name);const ends=['$f$;','$function$;'].map(e=>code.indexOf(e,i)).filter(e=>e>0);return code.slice(i,Math.min(...ends));};
for(const [n,code,prev] of [['R52',r52,'b23c9b7b0f7dc09a4ba38ea8282746de'],['R53',r53,'e26ec0aaae9bba76fe41e87852779151'],['R54',r54,'e26ec0aaae9bba76fe41e87852779151']])test(`${n} is guarded by md5 of the state it replaces, transactional, never widens grants, no scheduler`,()=>{
 assert.match(code,new RegExp(`${n}_VERSION_DRIFT`));
 assert.ok(code.includes(prev),'drift guard md5');
 assert.match(code,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(code,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(code,/cron\.|net\.http|pg_cron/);
 assert.match(code,/\$verify\$/);
});
test('R52: snapshot v2 missions carry only the proof TYPE (and task points), nothing about proof objects',()=>{
 const snap=r52.slice(r52.indexOf('CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload_v2'),r52.indexOf('DO $verify$'));
 assert.match(snap,/'proof_mode',m\.proof_mode,'points_per_step',m\.points_per_step/);
 assert.doesNotMatch(snap,/gm_private_proofs|storage_path|proof_id|sha256/);
 assert.equal(read('tests/private_proof_pg17.sql').includes("snap::text NOT LIKE '%REQUIRED%'"),true,'private_proof test unchanged and still demands the type');
});
test('R53: history accepts schema 1 and 2 only; scope and author checks unchanged; studio-editor no longer needs the V2 save flag',()=>{
 assert.match(r53,/document->'schema' IN \('1'::jsonb,'2'::jsonb\)/);
 const rd=r53.slice(r53.indexOf('FUNCTION public.gm_r28_studio_history_read'));
 assert.match(rd,/gm_s46_actor_allowed\(p_actor\)/);assert.match(rd,/gm_s42_scope\(p_actor,p_campaign,'studio'\)/);assert.match(rd,/author_id=p_actor AND group_id IS NOT DISTINCT FROM g/);
 assert.match(r53,/OFFSET 5/);assert.match(r53,/total_bytes>12000000/);
 const edge=read('supabase/functions/studio-editor/index.ts');
 const h=edge.slice(edge.indexOf("['history-list','history-get']"),edge.indexOf("gm_r28_studio_history_read"));
 assert.match(h,/GIVEMITZ_R28_STUDIO_HISTORY_ENABLED'\)!=='true'/);assert.doesNotMatch(h,/R4_STUDIO_V2_SAVE_ENABLED/);
});
test('R54: one scoring engine — no new score table, multipliers live in the score_ledger trigger family and never stack',()=>{
 assert.doesNotMatch(r54,/CREATE TABLE public\.\w*(score|points|wallet)/i);
 assert.doesNotMatch(r54,/INSERT INTO public\.score_ledger/);
 const t=fn(r54,'gm_r54_apply_daily_challenge');
 assert.match(t,/IF NEW\.gm_r33_bonus_base IS NOT NULL/);assert.match(t,/NEW\.amount\*2/);
 assert.match(r54,/BEFORE INSERT ON public\.score_ledger/);
 assert.ok('gm_r33_bonus_before_insert'<'gm_r54_daily_challenge_before_insert'&&'gm_r54_daily_challenge_before_insert'<'gm_score_ledger_group','trigger order: R33 first, group stamp last');
 assert.match(fn(r54,'gm_r54_quiz_grade'),/public\.gm_approve\(v_owner,NEW\.id\)/);
 assert.match(fn(r54,'gm_r54_quiz_answer'),/public\.gm_submit\(/);
});
test('R54: the quiz key is private and never projected',()=>{
 assert.match(r54,/REVOKE ALL ON public\.gm_r54_quiz_keys FROM PUBLIC,anon,authenticated,service_role/);
 assert.match(r54,/ALTER TABLE public\.gm_r54_quiz_keys ENABLE ROW LEVEL SECURITY/);
 const snap=r54.slice(r54.indexOf('CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload_v2'));
 const body=snap.slice(0,snap.indexOf('$function$;'));
 assert.doesNotMatch(body,/\.correct|'correct'/);assert.match(body,/'quiz',EXISTS/);
 const cat=r54.slice(r54.indexOf('CREATE OR REPLACE FUNCTION public.gm_admin_mission_catalog'));assert.doesNotMatch(cat.slice(0,cat.indexOf('$function$;')),/correct/);
 assert.doesNotMatch(fn(r54,'gm_r54_quiz_answer'),/'correct',k\.|v_correct/);
 const q=fn(r54,'gm_r54_quiz');assert.match(q,/jsonb_build_object\('version',m\.version\)\)/,'audit row stores no answer');
 // single attempt + R39 never approves a quiz
 const sch=r54.slice(r54.indexOf('CREATE OR REPLACE FUNCTION public.gm_enforce_mission_schedule'));
 assert.match(sch,/'\{"verify_mode":"MANUAL","quiz":true\}'::jsonb/);assert.match(sch,/Mission already submitted' USING errcode='P2101'/);assert.match(sch,/Mission closed' USING errcode='P2103'/);
});
test('R54: shop spending never touches the score ledger; raffles and wheel stay locked',()=>{
 assert.doesNotMatch(r54.slice(0,r54.indexOf('DO $verify$')),/gm_r30_orders|gm_r30_wallet/);
 assert.match(r54,/'raffles',false,'wheel',false/);
 assert.doesNotMatch(r54,/gm_set_campaign_modules\(uuid,uuid,jsonb\)'::regprocedure\)\)<>'[0-9a-f]{32}' THEN[\s\S]*CREATE OR REPLACE FUNCTION public\.gm_set_campaign_modules/);
 assert.doesNotMatch(r54,/CREATE OR REPLACE FUNCTION public\.gm_(set|default|effective)_campaign_modules/);
});
test('R54: no per-request scan grows with the platform: owner/participant RPCs are campaign- or profile-scoped',()=>{
 for(const name of ['gm_r54_set_daily_challenge','gm_r54_flash_window','gm_r54_quiz'])assert.match(fn(r54,name),/gm_s42_owner|o\.owner_id=p_owner/);
 assert.match(r54,/CREATE INDEX gm_r54_missions_special_idx ON public\.missions\(campaign_id,created_at,id\) WHERE is_special AND is_active/);
});

// ---- campaign-api routes ----
const js=stripTypeScriptTypes(read('supabase/functions/campaign-api/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',profile='cccccccc-cccc-4ccc-8ccc-cccccccccccc',mission='dddddddd-dddd-4ddd-8ddd-dddddddddddd',token='f'.repeat(64);
function ctx({data=null,error=null,env={}}={}){
 let handler;const calls=[];
 const sdk={auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return {data:true,error:null};calls.push({name,args});return {data:typeof data==='function'?data(name,args):data,error}}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test',...env};
 runInNewContext(js,{...shopCore,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}});
 const jwt='Bearer h.'+Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s';
 return {calls,run:(action,body={},auth=true)=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json',...(auth?{authorization:jwt}:{})},body:JSON.stringify({action,...body})}))};
}
test('participant-quiz-answer: credential hashed, same report path, no answer key in the response, strict ACK',async()=>{
 const sub='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 const h=ctx({data:{submission_id:sub,correct:true,status:'APPROVED',points:7,replayed:false,correct_answer:'ב'}});
 const body={campaign_id:campaign,run_id:campaign,mission_id:mission,profile_id:profile,device_token:token,client_request_id:sub,answer:'ב'};
 const r=await h.run('participant-quiz-answer',body,false);assert.equal(r.status,200);
 assert.deepEqual(await r.json(),{submission_id:sub,correct:true,status:'APPROVED',points:7,replayed:false});
 assert.equal(h.calls[0].name,'gm_r54_quiz_answer');assert.equal(h.calls[0].args.p_credential_hash,createHash('sha256').update(token).digest('hex'));
 assert.ok(!JSON.stringify(h.calls).includes(token));
 for(const bad of [{answer:''},{answer:'x'.repeat(81)},{answer:1},{device_token:'bad'},{client_request_id:'bad'}])assert.equal((await ctx().run('participant-quiz-answer',{...body,...bad},false)).status,400);
 const lying=ctx({data:{submission_id:sub,correct:true,status:'REJECTED',points:0,replayed:false}});assert.equal((await lying.run('participant-quiz-answer',body,false)).status,503);
 const missing=ctx({error:{code:'PGRST202',message:'no fn'}});const m=await missing.run('participant-quiz-answer',body,false);assert.equal(m.status,409);assert.equal((await m.json()).code,'MODULE_LOCKED');
 const twice=ctx({error:{code:'P2101',message:'Mission already submitted'}});const t=await twice.run('participant-quiz-answer',body,false);assert.equal(t.status,409);assert.equal((await t.json()).code,'DAILY_LIMIT_REACHED');
});
test('admin-set-daily-challenge / admin-flash-window / admin-quiz bind the verified owner and validate before the RPC',async()=>{
 let h=ctx({data:{campaign_id:campaign,daily_challenge_enabled:true,changed:true}});
 let r=await h.run('admin-set-daily-challenge',{campaign_id:campaign,on:true,p_owner:profile});assert.equal(r.status,200);
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0].args)),{p_owner:owner,p_campaign:campaign,p_on:true});
 assert.equal((await ctx().run('admin-set-daily-challenge',{campaign_id:campaign,on:'yes'})).status,400);
 assert.equal((await ctx().run('admin-set-daily-challenge',{campaign_id:campaign,on:true},false)).status,401);
 const end=new Date(Date.now()+1800000).toISOString();
 h=ctx({data:{mission_id:mission,version:4,scheduled_from:null,available_until:end,changed:true}});
 r=await h.run('admin-flash-window',{campaign_id:campaign,mission_id:mission,expected_version:3,starts_at:null,ends_at:end});assert.equal(r.status,200);
 assert.equal(h.calls[0].args.p_owner,owner);assert.equal(h.calls[0].args.p_ends,end);assert.equal(h.calls[0].args.p_starts,null);
 for(const bad of [{expected_version:0},{ends_at:'soon'},{starts_at:end,ends_at:null}])assert.equal((await ctx().run('admin-flash-window',{campaign_id:campaign,mission_id:mission,expected_version:3,ends_at:end,...bad})).status,400);
 const stale=ctx({error:{code:'23505',message:'Version conflict'}});assert.equal((await (await stale.run('admin-flash-window',{campaign_id:campaign,mission_id:mission,expected_version:3,ends_at:end})).json()).code,'VERSION_CONFLICT');
 h=ctx({data:{mission_id:mission,configured:true,options:['א','ב'],correct:'ב',version:5,locked:false,changed:true}});
 r=await h.run('admin-quiz',{campaign_id:campaign,op:'save',mission_id:mission,expected_version:4,options:['א','ב'],correct:'ב'});assert.equal(r.status,200);
 assert.equal((await r.json()).quiz.correct,'ב');assert.equal(h.calls[0].args.p_owner,owner);
 for(const bad of [{op:'drop'},{options:['א']},{options:['א',2]},{correct:5},{expected_version:null}])assert.equal((await ctx().run('admin-quiz',{campaign_id:campaign,op:'save',mission_id:mission,expected_version:4,options:['א','ב'],correct:'ב',...bad})).status,400);
 const locked=ctx({error:{code:'23514',message:'Quiz locked after answers'}});const l=await locked.run('admin-quiz',{campaign_id:campaign,op:'clear',mission_id:mission,expected_version:4});assert.equal(l.status,409);assert.equal((await l.json()).code,'CONFLICT');
 const read=ctx({data:{mission_id:mission,configured:false,options:null,correct:null,version:1,locked:false}});assert.equal((await read.run('admin-quiz',{campaign_id:campaign,op:'read',mission_id:mission})).status,200);assert.equal(read.calls[0].args.p_version,null);
});
test('get-admin-campaign: shop and history capabilities follow their Edge flags; raffles/wheel always off',async()=>{
 const record={id:campaign,version:3,capabilities:{daily_challenge:true,flash_tasks:true,quiz:true,reward_shop:true,studio_history_v1:true,raffles:true,wheel:true}};
 let c=(await (await ctx({data:{...record}}).run('get-admin-campaign',{campaign_id:campaign})).json()).campaign.capabilities;
 assert.deepEqual(c,{daily_challenge:true,flash_tasks:true,quiz:true,reward_shop:false,studio_history_v1:false,raffles:false,wheel:false});
 c=(await (await ctx({data:{...record},env:{GIVEMITZ_R30_REWARD_SHOP_ENABLED:'true',GIVEMITZ_R28_STUDIO_HISTORY_ENABLED:'true'}}).run('get-admin-campaign',{campaign_id:campaign})).json()).campaign.capabilities;
 assert.equal(c.reward_shop,true);assert.equal(c.studio_history_v1,true);
 const old=(await (await ctx({data:{id:campaign,version:3}}).run('get-admin-campaign',{campaign_id:campaign})).json()).campaign;assert.equal('capabilities' in old,false);
});
test('activate-paid after the whole late period answers 409 CONFLICT, not 400',async()=>{
 const h=ctx({error:{code:'23514',message:'Paid activation period passed'}});
 const r=await h.run('activate-paid',{campaign_id:campaign,order_id:mission});assert.equal(r.status,409);assert.equal((await r.json()).code,'CONFLICT');
});
