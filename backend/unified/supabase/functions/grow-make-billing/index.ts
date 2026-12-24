// Sandbox-only candidate. Make queries Grow before signing a normalized receipt.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';
const env=(k:string)=>Deno.env.get(k)||'';
const enc=new TextEncoder();
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const identifier=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(x);
const MAX_BODY=8192;
const origins=env('GIVEMITZ_ALLOWED_ORIGINS').split(',').map(x=>x.trim()).filter(Boolean);
const client=createClient(env('SUPABASE_URL')||'https://localhost.invalid',env('SUPABASE_SERVICE_ROLE_KEY')||'unconfigured',{auth:{persistSession:false,autoRefreshToken:false}});
const messages:Record<string,string>={INVALID_INPUT:'פרטי הבקשה אינם תקינים.',FORBIDDEN:'אין הרשאה לפעולה זו.',UNAUTHENTICATED:'יש להתחבר מחדש.',CONFLICT:'לא ניתן להשלים את הפעולה במצב הנוכחי.',RAFFLE_DATES:'יש בקמפיין הגרלה שאושרה, ולכן התאריכים שלו קבועים ואי אפשר להוסיף לו תקופה. לא חויבתם.',UNAVAILABLE:'השירות אינו זמין זמנית.',METHOD_NOT_ALLOWED:'שיטת הבקשה אינה נתמכת.'};
function result(status:number,data:unknown,origin=''){
 return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','vary':'Origin',...(origin?{'access-control-allow-origin':origin}:{}),...(status===503?{'retry-after':'3'}:{})}});
}
function fail(status:number,code:string,origin=''){return result(status,{error:messages[code],code},origin)}
async function readBody(req:Request|Response){
 const reader=req.body?.getReader(); if(!reader)throw new Error('INVALID_INPUT');
 let size=0; const chunks:Uint8Array[]=[]; try{while(true){const {value,done}=await reader.read();if(done)break;if(value){size+=value.byteLength;if(size>MAX_BODY)throw new Error('INVALID_INPUT');chunks.push(value);}}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const bytes=new Uint8Array(size);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length;}
 return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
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
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'';const cors=origins.includes(origin)?origin:'';
 if(req.method==='OPTIONS')return cors?new Response(null,{status:204,headers:{'access-control-allow-origin':cors,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','vary':'Origin'}}):fail(403,'FORBIDDEN');
 if(req.method!=='POST')return fail(405,'METHOD_NOT_ALLOWED',cors);
 // No production path in this candidate. Secrets must be installed in staging separately.
 if(env('GIVEMITZ_GROW_MAKE_MODE')!=='sandbox'||!env('SUPABASE_URL')||!env('SUPABASE_SERVICE_ROLE_KEY'))return fail(503,'UNAVAILABLE',cors);
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return fail(400,'INVALID_INPUT',cors);
 try{
  let raw:string,b:any;try{raw=await readBody(req);b=JSON.parse(raw)}catch{return fail(400,'INVALID_INPUT',cors)}
  if(!b||typeof b!=='object'||Array.isArray(b))return fail(400,'INVALID_INPUT',cors);
  if(b.action==='verified-payment'){
   if(origin||!await validSignature(req,raw))return fail(403,'FORBIDDEN');
   // The authenticated Make scenario MUST obtain these fields from a fresh Grow lookup, not from the incoming untrusted callback.
   if(b.environment!=='sandbox'||b.status!=='PAID'||!uuid(b.order_id)||!identifier(b.link_id)||!identifier(b.transaction_id)||!Number.isSafeInteger(b.amount_agorot)||b.amount_agorot<=0||b.currency!=='ILS')return fail(400,'INVALID_INPUT');
   let receipt:any;
   try{receipt=await rpc('gm_accept_grow_payment',{p_order:b.order_id,p_link:b.link_id,p_transaction:b.transaction_id,p_amount:b.amount_agorot,p_currency:b.currency});}
   catch(e){
    // R60: a signed, provider-verified payment the order ledger refuses (a cancelled order paid late, a second transaction
    // on a paid order, a wrong amount or link, an unknown order) is money taken: record it once for an operator to refund.
    // It never activates anything. If R60 is not applied, the original refusal stands.
    const code=typeof e==='object'&&e&&'code' in e?String((e as {code:unknown}).code):'';
    if(!['23514','23505','42501'].includes(code))throw e;
    let x:any=null;try{x=await rpc('gm_r60_record_payment_exception',{p_order:b.order_id,p_link:b.link_id,p_transaction:b.transaction_id,p_amount:b.amount_agorot,p_currency:b.currency});}catch{throw e;}
    if(!x||!uuid(x.exception_id)||typeof x.reason!=='string')throw e;
    return result(409,{code:'PAYMENT_EXCEPTION_RECORDED',error:messages.CONFLICT,reason:x.reason});
   }
   if(!receipt||receipt.order_id!==b.order_id.toLowerCase()||receipt.state!=='VERIFIED'||!uuid(receipt.owner_id)||!uuid(receipt.campaign_id))return fail(503,'UNAVAILABLE');
   // Receipt commits first; settling is independently idempotent and can be retried.
   // R50/R69: a first purchase is NOT started by the payment; the owner activates whenever they like (activate-paid).
   // Only an upgrade or early renewal of a running paid period is applied at once.
   const settled=await rpc('gm_settle_verified_order',{p_owner:receipt.owner_id,p_campaign:receipt.campaign_id,p_order:receipt.order_id});
   if(!settled||typeof settled.activated!=='boolean'||(settled.activated&&!uuid(settled.run_id))||(!settled.activated&&typeof settled.activate_by!=='string'))return fail(503,'UNAVAILABLE');
   return result(200,{order_id:receipt.order_id,state:'VERIFIED',activated:settled.activated,...(settled.activated?{}:{activate_by:settled.activate_by})});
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
  if(b.action!=='create-checkout'||!uuid(b.campaign_id)||!uuid(b.request_id)||!['regular','extended'].includes(b.plan_code)||typeof b.upgrade!=='boolean')return fail(400,'INVALID_INPUT',cors);
  // Buyer contact required by the Grow payment-link module; never store or echo it here.
  const buyerName=typeof b.buyer_name==='string'?b.buyer_name.trim():'';
  const buyerPhone=typeof b.buyer_phone==='string'?b.buyer_phone.replace(/[ ()-]/g,''):'';
  if(!buyerName||buyerName.length>100||/[\x00-\x1f\x7f]/.test(buyerName)||!/^\+?[0-9]{8,15}$/.test(buyerPhone))return fail(400,'INVALID_INPUT',cors);
  const hook=env('GIVEMITZ_MAKE_CHECKOUT_WEBHOOK'),bridge=env('GIVEMITZ_MAKE_CHECKOUT_SECRET');
  const makeHosts=env('GIVEMITZ_MAKE_WEBHOOK_HOSTS').split(',').map(x=>x.trim()).filter(Boolean),growHosts=env('GIVEMITZ_GROW_CHECKOUT_HOSTS').split(',').map(x=>x.trim()).filter(Boolean);
  if(bridge.length<32||!secureUrl(hook,makeHosts)||!growHosts.length)return fail(503,'UNAVAILABLE',cors);
  const order=await rpc('gm_prepare_grow_order',{p_owner:user.id,p_campaign:b.campaign_id,p_request:b.request_id,p_plan:b.plan_code,p_upgrade:b.upgrade});
  if(!order||!uuid(order.order_id)||(!Number.isSafeInteger(order.amount_agorot)||order.amount_agorot<100||order.amount_agorot>10000000)||order.plan_code!==b.plan_code||!['PENDING','VERIFIED','REFUNDED','CANCELLED'].includes(order.state))return fail(503,'UNAVAILABLE',cors);
  if(order.state!=='PENDING')return result(200,{order_id:order.order_id,state:order.state,amount_agorot:order.amount_agorot},cors);
  if(order.checkout_url){if(!secureUrl(order.checkout_url,growHosts))return fail(503,'UNAVAILABLE',cors);return result(200,{order_id:order.order_id,state:'PENDING',amount_agorot:order.amount_agorot,checkout_url:order.checkout_url},cors);}
  // Make MUST serialize and deduplicate on order_id; retries must return the same stored link.
  const response=await fetch(hook,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json','authorization':`Bearer ${bridge}`},body:JSON.stringify({order_id:order.order_id,amount_agorot:order.amount_agorot,currency:'ILS',plan_code:order.plan_code,environment:'sandbox',buyer_name:buyerName,buyer_phone:buyerPhone})});
  if(!response.ok)return fail(503,'UNAVAILABLE',cors);
  const link=JSON.parse(await readBody(response));
  if(!link||link.order_id!==order.order_id||!identifier(link.link_id)||!secureUrl(link.checkout_url,growHosts))return fail(503,'UNAVAILABLE',cors);
  const bound=await rpc('gm_bind_grow_link',{p_owner:user.id,p_campaign:b.campaign_id,p_order:order.order_id,p_link:link.link_id,p_url:link.checkout_url});
  if(!bound||bound.order_id!==order.order_id||bound.checkout_url!==link.checkout_url)return fail(503,'UNAVAILABLE',cors);
  return result(200,{order_id:order.order_id,state:'PENDING',amount_agorot:order.amount_agorot,checkout_url:bound.checkout_url},cors);
 }catch(e){const code=typeof e==='object'&&e&&'code' in e?String(e.code):'';
  // R107: refused before the payment, because an approved raffle fixes the campaign's dates
  if(code==='23514'&&(e as {message?:unknown}).message==='Approved raffle fixes run window')return fail(409,'RAFFLE_DATES',cors);
  return code==='42501'?fail(403,'FORBIDDEN',cors):['23505','23514'].includes(code)?fail(409,'CONFLICT',cors):code==='22023'?fail(400,'INVALID_INPUT',cors):fail(503,'UNAVAILABLE',cors);}
});
