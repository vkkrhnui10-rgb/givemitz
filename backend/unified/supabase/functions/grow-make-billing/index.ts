// Sandbox by default. Real charges (mode "live") exist only when the owner sets GIVEMITZ_GROW_MAKE_MODE=live AND names Grow's real
// payment hosts in GIVEMITZ_GROW_CHECKOUT_HOSTS; a sandbox host among them, or no host, keeps the door shut. ONE Make scenario (custom webhook, API key in x-make-apikey) is the only way to Grow. It answers three questions:
// create (a payment link for one order), check (what Grow itself says about that link) and approve (tell Grow we recorded it).
// Grow's own notification (/notify) carries no signature, so it is only a reason to run "check": nothing in it is trusted.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
const env=(k:string)=>Deno.env.get(k)||'';
const enc=new TextEncoder();
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const identifier=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const MAX_BODY=8192,MAX_GROW_BODY=65536;
const origins=env('GIVEMITZ_ALLOWED_ORIGINS').split(',').map(x=>x.trim()).filter(Boolean);
const client=createClient(env('SUPABASE_URL')||'https://localhost.invalid',env('SUPABASE_SERVICE_ROLE_KEY')||'unconfigured',{auth:{persistSession:false,autoRefreshToken:false}});
const messages:Record<string,string>={INVALID_INPUT:'פרטי הבקשה אינם תקינים.',FORBIDDEN:'אין הרשאה לפעולה זו.',UNAUTHENTICATED:'יש להתחבר מחדש.',CONFLICT:'לא ניתן להשלים את הפעולה במצב הנוכחי.',RAFFLE_DATES:'יש בקמפיין הגרלה שאושרה, ולכן התאריכים שלו קבועים ואי אפשר להוסיף לו תקופה. לא חויבתם.',UNAVAILABLE:'השירות אינו זמין זמנית.',METHOD_NOT_ALLOWED:'שיטת הבקשה אינה נתמכת.'};
function result(status:number,data:unknown,origin=''){
 return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','vary':'Origin',...(origin?{'access-control-allow-origin':origin}:{}),...(status===503?{'retry-after':'3'}:{})}});
}
function fail(status:number,code:string,origin=''){return result(status,{error:messages[code],code},origin)}
async function readBody(req:Request|Response,max=MAX_BODY){
 const reader=req.body?.getReader(); if(!reader)throw new Error('INVALID_INPUT');
 let size=0; const chunks:Uint8Array[]=[]; try{while(true){const {value,done}=await reader.read();if(done)break;if(value){size+=value.byteLength;if(size>max)throw new Error('INVALID_INPUT');chunks.push(value);}}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const bytes=new Uint8Array(size);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length;}
 return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
const MAKE_HOSTS='hook.eu1.make.com',GROW_HOSTS='sandbox.meshulam.co.il,sandbox.grow.link'; // sandbox defaults; the environment can replace them
const MODE=env('GIVEMITZ_GROW_MAKE_MODE');
const growHosts=env('GIVEMITZ_GROW_CHECKOUT_HOSTS').split(',').map(x=>x.trim()).filter(Boolean);
if(MODE==='sandbox'&&!growHosts.length)growHosts.push(...GROW_HOSTS.split(','));
/** Real money never meets a sandbox link, and a sandbox payment never opens a real package. */
const modeOpen=MODE==='sandbox'||(MODE==='live'&&growHosts.length>0&&!growHosts.some(h=>/sandbox/i.test(h)));
function secureUrl(value:unknown,hosts:string[]):value is string{
 if(typeof value!=='string'||value.length>2000)return false;
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&hosts.includes(u.hostname)&&!u.hash}catch{return false}
}
function makeSignatureInput(ts:string,raw:string){return ts+'.'+raw;}
async function validSignature(req:Request,raw:string){
 const secret=env('GIVEMITZ_GROW_MAKE_SIGNING_SECRET'); const timestamp=req.headers.get('x-givemitz-timestamp')||'';const signature=req.headers.get('x-givemitz-signature')||'';
 if(secret.length<32||!/^\d{10}$/.test(timestamp)||Math.abs(Date.now()/1000-Number(timestamp))>300||!/^([a-f0-9]{64})$/.test(signature))return false;
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify']);
 return crypto.subtle.verify('HMAC',key,Uint8Array.from(signature.match(/../g)!,x=>parseInt(x,16)),enc.encode(makeSignatureInput(timestamp,raw)));
}
function firstPartyClaims(token:string,actor:string):boolean {
 try {const p=token.split('.');if(p.length!==3||!p.every(Boolean))return false;const c=JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')));return c.sub===actor&&c.role==='authenticated'&&c.client_id==null&&c.aud==='authenticated'&&Number.isFinite(c.exp)&&c.exp>Date.now()/1000;}catch{return false;}
}
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await client.rpc(name,args);if(error)throw error;return data;}
/** Grow takes a full name (at least two words, two letters each at the ends) and an Israeli mobile, without special characters. */
function growBuyer(name:unknown,phone:unknown):{name:string;phone:string}|null{
 if(typeof name!=='string'||typeof phone!=='string'||name.trim().length>100||/[\x00-\x1f\x7f]/.test(name))return null;
 const clean=name.replace(/[^\p{L}\p{M} -]/gu,'').replace(/\s+/g,' ').trim(),words=clean.split(' ');
 const digits=phone.replace(/[ ()-]/g,'').replace(/^\+?972/,'0');
 return words.length>=2&&words[0].length>=2&&words[words.length-1].length>=2&&/^05\d{8}$/.test(digits)?{name:clean,phone:digits}:null;
}
/** Shekels as Grow writes them ("249", "199.2") to agorot, without float drift. NaN = not an amount. */
function agorot(sum:unknown):number{const m=/^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(String(sum??'').trim());return m?Number(m[1])*100+Number((m[2]??'').padEnd(2,'0')):NaN;}
const list=(v:string)=>v.split(',').map(x=>x.trim()).filter(Boolean);
/** The scenario behind the webhook. Any answer that is not JSON (Make says "Accepted" when the scenario is off) is a failure. */
async function askMake(body:Record<string,unknown>,max=MAX_BODY):Promise<any>{
 const hook=env('GIVEMITZ_MAKE_CHECKOUT_WEBHOOK'),key=env('GIVEMITZ_MAKE_CHECKOUT_SECRET');
 if(key.length<32||!secureUrl(hook,list(env('GIVEMITZ_MAKE_WEBHOOK_HOSTS')||MAKE_HOSTS)))throw new Error('MAKE_NOT_CONFIGURED');
 const r=await fetch(hook,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json','x-make-apikey':key},body:JSON.stringify({...body,environment:MODE})});
 if(!r.ok)throw new Error('MAKE_REFUSED');
 return JSON.parse(await readBody(r,max));
}
type Payment={order_id:string;link_id:string;transaction_id:string;amount_agorot:number;currency:string};
/** One provider-verified payment: recorded once, then settled. The same payment again changes nothing. */
async function accept(b:Payment):Promise<{status:number;data:Record<string,unknown>}>{
 let receipt:any;
 try{receipt=await rpc('gm_accept_grow_payment',{p_order:b.order_id,p_link:b.link_id,p_transaction:b.transaction_id,p_amount:b.amount_agorot,p_currency:b.currency});}
 catch(e){
  // R60: a provider-verified payment the order ledger refuses (a cancelled order paid late, a second transaction
  // on a paid order, a wrong amount or link, an unknown order) is money taken: record it once for an operator to refund.
  // It never activates anything. If R60 is not applied, the original refusal stands.
  const code=typeof e==='object'&&e&&'code' in e?String((e as {code:unknown}).code):'';
  if(!['23514','23505','42501'].includes(code))throw e;
  let x:any=null;try{x=await rpc('gm_r60_record_payment_exception',{p_order:b.order_id,p_link:b.link_id,p_transaction:b.transaction_id,p_amount:b.amount_agorot,p_currency:b.currency});}catch{throw e;}
  if(!x||!uuid(x.exception_id)||typeof x.reason!=='string')throw e;
  return {status:409,data:{code:'PAYMENT_EXCEPTION_RECORDED',error:messages.CONFLICT,reason:x.reason}};
 }
 const unavailable={status:503,data:{error:messages.UNAVAILABLE,code:'UNAVAILABLE'}};
 if(!receipt||receipt.order_id!==b.order_id.toLowerCase()||receipt.state!=='VERIFIED'||!uuid(receipt.owner_id)||!uuid(receipt.campaign_id))return unavailable;
 // Receipt commits first; settling is independently idempotent and can be retried.
 // R50/R69: a first purchase is NOT started by the payment; the owner activates whenever they like (activate-paid).
 // Only an upgrade or early renewal of a running paid period is applied at once.
 const settled=await rpc('gm_settle_verified_order',{p_owner:receipt.owner_id,p_campaign:receipt.campaign_id,p_order:receipt.order_id});
 if(!settled||typeof settled.activated!=='boolean'||(settled.activated&&!uuid(settled.run_id))||(!settled.activated&&typeof settled.activate_by!=='string'))return unavailable;
 return {status:200,data:{order_id:receipt.order_id,state:'VERIFIED',activated:settled.activated,...(settled.activated?{}:{activate_by:settled.activate_by})}};
}
/** link_id = "<Grow process id>_<Grow process token>": Grow needs both to look a link up. It never leaves the server. */
function linkParts(link:unknown):{id:string;token:string}|null{const m=/^(\d{1,20})_([A-Za-z0-9_-]{8,79})$/.exec(typeof link==='string'?link:'');return m?{id:m[1],token:m[2]}:null;}
async function orderLink(order:string):Promise<string|null>{const {data,error}=await client.from('payment_orders').select('grow_link_id').eq('id',order).maybeSingle();if(error)throw error;return typeof data?.grow_link_id==='string'?data.grow_link_id:null;}
/** Asks Grow about the order's OWN link and records what was really paid on it. True = every payment found is recorded. */
async function checkAtGrow(order:string,link:string):Promise<boolean>{
 const p=linkParts(link);if(!p)return false;
 const answer=await askMake({action:'check',order_id:order,process_id:p.id,process_token:p.token},MAX_GROW_BODY);
 const info=answer?.order_id===order?answer.info:null;
 if(!info||String(info.paymentLinkProcessId)!==p.id||!Array.isArray(info.paymentLinkTransactions??[]))throw new Error('GROW_LOOKUP');
 let done=true;
 for(const process of info.paymentLinkTransactions??[]){
  if(String(process?.customField?.cField1??'').toLowerCase()!==order)continue;
  for(const t of Array.isArray(process.transactions)?process.transactions:[]){
   const amount=agorot(t?.sum),transaction=String(t?.transactionId??'');
   if(String(t?.statusCode).trim()!=='2'||!identifier(transaction)||!(amount>0))continue; // 2 = paid
   const r=await accept({order_id:order,link_id:link,transaction_id:transaction,amount_agorot:amount,currency:'ILS'});
   if(r.status===503){done=false;continue;}
   // Only after our own record: until Grow gets this it repeats the notification, which is the retry we want.
   if(typeof t.transactionToken==='string')await askMake({action:'approve',order_id:order,transaction_id:transaction,transaction_token:t.transactionToken}).catch(()=>{});
  }
 }
 return done;
}
// Per isolate: one open tab or a repeated notification must not use up Make's monthly allowance.
const lastCheck=new Map<string,number>();
function mayCheck(order:string,every:number){const now=Date.now();if(now-(lastCheck.get(order)??0)<every)return false;if(lastCheck.size>500)lastCheck.clear();lastCheck.set(order,now);return true;}
async function growNotification(req:Request){
 let raw:string;try{raw=await readBody(req,MAX_GROW_BODY)}catch{return fail(400,'INVALID_INPUT')}
 let order:unknown,process:unknown;
 try{const d=JSON.parse(raw)?.data;order=d?.customFields?.cField1;process=d?.paymentLinkProcessId;}
 catch{const f=new URLSearchParams(raw);order=f.get('data[customFields][cField1]');process=f.get('data[paymentLinkProcessId]');}
 if(!uuid(order))return fail(400,'INVALID_INPUT');
 const id=order.toLowerCase();
 try{
  const link=await orderLink(id);
  // Not one of our links: the same quiet answer, and Make is not called.
  if(!link||linkParts(link)?.id!==String(process)||!mayCheck(id,5000))return result(200,{received:true});
  return await checkAtGrow(id,link)?result(200,{received:true}):fail(503,'UNAVAILABLE');
 }catch{lastCheck.delete(id);return fail(503,'UNAVAILABLE');}
}
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'';const cors=origins.includes(origin)?origin:'';
 if(req.method==='OPTIONS')return cors?new Response(null,{status:204,headers:{'access-control-allow-origin':cors,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','vary':'Origin'}}):fail(403,'FORBIDDEN');
 if(req.method!=='POST')return fail(405,'METHOD_NOT_ALLOWED',cors);
 if(!modeOpen||!env('SUPABASE_URL')||!env('SUPABASE_SERVICE_ROLE_KEY'))return fail(503,'UNAVAILABLE',cors);
 // Grow's server sends an Origin header (seen in the sandbox, 2.1.2027), so Origin says nothing here; the notification is never trusted anyway.
 if(new URL(req.url).pathname.endsWith('/notify'))return growNotification(req);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return fail(400,'INVALID_INPUT',cors);
 try{
  let raw:string,b:any;try{raw=await readBody(req);b=JSON.parse(raw)}catch{return fail(400,'INVALID_INPUT',cors)}
  if(!b||typeof b!=='object'||Array.isArray(b))return fail(400,'INVALID_INPUT',cors);
  if(b.action==='verified-payment'){
   if(origin||!await validSignature(req,raw))return fail(403,'FORBIDDEN');
   // The authenticated Make scenario MUST obtain these fields from a fresh Grow lookup, not from the incoming untrusted callback.
   if(MODE!=='sandbox'||b.environment!=='sandbox'||b.status!=='PAID'||!uuid(b.order_id)||!identifier(b.link_id)||!identifier(b.transaction_id)||!Number.isSafeInteger(b.amount_agorot)||b.amount_agorot<=0||b.currency!=='ILS')return fail(400,'INVALID_INPUT');
   const r=await accept(b);return result(r.status,r.data);
  }
  if(!cors)return fail(403,'FORBIDDEN');
  const bearer=/^Bearer ([^ ]+)$/i.exec(req.headers.get('authorization')||'');if(!bearer||bearer[1].length>16384||bearer[1].split('.').length!==3||!bearer[1].split('.').every(Boolean))return fail(401,'UNAUTHENTICATED',cors);
  const {data,error}=await client.auth.getUser(bearer[1]);const user=data?.user;
  if(error||!user||!uuid(user.id))return fail(401,'UNAUTHENTICATED',cors);
  if(!firstPartyClaims(bearer[1],user.id))return fail(403,'FORBIDDEN',cors);
  if(!user.email_confirmed_at)return fail(403,'FORBIDDEN',cors);
  if(await rpc('gm_s46_actor_allowed',{p_actor:user.id})!==true)return fail(403,'FORBIDDEN',cors);
  if(b.action==='payment-status'){
   if(!uuid(b.order_id))return fail(400,'INVALID_INPUT',cors);
   const o=await rpc('gm_grow_order_status',{p_owner:user.id,p_order:b.order_id});
   return result(200,{order:o},cors);
  }
  if(b.action==='payment-check'){ // the buyer says they paid and no notification came: ask Grow once, then answer from the ledger
   if(!uuid(b.order_id))return fail(400,'INVALID_INPUT',cors);
   const id=b.order_id.toLowerCase(),read=()=>rpc('gm_grow_order_status',{p_owner:user.id,p_order:id});
   const o=await read(); // refuses an order that is not this owner's
   if(o?.state!=='PENDING'||!mayCheck(id,20000))return result(200,{order:o},cors);
   try{const link=await orderLink(id);if(link)await checkAtGrow(id,link);}catch{return result(200,{order:o},cors);}
   return result(200,{order:await read()},cors);
  }
  if(b.action!=='create-checkout'||!uuid(b.campaign_id)||!uuid(b.request_id)||!['regular','extended'].includes(b.plan_code)||typeof b.upgrade!=='boolean')return fail(400,'INVALID_INPUT',cors);
  // Buyer contact required by the Grow payment-link module; never store or echo it here.
  const buyer=growBuyer(b.buyer_name,b.buyer_phone);if(!buyer)return fail(400,'INVALID_INPUT',cors);
  if(env('GIVEMITZ_MAKE_CHECKOUT_SECRET').length<32||!secureUrl(env('GIVEMITZ_MAKE_CHECKOUT_WEBHOOK'),list(env('GIVEMITZ_MAKE_WEBHOOK_HOSTS')||MAKE_HOSTS)))return fail(503,'UNAVAILABLE',cors);
  const order=await rpc('gm_prepare_grow_order',{p_owner:user.id,p_campaign:b.campaign_id,p_request:b.request_id,p_plan:b.plan_code,p_upgrade:b.upgrade});
  if(!order||!uuid(order.order_id)||(!Number.isSafeInteger(order.amount_agorot)||order.amount_agorot<100||order.amount_agorot>10000000)||order.plan_code!==b.plan_code||!['PENDING','VERIFIED','REFUNDED','CANCELLED'].includes(order.state))return fail(503,'UNAVAILABLE',cors);
  if(order.state!=='PENDING')return result(200,{order_id:order.order_id,state:order.state,amount_agorot:order.amount_agorot},cors);
  if(order.checkout_url){if(!secureUrl(order.checkout_url,growHosts))return fail(503,'UNAVAILABLE',cors);return result(200,{order_id:order.order_id,state:'PENDING',amount_agorot:order.amount_agorot,checkout_url:order.checkout_url},cors);}
  // A repeated create after a lost answer may leave an unused link at Grow. Nobody was sent to it, and the first bound link wins.
  const link=await askMake({action:'create',order_id:order.order_id,amount_agorot:order.amount_agorot,price:order.amount_agorot/100,currency:'ILS',plan_code:order.plan_code,
   title:b.upgrade?'GiveMitz שדרוג לחבילה מורחבת':order.plan_code==='extended'?'GiveMitz חבילה מורחבת':'GiveMitz חבילה רגילה',buyer_name:buyer.name,buyer_phone:buyer.phone,
   success_url:`${cors}/pay/${order.order_id}`,notify_url:`${env('SUPABASE_URL').replace(/\/+$/,'')}/functions/v1/grow-make-billing/notify`});
  if(!link||link.order_id!==order.order_id||!linkParts(link.link_id)||!secureUrl(link.checkout_url,growHosts))return fail(503,'UNAVAILABLE',cors);
  const bound=await rpc('gm_bind_grow_link',{p_owner:user.id,p_campaign:b.campaign_id,p_order:order.order_id,p_link:link.link_id,p_url:link.checkout_url});
  if(!bound||bound.order_id!==order.order_id||bound.checkout_url!==link.checkout_url)return fail(503,'UNAVAILABLE',cors);
  return result(200,{order_id:order.order_id,state:'PENDING',amount_agorot:order.amount_agorot,checkout_url:bound.checkout_url},cors);
 }catch(e){const code=typeof e==='object'&&e&&'code' in e?String(e.code):'';
  // R107: refused before the payment, because an approved raffle fixes the campaign's dates
  if(code==='23514'&&(e as {message?:unknown}).message==='Approved raffle fixes run window')return fail(409,'RAFFLE_DATES',cors);
  return code==='42501'?fail(403,'FORBIDDEN',cors):['23505','23514'].includes(code)?fail(409,'CONFLICT',cors):code==='22023'?fail(400,'INVALID_INPUT',cors):fail(503,'UNAVAILABLE',cors);}
});
