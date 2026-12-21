// Finish 3, part א (low findings): every test here failed before its fix and passes after it.
// No database, no network: campaign-api runs in node:vm with a fake SDK; SQL files are checked as text
// (the SQL behaviour itself is tested in candidates/tests/r92..r95_test.sql on local Postgres 16).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const apiJs=stripTypeScriptTypes(read('supabase/functions/campaign-api/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
function api(){
 let handler;const rpcs=[];
 const sdk={auth:{getUser:async()=>({data:{user:null},error:{message:'no'}})},rpc:async(name,args)=>{rpcs.push(name);return {data:null,error:null};}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test'};
 runInNewContext(apiJs,{Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}});
 return {rpcs,run:(body,{auth,length}={})=>{
  // a stream that counts how many bytes the function actually pulled before answering
  let pulled=0;const enc=new TextEncoder().encode(body);let off=0;
  const stream=new ReadableStream({pull(c){if(off>=enc.length){c.close();return;}const n=Math.min(4096,enc.length-off);c.enqueue(enc.slice(off,off+n));off+=n;pulled+=n;}},{highWaterMark:0});
  const headers={origin:'https://app.givemitz.test','content-type':'application/json',...(auth?{authorization:auth}:{}),...(length?{'content-length':String(length)}:{})};
  return handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers,body:stream,duplex:'half'})).then(r=>({r,pulled}));
 }};
}
const big=n=>JSON.stringify({action:'public-live-lookup',code:'123456',pad:'x'.repeat(n)});

test('L7 campaign-api: a request without a bearer is cut at 16 KB, before 128 KB is read and parsed',async()=>{
 const h=api();
 const {r,pulled}=await h.run(big(100_000));
 assert.equal(r.status,413);
 assert.ok(pulled<=16_384+4096,`read ${pulled} bytes of a public request before refusing it`);
 assert.equal(h.rpcs.length,0,'nothing reached the database');
});
test('L7 campaign-api: a declared length over 16 KB without a bearer is refused from the header alone',async()=>{
 const h=api();
 const {r,pulled}=await h.run(big(40_000),{length:40_100});
 assert.equal(r.status,413);assert.equal(pulled,0);
});
test('L7 campaign-api: an owner request (with a bearer) may still be up to 128 KB (quiz save), and stops after that',async()=>{
 const ok=api();
 const {r}=await ok.run(JSON.stringify({action:'admin-live-save',campaign_id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',quiz:{pad:'x'.repeat(100_000)}}),{auth:'Bearer a.b.c'});
 assert.notEqual(r.status,413,'a 100 KB quiz save is not cut');
 const no=api();
 const res=await no.run(big(140_000),{auth:'Bearer a.b.c'});
 assert.equal(res.r.status,413);
});
test('L7 campaign-api: a small public request is not affected',async()=>{
 const h=api();const {r}=await h.run(JSON.stringify({action:'public-live-lookup',code:'123456'}));
 assert.notEqual(r.status,413);
});
