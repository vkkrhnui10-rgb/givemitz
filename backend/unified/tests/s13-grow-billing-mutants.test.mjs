// Part 13 (quality of the tests): each case kills a mutant that survived Stryker on grow-make-billing/index.ts.
// A surviving mutant here is a one-character change that would activate a campaign the database did not verify as paid,
// settle a different order, send the buyer to pay for a different order or plan, or treat a failed bridge call as a link.
// The function is loaded exactly like s40-grow-make-billing.test.mjs does; the function itself is not edited.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {createHmac,webcrypto} from 'node:crypto';
const src=readFileSync(new URL('../supabase/functions/grow-make-billing/index.ts',import.meta.url),'utf8');
const js=stripTypeScriptTypes(src.replace(/^import .*;$/m,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',order='cccccccc-cccc-4ccc-8ccc-cccccccccccc',request='dddddddd-dddd-4ddd-8ddd-dddddddddddd',run='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',other='ffffffff-ffff-4fff-8fff-ffffffffffff';
const origin='https://app.example.test',secret='s13-signing-secret-'.repeat(3),url='https://checkout.grow.test/qa',hook='https://hook.make.test/qa';
const receipt={action:'verified-payment',environment:'sandbox',status:'PAID',order_id:order,link_id:'link-1',transaction_id:'tx-1',amount_agorot:24900,currency:'ILS'};
const checkout={action:'create-checkout',campaign_id:campaign,request_id:request,plan_code:'regular',upgrade:false,buyer_name:'QA Buyer',buyer_phone:'0500000000'};
function boot({rpc={},env:extra={},make=null,user={}}={}){
 let handler;const calls=[],http=[];
 const env={GIVEMITZ_GROW_MAKE_MODE:'sandbox',SUPABASE_URL:'https://project.supabase.test',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:origin,GIVEMITZ_GROW_MAKE_SIGNING_SECRET:secret,GIVEMITZ_MAKE_CHECKOUT_WEBHOOK:hook,GIVEMITZ_MAKE_CHECKOUT_SECRET:'a'.repeat(40),GIVEMITZ_MAKE_WEBHOOK_HOSTS:'hook.make.test',GIVEMITZ_GROW_CHECKOUT_HOSTS:'checkout.grow.test',...extra};
 const answers={
  gm_s46_actor_allowed:true,
  gm_prepare_grow_order:{order_id:order,amount_agorot:24900,plan_code:'regular',state:'PENDING',checkout_url:null},
  gm_bind_grow_link:{order_id:order,checkout_url:url},
  gm_accept_grow_payment:{order_id:order,campaign_id:campaign,owner_id:owner,state:'VERIFIED'},
  gm_settle_verified_order:{activated:true,run_id:run},
  ...rpc,
 };
 const sdk={auth:{getUser:async()=>({data:{user:{id:owner,email_confirmed_at:'2026-01-01',...user}}})},rpc:async(name,args)=>{calls.push({name,args});return {data:answers[name]??null,error:null};}};
 runInNewContext(js,{Deno:{env:{get:k=>env[k]},serve:f=>handler=f},createClient:()=>sdk,Request,Response,Headers,URL,TextEncoder,TextDecoder,atob,AbortSignal,Uint8Array,crypto:webcrypto,console,
  fetch:async(u,opts)=>{http.push({u,opts});const m=make??{status:200,body:{order_id:order,link_id:'100200_tok3nTok3nTok3n',checkout_url:url}};return new Response(JSON.stringify(m.body),{status:m.status});}});
 const token='h.'+Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s';
 const browser=body=>handler(new Request('https://edge.test/grow-make-billing',{method:'POST',headers:{'content-type':'application/json',origin,authorization:'Bearer '+token},body:JSON.stringify(body)}));
 const signed=(body,key=secret)=>{const b=JSON.stringify(body),ts=String(Math.floor(Date.now()/1000));return handler(new Request('https://edge.test/grow-make-billing',{method:'POST',headers:{'content-type':'application/json','x-givemitz-timestamp':ts,'x-givemitz-signature':createHmac('sha256',key).update(ts+'.'+b).digest('hex')},body:b}));};
 const names=()=>calls.map(c=>c.name).filter(n=>n!=='gm_s46_actor_allowed');
 return {browser,signed,calls,http,names};
}

test('a payment the database did not mark VERIFIED, or that belongs to another order, never activates anything',async()=>{
 for(const accept of [{order_id:order,campaign_id:campaign,owner_id:owner,state:'PENDING'},{order_id:other,campaign_id:campaign,owner_id:owner,state:'VERIFIED'},{order_id:order,campaign_id:'x',owner_id:owner,state:'VERIFIED'},{order_id:order,campaign_id:campaign,owner_id:'x',state:'VERIFIED'},null]){
  const h=boot({rpc:{gm_accept_grow_payment:accept}});
  assert.equal((await h.signed(receipt)).status,503);
  assert.deepEqual(h.names(),['gm_accept_grow_payment']);
 }
 // the order id in the receipt may come in upper case; the database answers in lower case
 const up=boot({rpc:{gm_accept_grow_payment:{order_id:order,campaign_id:campaign,owner_id:owner,state:'VERIFIED'}}});
 assert.equal((await up.signed({...receipt,order_id:order.toUpperCase()})).status,200);
});

test('the settlement answer must say clearly whether the campaign started; otherwise the result is "try again"',async()=>{
 for(const settle of [{activated:'yes',run_id:run},{activated:true},{activated:true,run_id:'x'},{activated:false},{activated:false,activate_by:5},null]){
  const r=await boot({rpc:{gm_settle_verified_order:settle}}).signed(receipt);
  assert.equal(r.status,503,JSON.stringify(settle));
 }
 const waiting=await boot({rpc:{gm_settle_verified_order:{activated:false,activate_by:'2027-01-09T22:00:00Z'}}}).signed(receipt);
 assert.equal(waiting.status,200);
 assert.deepEqual(await waiting.json(),{order_id:order,state:'VERIFIED',activated:false,activate_by:'2027-01-09T22:00:00Z'});
 assert.deepEqual(await (await boot().signed(receipt)).json(),{order_id:order,state:'VERIFIED',activated:true});
});

test('a signing secret shorter than 32 characters is a broken setup: every receipt is refused',async()=>{
 const short='x'.repeat(31),h=boot({env:{GIVEMITZ_GROW_MAKE_SIGNING_SECRET:short}});
 assert.equal((await h.signed(receipt,short)).status,403);
 assert.equal(h.calls.length,0);
 const ok='x'.repeat(32),g=boot({env:{GIVEMITZ_GROW_MAKE_SIGNING_SECRET:ok}});
 assert.equal((await g.signed(receipt,ok)).status,200);
});

test('the checkout uses only a database order for the plan the owner picked, and only while it is still PENDING',async()=>{
 const wrongPlan=boot({rpc:{gm_prepare_grow_order:{order_id:order,amount_agorot:24900,plan_code:'extended',state:'PENDING',checkout_url:null}}});
 assert.equal((await wrongPlan.browser(checkout)).status,503);
 assert.equal(wrongPlan.http.length,0);
 for(const state of ['VERIFIED','REFUNDED','CANCELLED']){
  const h=boot({rpc:{gm_prepare_grow_order:{order_id:order,amount_agorot:24900,plan_code:'regular',state,checkout_url:url}}});
  const r=await h.browser(checkout);
  assert.equal(r.status,200);
  assert.deepEqual(await r.json(),{order_id:order,state,amount_agorot:24900});
  assert.equal(h.http.length,0);
  assert.deepEqual(h.names(),['gm_prepare_grow_order']);
 }
 const odd=boot({rpc:{gm_prepare_grow_order:{order_id:order,amount_agorot:24900,plan_code:'regular',state:'OPEN',checkout_url:null}}});
 assert.equal((await odd.browser(checkout)).status,503);
 for(const amount_agorot of [100,10000000]){
  const h=boot({rpc:{gm_prepare_grow_order:{order_id:order,amount_agorot,plan_code:'regular',state:'PENDING',checkout_url:null}}});
  assert.equal((await h.browser(checkout)).status,200);
  assert.equal(JSON.parse(h.http[0].opts.body).amount_agorot,amount_agorot);
 }
 const badId=boot({rpc:{gm_prepare_grow_order:{order_id:'x',amount_agorot:24900,plan_code:'regular',state:'PENDING',checkout_url:null}}});
 assert.equal((await badId.browser(checkout)).status,503);
 assert.equal(badId.http.length,0);
 // an already bound link is reused only if it is on the trusted payment host
 const foreign=boot({rpc:{gm_prepare_grow_order:{order_id:order,amount_agorot:24900,plan_code:'regular',state:'PENDING',checkout_url:'https://evil.test/pay'}}});
 assert.equal((await foreign.browser(checkout)).status,503);
});

test('a failed or mismatched bridge answer never becomes the buyer\'s payment link',async()=>{
 const failed=boot({make:{status:500,body:{order_id:order,link_id:'100200_tok3nTok3nTok3n',checkout_url:url}}});
 assert.equal((await failed.browser(checkout)).status,503);
 assert.deepEqual(failed.names(),['gm_prepare_grow_order']);
 for(const body of [{order_id:other,link_id:'100200_tok3nTok3nTok3n',checkout_url:url},{order_id:order,link_id:'bad link',checkout_url:url},{order_id:order,link_id:'100200_tok3nTok3nTok3n',checkout_url:'https://evil.test/pay'},null]){
  const h=boot({make:{status:200,body}});
  assert.equal((await h.browser(checkout)).status,503);
  assert.deepEqual(h.names(),['gm_prepare_grow_order']);
 }
 for(const bound of [{order_id:other,checkout_url:url},{order_id:order,checkout_url:url+'/other'},null]){
  const h=boot({rpc:{gm_bind_grow_link:bound}});
  assert.equal((await h.browser(checkout)).status,503);
 }
});

test('the bridge secret must be at least 32 characters; at exactly 32 it works',async()=>{
 const short=boot({env:{GIVEMITZ_MAKE_CHECKOUT_SECRET:'a'.repeat(31)}});
 assert.equal((await short.browser(checkout)).status,503);
 assert.equal(short.http.length,0);
 assert.deepEqual(short.names(),[]);
 const exact=boot({env:{GIVEMITZ_MAKE_CHECKOUT_SECRET:'a'.repeat(32)}});
 assert.equal((await exact.browser(checkout)).status,200);
 assert.equal(exact.http[0].opts.headers['x-make-apikey'],'a'.repeat(32));
});

test('only a confirmed owner with a well-formed request reaches the order ledger',async()=>{
 const unconfirmed=boot({user:{email_confirmed_at:null}});
 assert.equal((await unconfirmed.browser(checkout)).status,403);
 assert.deepEqual(unconfirmed.names(),[]);
 for(const bad of [{action:'checkout'},{campaign_id:'x'},{request_id:'x'},{plan_code:'org'},{upgrade:'no'},{buyer_name:' '},{buyer_name:'א '+'א'.repeat(99)+'א'},{buyer_name:'דנה'},{buyer_name:'ד כהן'},{buyer_phone:'031234567'},{buyer_phone:'0500000000x'},{buyer_phone:'x0500000000'}]){
  const h=boot();
  assert.equal((await h.browser({...checkout,...bad})).status,400,JSON.stringify(bad));
  assert.deepEqual(h.names(),[]);
 }
 const ok=boot();
 assert.equal((await ok.browser({...checkout,buyer_name:'  '+'א'.repeat(50)+' '+'א'.repeat(49)+' '})).status,200);
 const st=boot({rpc:{gm_grow_order_status:{order_id:order,state:'PENDING'}}});
 assert.equal((await st.browser({action:'payment-status',order_id:'x'})).status,400);
 assert.deepEqual(st.names(),[]);
});
