// R56 surprise boxes: campaign-api routes (owner/staff + participant). Registered from campaign-api/index.ts with two lines.
// Every input is validated here AND again in PostgreSQL; every answer is rebuilt from an allowlist (unknown DB fields never leave).
// Fails closed: without candidates/r56_surprise_boxes_candidate.sql the RPCs are missing (PGRST202) -> 409 MODULE_LOCKED.
// No randomness, no price, no purchase: boxes are earned or granted, never sold. Codes are returned only to their participant.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const BOX_DESIGNS=['gift','treasure','gold','parcel','trophy','hanukkah','festive','brand'];
export const BOX_TRIGGERS=['manual','level','points','approved_reports','special_mission','missions_completed','personal_goal','group_goal','streak','campaign_points'];
const REWARD_KINDS=['points','prize','code','text','greeting','badge','unlock_mission','content','ticket'];
const bad=()=>{const e=new Error('INVALID_BOX_REQUEST');e.boxInput=true;throw e;};
const shape=()=>{throw new Error('Invalid box acknowledgment');};
const id=x=>typeof x==='string'&&UUID.test(x)?x.toLowerCase():null;
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const txt=(x,min,max,multi=false)=>typeof x==='string'&&x.length>=min&&x.length<=max&&x===x.trim()&&!(multi?/[<>]|[\u0000-\u0009\u000b-\u001f\u007f]/:/[<>\u0000-\u001f\u007f]/).test(x);
const iso=x=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);

/** Validates an owner box input (same limits as gm_r56_validate). Returns the exact object sent to the database. */
export function boxInput(x){
  if(!isObj(x))bad();
  if('mode' in x&&x.mode!=='all'&&x.mode!=='draw')bad();
  const draw=x.mode==='draw';
  if(!BOX_DESIGNS.includes(x.design)||!txt(x.title,1,40)||!(x.teaser===undefined||x.teaser===''||txt(x.teaser,1,120)))bad();
  if(!Array.isArray(x.rewards)||x.rewards.length<1||x.rewards.length>8)bad();
  const seen=new Set();
  const rewards=x.rewards.map(r=>{
    if(!isObj(r)||typeof r.kind!=='string'||(seen.has(r.kind)&&!draw))bad();
    seen.add(r.kind);
    switch(r.kind){
      case 'points':return int(r.amount,1,5000)?{kind:'points',amount:r.amount}:bad();
      case 'prize':return txt(r.name,1,60)?{kind:'prize',name:r.name}:bad();
      case 'code':return txt(r.label,1,40)?{kind:'code',label:r.label}:bad();
      case 'text':case 'greeting':return txt(r.text,1,300,true)?{kind:r.kind,text:r.text}:bad();
      case 'badge':return txt(r.name,1,24)&&txt(r.icon,1,8)?{kind:'badge',name:r.name,icon:r.icon}:bad();
      case 'content':return txt(r.title,1,60)&&txt(r.body,1,600,true)?{kind:'content',title:r.title,body:r.body}:bad();
      case 'ticket':return txt(r.label,1,40)?{kind:'ticket',label:r.label}:bad();
      case 'unlock_mission':return id(r.mission_id)?{kind:'unlock_mission',mission_id:id(r.mission_id)}:bad();
      // group-only points stay locked (the database refuses them too: P2302)
      default:return bad();
    }
  });
  let weights=null;
  if(draw){
    if(rewards.length<2||!Array.isArray(x.weights)||x.weights.length!==rewards.length||!x.weights.every(w=>int(w,1,99))||x.weights.reduce((a,b)=>a+b,0)!==100)bad();
    weights=x.weights;
  }
  const t=x.trigger;
  if(!isObj(t)||!BOX_TRIGGERS.includes(t.kind))bad();
  const max={level:7,points:1e9,approved_reports:1e5,missions_completed:1000,group_goal:1e9,streak:60,campaign_points:1e9}[t.kind];
  let trigger={kind:t.kind};
  if(max!==undefined){if(!int(t.value,t.kind==='streak'?2:1,max))bad();trigger.value=t.value;}
  if(t.kind==='special_mission'){if(!id(t.mission_id))bad();trigger.mission_id=id(t.mission_id);}
  const nullableInt=(v,min,max)=>v===undefined||v===null?null:int(v,min,max)?v:bad();
  const prize_stock=nullableInt(x.prize_stock,0,100000),max_grants=nullableInt(x.max_grants,1,100000);
  if(prize_stock!==null&&!seen.has('prize'))bad();
  if(x.active!==undefined&&typeof x.active!=='boolean')bad();
  return {design:x.design,title:x.title,teaser:x.teaser??'',rewards,trigger,prize_stock,max_grants,active:x.active??true,mode:draw?'draw':'all',...(draw?{weights}:{})};
}

const ownerReward=r=>{
  if(!isObj(r)||!REWARD_KINDS.includes(r.kind))shape();
  const pick=Object.fromEntries(Object.entries(r).filter(([k])=>['kind','amount','name','label','text','icon','title','body','mission_id'].includes(k)));
  return pick;
};
const boxView=b=>{
  if(!isObj(b)||!id(b.id)||!int(b.version,1,2147483646)||!BOX_DESIGNS.includes(b.design)||typeof b.title!=='string'||typeof b.teaser!=='string'||!Array.isArray(b.rewards)||!isObj(b.trigger)||!BOX_TRIGGERS.includes(b.trigger.kind)
     ||typeof b.active!=='boolean'||!int(b.granted_count,0,1e6)||!int(b.opened_count,0,1e6)||!int(b.codes_left,0,1e6)||!int(b.codes_total,0,1e6)||!int(b.prize_reserved,0,1e6))shape();
  return {id:id(b.id),version:b.version,design:b.design,title:b.title,teaser:b.teaser,mode:b.mode==='draw'?'draw':'all',...(Array.isArray(b.weights)?{weights:b.weights.filter(w=>int(w,1,99))}:{}),rewards:b.rewards.map(ownerReward),
    trigger:{kind:b.trigger.kind,...(int(b.trigger.value,0,1e10)?{value:b.trigger.value}:{}),...(id(b.trigger.mission_id)?{mission_id:id(b.trigger.mission_id)}:{})},
    prize_stock:int(b.prize_stock,0,100000)?b.prize_stock:null,prize_reserved:b.prize_reserved,max_grants:int(b.max_grants,1,100000)?b.max_grants:null,
    granted_count:b.granted_count,opened_count:b.opened_count,codes_total:b.codes_total,codes_left:b.codes_left,active:b.active,
    created_at:iso(b.created_at)?b.created_at:null,updated_at:iso(b.updated_at)?b.updated_at:null};
};
const grantRow=g=>{
  if(!isObj(g)||!id(g.grant_id)||!id(g.box_id)||!id(g.profile_id)||!['auto','manual'].includes(g.source)||!['SEALED','OPENED'].includes(g.state)||!iso(g.granted_at))shape();
  return {grant_id:id(g.grant_id),box_id:id(g.box_id),title:String(g.title),design:BOX_DESIGNS.includes(g.design)?g.design:'gift',profile_id:id(g.profile_id),alias:String(g.alias),
    group_id:id(g.group_id),source:g.source,state:g.state,granted_at:g.granted_at,opened_at:iso(g.opened_at)?g.opened_at:null,points:int(g.points,0,5000)?g.points:0,
    prize_name:typeof g.prize_name==='string'?g.prize_name:null,prize_state:['PENDING','REDEEMED','CANCELLED'].includes(g.prize_state)?g.prize_state:null};
};
// Participant content: only the reward fields the participant may see (their own code included, after opening).
const contentItem=r=>{
  if(!isObj(r)||!REWARD_KINDS.includes(r.kind))shape();
  switch(r.kind){
    case 'points':return {kind:'points',amount:int(r.amount,1,5000)?r.amount:shape()};
    case 'prize':return {kind:'prize',name:String(r.name)};
    case 'code':return {kind:'code',label:String(r.label),code:String(r.code)};
    case 'text':case 'greeting':return {kind:r.kind,text:String(r.text)};
    case 'badge':return {kind:'badge',name:String(r.name),icon:String(r.icon)};
    case 'content':return {kind:'content',title:String(r.title),body:String(r.body)};
    case 'ticket':return {kind:'ticket',label:String(r.label??''),number:int(r.number,1,1e9)?r.number:shape()};
    case 'unlock_mission':return {kind:'unlock_mission',mission_id:id(r.mission_id)??shape(),title:String(r.title??'')};
  }
};
const myBox=b=>{
  if(!isObj(b)||!id(b.grant_id)||!['SEALED','OPENED'].includes(b.state)||!iso(b.granted_at))shape();
  const opened=b.state==='OPENED';
  // a sealed box never carries content, even if a future server bug sent some
  return {grant_id:id(b.grant_id),design:BOX_DESIGNS.includes(b.design)?b.design:'gift',title:String(b.title),teaser:String(b.teaser??''),state:b.state,granted_at:b.granted_at,
    opened_at:opened&&iso(b.opened_at)?b.opened_at:null,content:opened&&Array.isArray(b.content)?b.content.map(contentItem):null,
    prize_state:opened&&['PENDING','REDEEMED','CANCELLED'].includes(b.prize_state)?b.prize_state:null};
};
const unlockedMission=m=>{
  if(!isObj(m)||!id(m.id)||typeof m.title!=='string')shape();
  return {id:id(m.id),title:m.title,description:typeof m.description==='string'?m.description:'',impact_unit:typeof m.impact_unit==='string'?m.impact_unit:'',
    points_per_step:Number.isSafeInteger(m.points_per_step)?m.points_per_step:0,step_size:Number(m.step_size)||1,field_schema:Array.isArray(m.field_schema)?m.field_schema:[],
    proof_mode:typeof m.proof_mode==='string'?m.proof_mode:'NONE',repeat_mode:typeof m.repeat_mode==='string'?m.repeat_mode:'unlimited',daily_limit:Number.isSafeInteger(m.daily_limit)?m.daily_limit:null,
    verify_mode:typeof m.verify_mode==='string'?m.verify_mode:'MANUAL'};
};
export function participantBoxesView(x,c,r,p){
  if(!isObj(x)||id(x.campaign_id)!==c||id(x.run_id)!==r||id(x.profile_id)!==p||!Array.isArray(x.boxes)||!Array.isArray(x.next)||!Array.isArray(x.missions)||!isObj(x.streak))shape();
  return {campaign_id:c,run_id:r,profile_id:p,boxes:x.boxes.slice(0,100).map(myBox),own_points:Number.isSafeInteger(x.own_points)?x.own_points:0,
    next:x.next.slice(0,3).map(n=>({design:BOX_DESIGNS.includes(n?.design)?n.design:'gift',title:String(n?.title??''),teaser:String(n?.teaser??''),kind:n?.kind==='level'?'level':'points',
      at:Number.isSafeInteger(n?.at)?n.at:shape(),level:Number.isSafeInteger(n?.level)?n.level:null})),
    missions:x.missions.slice(0,20).map(unlockedMission),
    streak:{current:int(x.streak.current,0,10000)?x.streak.current:0,best:int(x.streak.best,0,10000)?x.streak.best:0}};
}
export function openReceipt(x,grant){
  if(!isObj(x)||id(x.grant_id)!==grant||x.state!=='OPENED'||!Array.isArray(x.content)||typeof x.replayed!=='boolean'||!iso(x.opened_at))shape();
  return {grant_id:grant,design:BOX_DESIGNS.includes(x.design)?x.design:'gift',title:String(x.title),state:'OPENED',opened_at:x.opened_at,content:x.content.map(contentItem),
    prize_state:['PENDING','REDEEMED','CANCELLED'].includes(x.prize_state)?x.prize_state:null,replayed:x.replayed};
}

const locked=e=>(e?.code==='PGRST202');
async function call(ctx,name,args){
  const {data,error}=await ctx.rpc(name,args);
  if(error){
    if(locked(error))return {response:ctx.respond({code:'MODULE_LOCKED'},409)};
    // R56: box not available now (stock, codes, grant limit, inactive) -> a clear conflict, never "temporarily unavailable"
    if(error.code==='P2601')return {response:ctx.respond({code:'CONFLICT'},409)};
    throw error;
  }
  return {data};
}

/** R71: rebuilt from an allowlist; a participant never sees ids, only the phase, the kind, the winner's alias and whether they won. */
const PHASES=['off','before','waiting','live','missed','taken'];
export function catchView(x,claim){
  if(!isObj(x)||!PHASES.includes(x.phase))shape();
  const o={phase:x.phase};
  if(claim){if(typeof x.won!=='boolean')shape();o.won=x.won;return o;}
  if(x.kind==='button'||x.kind==='fruit')o.kind=x.kind;
  if(int(x.start_hour,0,23)&&int(x.end_hour,1,24)){o.start_hour=x.start_hour;o.end_hour=x.end_hour;}
  if(x.phase==='taken'){o.winner=typeof x.winner==='string'?x.winner.slice(0,40):'';o.you_won=x.you_won===true;}
  return o;
}
export function catchConfig(x){
  if(!isObj(x)||typeof x.configured!=='boolean')shape();
  if(!x.configured)return {configured:false};
  return {configured:true,enabled:x.enabled===true,kind:x.kind==='fruit'?'fruit':'button',start_hour:int(x.start_hour,0,23)?x.start_hour:shape(),end_hour:int(x.end_hour,1,24)?x.end_hour:shape(),
    box_id:id(x.box_id),today_winner:typeof x.today_winner==='string'?x.today_winner.slice(0,40):null};
}
const PARTICIPANT_ACTIONS=['participant-boxes','participant-box-open','participant-box-catch-state','participant-box-catch-claim'];
/** Participant routes (device credential, no Auth user). Returns a Response, or null when the action is not a box route. */
export async function participantBoxRoute(b,ctx){
  if(!PARTICIPANT_ACTIONS.includes(b?.action))return null;
  const c=id(b.campaign_id),r=id(b.run_id),p=id(b.profile_id),token=typeof b.device_token==='string'?b.device_token:'';
  if(!c||!r||!p||!/^[0-9a-f]{64}$/i.test(token))return ctx.respond({error:'Invalid box request'},400);
  const cred=await ctx.tokenHash(token);
  if(b.action==='participant-boxes'){
    const {data,response}=await call(ctx,'gm_r56_my_boxes',{p_campaign:c,p_run:r,p_profile:p,p_credential_hash:cred});
    return response??ctx.respond(participantBoxesView(data,c,r,p),200);
  }
  // R71 daily catch: the server decides who was first; the answer carries no ids and no reward content
  if(b.action==='participant-box-catch-state'||b.action==='participant-box-catch-claim'){
    const claim=b.action==='participant-box-catch-claim';
    const {data,response}=await call(ctx,claim?'gm_r71_catch_claim':'gm_r71_catch_state',{p_campaign:c,p_run:r,p_profile:p,p_credential_hash:cred});
    return response??ctx.respond(catchView(data,claim),200);
  }
  const grant=id(b.grant_id),request=id(b.request_id);
  if(!grant||!request)return ctx.respond({error:'Invalid box request'},400);
  const {data,response}=await call(ctx,'gm_r56_open_box',{p_campaign:c,p_run:r,p_profile:p,p_credential_hash:cred,p_grant:grant,p_request:request});
  return response??ctx.respond(openReceipt(data,grant),200);
}

const ADMIN_ACTIONS=['admin-box-catch-get','admin-box-catch-save','admin-boxes','admin-box-save','admin-box-codes','admin-box-grant','admin-box-grants','admin-box-redeem','admin-box-history','admin-box-hidden'];
/** Owner/staff routes (verified Auth user). Returns a Response, or null when the action is not a box route. */
export async function adminBoxRoute(b,userId,ctx){
  if(!ADMIN_ACTIONS.includes(b?.action))return null;
  const c=id(b.campaign_id);
  const invalid=()=>ctx.respond({error:'Invalid box request'},400);
  if(!c)return invalid();
  try{
    switch(b.action){
      case 'admin-boxes':{
        const {data,response}=await call(ctx,'gm_r56_box_list',{p_actor:userId,p_campaign:c});
        if(response)return response;
        if(!isObj(data)||id(data.campaign_id)!==c||!Array.isArray(data.boxes)||!['owner','manager','guide','viewer'].includes(data.role)||typeof data.can_manage!=='boolean')shape();
        return ctx.respond({campaign_id:c,role:data.role,group_id:id(data.group_id),can_manage:data.can_manage,editable:data.editable===true,boxes:data.boxes.map(boxView),
          hidden_missions:(Array.isArray(data.hidden_missions)?data.hidden_missions:[]).map(id).filter(Boolean),
          levels:(Array.isArray(data.levels)?data.levels:[]).filter(v=>int(v,0,1e9)),
          locks:{random_rewards:true,raffle_tickets:true,group_points:false,sale:false}},200);
      }
      case 'admin-box-catch-get':{
        const {data,response}=await call(ctx,'gm_r71_catch_get',{p_owner:userId,p_campaign:c});
        if(response)return response;
        return ctx.respond(catchConfig(data),200);
      }
      case 'admin-box-catch-save':{
        const i=b.catch;
        if(!isObj(i)||typeof i.enabled!=='boolean'||!['button','fruit'].includes(i.kind)||!int(i.start_hour,0,23)||!int(i.end_hour,1,24)||i.end_hour<=i.start_hour||!(i.box_id===null||id(i.box_id))||(i.enabled&&!i.box_id))return invalid();
        const {data,response}=await call(ctx,'gm_r71_catch_save',{p_owner:userId,p_campaign:c,p_input:{enabled:i.enabled,kind:i.kind,start_hour:i.start_hour,end_hour:i.end_hour,box_id:i.box_id?id(i.box_id):null}});
        if(response)return response;
        return ctx.respond(catchConfig(data),200);
      }
      case 'admin-box-save':{
        const box=b.box_id==null?null:id(b.box_id);
        if(b.box_id!=null&&!box)return invalid();
        if(box&&!int(b.expected_version,1,2147483646))return invalid();
        const input=boxInput(b.box);
        const {data,response}=await call(ctx,'gm_r56_box_save',{p_owner:userId,p_campaign:c,p_box:box,p_version:box?b.expected_version:null,p_input:input});
        if(response)return response;
        if(!isObj(data)||typeof data.changed!=='boolean')shape();
        return ctx.respond({box:boxView(data.box),changed:data.changed},200);
      }
      case 'admin-box-codes':{
        const box=id(b.box_id);
        if(!box||!Array.isArray(b.codes)||b.codes.length<1||b.codes.length>200||b.codes.some(x=>typeof x!=='string'||x.length<1||x.length>64||/[<>\s\u0000-\u001f\u007f]/.test(x)))return invalid();
        const {data,response}=await call(ctx,'gm_r56_box_codes_add',{p_owner:userId,p_campaign:c,p_box:box,p_codes:b.codes});
        if(response)return response;
        if(!isObj(data)||id(data.box_id)!==box||!int(data.added,0,200)||!int(data.total,0,2000)||!int(data.left,0,2000))shape();
        return ctx.respond({box_id:box,added:data.added,total:data.total,left:data.left},200);
      }
      case 'admin-box-grant':{
        const box=id(b.box_id),profile=id(b.profile_id),request=id(b.request_id);
        if(!box||!profile||!request)return invalid();
        const {data,response}=await call(ctx,'gm_r56_box_grant',{p_actor:userId,p_campaign:c,p_box:box,p_profile:profile,p_request:request});
        if(response)return response;
        if(!isObj(data)||!id(data.grant_id)||typeof data.replayed!=='boolean'||!int(data.points,0,5000))shape();
        return ctx.respond({grant_id:id(data.grant_id),replayed:data.replayed,points:data.points,state:data.state==='OPENED'?'OPENED':'SEALED'},200);
      }
      case 'admin-box-grants':{
        const filter=b.filter??'all',before=b.before??null,beforeId=b.before_id??null,limit=b.limit??50;
        if(!['all','pending'].includes(filter)||(before===null)!==(beforeId===null)||(before!==null&&(!iso(before)||!id(beforeId)))||!int(limit,1,100))return invalid();
        const {data,response}=await call(ctx,'gm_r56_box_grants',{p_actor:userId,p_campaign:c,p_filter:filter,p_before:before,p_before_id:beforeId?id(beforeId):null,p_limit:limit});
        if(response)return response;
        if(!isObj(data)||!Array.isArray(data.grants))shape();
        const next=isObj(data.next)&&iso(data.next.before)&&id(data.next.before_id)?{before:data.next.before,before_id:id(data.next.before_id)}:null;
        return ctx.respond({grants:data.grants.map(grantRow),next},200);
      }
      case 'admin-box-redeem':{
        const grant=id(b.grant_id);
        if(!grant||!['REDEEMED','CANCELLED'].includes(b.state))return invalid();
        const {data,response}=await call(ctx,'gm_r56_box_redeem',{p_actor:userId,p_campaign:c,p_grant:grant,p_state:b.state});
        if(response)return response;
        if(!isObj(data)||id(data.grant_id)!==grant||data.prize_state!==b.state||typeof data.changed!=='boolean')shape();
        return ctx.respond({grant_id:grant,prize_state:b.state,changed:data.changed},200);
      }
      case 'admin-box-history':{
        const before=b.before??null,limit=b.limit??50;
        if((before!==null&&!iso(before))||!int(limit,1,100))return invalid();
        const {data,response}=await call(ctx,'gm_r56_box_history',{p_owner:userId,p_campaign:c,p_before:before,p_limit:limit});
        if(response)return response;
        if(!isObj(data)||!Array.isArray(data.events))shape();
        const meta=m=>isObj(m)?Object.fromEntries(Object.entries(m).filter(([k,v])=>['box_id','profile_id','source','points','prize','code','added','total','hidden','version','design','trigger','active','rewards','sqlstate'].includes(k)&&(typeof v!=='string'||v.length<=64))):{};
        return ctx.respond({events:data.events.slice(0,100).map(e=>({id:id(e?.id)??shape(),action:typeof e.action==='string'&&e.action.startsWith('box.')?e.action:shape(),
          subject_id:id(e.subject_id),actor:['owner','staff','system'].includes(e.actor)?e.actor:'system',metadata:meta(e.metadata),at:iso(e.at)?e.at:shape()}))},200);
      }
      case 'admin-box-hidden':{
        const mission=id(b.mission_id);
        if(!mission||typeof b.hidden!=='boolean')return invalid();
        const {data,response}=await call(ctx,'gm_r56_mission_hidden',{p_owner:userId,p_campaign:c,p_mission:mission,p_hidden:b.hidden});
        if(response)return response;
        if(!isObj(data)||id(data.mission_id)!==mission||data.hidden!==b.hidden||typeof data.changed!=='boolean')shape();
        return ctx.respond({mission_id:mission,hidden:b.hidden,changed:data.changed},200);
      }
    }
  }catch(e){
    if(e?.boxInput)return invalid();
    throw e;
  }
  return null;
}
