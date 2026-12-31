// R58 (worker D "ops"): analytics, automations, organization view and ownership transfer routes for campaign-api.
// Registered in campaign-api/index.ts with one call after the signed-in user is verified (callerUser). Every route passes the
// VERIFIED user id to a service-role-only gm_r58_* function that enforces the scope itself (owner / staff / guide group).
// Nothing here sends a message anywhere: automations prepare drafts only. Without candidates/r58_* every route fails closed
// (MODULE_LOCKED), never with a fake success.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const OPS_ACTIONS=Object.freeze(['ops-analytics','ops-participants','ops-org','ops-org-goal','ops-automations','ops-rule','ops-rule-fire',
 'ops-run-due','ops-draft-dismiss','ops-transfer','ops-platform-failures']);
const uuid=v=>typeof v==='string'&&UUID.test(v)?v.toLowerCase():null;
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const bytes=v=>new TextEncoder().encode(JSON.stringify(v)).length;
const TRIGGERS=['campaign_start','campaign_end','specific_time','specific_day','goal_reached','level_reached','new_record','participant_joined',
 'activity_drop','task_completed','ranking_change','special_event'];
const ACTIONS=['open_task','open_challenge','show_banner','grant_bonus','grant_box','double_hour','prepare_flyer','prepare_whatsapp','prepare_certificates','publish_message'];

/** Error from a gm_r58_* RPC → [status, body]. PGRST202 (function missing) = the candidate is not applied: MODULE_LOCKED. */
export function opsError(error){
 const code=String(error?.code??'');
 if(code==='PGRST202')return [409,{code:'MODULE_LOCKED'}];
 if(code==='42501')return [403,{code:'FORBIDDEN'}];
 if(code==='40001'||code==='GM409')return [409,{code:'VERSION_CONFLICT'}];
 if(code==='23505')return [409,{code:'CONFLICT'}];
 if(code==='23514')return [409,{code:'CONFLICT'}];
 if(['22023','22P02','22007','22003','23502'].includes(code))return [400,{code:'INVALID_INPUT'}];
 return null; // unknown: let campaign-api's failure() map it (503, never details)
}
function decodeClaims(token){
 try{const p=String(token).split('.');if(p.length!==3)return null;return JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')));}catch{return null;}
}
export function validRule(r){
 if(!isObj(r)||bytes(r)>3000)return false;
 if(r.id!==undefined&&r.id!==null&&!uuid(r.id))return false;
 if(r.version!==undefined&&!(Number.isSafeInteger(r.version)&&r.version>=0&&r.version<=1e9))return false;
 if(r.trigger!==undefined&&!TRIGGERS.includes(r.trigger))return false;
 if(r.action!==undefined&&!ACTIONS.includes(r.action))return false;
 if(r.name!==undefined&&(typeof r.name!=='string'||r.name.length>60))return false;
 for(const k of ['trigger_params','action_params'])if(r[k]!==undefined&&!isObj(r[k]))return false;
 return true;
}
async function sha256Hex(s){const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,'0')).join('');}
function newToken(){const b=new Uint8Array(32);crypto.getRandomValues(b);return btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}

/**
 * @param b      the parsed request body ({action, ...})
 * @param ctx    {userId, token, rpc(name,args)->Promise<{data,error}>, respond(data,status)->Response}
 * @returns a Response, or null when the action is not an ops action.
 */
export async function handleOpsAction(b,ctx){
 if(!OPS_ACTIONS.includes(b?.action))return null;
 const {userId,rpc,respond}=ctx;
 const call=async(name,args,check)=>{
  const {data,error}=await rpc(name,args);
  if(error){const m=opsError(error);if(m)return {refused:respond(m[1],m[0])};throw error;}
  if(check&&!check(data))throw new Error('Invalid ops acknowledgment');
  return {data};
 };
 const out=async(name,args,check,shape=d=>d)=>{const r=await call(name,args,check);return r.refused??respond(shape(r.data),200);};
 const bad=()=>respond({code:'INVALID_INPUT'},400);
 const campaign=uuid(b.campaign_id);
 switch(b.action){
  case 'ops-analytics':{
   const days=b.days??31;
   if(!campaign||!Number.isSafeInteger(days)||days<7||days>92)return bad();
   return out('gm_r58_analytics',{p_actor:userId,p_campaign:campaign,p_days:days},
    d=>isObj(d)&&d.campaign_id===campaign&&typeof d.available==='boolean'&&(!d.available||(Array.isArray(d.by_day)&&d.by_day.length<=92&&Array.isArray(d.by_hour)&&d.by_hour.length===24&&Array.isArray(d.tasks)&&d.tasks.length<=100)),
    d=>({analytics:d}));
  }
  case 'ops-participants':{
   const a={filter:b.filter??'all',sort:b.sort??'points',limit:b.limit??50,offset:b.offset??0};
   if(!campaign||!['all','active','inactive','dormant'].includes(a.filter)||!['points','reports','last','name'].includes(a.sort)||
      !Number.isSafeInteger(a.limit)||a.limit<1||a.limit>500||!Number.isSafeInteger(a.offset)||a.offset<0||a.offset>100000)return bad();
   if(b.q!==undefined&&b.q!==null){if(typeof b.q!=='string'||b.q.length>40)return bad();a.q=b.q;}
   if(b.group_id!==undefined&&b.group_id!==null){if(!uuid(b.group_id))return bad();a.group_id=uuid(b.group_id);}
   return out('gm_r58_participants',{p_actor:userId,p_campaign:campaign,p_args:a},
    d=>isObj(d)&&Array.isArray(d.rows)&&d.rows.length<=a.limit&&Number.isSafeInteger(d.total),d=>({participants:d}));
  }
  case 'ops-org':return out('gm_r58_org_overview',{p_actor:userId},d=>isObj(d)&&Array.isArray(d.campaigns)&&d.campaigns.length<=100&&Array.isArray(d.goals),d=>({org:d}));
  case 'ops-org-goal':{
   if(!['save','remove'].includes(b.op)||!isObj(b.goal)||bytes(b.goal)>4000)return bad();
   return out('gm_r58_org_goal',{p_actor:userId,p_op:b.op,p_goal:b.goal},isObj,d=>({goal:d}));
  }
  case 'ops-automations':{
   if(!campaign)return bad();
   return out('gm_r58_automations',{p_actor:userId,p_campaign:campaign},d=>isObj(d)&&d.campaign_id===campaign&&Array.isArray(d.rules)&&d.capabilities?.external_send===false,d=>({automations:d}));
  }
  case 'ops-rule':{
   if(!campaign||!['save','pause','resume','archive'].includes(b.op)||!validRule(b.rule))return bad();
   return out('gm_r58_rule_save',{p_actor:userId,p_campaign:campaign,p_op:b.op,p_rule:b.rule},d=>isObj(d)&&uuid(d.id)&&Number.isSafeInteger(d.version),d=>({rule:d}));
  }
  case 'ops-rule-fire':{
   const rule=uuid(b.rule_id),req=uuid(b.request_id);
   if(!campaign||!rule||!req)return bad();
   return out('gm_r58_fire_manual',{p_actor:userId,p_campaign:campaign,p_rule:rule,p_request:req},d=>isObj(d)&&typeof d.status==='string',d=>({fire:d}));
  }
  case 'ops-run-due':{
   if(!campaign)return bad();
   return out('gm_r58_run_due',{p_actor:userId,p_campaign:campaign},d=>isObj(d)&&Number.isSafeInteger(d.processed),d=>({run:d}));
  }
  case 'ops-draft-dismiss':{
   const draft=uuid(b.draft_id);
   if(!campaign||!draft)return bad();
   return out('gm_r58_draft_dismiss',{p_actor:userId,p_campaign:campaign,p_draft:draft},isObj,d=>({draft:d}));
  }
  case 'ops-transfer':{
   const op=b.op;
   if(!['start','cancel','status','incoming','accept','decline','staff-confirm','staff-drop','past-receipts'].includes(op))return bad();
   // ws-fixes (review P2-R1-12): the new owner confirms or drops each staff membership the transfer paused; the previous owner
   // reads the receipts they paid for campaigns they handed over.
   if(op==='staff-confirm'||op==='staff-drop'){
    const user=uuid(b.user_id);
    if(!campaign||!user)return bad();
    return out('gm_r58_transfer',{p_actor:userId,p_op:op,p_args:{campaign_id:campaign,user_id:user}},d=>isObj(d)&&d.campaign_id===campaign&&d.user_id===user,d=>({transfer:d}));
   }
   if(op==='past-receipts')return out('gm_r58_transfer',{p_actor:userId,p_op:op,p_args:{}},d=>isObj(d)&&Array.isArray(d.receipts)&&d.receipts.length<=100,d=>({transfer:d}));
   if(op==='start'){
    const email=typeof b.email==='string'?b.email.trim().toLowerCase():'';
    if(!campaign||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>254||typeof b.confirm_name!=='string'||b.confirm_name.length>100)return bad();
    // The one-time token is returned ONCE to the owner; the database keeps only its hash. Nothing is e-mailed.
    const token=newToken();
    const r=await call('gm_r58_transfer',{p_actor:userId,p_op:'start',p_args:{campaign_id:campaign,email,confirm_name:b.confirm_name,token_hash:await sha256Hex(token)}},
     d=>isObj(d)&&d.campaign_id===campaign);
    return r.refused??respond({transfer:{...r.data,token}},200);
   }
   if(op==='cancel'||op==='status'){if(!campaign)return bad();return out('gm_r58_transfer',{p_actor:userId,p_op:op,p_args:{campaign_id:campaign}},isObj,d=>({transfer:d}));}
   if(op==='incoming')return out('gm_r58_transfer',{p_actor:userId,p_op:op,p_args:{}},d=>isObj(d)&&Array.isArray(d.incoming),d=>({transfer:d}));
   if(typeof b.token!=='string'||!/^[A-Za-z0-9_-]{40,60}$/.test(b.token))return bad();
   return out('gm_r58_transfer',{p_actor:userId,p_op:op,p_args:{token_hash:await sha256Hex(b.token)}},isObj,d=>({transfer:d}));
  }
  case 'ops-platform-failures':{
   // Platform admin only: an operator account (checked in SQL), and an MFA (aal2) session when that account has a second factor.
   const claims=decodeClaims(ctx.token);
   if(!claims||(ctx.second===true&&claims.aal!=='aal2')||claims.sub!==userId)return respond({code:'FORBIDDEN'},403);
   return out('gm_r58_platform_failures',{p_actor:userId},d=>isObj(d)&&Array.isArray(d.failures),d=>({platform:d}));
  }
 }
 return null;
}
