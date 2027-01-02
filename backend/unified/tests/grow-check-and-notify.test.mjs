// The way a payment is confirmed: Grow's notification (unsigned) or the buyer's "check again" makes the function ask Grow, through
// the one Make scenario, about the order's OWN link. Only Grow's answer to that question can record a payment.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
const src=readFileSync(new URL('../supabase/functions/grow-make-billing/index.ts',import.meta.url),'utf8');
const js=stripTypeScriptTypes(src.replace(/^import .*;$/m,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',order='cccccccc-cccc-4ccc-8ccc-cccccccccccc',other='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const origin='https://app.example.test',key='k'.repeat(40),LINK='100200_tok3nTok3nTok3n';
const paid=(over={})=>({status:'שולם',statusCode:'2',sum:'249',transactionId:'987654321',transactionToken:'txTok3n',payerPhone:'0500000000',...over});
const lookup=(txs=[paid()],over={})=>({paymentLinkProcessId:'100200',paymentLinkTransactions:[{processId:'1',customField:{cField1:order},transactions:txs}],...over});
function boot({info=lookup(),link=LINK,mode='sandbox',hosts,state='PENDING',rpcError={},makeStatus=200,makeText=null,exception=null}={}){
 let handler;const calls=[],asked=[];let recorded=false;
 const env={GIVEMITZ_GROW_MAKE_MODE:mode,SUPABASE_URL:'https://project.supabase.test',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:origin,GIVEMITZ_MAKE_CHECKOUT_WEBHOOK:'https://hook.eu1.make.com/qa',GIVEMITZ_MAKE_CHECKOUT_SECRET:key,GIVEMITZ_GROW_CHECKOUT_HOSTS:hosts};
 const sdk={auth:{getUser:async()=>({data:{user:{id:owner,email_confirmed_at:'2026-01-01'}}})},
  from:t=>{assert.equal(t,'payment_orders');return {select:c=>{assert.equal(c,'grow_link_id');return {eq:(k,v)=>{assert.equal(k,'id');return {maybeSingle:async()=>({data:v===order?{grow_link_id:link}:null})}}}}}},
  rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return{data:true};calls.push({name,args});if(rpcError[name])return{data:null,error:rpcError[name]};
   if(name==='gm_accept_grow_payment'){recorded=true;return{data:{order_id:order,campaign_id:campaign,owner_id:owner,state:'VERIFIED'}}}
   if(name==='gm_settle_verified_order')return{data:{activated:false,activate_by:'2027-01-27T10:00:00.000Z'}};
   if(name==='gm_r60_record_payment_exception')return exception?{data:exception}:{error:{code:'PGRST202'}};
   if(name==='gm_grow_order_status')return{data:{order_id:order,state:recorded?'VERIFIED':state,amount_agorot:24900}};throw Error('unexpected '+name)}};
 runInNewContext(js,{Deno:{env:{get:k=>env[k]},serve:f=>handler=f},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,AbortSignal,Uint8Array,Date,crypto,console,
  fetch:async(u,o)=>{const b=JSON.parse(o.body);asked.push({u,b,key:o.headers['x-make-apikey']});return new Response(makeText??JSON.stringify(b.action==='check'?{order_id:b.order_id,info}:{order_id:b.order_id}),{status:makeStatus})}});
 const notify=(body,{headers={},path='/functions/v1/grow-make-billing/notify'}={})=>handler(new Request('https://edge.test'+path,{method:'POST',headers,body:typeof body==='string'?body:JSON.stringify(body)}));
 const browser=b=>handler(new Request('https://edge.test/functions/v1/grow-make-billing',{method:'POST',headers:{'content-type':'application/json',origin,authorization:'Bearer h.'+Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s'},body:JSON.stringify(b)}));
 return {notify,browser,calls,asked,names:()=>calls.map(c=>c.name),actions:()=>asked.map(a=>a.b.action)};
}
const note=(over={})=>({err:'',status:'1',data:{statusCode:'2',sum:'249',transactionId:'987654321',transactionToken:'txTok3n',paymentLinkProcessId:'100200',customFields:{cField1:order},...over}});

test('a notification makes the function ask Grow, record Grow\'s answer, and only then approve',async()=>{
 const h=boot();const r=await h.notify(note());assert.equal(r.status,200);assert.deepEqual(await r.json(),{received:true});
 assert.deepEqual(h.actions(),['check','approve']);
 assert.deepEqual({...h.asked[0].b},{action:'check',order_id:order,process_id:'100200',process_token:'tok3nTok3nTok3n',environment:'sandbox'});
 assert.equal(h.asked[0].key,key);
 assert.deepEqual({...h.calls[0].args},{p_order:order,p_link:LINK,p_transaction:'987654321',p_amount:24900,p_currency:'ILS'});
 assert.deepEqual(h.names(),['gm_accept_grow_payment','gm_settle_verified_order']);
});
test('form data is read like JSON',async()=>{const h=boot();const f=new URLSearchParams({'data[paymentLinkProcessId]':'100200','data[customFields][cField1]':order});assert.equal((await h.notify(f.toString(),{headers:{'content-type':'application/x-www-form-urlencoded'}})).status,200);assert.deepEqual(h.actions(),['check','approve']);});
test('a forged notification changes nothing: Grow says not paid',async()=>{for(const info of [lookup([]),lookup([paid({statusCode:'1'})]),lookup([paid({statusCode:undefined})]),{paymentLinkProcessId:'100200'}]){const h=boot({info});assert.equal((await h.notify(note())).status,200);assert.deepEqual(h.names(),[]);assert.deepEqual(h.actions(),['check']);}});
test('amounts come from Grow, never from the notification',async()=>{const h=boot({info:lookup([paid({sum:'199.2'})])});await h.notify(note({sum:'9999'}));assert.equal(h.calls[0].args.p_amount,19920);for(const sum of ['1e3','-5','0','12.345','',null]){const b=boot({info:lookup([paid({sum})])});await b.notify(note());assert.deepEqual(b.names(),[]);}});
test('a payment that carries another order number is not this order\'s',async()=>{for(const cField1 of [other,'',undefined]){const h=boot({info:{paymentLinkProcessId:'100200',paymentLinkTransactions:[{customField:{cField1},transactions:[paid()]}]}});assert.equal((await h.notify(note())).status,200);assert.deepEqual(h.names(),[]);}});
test('unknown order, foreign link or no link: quiet answer and Make is not called',async()=>{
 for(const [opts,n] of [[{},note({customFields:{cField1:other}})],[{},note({paymentLinkProcessId:'999'})],[{},note({paymentLinkProcessId:undefined})],[{link:null},note()],[{link:'100200'},note()]]){const h=boot(opts);const r=await h.notify(n);assert.equal(r.status,200);assert.deepEqual(await r.json(),{received:true});assert.equal(h.asked.length,0);}
 for(const bad of ['','{}','[]','null','x=1',note({customFields:{cField1:'x'}})]){const h=boot();assert.equal((await h.notify(bad)).status,400);assert.equal(h.asked.length,0);}
});
test('an answer about another link or order, or a scenario that is off, records nothing and stays retryable',async()=>{
 for(const o of [{info:lookup([paid()],{paymentLinkProcessId:'999'})},{info:null},{makeText:'Accepted'},{makeStatus:500},{makeText:JSON.stringify({order_id:other,info:lookup()})}]){const h=boot(o);assert.equal((await h.notify(note())).status,503);assert.deepEqual(h.names(),[]);const again=await h.notify(note());assert.equal(again.status,503);assert.equal(h.asked.length,2);}
});
test('a payment the ledger refuses is kept for a refund and approved, never settled',async()=>{const h=boot({rpcError:{gm_accept_grow_payment:{code:'23514'}},exception:{exception_id:other,reason:'ORDER_NOT_PAYABLE'}});assert.equal((await h.notify(note())).status,200);assert.deepEqual(h.names(),['gm_accept_grow_payment','gm_r60_record_payment_exception']);assert.deepEqual(h.actions(),['check','approve']);});
test('when our own record fails, Grow is not told it was received',async()=>{const h=boot({rpcError:{gm_settle_verified_order:{code:'XX000'}}});assert.equal((await h.notify(note())).status,503);assert.deepEqual(h.actions(),['check']);});
test('the notification door is shut outside sandbox mode, to browsers and to repeats within seconds',async()=>{
 for(const mode of ['','live']){const h=boot({mode});assert.equal((await h.notify(note())).status,503);assert.equal(h.asked.length,0);}
 for(const from of ['https://sandbox.meshulam.co.il',origin]){const b=boot();const r=await b.notify(note(),{headers:{origin:from}});assert.equal(r.status,200);assert.equal(r.headers.get('access-control-allow-origin'),null);assert.deepEqual(b.actions(),['check','approve']);}
 const h=boot();await h.notify(note());await h.notify(note());assert.deepEqual(h.actions(),['check','approve']);
});
test('"check again" asks Grow once and answers from the ledger',async()=>{
 const h=boot();const r=await h.browser({action:'payment-check',order_id:order});assert.equal(r.status,200);assert.equal((await r.json()).order.state,'VERIFIED');
 assert.deepEqual(h.names(),['gm_grow_order_status','gm_accept_grow_payment','gm_settle_verified_order','gm_grow_order_status']);
 const none=boot({info:lookup([])});for(let i=0;i<3;i++)assert.equal((await (await none.browser({action:'payment-check',order_id:order})).json()).order.state,'PENDING');assert.equal(none.asked.length,1);
 const down=boot({makeStatus:500});assert.equal((await (await down.browser({action:'payment-check',order_id:order})).json()).order.state,'PENDING');
 for(const state of ['VERIFIED','CANCELLED','REFUNDED']){const s=boot({state});await s.browser({action:'payment-check',order_id:order});assert.equal(s.asked.length,0);}
 const foreign=boot({rpcError:{gm_grow_order_status:{code:'42501'}}});assert.equal((await foreign.browser({action:'payment-check',order_id:order})).status,403);assert.equal(foreign.asked.length,0);
 assert.equal((await boot().browser({action:'payment-check',order_id:'x'})).status,400);
});
test('real charges open only in live mode with real payment hosts, and say "live" to Make',async()=>{
 for(const [mode,hosts] of [['live',''],['live','sandbox.meshulam.co.il'],['live','pay.example.test,sandbox.grow.link'],['LIVE','pay.example.test'],['production','pay.example.test']]){const h=boot({mode,hosts});assert.equal((await h.notify(note())).status,503,mode+' '+hosts);assert.equal(h.asked.length,0);}
 const h=boot({mode:'live',hosts:'pay.example.test'});assert.equal((await h.notify(note())).status,200);assert.deepEqual(h.asked.map(a=>a.b.environment),['live','live']);
});
test('live mode never sends a buyer to a sandbox page, and the old signed door stays shut there',async()=>{
 const h=boot({mode:'live',hosts:'pay.example.test'});
 const r=await h.browser({action:'verified-payment',environment:'sandbox',status:'PAID',order_id:order,link_id:LINK,transaction_id:'1',amount_agorot:24900,currency:'ILS'});
 assert.equal(r.status,403);assert.deepEqual(h.names(),[]);
});
test('a status code with a space around it is still "paid"',async()=>{const h=boot({info:lookup([paid({statusCode:' 2'})])});assert.equal((await h.notify(note())).status,200);assert.deepEqual(h.actions(),['check','approve']);});
