// R59 mission rules (multi-step, unlocked-by, group, shared). Pure helpers for campaign-api: input validation before the
// RPC and field allowlists after it, so a new SQL field never reaches a browser unreviewed. No Deno, no network.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS=['SOLO','GROUP','SHARED'];
const int=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const lower=s=>String(s).toLowerCase();

/** Owner input → the exact jsonb the RPC takes, or null (400). */
export function missionRulesInput(x){
 if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!['kind','steps','target','requires'].includes(k)))return null;
 const kind=x.kind??'SOLO',steps=x.steps??1,target=x.target??null,requires=x.requires??[];
 if(!KINDS.includes(kind)||!int(steps,1,10)||!Array.isArray(requires)||requires.length>3||requires.some(r=>typeof r!=='string'||!UUID.test(r)))return null;
 if(new Set(requires.map(lower)).size!==requires.length)return null;
 if(kind==='SOLO'?target!==null:(!int(target,1,kind==='GROUP'?100000:1000000)||steps!==1))return null;
 return {kind,steps,target,requires:requires.map(lower)};
}

function rule(r,withVersion){
 if(!r||typeof r!=='object'||!UUID.test(String(r.mission_id))||!KINDS.includes(r.kind)||!int(r.steps,1,10)||!(r.target===null||int(r.target,1,1000000))||
    !Array.isArray(r.requires)||r.requires.length>3||r.requires.some(q=>!UUID.test(String(q)))||(r.kind==='SOLO')!==(r.target===null))throw Error('Invalid mission rules acknowledgment');
 return {mission_id:lower(r.mission_id),kind:r.kind,steps:r.steps,target:r.target,requires:r.requires.map(lower),...(withVersion?{version:r.version}:{})};
}

/** gm_r59_participant_missions → the participant's own view (own counts, own group's total, campaign total). */
export function participantMissions(d){
 if(!d||typeof d!=='object'||!Array.isArray(d.rules)||d.rules.length>200||!(d.group_id===null||UUID.test(String(d.group_id))))throw Error('Invalid mission rules acknowledgment');
 return {group_id:d.group_id===null?null:lower(d.group_id),rules:d.rules.map(r=>{
  const base=rule(r,false);
  if(!int(r.done,0,1e7)||!int(r.pending,0,1e7)||typeof r.unlocked!=='boolean'||typeof r.complete!=='boolean'||
     !(r.group_done===null||r.group_done===undefined||int(r.group_done,0,1e9))||!(r.shared_done===null||r.shared_done===undefined||int(r.shared_done,0,1e9)))throw Error('Invalid mission rules acknowledgment');
  return {...base,done:r.done,pending:r.pending,unlocked:r.unlocked,complete:r.complete,group_done:r.group_done??null,shared_done:r.shared_done??null};
 })};
}

/** gm_r59_admin_mission_rules → owner view (per-group totals for group tasks, the campaign total for shared ones). */
export function adminMissionRules(d){
 if(!d||typeof d!=='object'||!Array.isArray(d.rules)||d.rules.length>200||!d.policy||!int(d.policy.retention_days_after_end,1,3650))throw Error('Invalid mission rules acknowledgment');
 return {retention_days_after_end:d.policy.retention_days_after_end,rules:d.rules.map(r=>{
  if(!int(r.version,1,2147483646)||!(r.done===null||int(r.done,0,1e9))||!Array.isArray(r.groups)||r.groups.some(g=>!UUID.test(String(g?.group_id))||!int(g.done,0,1e9)))throw Error('Invalid mission rules acknowledgment');
  return {...rule(r,true),done:r.done,groups:r.groups.map(g=>({group_id:lower(g.group_id),done:g.done}))};
 })};
}

/** gm_r59_save_mission_rules → {configured,version,changed,...rule}. */
export function savedMissionRules(d,mission){
 if(!d||typeof d!=='object'||lower(d.mission_id)!==lower(mission)||typeof d.configured!=='boolean'||typeof d.changed!=='boolean')throw Error('Invalid mission rules acknowledgment');
 if(!d.configured){if(d.version!==0)throw Error('Invalid mission rules acknowledgment');return {mission_id:lower(mission),configured:false,version:0,changed:d.changed};}
 if(!int(d.version,1,2147483646))throw Error('Invalid mission rules acknowledgment');
 return {...rule(d,true),configured:true,changed:d.changed};
}
