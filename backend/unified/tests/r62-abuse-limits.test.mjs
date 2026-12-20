// R62 abuse limits: the Edge guard (memory + DB layers), its wiring in campaign-api / commerce-api / campaign-proof, and the
// candidate's static shape. No DB, no network. DB behaviour: tests/r62_abuse_limits_pg17.sql (rolled back).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {createAbuseGuard,campaignApiRoute,clientIp,RULES,DB_ROUTES} from '../supabase/functions/_shared/abuse-guard.mjs';
import {createCommerceHandler} from '../supabase/functions/commerce-api/core.mjs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const SECRET='s'.repeat(40),IP='203.0.113.7',TOKEN='f'.repeat(64);
const req=(ip=IP,h={})=>new Request('https://x.test/',{method:'POST',headers:{'cf-connecting-ip':ip,...h}});
function guard({env={},data=()=>({allowed:true}),error=null,clock}={}){
 const calls=[];let t=clock??Date.parse('2026-12-11T10:00:00Z');
 const g=createAbuseGuard({env:k=>({GIVEMITZ_RATE_LIMIT_SECRET:SECRET,...env})[k]||'',rpc:async(n,a)=>{calls.push({n,a});return error?{data:null,error}:{data:data(n,a),error:null}},now:()=>t,cryptoImpl:webcrypto});
 return {g,calls,tick:ms=>{t+=ms}};
}

test('route map: participant writes get a route and a credential, reads are memory-only, owner routes are not limited here',()=>{
 assert.deepEqual(campaignApiRoute({action:'enroll-participant'}),{route:'join',cred:null});
 assert.deepEqual(campaignApiRoute({action:'submit-report',device_token:TOKEN.toUpperCase()}),{route:'report',cred:TOKEN});
 assert.deepEqual(campaignApiRoute({action:'submit-report-batch',reports:[{device_token:TOKEN}]}),{route:'report',cred:TOKEN});
 assert.deepEqual(campaignApiRoute({action:'participant-quiz-answer',device_token:'short'}),{route:'quiz',cred:null});
 assert.deepEqual(campaignApiRoute({action:'participant-box-open',device_token:TOKEN}),{route:'box',cred:TOKEN});
 assert.deepEqual(campaignApiRoute({action:'participant-shop-buy',device_token:TOKEN}),{route:'pwrite',cred:TOKEN});
 const p='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 assert.deepEqual(campaignApiRoute({action:'recover-profile',recovery_key:p.toUpperCase()+'.'+'a'.repeat(64)}),{route:'recover',cred:'profile:'+p});
 assert.deepEqual(campaignApiRoute({action:'participant-progress'}),{route:'read',cred:null});
 assert.deepEqual(campaignApiRoute({action:'public-get'}),{route:'read',cred:null});
 for(const a of ['approve-submission','admin-overview','create-campaign',undefined])assert.equal(campaignApiRoute({action:a}),null);
 for(const r of DB_ROUTES)assert.ok(RULES[r],r);
 assert.equal(DB_ROUTES.has('read'),false);
});
test('client address: platform headers in order, first x-forwarded-for hop, configurable header',()=>{
 assert.equal(clientIp(new Headers({'cf-connecting-ip':'1.1.1.1','x-forwarded-for':'2.2.2.2'})),'1.1.1.1');
 assert.equal(clientIp(new Headers({'x-forwarded-for':' 3.3.3.3, 10.0.0.1'})),'3.3.3.3');
 assert.equal(clientIp(new Headers({'x-real-ip':'4.4.4.4','x-forwarded-for':'5.5.5.5'})),'4.4.4.4');
 assert.equal(clientIp(new Headers({'cf-connecting-ip':'1.1.1.1','x-forwarded-for':'6.6.6.6, 7.7.7.7'}),'x-forwarded-for'),'6.6.6.6');
 assert.equal(clientIp(new Headers({})),null);
});
test('memory layer: burst then 429 with a wait, refill, per network and per credential, bounded map',async()=>{
 const {g,calls,tick}=guard({env:{GIVEMITZ_R62_RATE_LIMIT:'memory'}});
 for(let i=0;i<10;i++)assert.equal(await g.check(req(),'recover','profile:x'),null,`try ${i}`);
 const l=await g.check(req('198.51.100.1'),'recover','profile:x');
 assert.deepEqual(l,{retryAfter:60,scope:'cred',layer:'memory'});
 tick(60_000);assert.equal(await g.check(req('198.51.100.2'),'recover','profile:x'),null,'one token back after a minute');
 assert.ok(await g.check(req('198.51.100.3'),'recover','profile:x'));
 assert.equal(await g.check(req(),'recover','profile:y'),null,'another target is independent');
 // network bucket: 30 per network for recovery
 const n=guard({env:{GIVEMITZ_R62_RATE_LIMIT:'memory'}});
 for(let i=0;i<30;i++)assert.equal(await n.g.check(req(),'recover',null),null);
 assert.equal((await n.g.check(req(),'recover',null)).scope,'ip');
 assert.equal(await n.g.check(req('192.0.2.9'),'recover',null),null);
 assert.equal(calls.length+n.calls.length,0,'memory mode never calls the DB');
 const big=guard({env:{GIVEMITZ_R62_RATE_LIMIT:'memory'}});
 for(let i=0;i<5200;i++)await big.g.check(req(`10.0.${i>>8}.${i&255}`),'read',null);
 assert.ok(big.g.size()<=5000,'memory is bounded');
 assert.equal(await guard().g.check(req(),'no-such-route','x'),null);
});
test('DB layer: one call with HMAC keys only (no address, no token), day-scoped, refusal becomes 429',async()=>{
 const {g,calls,tick}=guard({data:()=>({allowed:false,retry_after:42,scope:'cred'})});
 const l=await g.check(req(),'report',TOKEN);
 assert.deepEqual(l,{retryAfter:42,scope:'cred',layer:'db'});
 assert.equal(calls.length,1);assert.equal(calls[0].n,'gm_r62_rate_take');
 const a=calls[0].a;assert.equal(a.p_route,'report');assert.match(a.p_ip_key,/^[0-9a-f]{32}$/);assert.match(a.p_cred_key,/^[0-9a-f]{32}$/);
 const wire=JSON.stringify(calls);assert.ok(!wire.includes(IP)&&!wire.includes(TOKEN)&&!wire.includes(SECRET));
 tick(86_400_000);await g.check(req(),'report',TOKEN);
 assert.notEqual(calls[1].a.p_ip_key,a.p_ip_key,'keys rotate every UTC day (unlinkable)');
 // the same input on the same day gives the same key in another isolate (shared bucket)
 const other=guard({data:()=>({allowed:true})});await other.g.check(req(),'report',TOKEN);assert.equal(other.calls[0].a.p_ip_key,a.p_ip_key);
 // a malformed DB answer never refuses
 const odd=guard({data:()=>({allowed:false,retry_after:'soon'})});assert.equal(await odd.g.check(req(),'join',null),null);
 // reads never reach the DB
 const r=guard();await r.g.check(req(),'read',null);assert.equal(r.calls.length,0);
});
test('DB layer fails open, and R62 missing switches it off for 5 minutes; no secret = memory only',async()=>{
 const busy=guard({error:{code:'57014',message:'timeout'}});assert.equal(await busy.g.check(req(),'join',null),null);
 assert.equal(await busy.g.check(req(),'join',null),null);assert.equal(busy.calls.length,2);
 const missing=guard({error:{code:'PGRST202',message:'no function'}});
 await missing.g.check(req(),'join',null);await missing.g.check(req(),'join',null);assert.equal(missing.calls.length,1);
 missing.tick(301_000);await missing.g.check(req(),'join',null);assert.equal(missing.calls.length,2);
 for(const env of [{GIVEMITZ_RATE_LIMIT_SECRET:'',GIVEMITZ_RECOVERY_DERIVATION_SECRET:''},{GIVEMITZ_RATE_LIMIT_SECRET:'short'}]){
  const w=guard({env});await w.g.check(req(),'join',null);assert.equal(w.calls.length,0);
 }
 const fallback=guard({env:{GIVEMITZ_RATE_LIMIT_SECRET:'',GIVEMITZ_RECOVERY_DERIVATION_SECRET:'r'.repeat(40)}});await fallback.g.check(req(),'join',null);assert.equal(fallback.calls.length,1);
 const off=guard({env:{GIVEMITZ_R62_RATE_LIMIT:'off'}});for(let i=0;i<200;i++)assert.equal(await off.g.check(req(),'recover','p'),null);assert.equal(off.calls.length,0);
});

// ---- campaign-api wiring (the harness strips imports and injects the guard, like the other route tests) ----
const apiJs=stripTypeScriptTypes(read('supabase/functions/campaign-api/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',profile='cccccccc-cccc-4ccc-8ccc-cccccccccccc',mission='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
function api({take=()=>({allowed:true}),inject=true}={}){
 let handler;const calls=[];
 const sdk={auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},rpc:async(name,args)=>{calls.push({name,args});
  if(name==='gm_s46_actor_allowed')return {data:true,error:null};
  if(name==='gm_r62_rate_take')return {data:take(args),error:null};
  if(name==='gm_submit')return {data:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',error:null};
  return {data:null,error:null};}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test',GIVEMITZ_RECOVERY_DERIVATION_SECRET:SECRET};
 runInNewContext(apiJs,{...(inject?{createAbuseGuard,campaignApiRoute}:{}),Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}});
 const jwt='Bearer h.'+Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s';
 return {calls,run:(body,auth=false)=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json','cf-connecting-ip':IP,...(auth?{authorization:jwt}:{})},body:JSON.stringify(body)}))};
}
const report={action:'submit-report',campaign_id:campaign,run_id:campaign,mission_id:mission,profile_id:profile,client_request_id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',device_token:TOKEN,quantity:1,answers:{}};
test('campaign-api: a refused report is 429 + Retry-After + Hebrew text, before gm_submit; an allowed one goes on',async()=>{
 const no=api({take:()=>({allowed:false,retry_after:17,scope:'cred'})});
 const r=await no.run(report);assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'17');
 const body=await r.json();assert.equal(body.code,'RATE_LIMITED');assert.match(body.error,/יותר מדי בקשות/);
 assert.ok(!no.calls.some(c=>c.name==='gm_submit'));assert.equal(no.calls[0].name,'gm_r62_rate_take');assert.equal(no.calls[0].args.p_route,'report');
 assert.ok(!JSON.stringify(no.calls[0]).includes(IP));
 const yes=api();const ok=await yes.run(report);assert.equal(ok.status,200);
 assert.deepEqual(yes.calls.map(c=>c.name),['gm_r62_rate_take','gm_submit']);
 // without the guard injected (older harnesses) the route behaves exactly as before
 const none=api({inject:false});assert.equal((await none.run(report)).status,200);assert.deepEqual(none.calls.map(c=>c.name),['gm_submit']);
});
test('campaign-api: enrollment is limited before Turnstile; owner routes are not; transfer accept is limited per account',async()=>{
 const no=api({take:()=>({allowed:false,retry_after:30,scope:'ip'})});
 const j=await no.run({action:'enroll-participant',campaign_id:campaign,run_id:campaign,alias:'a',enrollment_key:'a'.repeat(64),challenge:'x'.repeat(20)});
 assert.equal(j.status,429);assert.equal(j.headers.get('retry-after'),'30');
 const o=await no.run({action:'list-my-campaigns'},true);assert.notEqual(o.status,429);assert.ok(!no.calls.some(c=>c.name==='gm_r62_rate_take'&&c.args.p_route!=='join'));
 const t=await no.run({action:'ops-transfer',op:'accept',token:'A'.repeat(43)},true);assert.equal(t.status,429);
 const tc=no.calls.filter(c=>c.name==='gm_r62_rate_take').pop();assert.equal(tc.args.p_route,'transfer');assert.match(tc.args.p_cred_key,/^[0-9a-f]{32}$/);
 assert.ok(!JSON.stringify(tc).includes(owner));
});
test('commerce-api: coupon attempts and service requests take the guard after sign-in; other actions do not',async()=>{
 const origin='https://app.example.test',user='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 const taken=[];const g={check:async(_r,route,cred)=>{taken.push([route,cred]);return {retryAfter:9,scope:'cred',layer:'db'}}};
 const rpc=async n=>n==='gm_s46_actor_allowed'?true:{status:'applied'};
 const h=createCommerceHandler({env:k=>({GIVEMITZ_ALLOWED_ORIGINS:origin,GIVEMITZ_R60_COMMERCE_ENABLED:'true'})[k]||'',rpc,getUser:async()=>({data:{user:{id:user,email_confirmed_at:'2026-01-01'}},error:null}),guard:g});
 const call=body=>h(new Request('https://x.test/commerce-api',{method:'POST',headers:{origin,'content-type':'application/json',authorization:'Bearer h.'+Buffer.from(JSON.stringify({sub:user,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600,aal:'aal1'})).toString('base64url')+'.s'},body:JSON.stringify(body)}));
 const r=await call({action:'coupon-apply',campaign_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',code:'ABC123'});
 assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'9');assert.equal((await r.json()).code,'RATE_LIMITED');
 assert.deepEqual(taken,[['coupon','user:'+user]]);
 const s=await call({action:'service-request',request_id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',kind:'OTHER',message:'בקשה לבדיקה של משהו',policy_version:'1'});
 assert.equal(s.status,429);assert.equal(taken[1][0],'support');
 const p=await call({action:'purchases'});assert.notEqual(p.status,429);assert.equal(taken.length,2);
});
test('campaign-proof: the upload takes the guard before any DB or storage call',()=>{
 const src=read('supabase/functions/campaign-proof/index.ts');
 const at=src.indexOf("guard.check(req,'proof'");assert.ok(at>0);
 assert.ok(at<src.indexOf("call('gm_proof_preflight'"));assert.ok(at<src.indexOf("call('gm_proof_reserve'"));
 assert.match(src,/typeof createAbuseGuard==='function'/);
});
test('R62 candidate: transactional, guarded, service-role only, UNLOGGED buckets, and the same numbers as the Edge table',()=>{
 const sql=read('supabase/candidates/r62_abuse_limits_candidate.sql').replace(/--.*$/gm,'');
 assert.match(sql,/^BEGIN;[\s\S]*COMMIT;\s*$/m);assert.match(sql,/R62_VERSION_DRIFT/);assert.match(sql,/\$verify\$/);
 assert.doesNotMatch(sql,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.match(sql,/CREATE UNLOGGED TABLE public\.gm_r62_rate_buckets/);
 assert.doesNotMatch(sql,/cron\.|net\.http|pg_net|dblink/);
 assert.doesNotMatch(sql,/CREATE OR REPLACE FUNCTION/,'no existing function is redefined');
 const rows=[...sql.matchAll(/\('([a-z_]+)','(ip|cred)',(\d+),(\d+),'/g)].map(m=>[m[1],m[2],+m[3],+m[4]]);
 assert.equal(rows.length,19);
 // R83 later widened join/ip (data UPDATE on the same table): the Edge table carries the newest value
 const r83=read('supabase/candidates/r83_join_network_limit_candidate.sql');
 assert.match(r83,/SET capacity=1000, refill_per_min=500[\s\S]*WHERE route='join' AND kind='ip'/);
 const after=rows.map(([route,kind,cap,per])=>route==='join'&&kind==='ip'?[route,kind,1000,500]:[route,kind,cap,per]);
 for(const [route,kind,cap,per] of after)assert.deepEqual(RULES[route]?.[kind],[cap,per],`${route}.${kind}`);
 // memory-only routes (participant reads, GiveMitz Live play) have no DB bucket; every DB route must be in the SQL
 for(const [route,r] of Object.entries(RULES))if(DB_ROUTES.has(route))for(const kind of Object.keys(r))assert.ok(rows.some(x=>x[0]===route&&x[1]===kind),`${route}.${kind} in SQL`);
});
