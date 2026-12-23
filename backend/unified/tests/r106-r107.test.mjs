// R106 (true numbers) and R107 (paid periods): static candidate checks and the Edge side, before and after the SQL is applied.
// DB behaviour: supabase/candidates/tests/r106_test.sql and r107_test.sql. No DB, no network here.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as shopCore from '../supabase/functions/_shared/reward-shop.mjs';
import {draft,recommendations} from '../supabase/functions/campaign-workspace/core.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const strip=s=>s.replace(/--.*$/gm,'');
for(const [n,file] of [['R106','r106_true_results'],['R107','r107_paid_period']])test(`${n}: one transaction, guarded, closed to the browser roles`,()=>{
 const code=strip(read(`supabase/candidates/${file}_candidate.sql`));
 assert.match(code.trim(),/^BEGIN;[\s\S]*COMMIT;$/);assert.equal(code.match(/^COMMIT;/gm).length,1);
 assert.match(code,new RegExp(`${n}_VERSION_DRIFT: already applied`));
 assert.doesNotMatch(code,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 const made=[...code.matchAll(/^CREATE FUNCTION public\.(\w+)\(/gm)].map(m=>m[1]);assert.ok(made.length>4);
 const revoked=code.slice(code.lastIndexOf('REVOKE ALL ON FUNCTION'));
 for(const f of made){assert.ok(revoked.includes(`public.${f}(`),f+' is revoked');const body=code.slice(code.indexOf(`CREATE FUNCTION public.${f}(`));assert.match(body.slice(0,body.indexOf('$f$')),/SET search_path=''/,f);}
});

const js=stripTypeScriptTypes(read('supabase/functions/campaign-api/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',order='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function ctx(answers){
 let handler;const calls=[];
 const sdk={auth:{getUser:async()=>({data:{user:{id:owner,email_confirmed_at:'2026-01-01'}},error:null})},rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return {data:true,error:null};calls.push({name,args:JSON.parse(JSON.stringify(args))});const a=answers[name];return a?.code?{data:null,error:a}:{data:a??null,error:null}}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test'};
 runInNewContext(js,{...shopCore,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console:{...console,info(){}},fetch:async()=>{throw Error('Unexpected network')}});
 const jwt='Bearer h.'+Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s';
 return {calls,run:(action,body={},auth=true)=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json',...(auth?{authorization:jwt}:{})},body:JSON.stringify({action,campaign_id:campaign,...body})}))};
}
const missing={code:'PGRST202',message:'no fn'},refusal=message=>({code:'23514',message});
const answer=async(answers,action,body)=>{const h=ctx(answers),r=await h.run(action,body);return {h,status:r.status,body:await r.json()}};

test('activate-paid after R107: the verified owner, the chosen days, null for the whole period',async()=>{
 const ok={activated:true,run_id:order,kind:'INITIAL'};
 let x=await answer({gm_r107_activate_paid:ok},'activate-paid',{order_id:order,days:7,p_owner:order});
 assert.equal(x.status,200);assert.deepEqual(x.h.calls,[{name:'gm_r107_activate_paid',args:{p_owner:owner,p_campaign:campaign,p_order:order,p_days:7}}]);
 x=await answer({gm_r107_activate_paid:ok},'activate-paid',{order_id:order});assert.equal(x.h.calls[0].args.p_days,null);
 for(const days of [0,31,1.5,'7',true]){x=await answer({},'activate-paid',{order_id:order,days});assert.equal(x.status,400);assert.equal(x.h.calls.length,0);}
 x=await answer({gm_r107_activate_paid:{activated:false,refund_due:true}},'activate-paid',{order_id:order});assert.equal(x.status,409);assert.equal(x.body.code,'REFUND_DUE');assert.match(x.body.error,/החזר/);
 x=await answer({gm_r107_activate_paid:refusal('Approved final plan fixes run window')},'activate-paid',{order_id:order});assert.equal(x.body.code,'RAFFLE_DATES');
});
test('activate-paid before R107: the old function runs and the end is moved to the chosen day',async()=>{
 const deadline=new Date(Date.now()+30*864e5).toISOString(),old={replayed:false,kind:'INITIAL',deadline_at:deadline};
 let x=await answer({gm_r107_activate_paid:missing,gm_apply_verified_order:old},'activate-paid',{order_id:order});
 assert.equal(x.status,200);assert.deepEqual(x.h.calls.map(c=>c.name),['gm_r107_activate_paid','gm_apply_verified_order','gm_extend_paid']);assert.equal(x.h.calls[2].args.p_new_end<=deadline,true);
 x=await answer({gm_r107_activate_paid:missing,gm_apply_verified_order:old,gm_extend_paid:refusal('Paid extension exceeds entitlement')},'activate-paid',{order_id:order,days:7});
 assert.equal(x.status,200,'a run that keeps its end is still activated');assert.ok(Math.abs(Date.parse(x.h.calls[2].args.p_new_end)-Date.now()-7*864e5)<60000);
 for(const same of [{...old,replayed:true},{...old,kind:'UPGRADE'}]){x=await answer({gm_r107_activate_paid:missing,gm_apply_verified_order:same},'activate-paid',{order_id:order});assert.equal(x.h.calls.length,2);}
});
test('end-campaign: owner only, a second tap is fine, closed before R107, refused when a raffle fixed the dates',async()=>{
 const done={run_id:order,ends_at:'2026-12-23T10:00:00Z',already_ended:false};
 let x=await answer({gm_r107_end_now:done},'end-campaign');assert.equal(x.status,200);assert.deepEqual(x.body,{ended:{ends_at:done.ends_at,already_ended:false}});assert.deepEqual(x.h.calls[0].args,{p_owner:owner,p_campaign:campaign});
 assert.equal((await answer({gm_r107_end_now:{...done,already_ended:true}},'end-campaign')).body.ended.already_ended,true);
 x=await answer({gm_r107_end_now:missing},'end-campaign');assert.equal(x.status,409);assert.equal(x.body.code,'MODULE_LOCKED');
 x=await answer({gm_r107_end_now:refusal('Approved final plan fixes run window')},'end-campaign');assert.equal(x.status,409);assert.equal(x.body.code,'RAFFLE_DATES');
 assert.equal((await answer({gm_r107_end_now:{code:'42501',message:'Forbidden'}},'end-campaign')).status,403);
 assert.equal((await answer({},'end-campaign',{campaign_id:'x'})).status,400);
 assert.equal((await ctx({}).run('end-campaign',{},false)).status,401);
});
test('refusals about dates have their own words',async()=>{
 let x=await answer({gm_activate_free:refusal('Free campaign must start now and last 1–3 days')},'activate-free');assert.equal(x.body.code,'START_DATE');
 x=await answer({gm_activate_free:refusal('Approved daily dates outside run')},'activate-free');assert.equal(x.body.code,'RAFFLE_DATES');
 for(const m of ['Approved final plan fixes run window','Approved daily schedule fixes run window'])assert.equal((await answer({gm_extend_paid:refusal(m)},'extend-paid',{new_end:'2027-01-01T00:00:00Z'})).body.code,'RAFFLE_DATES');
 assert.match(read('supabase/functions/grow-make-billing/index.ts'),/message==='Approved raffle fixes run window'\)return fail\(409,'RAFFLE_DATES',cors\)/);
});
test('the texts read the goal from the server, and from the unit totals before R106',()=>{
 const d={goal:100,goal_unit:'מעשים טובים',impact:{'דקות':40},name:'קמפיין',ends_at:new Date(Date.now()+864e5).toISOString(),starts_at:new Date(Date.now()-864e5).toISOString(),status:'LIVE',groups:[],approved:95,pending:0};
 assert.equal(draft({...d,goal_progress:95},'goal').primary.value,'95%');
 assert.equal(draft({...d,impact:{'מעשים טובים':50}},'goal').primary.value,'50%');
 assert.throws(()=>draft(d,'goal'),/GOAL_UNAVAILABLE/);
 assert.equal(typeof recommendations({...d,goal_progress:95}),'object');
 for(const f of ['campaign-workspace','givemitz-mcp'])assert.match(read(`supabase/functions/${f}/messages.mjs`),/d\.goal_progress\?\?d\.impact/);
});
