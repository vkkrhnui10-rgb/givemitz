// Finish 3, part ד: every Edge function answers a database failure without leaking it. The fake database fails every call with
// a message that names a table, a function and a stack; no response body may carry any of it, and every 4xx/5xx body is a short
// JSON error (code or error) or plain text. Runs each real index.ts in node:vm (imports resolved to the real modules), no network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';

const FN=fileURLToPath(new URL('../supabase/functions/',import.meta.url));
const ORIGIN='https://app.givemitz.test';
const LEAK=/gm_secret_table|gm_secret_fn|relation "|at Object\.|\.ts:\d+|stack|XX000|SQLSTATE|duplicate key|violates|PGRST|postgres/i;
const leaky=()=>Object.assign(new Error('relation "public.gm_secret_table" does not exist'),{code:'XX000',details:'gm_secret_fn() line 3',hint:'stack: at Object.<anonymous> (index.ts:12)'});
const claims=Buffer.from(JSON.stringify({sub:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',role:'authenticated',aud:'authenticated',aal:'aal2',exp:Math.floor(Date.now()/1000)+600,session_id:'s'})).toString('base64url');
const JWT='h.'+claims+'.s';
const U='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

// a chainable query builder whose every terminal step fails
function failing(throwIt){
 const err=leaky();
 const result=throwIt?Promise.reject(err):Promise.resolve({data:null,error:err,count:null});
 result.catch(()=>{});
 const q=new Proxy(function(){},{get:(_t,k)=>k==='then'?(a,b)=>result.then(a,b):k==='catch'?(b)=>result.catch(b):k==='finally'?(f)=>result.finally(f):()=>q,apply:()=>q});
 return q;
}
function sdk(throwIt){
 const user={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',email:'o@test',email_confirmed_at:new Date().toISOString()};
 return {
  auth:{getUser:async()=>({data:{user},error:null}),getClaims:async()=>({data:{claims:JSON.parse(Buffer.from(claims,'base64url').toString())},error:null}),admin:new Proxy({},{get:()=>async()=>({data:null,error:leaky()})})},
  // the account gates answer yes, so every request gets past them to the real work, which then fails
  rpc:(n)=>/allowed|_gate|aal|is_operator/.test(String(n))?Promise.resolve({data:true,error:null}):failing(throwIt),from:()=>failing(throwIt),schema:()=>({rpc:()=>failing(throwIt),from:()=>failing(throwIt)}),
  storage:{from:()=>new Proxy({},{get:()=>async()=>({data:null,error:leaky()})})},
  channel:()=>({send:async()=>'error',subscribe:()=>({})}),removeChannel:async()=>{},
 };
}
const env=k=>/ORIGIN/.test(k)?ORIGIN:/^SUPABASE_URL$|_URL$/.test(k)?'https://project.supabase.co':/ENABLE|ENABLED/.test(k)?'true':/RESOURCE|ISSUER/.test(k)?'https://project.supabase.co/functions/v1/givemitz-mcp':'k'.repeat(48);

async function load(name){
 const file=path.join(FN,name,'index.ts');
 let src=readFileSync(file,'utf8');
 const ctx={};
 for(const m of [...src.matchAll(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)';?\s*$/gm)]){
  if(m[2].startsWith('https://'))continue;
  const mod=await import(pathToFileURL(path.resolve(path.dirname(file),m[2])).href);
  for(const part of m[1].split(',').map(s=>s.trim()).filter(Boolean)){const [a,b]=part.split(/\s+as\s+/);ctx[(b||a).trim()]=mod[a.trim()];}
 }
 src=stripTypeScriptTypes(src.replace(/^import .*;?\s*$/gm,''),{mode:'strip'});
 return {src,ctx};
}
function boot({src,ctx},throwIt){
 let handler;
 runInNewContext(src,{...ctx,Deno:{env:{get:env,toObject:()=>({})},serve:(a,b)=>handler=typeof a==='function'?a:b},createClient:()=>sdk(throwIt),
  Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,btoa,crypto:webcrypto,console:{log(){},error(){},warn(){},info(){}},
  fetch:async()=>{throw leaky()},AbortSignal,AbortController,setTimeout,clearTimeout,structuredClone,Blob,FormData,ReadableStream,Uint8Array,Promise,queueMicrotask});
 return handler;
}
function actions(src){
 const s=new Set();
 for(const m of src.matchAll(/(?:case|action===?|a===?|b\.action===?)\s*'([a-z][a-z0-9-]{2,40})'/g))s.add(m[1]);
 return [...s].slice(0,400);
}
const body=a=>JSON.stringify({action:a,campaign_id:U,campaignId:U,run_id:U,profile_id:U,mission_id:U,id:U,request_id:U,client_request_id:U,
 device_token:'a'.repeat(64),credential:'a'.repeat(64),quantity:1,answers:{},code:'123456',slug:'my-camp',reason:'בדיקה של המפעיל',input:{},fields:{},quiz:{},version:1});

const names=readdirSync(FN).filter(n=>!n.startsWith('_')&&existsSync(path.join(FN,n,'index.ts')));
for(const name of names){
 test(`${name}: a failing database never leaks table, function or stack details`,async()=>{
  const mod=await load(name);
  const seen=[];
  for(const throwIt of [false,true]){
   const h=boot(mod,throwIt);assert.equal(typeof h,'function',name+' registered no handler');
   const reqs=[];
   for(const a of actions(mod.src))reqs.push(new Request('https://project.supabase.co/functions/v1/'+name,{method:'POST',headers:{origin:ORIGIN,'content-type':'application/json',authorization:'Bearer '+JWT,apikey:'k','x-campaign-id':U,'x-proof-action':a,'x-media-kind':'cover','x-request-id':U,'x-givemitz-job-secret':'k'.repeat(48)},body:body(a)}));
   reqs.push(new Request('https://project.supabase.co/functions/v1/'+name,{method:'POST',headers:{origin:ORIGIN,'content-type':'image/png',authorization:'Bearer '+JWT,'x-campaign-id':U,'x-media-kind':'cover','x-request-id':U},body:new Uint8Array([137,80,78,71,13,10,26,10])}));
   for(const p of ['/c/my-camp','/sitemap.xml','/robots.txt','/'])reqs.push(new Request('https://project.supabase.co'+p,{method:'GET',headers:{origin:ORIGIN,authorization:'Bearer '+JWT}}));
   for(const r of reqs){
    let res;
    try{res=await h(r);}catch{seen.push({status:500,text:''});continue;}   // Deno answers an uncaught throw with its own plain 500
    const text=await res.text();
    seen.push({status:res.status,text});
    assert.doesNotMatch(text,LEAK,`${name} ${r.method} ${r.headers.get('x-proof-action')||new URL(r.url).pathname} leaked: ${text.slice(0,200)}`);
    if(res.status>=400&&/json/.test(res.headers.get('content-type')||'')){
     const j=JSON.parse(text);
     assert.ok(typeof j.code==='string'||typeof j.error==='string'||typeof j.error==='object',`${name}: error body without code/error: ${text.slice(0,120)}`);
     assert.ok(text.length<=2000,`${name}: long error body`);
    }
   }
  }
  assert.ok(seen.length>0);
  if(process.env.EDGE_DEBUG){const c={};for(const s of seen)c[s.status]=(c[s.status]||0)+1;console.log(name,JSON.stringify(c),seen.filter(s=>s.status<500&&s.status>=400).slice(0,2).map(s=>s.text.slice(0,80)).join(" | "));}
 });
}
