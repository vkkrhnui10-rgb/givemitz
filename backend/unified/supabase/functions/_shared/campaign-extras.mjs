// R73 tehillim, R74 daily wheel, R75 raffle tickets: campaign-api routes (participant, public, owner/staff).
// Same rules as every other route: inputs validated here AND in PostgreSQL; answers rebuilt from an allowlist; fails closed:
// without the migration the RPC is missing (PGRST202) -> 409 MODULE_LOCKED. No names except first-name aliases the page already shows.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX64=/^[0-9a-f]{64}$/i;
const id=x=>typeof x==='string'&&UUID.test(x)?x.toLowerCase():null;
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const txt=(x,max)=>typeof x==='string'&&x.length<=max&&!/[<>\u0000-\u001f\u007f]/.test(x);
const shape=()=>{throw new Error('Invalid extras acknowledgment');};
const MODES=['site','book','both'];

/** database error -> the participant/owner answer (never a raw message) */
async function call(ctx,name,args){
  const {data,error}=await ctx.rpc(name,args);
  if(!error)return {data};
  const code=error.code;
  if(code==='PGRST202')return {response:ctx.respond({code:'MODULE_LOCKED'},409)};
  if(code==='42501')return {response:ctx.respond({code:'FORBIDDEN'},403)};
  if(code==='22023')return {response:ctx.respond({error:'Invalid request'},400)};
  if(code==='P0002')return {response:ctx.respond({code:'NOT_FOUND'},404)};
  if(code==='23514')return {response:ctx.respond({code:'OFF'},409)};
  if(code==='40001'||code==='GM409')return {response:ctx.respond({code:'TAKEN'},409)};
  if(code==='P2601')return {response:ctx.respond({code:'TOO_MANY_PENDING'},409)};
  if(code==='P2602')return {response:ctx.respond({code:'GRANT_LIMIT'},409)};
  if(code==='P2603')return {response:ctx.respond({code:'STAFF_TICKETS_OFF'},409)};
  if(code==='P2604')return {response:ctx.respond({code:'DAILY_GIVE_LIMIT'},409)};
  if(code==='P2605')return {response:ctx.respond({code:'STUDENT_DAY_LIMIT'},409)};
  if(code==='23505')return {response:ctx.respond({code:'REQUEST_REUSED'},409)};
  if(code==='55000')return {response:ctx.respond({code:'RUN_CLOSED'},409)};
  throw error;
}

// ---------------------------------------------------------------- views (allowlists)
export function tehillimCounts(x){
  if(!isObj(x))shape();
  if(x.state==='off'||(x.enabled===false&&!('round' in x)))return {enabled:false};
  if(typeof x.enabled!=='boolean'||!MODES.includes(x.mode)||!int(x.round,1,100000)||!int(x.books_done,0,1e9)||!int(x.read,0,150)||!int(x.reading,0,150)||!int(x.free,0,150))shape();
  return {enabled:x.enabled,mode:x.mode,round:x.round,books_done:x.books_done,read:x.read,reading:x.reading,free:x.free};
}
export function tehillimMine(x){
  const base=tehillimCounts(x);
  if(!base.enabled)return base;
  const free=Array.isArray(x.free_chapters)?x.free_chapters.filter(v=>int(v,1,150)):[];
  return {...base,mine:int(x.mine,1,150)?x.mine:null,my_pending:int(x.my_pending,0,150)?x.my_pending:0,free_chapters:free};
}
export function tehillimOwner(x){
  if(!isObj(x))shape();
  if(x.configured===false)return {configured:false};
  const c=tehillimCounts(x);
  const pending=(Array.isArray(x.pending)?x.pending:[]).slice(0,50).map(q=>{
    if(!isObj(q)||!id(q.id)||!txt(q.name,80)||!Array.isArray(q.chapters))shape();
    return {id:id(q.id),name:q.name,chapters:q.chapters.filter(v=>int(v,1,150)),at:typeof q.at==='string'?q.at:null};
  });
  return {configured:true,...c,pending};
}
const claimView=x=>{
  if(!isObj(x)||!['off','claimed','all_taken'].includes(x.state))shape();
  return {state:x.state,...(x.state==='claimed'?{chapter:int(x.chapter,1,150)?x.chapter:shape(),round:x.round}:{}),...(x.state==='all_taken'?{round:x.round}:{})};
};
const slicesView=s=>(Array.isArray(s)?s:[]).slice(0,12).map(v=>{ if(!isObj(v)||!txt(v.label,14)||!int(v.points,0,100))shape(); return {label:v.label,points:v.points}; });
export function wheelState(x){
  if(!isObj(x))shape();
  if(x.enabled!==true)return {enabled:false};
  const mine=isObj(x.mine)&&int(x.mine.slice,0,11)?{slice:x.mine.slice,label:String(x.mine.label).slice(0,14),points:int(x.mine.points,0,100)?x.mine.points:0}:null;
  const recent=(Array.isArray(x.recent)?x.recent:[]).slice(0,4).filter(r=>isObj(r)&&txt(r.name,80)&&txt(r.label,14)).map(r=>({name:r.name,label:r.label}));
  return {enabled:true,slices:slicesView(x.slices),mine,recent};
}
export function spinView(x){
  if(!isObj(x)||!int(x.slice,0,11)||!txt(x.label,14)||!int(x.points,0,100)||typeof x.again!=='boolean')shape();
  return {slice:x.slice,label:x.label,points:x.points,again:x.again};
}
export function wheelOwner(x){
  if(!isObj(x)||typeof x.enabled!=='boolean'||!int(x.spun_today,0,1e9))shape();
  return {enabled:x.enabled,slices:slicesView(x.slices),spun_today:x.spun_today};
}
export function ticketsMine(x){
  if(!isObj(x)||!int(x.daily,0,1e7)||!int(x.tasks,0,1e9)||!int(x.manager,0,1e6)||!int(x.total,0,1e10)||typeof x.counts_in_final!=='boolean'
    ||!int(x.final_tickets,0,1e10)||!int(x.final_pool,0,1e10))shape();
  const pct=Number(x.chance_pct);
  const grants=(Array.isArray(x.grants)?x.grants:[]).slice(0,20).filter(g=>isObj(g)&&int(g.tickets,1,100)&&txt(g.reason,120)).map(g=>({tickets:g.tickets,reason:g.reason,at:typeof g.at==='string'?g.at.slice(0,25):null}));
  return {daily:x.daily,tasks:x.tasks,manager:x.manager,total:x.total,counts_in_final:x.counts_in_final,final_tickets:x.final_tickets,final_pool:x.final_pool,
    chance_pct:Number.isFinite(pct)?Math.max(0,Math.min(100,Math.round(pct*10)/10)):0,grants,
    // R126: prizes of this person only; an older database sends none
    wins:(Array.isArray(x.wins)?x.wins:[]).slice(0,40).filter(w=>isObj(w)&&txt(w.prize,200)).map(w=>({prize:w.prize,day:typeof w.day==='string'?w.day.slice(0,10):null}))};
}
export function ticketTable(x){
  if(!isObj(x)||!int(x.people,0,1e9)||!int(x.tickets,0,1e10)||typeof x.counts_in_final!=='boolean'||!Array.isArray(x.rows))shape();
  return {people:x.people,tickets:x.tickets,counts_in_final:x.counts_in_final,rows:x.rows.slice(0,200).filter(r=>isObj(r)&&id(r.profile_id)&&txt(r.name,80)&&int(r.daily,0,1e9)&&int(r.tasks,0,1e10)&&int(r.manager,0,1e6)&&int(r.total,0,1e10))
    .map(r=>({profile_id:r.profile_id,name:r.name,daily:r.daily,tasks:r.tasks,manager:r.manager,total:r.total}))};
}
export function grantView(x){
  if(!isObj(x)||!int(x.tickets,1,100)||!int(x.manual_total,0,1000)||typeof x.already_granted!=='boolean')shape();
  return {tickets:x.tickets,manual_total:x.manual_total,already_granted:x.already_granted};
}

// ---------------------------------------------------------------- input checks
/** 2..12 slices, label 1..14 characters (no markup), 0..100 points: the same rule as gm_r74_valid */
export function wheelInput(x){
  if(!isObj(x)||typeof x.enabled!=='boolean')return null;
  if(x.slices===undefined)return {enabled:x.enabled};
  if(!Array.isArray(x.slices)||x.slices.length<2||x.slices.length>12)return null;
  const slices=[];
  for(const s of x.slices){ if(!isObj(s)||typeof s.label!=='string'||!txt(s.label.trim(),14)||s.label.trim().length<1||!int(s.points,0,100))return null; slices.push({label:s.label.trim(),points:s.points}); }
  return {enabled:x.enabled,slices};
}
export function chaptersInput(x){
  if(!Array.isArray(x)||x.length<1||x.length>150||!x.every(v=>int(v,1,150))||new Set(x).size!==x.length)return null;
  return [...x].sort((a,b)=>a-b);
}

// ---------------------------------------------------------------- routes
export const PARTICIPANT_EXTRAS=['participant-tehillim-state','participant-tehillim-claim','participant-tehillim-release','participant-tehillim-done','participant-tehillim-book','participant-wheel-state','participant-wheel-spin','participant-tickets'];
/** Participant routes (device credential). Returns a Response, or null when the action is not one of these. */
export async function participantExtrasRoute(b,ctx){
  if(!PARTICIPANT_EXTRAS.includes(b?.action))return null;
  const c=id(b.campaign_id),r=id(b.run_id),p=id(b.profile_id),token=typeof b.device_token==='string'?b.device_token:'';
  if(!c||!r||!p||!HEX64.test(token))return ctx.respond({error:'Invalid request'},400);
  const base={p_campaign:c,p_run:r,p_profile:p,p_credential_hash:await ctx.tokenHash(token)};
  const run=async(name,args,view)=>{const {data,response}=await call(ctx,name,args);return response??ctx.respond(view(data),200);};
  switch(b.action){
    case 'participant-tehillim-state':return run('gm_r73_state',base,tehillimMine);
    case 'participant-tehillim-claim':return run('gm_r73_claim',base,claimView);
    case 'participant-tehillim-release':case 'participant-tehillim-done':{
      if(!int(b.chapter,1,150))return ctx.respond({error:'Invalid request'},400);
      const done=b.action==='participant-tehillim-done';
      return run(done?'gm_r73_done':'gm_r73_release',{...base,p_chapter:b.chapter},x=>({...tehillimCounts(x),...(done?{counted:x?.counted===true,book_completed:x?.book_completed===true}:{})}));
    }
    case 'participant-tehillim-book':{
      const ch=chaptersInput(b.chapters);
      if(!ch)return ctx.respond({error:'Invalid request'},400);
      return run('gm_r73_book',{...base,p_chapters:ch},x=>({...tehillimCounts(x),request_id:id(x?.request_id),pending:int(x?.pending,1,150)?x.pending:shape()}));
    }
    case 'participant-wheel-state':return run('gm_r74_state',base,wheelState);
    case 'participant-wheel-spin':return run('gm_r74_spin',base,spinView);
    case 'participant-tickets':return run('gm_r78_my_tickets',base,ticketsMine);
  }
  return null;
}

/** Public, no credential: only counters (no names, no chapters). */
export async function publicExtrasRoute(b,ctx){
  if(b?.action!=='public-tehillim')return null;
  const c=id(b.campaign_id);
  if(!c)return ctx.respond({error:'Invalid request'},400);
  const {data,response}=await call(ctx,'gm_r73_public',{p_campaign:c});
  return response??ctx.respond(tehillimCounts(data),200);
}

// R80: guides and teachers give a few tickets to their own group (when the owner switched it on)
export function staffTicketView(x){
  if(!isObj(x)||typeof x.enabled!=='boolean'||!id(x.group_id)||!int(x.given_today,0,1000)||!int(x.left_today,0,30)||x.per_student_day!==5||x.per_grant!==5||!Array.isArray(x.rows)||x.rows.length>500)shape();
  return {enabled:x.enabled,group_id:id(x.group_id),given_today:x.given_today,left_today:x.left_today,per_student_day:5,per_grant:5,
   rows:x.rows.map(r=>{if(!isObj(r)||!id(r.profile_id)||!txt(r.name,80)||!int(r.manual,0,1000)||!int(r.mine_today,0,5))shape();return {profile_id:id(r.profile_id),name:r.name,manual:r.manual,mine_today:r.mine_today};})};
}
export function staffGrantView(x){
  if(!isObj(x)||!id(x.grant_id)||!int(x.tickets,1,5)||!int(x.manual_total,1,1000)||!int(x.given_today,1,30)||!int(x.left_today,0,30)||typeof x.already_granted!=='boolean')shape();
  return {grant_id:id(x.grant_id),tickets:x.tickets,manual_total:x.manual_total,given_today:x.given_today,left_today:x.left_today,already_granted:x.already_granted};
}
const onOff=x=>{if(!isObj(x)||typeof x.enabled!=='boolean')shape();return {enabled:x.enabled};};

export const ADMIN_EXTRAS=['admin-tehillim-get','admin-tehillim-save','admin-tehillim-decide','admin-wheel-get','admin-wheel-save','admin-tickets','admin-tickets-grant','admin-tickets-staff-state','admin-tickets-staff-set','staff-tickets','staff-tickets-grant'];
/** Owner/staff routes (verified Auth user). The database decides the role (owner, manager, guide, viewer). */
export async function adminExtrasRoute(b,userId,ctx){
  if(!ADMIN_EXTRAS.includes(b?.action))return null;
  const c=id(b.campaign_id),bad=()=>ctx.respond({error:'Invalid request'},400);
  if(!c||!id(userId))return bad();
  const run=async(name,args,view)=>{const {data,response}=await call(ctx,name,args);return response??ctx.respond(view(data),200);};
  switch(b.action){
    case 'admin-tehillim-get':return run('gm_r73_get',{p_user:userId,p_campaign:c},tehillimOwner);
    case 'admin-tehillim-save':{
      if(!isObj(b.tehillim)||typeof b.tehillim.enabled!=='boolean'||!MODES.includes(b.tehillim.mode))return bad();
      return run('gm_r73_save',{p_user:userId,p_campaign:c,p_input:{enabled:b.tehillim.enabled,mode:b.tehillim.mode}},tehillimOwner);
    }
    case 'admin-tehillim-decide':{
      const q=id(b.request_id);
      if(!q||typeof b.approve!=='boolean')return bad();
      return run('gm_r73_decide',{p_user:userId,p_campaign:c,p_request:q,p_approve:b.approve},tehillimOwner);
    }
    case 'admin-wheel-get':return run('gm_r74_get',{p_user:userId,p_campaign:c},wheelOwner);
    case 'admin-wheel-save':{
      const w=wheelInput(b.wheel);
      if(!w)return bad();
      return run('gm_r74_save',{p_user:userId,p_campaign:c,p_input:w},wheelOwner);
    }
    case 'admin-tickets':{
      const r=id(b.run_id),q=b.q===undefined||b.q===null?null:(typeof b.q==='string'&&b.q.trim().length<=40&&!/[\u0000-\u001f\u007f]/.test(b.q)?b.q.trim()||null:undefined);
      if(!r||q===undefined)return bad();
      return run('gm_r78_ticket_table',{p_user:userId,p_campaign:c,p_run:r,p_query:q},ticketTable);
    }
    case 'admin-tickets-grant':{
      const r=id(b.run_id),p=id(b.profile_id),q=id(b.request_id),reason=typeof b.reason==='string'?b.reason.trim():'';
      if(!r||!p||!q||!int(b.tickets,1,100)||reason.length<1||!txt(reason,120))return bad();
      return run('gm_r78_grant',{p_actor:userId,p_campaign:c,p_run:r,p_profile:p,p_tickets:b.tickets,p_reason:reason,p_request:q},grantView);
    }
    // R80: the owner/co-manager switch, and the guide/teacher screen (the database checks the role and the group)
    case 'admin-tickets-staff-state':return run('gm_r80_staff_tickets_state',{p_actor:userId,p_campaign:c},onOff);
    case 'admin-tickets-staff-set':{
      if(typeof b.enabled!=='boolean')return bad();
      return run('gm_r80_set_staff_tickets',{p_actor:userId,p_campaign:c,p_enabled:b.enabled},onOff);
    }
    case 'staff-tickets':{
      const r=id(b.run_id);if(!r)return bad();
      return run('gm_r80_staff_ticket_view',{p_actor:userId,p_campaign:c,p_run:r},staffTicketView);
    }
    case 'staff-tickets-grant':{
      const r=id(b.run_id),p=id(b.profile_id),q=id(b.request_id),reason=typeof b.reason==='string'?b.reason.trim():'';
      if(!r||!p||!q||!int(b.tickets,1,5)||reason.length<1||!txt(reason,120))return bad();
      return run('gm_r80_staff_grant',{p_actor:userId,p_campaign:c,p_run:r,p_profile:p,p_tickets:b.tickets,p_reason:reason,p_request:q},staffGrantView);
    }
  }
  return null;
}
