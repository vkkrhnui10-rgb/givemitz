// R60 platform-admin (ws-commerce, candidate, not deployed): the platform owner's console.
// Every call: verified e-mail, first-party session, not suspended, and the SQL operator gate
// (gm_s46_operator inside gm_r60_admin). An operator who set up a second factor also needs an aal2 session, and for writes a check from the last 10 minutes
// (amr), and is audited in gm_operator_audit by the SQL function. Participants' data is never returned (counts only).
import {authenticate,dbFailure,fail,int,iso,json,mfaAge,readBody,text,uuid} from '../_shared/r60-edge.mjs';

export const REAUTH_SECONDS=600;
export const READS=['customers','customer','purchases','exceptions','support','incidents','anomalies','coupons','agreements','entitlements','load','jobs','audit','status'];
export const WRITES=['exception-resolve','support-update','incident-save','coupon-save','agreement-save','price-save'];
const KNOWN={'Exception not open':'ALREADY_RESOLVED','Request version conflict':'VERSION_CONFLICT','Incident version conflict':'VERSION_CONFLICT','Coupon version conflict':'VERSION_CONFLICT','Agreement version conflict':'VERSION_CONFLICT','Price version conflict':'VERSION_CONFLICT'};

/** Feature switches of THIS environment, as booleans. Names are fixed here; no secret value is ever read into the answer. */
export const FLAGS=[
 ['billing_sandbox','GIVEMITZ_GROW_MAKE_MODE','sandbox'],['commerce','GIVEMITZ_R60_COMMERCE_ENABLED'],['admin_console','GIVEMITZ_R60_ADMIN_ENABLED'],
 ['control_health','GIVEMITZ_R22_HEALTH_ENABLED'],['style_library','GIVEMITZ_R13_STYLE_LIBRARY_ENABLED'],['results','GIVEMITZ_R21_RESULTS_ENABLED'],
 ['studio_history','GIVEMITZ_R28_STUDIO_HISTORY_ENABLED'],['studio_v2_save','GIVEMITZ_R4_STUDIO_V2_SAVE_ENABLED'],['reward_shop','GIVEMITZ_R30_REWARD_SHOP_ENABLED'],
 ['bonus_windows','GIVEMITZ_R33_BONUS_ENABLED'],['milestones','GIVEMITZ_R5_MILESTONES_ENABLED'],['private_proof','GIVEMITZ_PRIVATE_PROOF_ENABLED'],['public_media_r2','GIVEMITZ_R2_ENABLED'],
 ['mcp','GIVEMITZ_MCP_ENABLED'],['ai_live','GIVEMITZ_AI_LIVE_ENABLED'],['raffle_draws','GIVEMITZ_ENABLE_RAFFLE_DRAWS'],['daily_raffles','GIVEMITZ_R29_DAILY_RAFFLES_ENABLED'],['final_raffles','GIVEMITZ_R36_FINAL_RAFFLES_ENABLED'],
];
/** Configured (true/false) for values that are secrets or addresses: only whether a value is present. */
export const CONFIGURED=[['turnstile','GIVEMITZ_TURNSTILE_SECRET'],['grow_make_signing','GIVEMITZ_GROW_MAKE_SIGNING_SECRET'],['make_checkout_webhook','GIVEMITZ_MAKE_CHECKOUT_WEBHOOK'],['snapshot_job_secret','GIVEMITZ_SNAPSHOT_JOB_SECRET']];
export function capabilities(env){
 const flags=Object.fromEntries(FLAGS.map(([k,name,on='true'])=>[k,env(name)===on]));
 const configured=Object.fromEntries(CONFIGURED.map(([k,name])=>[k,String(env(name)||'').length>0]));
 const e=env('GIVEMITZ_ENVIRONMENT');
 return {environment:['local','staging','production'].includes(e)?e:'unknown',flags,configured};
}

const isoArg=v=>(v==null?undefined:iso(v)?new Date(v).toISOString():null);
/** Allow-listed, type-checked arguments per action. null = invalid. */
export function adminArgs(action,b){
 const page=()=>{const limit=b.limit??50,offset=b.offset??0;return int(limit,1,100)&&int(offset,0,100000)?{limit,offset}:null;};
 switch(action){
  case 'customers':{const p=page();if(!p||b.q!=null&&typeof b.q!=='string'||(b.q??'').length>60)return null;return {...p,...(b.q?{q:b.q.trim()}:{})};}
  case 'customer':return uuid(b.organization_id)?{organization_id:b.organization_id.toLowerCase()}:null;
  case 'purchases':{const p=page();if(!p||b.state!=null&&!['PENDING','VERIFIED','REFUNDED','CANCELLED','UNREDEEMED'].includes(b.state))return null;return {...p,...(b.state?{state:b.state}:{})};}
  case 'exceptions':{const p=page();return p?{...p,...(b.open===true?{open:'true'}:{})}:null;}
  case 'support':{const p=page();if(!p||b.status!=null&&!['OPEN','IN_PROGRESS','RESOLVED','REJECTED','ACTIVE'].includes(b.status))return null;return {...p,...(b.status?{status:b.status}:{})};}
  case 'incidents':case 'coupons':return page();
  case 'audit':{const p=page();const before=isoArg(b.before);if(!p||before===null)return null;return {...p,...(before?{before}:{})};}
  case 'anomalies':case 'agreements':case 'entitlements':case 'load':case 'jobs':case 'status':return {};
  case 'exception-resolve':{const reason=text(b.reason,5,300);return uuid(b.id)&&['REFUNDED','DISMISSED'].includes(b.status)&&reason?{id:b.id.toLowerCase(),status:b.status,reason}:null;}
  case 'support-update':{
   const reply=b.reply==null?undefined:text(b.reply,2,1000);
   if(!uuid(b.id)||!['IN_PROGRESS','RESOLVED','REJECTED'].includes(b.status)||!int(b.version,1,2147483646)||reply===null||(b.status!=='IN_PROGRESS'&&!reply))return null;
   return {id:b.id.toLowerCase(),status:b.status,version:b.version,...(reply?{reply}:{})};
  }
  case 'incident-save':{
   const title=text(b.title,5,120),note=b.note==null?'':text(b.note,0,1000);const create=b.id==null;
   if(!title||note===null||!['minor','major','critical'].includes(b.severity)||!['investigating','monitoring','resolved'].includes(b.status))return null;
   if(!create&&(!uuid(b.id)||!int(b.version,1,2147483646)))return null;
   return {title,note,severity:b.severity,status:b.status,...(create?{version:0}:{id:b.id.toLowerCase(),version:b.version})};
  }
  case 'coupon-save':{
   const reason=text(b.reason,5,300),create=b.id==null;
   const to=Array.isArray(b.applies_to)?[...new Set(b.applies_to)]:[];
   if(!reason||!int(b.basis_points,1,9000)||!int(b.max_redemptions,1,10000)||!iso(b.expires_at)||typeof b.active!=='boolean'||!to.length||to.some(x=>!['regular','extended','upgrade'].includes(x)))return null;
   if(create&&(typeof b.code!=='string'||!/^[A-Za-z0-9]{6,24}$/.test(b.code.trim())))return null;
   if(!create&&(!uuid(b.id)||!int(b.version,1,2147483646)))return null;
   return {basis_points:b.basis_points,max_redemptions:b.max_redemptions,expires_at:new Date(b.expires_at).toISOString(),active:b.active,applies_to:to,reason,...(create?{code:b.code.trim().toUpperCase(),version:0}:{id:b.id.toLowerCase(),version:b.version})};
  }
  case 'agreement-save':{
   const reason=text(b.reason,5,300);
   if(!uuid(b.organization_id)||!int(b.basis_points,0,9000)||!int(b.campaign_quota,1,500)||!iso(b.expires_at)||!reason||!int(b.version??0,0,2147483646))return null;
   return {organization_id:b.organization_id.toLowerCase(),basis_points:b.basis_points,campaign_quota:b.campaign_quota,expires_at:new Date(b.expires_at).toISOString(),reason,version:b.version??0};
  }
  case 'price-save':{const reason=text(b.reason,5,300);return ['regular','extended','upgrade'].includes(b.code)&&int(b.amount_agorot,100,10000000)&&int(b.version,1,2147483646)&&reason?{code:b.code,amount_agorot:b.amount_agorot,version:b.version,reason}:null;}
  default:return null;
 }
}

export function createAdminHandler({env,rpc,getUser,now=()=>Date.now()/1000}){
 const origins=String(env('GIVEMITZ_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean);
 return async req=>{
  const origin=req.headers.get('origin')||'';const cors=origins.includes(origin)?origin:'';
  if(req.method==='OPTIONS')return cors?new Response(null,{status:204,headers:{'access-control-allow-origin':cors,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','vary':'Origin'}}):fail(403,'FORBIDDEN');
  if(!cors)return fail(403,'FORBIDDEN');
  if(req.method!=='POST')return fail(405,'METHOD_NOT_ALLOWED',cors);
  if(env('GIVEMITZ_R60_ADMIN_ENABLED')!=='true')return fail(409,'DISABLED',cors);
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return fail(400,'INVALID_INPUT',cors);
  try{
   let b;try{b=JSON.parse(await readBody(req))}catch(e){return e?.message==='REQUEST_TOO_LARGE'?fail(413,'REQUEST_TOO_LARGE',cors):fail(400,'INVALID_INPUT',cors)}
   if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.action!=='string')return fail(400,'INVALID_INPUT',cors);
   const known=b.action==='capabilities'||READS.includes(b.action)||WRITES.includes(b.action);
   if(!known)return fail(400,'INVALID_INPUT',cors);
   const args=b.action==='capabilities'?{}:adminArgs(b.action,b);if(!args)return fail(400,'INVALID_INPUT',cors);
   const who=await authenticate(req,{getUser,rpc,origin:cors});if(who instanceof Response)return who;
   if(who.second&&who.claims.aal!=='aal2')return fail(403,'MFA_REQUIRED',cors);
   if(who.second&&WRITES.includes(b.action)&&mfaAge(who.claims,now())>REAUTH_SECONDS)return fail(403,'REAUTH_REQUIRED',cors);
   if(b.action==='capabilities'){await rpc('gm_s46_operator',{p_actor:who.actor});return json(200,capabilities(env),cors);}
   const data=await rpc('gm_r60_admin',{p_actor:who.actor,p_action:b.action,p_args:args});
   return json(200,data??null,cors);
  }catch(e){return dbFailure(e,cors,KNOWN)}
 };
}
