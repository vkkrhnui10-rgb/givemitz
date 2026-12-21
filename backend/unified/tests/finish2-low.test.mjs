// Finish 2, part ה (low findings): L3 (every credential in a report batch is counted) and L6 (one token shape check in
// campaign-api). Both tests failed before the fix. No DB, no network: the harness strips imports and injects the guard.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {createAbuseGuard,campaignApiRoute} from '../supabase/functions/_shared/abuse-guard.mjs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const SECRET='s'.repeat(40),IP='203.0.113.7',A='a'.repeat(64),B='b'.repeat(64);
const apiJs=stripTypeScriptTypes(read('supabase/functions/campaign-api/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',mission='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
function api({take=()=>({allowed:true})}={}){
 let handler;const calls=[];let users=0;
 const sdk={auth:{getUser:async()=>{users++;return {data:{user:{id:owner}},error:null}}},rpc:async(name,args)=>{calls.push({name,args});
  if(name==='gm_s46_actor_allowed')return {data:true,error:null};
  if(name==='gm_r62_rate_take')return {data:take(args,calls.filter(c=>c.name==='gm_r62_rate_take').length),error:null};
  return {data:null,error:null};}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test',GIVEMITZ_RECOVERY_DERIVATION_SECRET:SECRET};
 runInNewContext(apiJs,{createAbuseGuard,campaignApiRoute,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}});
 return {calls,users:()=>users,run:(body,auth)=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json','cf-connecting-ip':IP,...(auth?{authorization:auth}:{})},body:JSON.stringify(body)}))};
}
const item=(token,i)=>({campaign_id:campaign,run_id:campaign,mission_id:mission,profile_id:`cccccccc-cccc-4ccc-8ccc-cccccccccc0${i}`,client_request_id:`eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0${i}`,device_token:token,quantity:1,answers:{}});

test('L3 route map: a batch names every distinct credential; one credential keeps the old shape',()=>{
 assert.deepEqual(campaignApiRoute({action:'submit-report-batch',reports:[item(A,1)]}),{route:'report',cred:A});
 assert.deepEqual(campaignApiRoute({action:'submit-report-batch',reports:[item(A,1),item(A,2),item(B,3)]}),{route:'report',cred:A,extra:[B]});
 assert.deepEqual(campaignApiRoute({action:'submit-report-batch',reports:[{device_token:'x'},item(B,1)]}),{route:'report',cred:B});
});

test('L3 guard: ip:false counts the credential only, so a batch does not charge its network twice',async()=>{
 const calls=[];
 const g=createAbuseGuard({env:k=>({GIVEMITZ_RATE_LIMIT_SECRET:SECRET})[k]||'',rpc:async(n,a)=>{calls.push(a);return {data:{allowed:true},error:null}},cryptoImpl:webcrypto});
 const r=new Request('https://x.test/',{method:'POST',headers:{'cf-connecting-ip':IP}});
 assert.equal(await g.check(r,'report',B,{ip:false}),null);
 assert.equal(calls.length,1);assert.equal(calls[0].p_ip_key,null);assert.match(calls[0].p_cred_key,/^[0-9a-f]{32}$/);
});

test('L3 campaign-api: the second credential of a batch is refused on its own budget, before any report is written',async()=>{
 // the first take (network + first credential) passes, the second (second credential only) is refused
 const h=api({take:(_a,n)=>(n===2?{allowed:false,retry_after:9,scope:'cred'}:{allowed:true})});
 const r=await h.run({action:'submit-report-batch',reports:[item(A,1),item(B,2)]});
 assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'9');
 const takes=h.calls.filter(c=>c.name==='gm_r62_rate_take');
 assert.equal(takes.length,2);assert.ok(takes[0].args.p_ip_key);assert.equal(takes[1].args.p_ip_key,null);
 assert.ok(!h.calls.some(c=>/submit/.test(c.name)),'nothing written');
});

test('L6 campaign-api: a malformed or oversized bearer is refused before the auth server is asked',async()=>{
 const claims=Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url');
 for(const auth of ['Bearer a b.c.d','Bearer '+'x'.repeat(16385),'Bearer only.two','Bearer a..c']){
  const h=api();const r=await h.run({action:'template-list'},auth);
  assert.equal(r.status,401,auth.slice(0,20));assert.equal(h.users(),0,'getUser not called for '+auth.slice(0,20));
 }
 const ok=api();const r=await ok.run({action:'template-list'},'Bearer h.'+claims+'.s');
 assert.equal(ok.users(),1);assert.notEqual(r.status,401);
});

// ---- L2: /c/<slug> of an unpublished campaign is a real 404 with noindex ----
test('L2 SQL (R44, not applied, fixed in place): the search page answers published statuses only',()=>{
 const sql=read('supabase/candidates/r44_campaign_search_candidate.sql');
 const page=sql.slice(sql.indexOf('CREATE FUNCTION public.gm_public_search_page'),sql.indexOf('CREATE FUNCTION public.gm_public_search_listing'));
 assert.match(page,/WHERE c\.slug=p_slug AND c\.status IN \('FREE_ACTIVE','LIVE','ENDED'\)/);
 assert.doesNotMatch(page,/NOT IN \('DRAFT','CANCELLED'\)/);
});
test('L2 campaign-seo: TRIAL / PAID_READY answer 404 + noindex even if the database row comes back; LIVE is 200',async()=>{
 const js=stripTypeScriptTypes(read('supabase/functions/campaign-seo/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
 const seo=await import('../supabase/functions/_shared/seo-core.mjs');
 const page=s=>({slug:'my-camp',name:'קמפיין',description:'',status:s,indexable:s==='LIVE'});
 let status='TRIAL',handler;
 const e={GM_PUBLIC_ORIGIN:'https://givemitz.test',SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake'};
 const sdk={rpc:async()=>({data:page(status),error:null})};
 runInNewContext(js,{...seo,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,AbortSignal,console,
  fetch:async()=>new Response('<html><head><title>x</title></head><body></body></html>',{status:200})});
 for(const s of ['TRIAL','TRIAL_ENDED','PAID_READY']){
  status=s;const r=await handler(new Request('https://givemitz.test/c/my-camp'));
  assert.equal(r.status,404,s);assert.match(r.headers.get('x-robots-tag')||'',/noindex/);
 }
 status='LIVE';const ok=await handler(new Request('https://givemitz.test/c/my-camp'));assert.equal(ok.status,200);
});
