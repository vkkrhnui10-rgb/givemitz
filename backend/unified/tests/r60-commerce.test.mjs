// R60 purchase journeys, end to end against a FAKE provider (no network): the real grow-make-billing handler and the real
// commerce-api handler run on one in-memory ledger that follows the SQL contracts (pg17 test r60_commerce_admin_pg17.sql
// proves those on Postgres). Make's checkout bridge is a fake fetch; Grow's verified callbacks are the recorded fixtures,
// HMAC-signed like the Make scenario must sign them.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {createHmac,randomUUID,webcrypto} from 'node:crypto';
import {createCommerceHandler,ownerArgs,purchaseRow} from '../supabase/functions/commerce-api/core.mjs';

const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',stranger='ffffffff-ffff-4fff-8fff-ffffffffffff',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const origin='https://app.example.test',secret='sandbox-signing-secret-'.repeat(3),hook='https://hook.make.test/checkout',bridge='b'.repeat(40);
const fixture=(name,vars)=>{let s=readFileSync(new URL(`./fixtures/r60-grow-make/${name}`,import.meta.url),'utf8');for(const [k,v] of Object.entries(vars))s=s.replaceAll(`"{{${k}}}"`,JSON.stringify(v)).replaceAll(`{{${k}}}`,String(v));return JSON.parse(s);};
const PRICES={regular:24900,extended:34900,upgrade:10000};
const err=(code,message='')=>Object.assign(new Error(message),{code,message});

/** In-memory ledger with the same rules as the SQL (S41/S46/R50/R51/R60) for one campaign. */
function ledger(){
 let now=Date.parse('2026-12-11T10:00:00Z');
 const orders=new Map(),exceptions=new Map(),requests=new Map();
 const cam={id:campaign,owner,status:'DRAFT',plan:'free',deadline:null};
 const day=864e5;
 const view=o=>({order_id:o.id,state:o.state,amount_agorot:o.amount,plan_code:o.plan,activated:!!o.redeemed,activate_by:o.state==='VERIFIED'&&!o.redeemed?new Date(o.verified+30*day).toISOString():null,checkout_url:o.state==='PENDING'?o.url:null});
 const rpc=(name,a)=>{
  switch(name){
   case 'gm_s46_actor_allowed':return a.p_actor===owner||a.p_actor===stranger;
   case 'gm_prepare_grow_order':{
    if(a.p_owner!==owner||a.p_campaign!==campaign)throw err('42501');
    const kind=a.p_upgrade?'UPGRADE':'FULL';
    const same=[...orders.values()].find(o=>o.request===a.p_request);if(same){if(same.plan!==a.p_plan||same.kind!==kind)throw err('23505');return {order_id:same.id,amount_agorot:same.amount,plan_code:same.plan,state:same.state,link_id:same.link,checkout_url:same.url};}
    const open=[...orders.values()].find(o=>o.state==='PENDING'||(o.state==='VERIFIED'&&!o.redeemed));
    if(open){if(open.plan!==a.p_plan||open.kind!==kind)throw err('23505','Pending checkout exists');return {order_id:open.id,amount_agorot:open.amount,plan_code:open.plan,state:open.state,link_id:open.link,checkout_url:open.url};}
    if(a.p_upgrade&&!(cam.status==='LIVE'&&cam.plan==='regular'&&cam.deadline>now))throw err('23514');
    const o={id:randomUUID(),request:a.p_request,plan:a.p_plan,kind,amount:PRICES[a.p_upgrade?'upgrade':a.p_plan],state:'PENDING',created:now,link:null,url:null,ref:null,verified:null,redeemed:null};
    orders.set(o.id,o);return {order_id:o.id,amount_agorot:o.amount,plan_code:o.plan,state:o.state,link_id:null,checkout_url:null};
   }
   case 'gm_bind_grow_link':{const o=orders.get(a.p_order);if(!o||a.p_owner!==owner)throw err('42501');if(o.link&&o.link!==a.p_link)throw err('23505');if(o.state!=='PENDING')throw err('23514');o.link=a.p_link;o.url=a.p_url;return {order_id:o.id,checkout_url:o.url,amount_agorot:o.amount,state:o.state};}
   case 'gm_accept_grow_payment':{
    const o=orders.get(a.p_order);if(!o)throw err('42501');if(o.amount!==a.p_amount)throw err('23514');if(!o.link&&o.state==='PENDING')throw err('40001');if(o.link!==a.p_link)throw err('23514');
    const ref='grow:'+a.p_transaction;
    if(o.state==='VERIFIED'){if(o.ref!==ref)throw err('23505');}else if(o.state==='PENDING'){o.state='VERIFIED';o.ref=ref;o.verified=now;}else throw err('23514');
    return {order_id:o.id,owner_id:owner,campaign_id:campaign,state:'VERIFIED'};
   }
   case 'gm_settle_verified_order':{
    const o=orders.get(a.p_order);
    if(o.redeemed||(cam.status==='LIVE'&&cam.deadline>now)){apply(o);return {activated:true,order_id:o.id,run_id:randomUUID()};}
    return {activated:false,order_id:o.id,plan_code:o.plan,activate_by:new Date(o.verified+30*day).toISOString()};
   }
   case 'gm_grow_order_status':{const o=orders.get(a.p_order);if(!o||a.p_owner!==owner)throw err('42501');return view(o);}
   case 'gm_r60_record_payment_exception':{
    const ref='grow:'+a.p_transaction;if(exceptions.has(ref))return {...exceptions.get(ref),replayed:true};
    const o=orders.get(a.p_order);const reason=!o?'ORDER_UNKNOWN':o.amount!==a.p_amount?'AMOUNT_MISMATCH':o.link!==a.p_link?'LINK_MISMATCH':o.state==='VERIFIED'&&o.ref!==ref?'DUPLICATE_PAYMENT':['CANCELLED','REFUNDED'].includes(o.state)?'ORDER_NOT_PAYABLE':null;
    if(!reason)throw err('22023');const x={exception_id:randomUUID(),reason};exceptions.set(ref,x);return {...x,replayed:false};
   }
   case 'gm_r60_owner_commerce':{
    if(a.p_actor!==owner&&a.p_action!=='purchases')throw err('42501');
    if(a.p_action==='purchases')return {items:a.p_actor!==owner?[]:[...orders.values()].sort((x,y)=>y.created-x.created).map(o=>({order_id:o.id,campaign_id:campaign,campaign_name:'QA',plan_code:o.plan,kind:o.kind,list_price_agorot:o.amount,discount_basis_points:0,amount_agorot:o.amount,state:o.state,created_at:new Date(o.created).toISOString(),verified_at:o.verified&&new Date(o.verified).toISOString(),redeemed:!!o.redeemed,deadline_at:o.redeemed?new Date(o.redeemed).toISOString():null,activate_by:o.state==='VERIFIED'&&!o.redeemed?new Date(o.verified+30*day).toISOString():null,late_until:o.state==='VERIFIED'&&!o.redeemed?new Date(o.verified+60*day).toISOString():null,pay_url:o.state==='PENDING'?o.url:null,cancellable:o.state==='PENDING'&&now-o.created>=15*6e4,request:null})),next_before:null};
    if(a.p_action==='cancel-pending'){const o=orders.get(a.p_args.order_id);if(!o)throw err('42501');if(o.state==='CANCELLED')return {order_id:o.id,state:'CANCELLED',replayed:true};if(o.state!=='PENDING'||now-o.created<15*6e4)throw err('23514','Order cannot be cancelled now');o.state='CANCELLED';return {order_id:o.id,state:'CANCELLED',replayed:false};}
    if(a.p_action==='service-request'){if(requests.has(a.p_args.request_id))return {request_id:a.p_args.request_id,status:'OPEN',replayed:true};requests.set(a.p_args.request_id,a.p_args);return {request_id:a.p_args.request_id,status:'OPEN',replayed:false};}
    throw err('22023');
   }
   case 'gm_r60_public_prices':return Object.entries(PRICES).map(([code,amount_agorot])=>({code,amount_agorot,version:1}));
   default:throw new Error('unexpected RPC '+name);
  }
 };
 // Activation = R51 gm_apply_verified_order (campaign-api activate-paid): owner's click, not the payment.
 function apply(o){
  const base=cam.status==='LIVE'&&cam.deadline>now?cam.deadline:now;
  if(o.kind==='UPGRADE'){cam.plan='extended';o.redeemed=cam.deadline;return;}
  let deadline=base+30*day;if(base===now&&now>o.verified+30*day){deadline=o.verified+60*day;if(deadline<=now)throw err('23514');}
  cam.status='LIVE';cam.plan=o.plan;cam.deadline=deadline;o.redeemed=deadline;
 }
 const activate=id=>apply(orders.get(id));
 return {rpc,orders,exceptions,requests,cam,activate,advance:ms=>{now+=ms},clock:()=>now};
}

const jwt=(sub,extra={})=>'h.'+Buffer.from(JSON.stringify({sub,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600,...extra})).toString('base64url')+'.s';
function world(){
 const L=ledger();const http=[];
 const env={GIVEMITZ_GROW_MAKE_MODE:'sandbox',SUPABASE_URL:'https://project.supabase.test',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:origin,GIVEMITZ_GROW_MAKE_SIGNING_SECRET:secret,GIVEMITZ_MAKE_CHECKOUT_WEBHOOK:hook,GIVEMITZ_MAKE_CHECKOUT_SECRET:bridge,GIVEMITZ_MAKE_WEBHOOK_HOSTS:'hook.make.test',GIVEMITZ_GROW_CHECKOUT_HOSTS:'sandbox.grow.test',GIVEMITZ_R60_COMMERCE_ENABLED:'true'};
 const getUser=async t=>{const sub=JSON.parse(Buffer.from(t.split('.')[1],'base64url')).sub;return {data:{user:{id:sub,email_confirmed_at:'2026-01-01'}}};};
 const sdkRpc=async(name,args)=>{try{return {data:L.rpc(name,args),error:null}}catch(e){if(e.code)return {data:null,error:{code:e.code,message:e.message}};throw e}};
 // Fake Make checkout bridge: must be called with the bridge secret and the database amount; answers like the recorded fixture.
 const fetchImpl=async(u,opts)=>{http.push({u,opts});assert.equal(u,hook);assert.equal(opts.headers.authorization,`Bearer ${bridge}`);const b=JSON.parse(opts.body);assert.equal(b.environment,'sandbox');assert.equal(b.amount_agorot,L.orders.get(b.order_id).amount);return new Response(JSON.stringify(fixture('make-checkout-answer.json',{order_id:b.order_id})),{status:200});};
 let billing;
 const src=readFileSync(new URL('../supabase/functions/grow-make-billing/index.ts',import.meta.url),'utf8');
 runInNewContext(stripTypeScriptTypes(src.replace(/^import .*;$/m,''),{mode:'strip'}),{Deno:{env:{get:k=>env[k]},serve:f=>billing=f},createClient:()=>({auth:{getUser},rpc:sdkRpc}),Request,Response,Headers,URL,TextEncoder,TextDecoder,atob,AbortSignal,Uint8Array,crypto:webcrypto,console,fetch:fetchImpl});
 const commerce=createCommerceHandler({env:k=>env[k],getUser,rpc:async(n,a)=>{const r=await sdkRpc(n,a);if(r.error)throw r.error;return r.data;}});
 const browser=(handler,body,who=owner)=>handler(new Request('https://edge.test/x',{method:'POST',headers:{'content-type':'application/json',origin,authorization:'Bearer '+jwt(who)},body:JSON.stringify(body)}));
 const make=(body,{key=secret,ts=String(Math.floor(Date.now()/1000))}={})=>{const raw=JSON.stringify(body);return billing(new Request('https://edge.test/grow-make-billing',{method:'POST',headers:{'content-type':'application/json','x-givemitz-timestamp':ts,'x-givemitz-signature':createHmac('sha256',key).update(ts+'.'+raw).digest('hex')},body:raw}));};
 const checkout=(plan,upgrade=false,request=randomUUID())=>browser(billing,{action:'create-checkout',campaign_id:campaign,request_id:request,plan_code:plan,upgrade,buyer_name:'QA Buyer',buyer_phone:'0500000000'});
 const status=id=>browser(billing,{action:'payment-status',order_id:id});
 return {L,http,env,billing,commerce,browser,make,checkout,status};
}

test('journey: choose plan → hosted page → signed PAID → verified, waiting for activation → owner activates',async()=>{
 const w=world();
 const r=await w.checkout('regular');assert.equal(r.status,200);const c=await r.json();
 assert.equal(c.state,'PENDING');assert.equal(c.amount_agorot,24900);assert.equal(c.checkout_url,'https://sandbox.grow.test/pay/sandbox-link-001');
 assert.equal(w.http.length,1);
 // Returning to the site proves nothing: still pending.
 assert.equal((await (await w.status(c.order_id)).json()).order.state,'PENDING');
 const paid=await w.make(fixture('paid.json',{order_id:c.order_id,amount:24900}));
 assert.equal(paid.status,200);const p=await paid.json();
 assert.equal(p.state,'VERIFIED');assert.equal(p.activated,false);assert.ok(Date.parse(p.activate_by)>w.L.clock());
 assert.equal(w.L.cam.status,'DRAFT','payment alone never starts the campaign');
 const st=(await (await w.status(c.order_id)).json()).order;assert.equal(st.state,'VERIFIED');assert.equal(st.activated,false);assert.ok(st.activate_by);
 // Purchase history shows the paid-but-not-activated credit with its window (recovery path).
 const h=await (await w.browser(w.commerce,{action:'purchases'})).json();
 assert.equal(h.items.length,1);assert.equal(h.items[0].state,'VERIFIED');assert.equal(h.items[0].redeemed,false);assert.ok(h.items[0].activate_by);assert.ok(h.items[0].late_until);assert.equal(h.items[0].pay_url,null);
 w.L.activate(c.order_id);
 assert.equal(w.L.cam.status,'LIVE');assert.equal((await (await w.status(c.order_id)).json()).order.activated,true);
});

test('journey: duplicate webhook is idempotent; a second transaction on a paid order is recorded as a duplicate payment',async()=>{
 const w=world();const c=await (await w.checkout('extended')).json();
 const body=fixture('paid.json',{order_id:c.order_id,amount:34900});
 assert.equal((await w.make(body)).status,200);
 assert.equal((await w.make(body)).status,200,'Make retry of the same transaction');
 assert.equal(w.L.exceptions.size,0);
 const dup=await w.make(fixture('paid-again-second-transaction.json',{order_id:c.order_id,amount:34900}));
 assert.equal(dup.status,409);const d=await dup.json();assert.equal(d.code,'PAYMENT_EXCEPTION_RECORDED');assert.equal(d.reason,'DUPLICATE_PAYMENT');
 assert.equal(w.L.orders.get(c.order_id).ref,'grow:sandbox-tx-001','the first transaction stays the one of record');
 assert.equal((await w.make(fixture('paid-again-second-transaction.json',{order_id:c.order_id,amount:34900}))).status,409);
 assert.equal(w.L.exceptions.size,1,'recorded once');
});

test('journey: failed and refunded provider events never verify; forged, stale or wrong-key signatures are refused before the ledger',async()=>{
 const w=world();const c=await (await w.checkout('regular')).json();
 for(const f of ['failed.json','refunded.json'])assert.equal((await w.make(fixture(f,{order_id:c.order_id,amount:24900}))).status,400);
 const paid=fixture('paid.json',{order_id:c.order_id,amount:24900});
 assert.equal((await w.make(paid,{key:'wrong-'.repeat(8)})).status,403);
 assert.equal((await w.make(paid,{ts:String(Math.floor(Date.now()/1000)-301)})).status,403);
 assert.equal((await w.make({...paid,amount_agorot:100})).status,409,'amount differs from the database order');
 assert.equal(w.L.orders.get(c.order_id).state,'PENDING');
 // The failed buyer can go back to the same hosted page (same order, no second order).
 const again=await (await w.checkout('regular')).json();assert.equal(again.order_id,c.order_id);assert.equal(again.checkout_url,c.checkout_url);assert.equal(w.http.length,1,'Make called once per order');
});

test('journey: abandoned payment → cancel after 15 minutes → change plan; a late payment of the abandoned link is recorded, not applied',async()=>{
 const w=world();const c=await (await w.checkout('regular')).json();
 const blocked=await w.checkout('extended');assert.equal(blocked.status,409,'one open order per campaign');
 const soon=await w.browser(w.commerce,{action:'cancel-pending',order_id:c.order_id});assert.equal(soon.status,409);assert.equal((await soon.json()).code,'CANCEL_TOO_SOON');
 assert.equal((await w.browser(w.commerce,{action:'cancel-pending',order_id:c.order_id},stranger)).status,403);
 w.L.advance(16*6e4);
 const h=await (await w.browser(w.commerce,{action:'purchases'})).json();assert.equal(h.items[0].cancellable,true);assert.equal(h.items[0].pay_url,c.checkout_url);
 const ok=await w.browser(w.commerce,{action:'cancel-pending',order_id:c.order_id});assert.equal(ok.status,200);assert.equal((await ok.json()).state,'CANCELLED');
 const next=await (await w.checkout('extended')).json();assert.equal(next.state,'PENDING');assert.notEqual(next.order_id,c.order_id);assert.equal(next.amount_agorot,34900);
 const late=await w.make(fixture('paid.json',{order_id:c.order_id,amount:24900}));
 assert.equal(late.status,409);assert.equal((await late.json()).reason,'ORDER_NOT_PAYABLE');
 assert.equal(w.L.orders.get(c.order_id).state,'CANCELLED');assert.equal(w.L.cam.status,'DRAFT');
});

test('journey: upgrade and period extension on a running paid campaign apply at payment; late activation counts from the window end',async()=>{
 const w=world();const day=864e5;
 const a=await (await w.checkout('regular')).json();await w.make(fixture('paid.json',{order_id:a.order_id,amount:24900}));w.L.activate(a.order_id);
 const first=w.L.cam.deadline;
 const up=await w.checkout('extended',true);const u=await up.json();assert.equal(u.amount_agorot,10000,'upgrade = difference only');
 const upPaid=await (await w.make({...fixture('paid.json',{order_id:u.order_id,amount:10000})})).json();
 assert.equal(upPaid.activated,true);assert.equal(w.L.cam.plan,'extended');assert.equal(w.L.cam.deadline,first,'upgrade keeps the end date');
 const ext=await (await w.checkout('extended')).json();
 const extPaid=await (await w.make(fixture('paid.json',{order_id:ext.order_id,amount:34900}))).json();
 assert.equal(extPaid.activated,true);assert.equal(w.L.cam.deadline,first+30*day,'renewal adds 30 days to the end, none lost');
 // Late activation (R51 rule): a purchase activated 40 days after payment counts from the end of its 30-day window.
 const w2=world();const o=await (await w2.checkout('regular')).json();await w2.make(fixture('paid.json',{order_id:o.order_id,amount:24900}));
 const paidAt=w2.L.clock();w2.L.advance(40*day);w2.L.activate(o.order_id);assert.equal(w2.L.cam.deadline,paidAt+60*day);
});

test('journey: service request is idempotent and needs the policy version; public price list matches the catalog',async()=>{
 const w=world();const id=randomUUID();
 const body={action:'service-request',request_id:id,kind:'REFUND',message:'Please refund the regular plan',policy_version:'draft-2026-12'};
 assert.equal((await (await w.browser(w.commerce,body)).json()).replayed,false);
 assert.equal((await (await w.browser(w.commerce,body)).json()).replayed,true);
 for(const bad of [{policy_version:'Draft 1'},{message:'short'},{kind:'FREE_MONEY'},{request_id:'x'},{message:'line\u0007bell inside text'}])assert.equal((await w.browser(w.commerce,{...body,...bad})).status,400);
 const pr=await w.browser(w.commerce,{action:'public-prices'});assert.equal(pr.status,200);assert.equal(pr.headers.get('cache-control'),'public, max-age=300');
 assert.deepEqual((await pr.json()).prices.map(x=>[x.code,x.amount_agorot]),[['regular',24900],['extended',34900],['upgrade',10000]]);
});

test('commerce-api is closed until enabled, refuses other origins, unauthenticated and OAuth tokens',async()=>{
 const w=world();
 w.env.GIVEMITZ_R60_COMMERCE_ENABLED='';
 assert.equal((await w.browser(w.commerce,{action:'purchases'})).status,409);
 w.env.GIVEMITZ_R60_COMMERCE_ENABLED='true';
 const r=await w.commerce(new Request('https://edge.test/x',{method:'POST',headers:{'content-type':'application/json',origin:'https://evil.test',authorization:'Bearer '+jwt(owner)},body:'{"action":"purchases"}'}));assert.equal(r.status,403);
 const anon=await w.commerce(new Request('https://edge.test/x',{method:'POST',headers:{'content-type':'application/json',origin},body:'{"action":"purchases"}'}));assert.equal(anon.status,401);
 const oauth=await w.commerce(new Request('https://edge.test/x',{method:'POST',headers:{'content-type':'application/json',origin,authorization:'Bearer '+jwt(owner,{client_id:'mcp'})},body:'{"action":"purchases"}'}));assert.equal(oauth.status,403);
 const big=await w.commerce(new Request('https://edge.test/x',{method:'POST',headers:{'content-type':'application/json',origin,authorization:'Bearer '+jwt(owner)},body:JSON.stringify({action:'purchases',pad:'x'.repeat(9000)})}));assert.equal(big.status,413);
 assert.equal((await w.browser(w.commerce,{action:'drop-table'})).status,400);
});

test('purchase rows: payment link only to the configured host; unknown states never shown as paid',()=>{
 const base={order_id:randomUUID(),campaign_id:campaign,state:'PENDING',pay_url:'https://evil.test/pay'};
 assert.equal(purchaseRow(base,['sandbox.grow.test']).pay_url,null);
 assert.equal(purchaseRow({...base,pay_url:'https://sandbox.grow.test/pay/1'},['sandbox.grow.test']).pay_url,'https://sandbox.grow.test/pay/1');
 assert.equal(purchaseRow({...base,state:'MAYBE_PAID'},[]).state,'PENDING');
 assert.equal(purchaseRow({order_id:'x'},[]),null);
});

test('coupon arguments are normalised and price fields from the browser are ignored',()=>{
 assert.deepEqual(ownerArgs('coupon-apply',{campaign_id:campaign,code:' spring-2027 ',amount_agorot:1}),{campaign_id:campaign,code:'SPRING2027'});
 assert.equal(ownerArgs('coupon-apply',{campaign_id:campaign,code:'<script>'}),null);
 assert.deepEqual(ownerArgs('purchases',{limit:10,p_actor:stranger}),{limit:10});
 assert.equal(ownerArgs('purchases',{limit:500}),null);
});
