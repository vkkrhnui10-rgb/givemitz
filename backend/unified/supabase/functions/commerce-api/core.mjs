// R60 commerce-api (ws-commerce, candidate, not deployed): the organiser's purchase journeys around the existing
// Grow + Make checkout (grow-make-billing). Purchase history, abandoning a stale unpaid order, service/refund requests,
// coupons and organisation agreements. It never charges, never talks to the payment provider and never decides that
// something is paid: prices, discounts and payment state live in Postgres (R60 over S46/R51).
import {authenticate,dbFailure,fail,int,iso,json,readBody,safeHttps,text,uuid} from '../_shared/r60-edge.mjs';

export const POLICY_VERSION_RE=/^[a-z0-9.-]{1,40}$/;
const KNOWN={
 'Pending order exists':'PENDING_ORDER','Order cannot be cancelled now':'CANCEL_TOO_SOON','Too many open requests':'REQUEST_LIMIT',
 'Too many coupon attempts':'COUPON_LIMIT','No active agreement':'NO_AGREEMENT','Agreement quota used':'AGREEMENT_QUOTA','Request conflict':'REQUEST_CONFLICT',
};
const KINDS=['REFUND','CHARGE','ACTIVATION','PLAN','OTHER'];

/** Builds the arguments the SQL function receives: only known fields, already type-checked. null = invalid input. */
export function ownerArgs(action,b){
 switch(action){
  case 'purchases':{if(b.before!=null&&!iso(b.before))return null;const limit=b.limit??30;if(!int(limit,1,50))return null;return {limit,...(b.before?{before:new Date(b.before).toISOString()}:{})};}
  case 'cancel-pending':return uuid(b.order_id)?{order_id:b.order_id.toLowerCase()}:null;
  case 'service-request':{
   const message=text(b.message,10,1000);
   if(!uuid(b.request_id)||!KINDS.includes(b.kind)||!message||typeof b.policy_version!=='string'||!POLICY_VERSION_RE.test(b.policy_version))return null;
   if(b.order_id!=null&&!uuid(b.order_id)||b.campaign_id!=null&&!uuid(b.campaign_id))return null;
   return {request_id:b.request_id.toLowerCase(),kind:b.kind,message,policy_version:b.policy_version,...(b.order_id?{order_id:b.order_id.toLowerCase()}:{}),...(b.campaign_id?{campaign_id:b.campaign_id.toLowerCase()}:{})};
  }
  case 'service-requests':case 'org-plan':return {};
  case 'coupon-apply':{
   if(!uuid(b.campaign_id)||typeof b.code!=='string')return null;
   const code=b.code.replace(/[\s-]/g,'').toUpperCase();
   // A malformed code is still sent so that the attempt is counted by the server's brute-force guard.
   if(code.length<1||code.length>40||!/^[A-Z0-9]+$/.test(code))return null;
   return {campaign_id:b.campaign_id.toLowerCase(),code};
  }
  case 'org-claim':return uuid(b.campaign_id)?{campaign_id:b.campaign_id.toLowerCase()}:null;
  default:return null;
 }
}

/** Only fields the screen needs; a payment link is passed on only to the configured payment host. */
export function purchaseRow(x,growHosts){
 if(!x||!uuid(x.order_id)||!uuid(x.campaign_id))return null;
 const n=v=>(Number.isSafeInteger(v)?v:0);const s=v=>(typeof v==='string'?v:null);
 return {order_id:x.order_id,campaign_id:x.campaign_id,campaign_name:String(x.campaign_name??''),plan_code:x.plan_code==='extended'?'extended':'regular',kind:x.kind==='UPGRADE'?'UPGRADE':'FULL',
  list_price_agorot:n(x.list_price_agorot),discount_basis_points:n(x.discount_basis_points),amount_agorot:n(x.amount_agorot),
  state:['PENDING','VERIFIED','REFUNDED','CANCELLED'].includes(x.state)?x.state:'PENDING',created_at:s(x.created_at),verified_at:s(x.verified_at),
  redeemed:x.redeemed===true,redemption_kind:s(x.redemption_kind),applied_at:s(x.applied_at),deadline_at:s(x.deadline_at),activate_by:s(x.activate_by),late_until:s(x.late_until),refund_due:x.refund_due===true,
  pay_url:safeHttps(x.pay_url,growHosts),cancellable:x.cancellable===true,
  request:x.request&&uuid(x.request.id)?{id:x.request.id,kind:String(x.request.kind),status:String(x.request.status)}:null};
}

// ws-infra (R62): optional abuse guard (shared/abuse-guard.mjs); absent in unit tests that do not pass one.
export function createCommerceHandler({env,rpc,getUser,guard=null}){
 const origins=String(env('GIVEMITZ_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean);
 const growHosts=String(env('GIVEMITZ_GROW_CHECKOUT_HOSTS')||'').split(',').map(x=>x.trim()).filter(Boolean);
 return async req=>{
  const origin=req.headers.get('origin')||'';const cors=origins.includes(origin)?origin:'';
  if(req.method==='OPTIONS')return cors?new Response(null,{status:204,headers:{'access-control-allow-origin':cors,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','vary':'Origin'}}):fail(403,'FORBIDDEN');
  if(!cors)return fail(403,'FORBIDDEN');
  if(req.method!=='POST')return fail(405,'METHOD_NOT_ALLOWED',cors);
  // Closed until the owner accepts R60 on this environment.
  if(env('GIVEMITZ_R60_COMMERCE_ENABLED')!=='true')return fail(409,'DISABLED',cors);
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return fail(400,'INVALID_INPUT',cors);
  try{
   let b;try{b=JSON.parse(await readBody(req))}catch(e){return e?.message==='REQUEST_TOO_LARGE'?fail(413,'REQUEST_TOO_LARGE',cors):fail(400,'INVALID_INPUT',cors)}
   if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.action!=='string')return fail(400,'INVALID_INPUT',cors);
   if(b.action==='public-prices'){
    const rows=await rpc('gm_r60_public_prices',{});
    const prices=(Array.isArray(rows)?rows:[]).filter(x=>['regular','extended','upgrade'].includes(x?.code)&&int(x.amount_agorot,100,10000000)&&int(x.version,1,2147483647)).map(x=>({code:x.code,amount_agorot:x.amount_agorot,version:x.version}));
    if(prices.length!==3)return fail(503,'UNAVAILABLE',cors);
    return json(200,{prices},cors,{'cache-control':'public, max-age=300'});
   }
   const args=ownerArgs(b.action,b);if(!args)return fail(400,'INVALID_INPUT',cors);
   const who=await authenticate(req,{getUser,rpc,origin:cors});if(who instanceof Response)return who;
   // ---- ws-infra (R62): coupon attempts and service requests are limited per network and per account (429 + Retry-After).
   const rlRoute=b.action==='coupon-apply'?'coupon':b.action==='service-request'?'support':null;
   if(guard&&rlRoute){const l=await guard.check(req,rlRoute,'user:'+who.actor);if(l)return json(429,{code:'RATE_LIMITED'},cors,{'retry-after':String(l.retryAfter)});}
   const data=await rpc('gm_r60_owner_commerce',{p_actor:who.actor,p_action:b.action,p_args:args});
   if(b.action==='purchases'){
    const items=(Array.isArray(data?.items)?data.items:[]).map(x=>purchaseRow(x,growHosts));
    if(items.some(x=>!x))return fail(503,'UNAVAILABLE',cors);
    return json(200,{items,next_before:iso(data?.next_before)?data.next_before:null},cors);
   }
   if(b.action==='coupon-apply'&&!['applied','already','invalid','used_up'].includes(data?.status))return fail(503,'UNAVAILABLE',cors);
   return json(200,data??null,cors);
  }catch(e){return dbFailure(e,cors,KNOWN)}
 };
}
