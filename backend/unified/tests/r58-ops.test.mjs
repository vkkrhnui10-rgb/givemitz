// R58 (ws-ops): static checks of the candidate + behaviour of the ops-* Edge routes (no DB, no network).
// Database behaviour: tests/r58_automations_analytics_pg17.sql; two concurrent ticks: tools/r58/concurrent_ticks.sh.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {handleOpsAction,OPS_ACTIONS,opsError,validRule} from '../supabase/functions/_shared/ops-routes.mjs';
import * as shopCore from '../supabase/functions/_shared/reward-shop.mjs';
import {finalTicketEntries} from '../supabase/functions/_shared/final-ticket-wallet.mjs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('supabase/candidates/r58_automations_analytics_candidate.sql').replace(/--.*$/gm,'').split('\n').filter(l=>!l.includes('p.prosrc ~*')).join('\n');
const U='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',C='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',R='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const sha=x=>createHash('sha256').update(x).digest('hex');
function ctx(rpc=async()=>({data:{}}),token='x.y.z'){
 const calls=[];
 return {calls,c:{userId:U,token,rpc:async(n,a)=>{calls.push({n,a});return rpc(n,a);},respond:(d,s)=>({status:s,body:d})}};
}

test('R58 candidate: guarded, transactional, no new grant to the API roles, no scheduler and no network',()=>{
 assert.match(sql,/R58_VERSION_DRIFT/);
 assert.match(sql,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(sql,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(sql,/cron\.schedule|net\.http_|http_post|dblink/);
 assert.doesNotMatch(sql,/CREATE OR REPLACE FUNCTION/, 'R58 redefines no existing function');
 for(const t of ['gm_r58_rules','gm_r58_queue','gm_r58_runs','gm_r58_drafts','gm_r58_scheduler','gm_r58_org_goals','gm_r58_transfers'])assert.ok(sql.includes(`'${t}'`),t);
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
 assert.match(sql,/CONSTRAINT gm_r58_queue_once UNIQUE \(rule_id,occurrence_key\)/);
 assert.match(sql,/FOR UPDATE SKIP LOCKED/);
});
test('R58 candidate: points only through the canonical paths, multipliers through R49 only',()=>{
 assert.doesNotMatch(sql,/INSERT INTO public\.score_ledger/);
 assert.doesNotMatch(sql,/INSERT INTO public\.gm_score_adjustments/);
 assert.match(sql,/public\.gm_adjust_score\(v_owner/);
 assert.match(sql,/public\.gm_r49_double_hour\(v_owner,c\.id,'start'\)/);
 assert.doesNotMatch(sql,/INSERT INTO public\.gm_r33_bonus_windows/);
 // ws-glue: the box action calls R56's own grant function (guarded), never a parallel grant path
 assert.match(sql,/to_regprocedure\('public\.gm_r56_box_grant\(uuid,uuid,uuid,uuid,uuid\)'\)/);
 assert.match(sql,/SELECT public\.gm_r56_box_grant\(\$1,\$2,\$3,\$4,\$5\)/);
 assert.doesNotMatch(sql,/INSERT INTO public\.gm_r56_box_grants/);
 // participant names never reach a public text: placeholders are campaign-level facts only
 const fill=sql.slice(sql.indexOf('CREATE FUNCTION public.gm_r58_fill'),sql.indexOf('$f$;',sql.indexOf('CREATE FUNCTION public.gm_r58_fill')));
 assert.doesNotMatch(fill,/alias/);
});
test('R58 candidate: a guide is pinned to their group in every analytics read',()=>{
 const a=sql.slice(sql.indexOf('CREATE FUNCTION public.gm_r58_analytics('),sql.indexOf('-- Participants, one page'));
 assert.ok((a.match(/g IS NULL OR p\.group_id=g/g)||[]).length>=6);
 const p=sql.slice(sql.indexOf('CREATE FUNCTION public.gm_r58_participants'));
 assert.match(p,/IF g IS NOT NULL THEN fg:=g; END IF;/);
});

test('ops routes: unknown actions fall through; every route has a validator before the RPC',async()=>{
 const {c,calls}=ctx();
 assert.equal(await handleOpsAction({action:'admin-overview'},c),null);
 for(const action of OPS_ACTIONS.filter(a=>!['ops-org','ops-platform-failures'].includes(a))){
  const r=await handleOpsAction({action,campaign_id:'nope'},c);
  assert.equal(r.status,400,action);
 }
 assert.equal(calls.length,0);
});
test('ops-analytics: verified user id and campaign go to the scoped RPC; the answer is checked',async()=>{
 const good={campaign_id:C,available:true,by_day:[],by_hour:Array(24).fill({}),tasks:[]};
 const {c,calls}=ctx(async()=>({data:good}));
 const r=await handleOpsAction({action:'ops-analytics',campaign_id:C.toUpperCase(),days:31,p_actor:'evil'},c);
 assert.equal(r.status,200); assert.deepEqual(r.body,{analytics:good});
 assert.deepEqual(calls,[{n:'gm_r58_analytics',a:{p_actor:U,p_campaign:C,p_days:31}}]);
 assert.equal((await handleOpsAction({action:'ops-analytics',campaign_id:C,days:500},c)).status,400);
 const bad=ctx(async()=>({data:{campaign_id:R,available:true}}));
 await assert.rejects(handleOpsAction({action:'ops-analytics',campaign_id:C},bad.c),/Invalid ops acknowledgment/);
});
test('ops routes fail closed: missing candidate = MODULE_LOCKED, scope = FORBIDDEN, never details',async()=>{
 assert.deepEqual(opsError({code:'PGRST202'}),[409,{code:'MODULE_LOCKED'}]);
 const {c}=ctx(async()=>({error:{code:'PGRST202',message:'Could not find the function public.gm_r58_analytics'}}));
 assert.deepEqual(await handleOpsAction({action:'ops-analytics',campaign_id:C},c),{status:409,body:{code:'MODULE_LOCKED'}});
 const f=ctx(async()=>({error:{code:'42501',message:'Forbidden'}}));
 assert.deepEqual(await handleOpsAction({action:'ops-automations',campaign_id:C},f.c),{status:403,body:{code:'FORBIDDEN'}});
 const x=ctx(async()=>({error:{code:'XX000',message:'boom'}}));
 await assert.rejects(handleOpsAction({action:'ops-automations',campaign_id:C},x.c));
});
test('ops-participants: bounded paging and filters only',async()=>{
 const {c,calls}=ctx(async()=>({data:{rows:[],total:0}}));
 assert.equal((await handleOpsAction({action:'ops-participants',campaign_id:C,limit:501},c)).status,400);
 assert.equal((await handleOpsAction({action:'ops-participants',campaign_id:C,filter:'everyone'},c)).status,400);
 assert.equal((await handleOpsAction({action:'ops-participants',campaign_id:C,q:'x'.repeat(41)},c)).status,400);
 assert.equal((await handleOpsAction({action:'ops-participants',campaign_id:C,filter:'inactive',sort:'last',limit:500,offset:500,group_id:R},c)).status,200);
 assert.deepEqual(calls[0].a.p_args,{filter:'inactive',sort:'last',limit:500,offset:500,group_id:R});
});
test('ops-rule: only known triggers/actions; there is no send action',async()=>{
 assert.equal(validRule({name:'x',trigger:'campaign_start',action:'send_whatsapp'}),false);
 assert.equal(validRule({name:'x',trigger:'sms',action:'show_banner'}),false);
 assert.equal(validRule({name:'x',trigger:'participant_joined',action:'grant_bonus',action_params:{points:5}}),true);
 const {c,calls}=ctx(async()=>({data:{id:R,version:1}}));
 assert.equal((await handleOpsAction({action:'ops-rule',campaign_id:C,op:'save',rule:{name:'x',trigger:'campaign_start',action:'send_email'}},c)).status,400);
 assert.equal((await handleOpsAction({action:'ops-rule',campaign_id:C,op:'save',rule:{name:'x',trigger:'campaign_start',action:'prepare_whatsapp',action_params:{template:'hi'}}},c)).status,200);
 assert.equal(calls[0].n,'gm_r58_rule_save');
 assert.equal((await handleOpsAction({action:'ops-rule-fire',campaign_id:C,rule_id:R},c)).status,400,'manual fire needs a request id (exactly once)');
});
test('ops-transfer: the token is returned once to the owner, only its hash reaches the database',async()=>{
 const {c,calls}=ctx(async()=>({data:{campaign_id:C,expires_at:'2026-12-14T00:00:00Z'}}));
 const r=await handleOpsAction({action:'ops-transfer',op:'start',campaign_id:C,email:' Heir@Example.org ',confirm_name:'My campaign'},c);
 assert.equal(r.status,200);
 const token=r.body.transfer.token;
 assert.match(token,/^[A-Za-z0-9_-]{43}$/);
 assert.equal(calls[0].a.p_args.token_hash,sha(token));
 assert.equal(calls[0].a.p_args.email,'heir@example.org');
 assert.ok(!JSON.stringify(calls).includes(token));
 calls.length=0;
 await handleOpsAction({action:'ops-transfer',op:'accept',token},c);
 assert.deepEqual(calls[0].a,{p_actor:U,p_op:'accept',p_args:{token_hash:sha(token)}});
 assert.equal((await handleOpsAction({action:'ops-transfer',op:'accept',token:'short'},c)).status,400);
});
test('ops-platform-failures: the same user only; an MFA (aal2) session when a second factor is set up',async()=>{
 const jwt=claims=>'h.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.s';
 const one=ctx(async()=>({data:{failures:[]}}),jwt({sub:U,aal:'aal1'}));
 assert.equal((await handleOpsAction({action:'ops-platform-failures'},{...one.c,second:true})).status,403);
 assert.equal(one.calls.length,0);
 assert.equal((await handleOpsAction({action:'ops-platform-failures'},one.c)).status,200);
 assert.deepEqual(one.calls[0],{n:'gm_r58_platform_failures',a:{p_actor:U}});
 const other=ctx(async()=>({data:{failures:[]}}),jwt({sub:'x',aal:'aal2'}));
 assert.equal((await handleOpsAction({action:'ops-platform-failures'},other.c)).status,403);
 const two=ctx(async()=>({data:{failures:[]}}),jwt({sub:U,aal:'aal2'}));
 assert.equal((await handleOpsAction({action:'ops-platform-failures'},two.c)).status,200);
});

test('campaign-api: ops-* routes run after the verified user, with the same respond()',async()=>{
 const source=read('supabase/functions/campaign-api/index.ts');
 assert.match(source,/import \{handleOpsAction\} from '\.\.\/_shared\/ops-routes\.mjs';/);
 assert.ok(source.indexOf('handleOpsAction(b,')>source.indexOf('const user=await callerUser(req);'));
 const js=stripTypeScriptTypes(source.replace(/^import .*;$/gm,''),{mode:'strip'});
 let handle;const calls=[];const origin='https://app.example.test';
 const env={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:origin};
 const api={auth:{getUser:async()=>({data:{user:{id:U}},error:null})},rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return {data:true};calls.push({name,args});
  return {data:{campaign_id:C,available:false,reason:'NO_RUN'}};}};
 runInNewContext(js,{...shopCore,finalTicketEntries,handleOpsAction,Deno:{env:{get:k=>env[k]},serve:h=>handle=h},createClient:()=>api,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,AbortSignal});
 const bearer='Bearer a.'+Buffer.from(JSON.stringify({sub:U,aud:'authenticated',role:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.b';
 const res=await handle(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin,'content-type':'application/json',authorization:bearer},body:JSON.stringify({action:'ops-analytics',campaign_id:C})}));
 assert.equal(res.status,200);
 assert.deepEqual(await res.json(),{analytics:{campaign_id:C,available:false,reason:'NO_RUN'}});
 assert.deepEqual(calls,[{name:'gm_r58_analytics',args:{p_actor:U,p_campaign:C,p_days:31}}]);
 const anon=await handle(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({action:'ops-analytics',campaign_id:C})}));
 assert.equal(anon.status,401);
});
