// R63 schools / remote learning: campaign-api routes. Registered from campaign-api/index.ts with two guarded lines.
// Every input is validated here AND again in PostgreSQL; every answer is rebuilt from an allowlist (unknown DB fields never leave).
// Fails closed: without candidates/r63_schools_remote_learning_candidate.sql the RPCs are missing (PGRST202) -> 409 MODULE_LOCKED.
// Trust based, no external integration (no Zoom API): a lesson is an ordinary task, marked by the teacher or reported by the student.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX64=/^[0-9a-f]{64}$/;
const id=x=>typeof x==='string'&&UUID.test(x)?x.toLowerCase():null;
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const iso=x=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
const day=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
const hhmm=x=>x===null||x===undefined||x===''||(typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x));
/** Plain short text: no markup, no control characters, no long digit runs (ID / phone), no e-mail. Same rule as gm_r63_clean. */
export const plain=(x,max)=>typeof x==='string'&&x.trim().length>=1&&x.trim().length<=max&&!/[<>@]|[\u0000-\u001f\u007f]|\d{5,}/.test(x);
const shape=()=>{throw new Error('Invalid school acknowledgment');};
export const MARK_STATES=['MARKED','ALREADY','SELF_REPORTED','FORBIDDEN','DONE','DAILY_LIMIT','LOCKED','INVALID','REFUSED'];
const CODES={GIVEMITZ_BONUS_STUDENT_CAP:'BONUS_STUDENT_CAP',GIVEMITZ_BONUS_TEACHER_CAP:'BONUS_TEACHER_CAP',GIVEMITZ_ROSTER_CAPACITY:'ROSTER_CAPACITY',
 GIVEMITZ_CLASSES_OFF:'CLASSES_OFF',GIVEMITZ_TOO_MANY_CLASSES:'TOO_MANY_CLASSES',GIVEMITZ_ROSTER_DUPLICATE:'ROSTER_DUPLICATE',GIVEMITZ_ROSTER_ROW:'ROSTER_ROW',
 GIVEMITZ_ROSTER_FIELDS:'ROSTER_FIELDS',GIVEMITZ_TEACHER_NEEDS_CLASS_REVIEW:'TEACHER_NEEDS_CLASS_REVIEW',GIVEMITZ_PROOF_NEEDS_SELF:'PROOF_NEEDS_SELF',
 GIVEMITZ_ALREADY_CLAIMED:'ALREADY_CLAIMED',GIVEMITZ_CLAIM_NOT_STARTED:'CLAIM_NOT_STARTED'};

/** Map a database error to a response, or rethrow (a real fault stays a 5xx: the client treats a write as uncertain). */
export function schoolError(error,respond){
 const code=String(error?.code??''),msg=String(error?.message??'');
 if(code==='PGRST202')return respond({code:'MODULE_LOCKED'},409);
 const known=Object.keys(CODES).find(k=>msg.startsWith(k));
 if(known)return respond({code:CODES[known]},409);
 if(code==='42501')return respond({code:'FORBIDDEN'},403);
 if(code==='22023'||code==='22P02')return respond({code:'INVALID'},400);
 if(code==='23505')return respond({code:'REQUEST_REUSED'},409);
 if(code==='23514'||code==='P2103')return respond({code:/Undo window/.test(msg)?'UNDO_CLOSED':/not active/.test(msg)?'CAMPAIGN_NOT_ACTIVE':'CONFLICT'},409);
 throw error;
}
async function call(ctx,name,args){
 const {data,error}=await ctx.rpc(name,args);
 if(error)return {response:schoolError(error,ctx.respond)};
 return {data};
}

// ---------- input validation (exact objects sent to the database) ----------
const bad=()=>{const e=new Error('INVALID_SCHOOL_REQUEST');e.schoolInput=true;throw e;};
export function adminArgs(op,a){
 if(!isObj(a))bad();
 switch(op){
  case 'state':return {};
  case 'settings':return int(a.bonus_student_daily,1,200)&&int(a.bonus_teacher_daily,1,5000)&&int(a.undo_minutes,1,120)?{bonus_student_daily:a.bonus_student_daily,bonus_teacher_daily:a.bonus_teacher_daily,undo_minutes:a.undo_minutes}:bad();
  case 'teacher-set':return id(a.user_id)&&typeof a.can_mark==='boolean'&&typeof a.can_bonus==='boolean'&&(a.can_mark||a.can_bonus)?{user_id:id(a.user_id),can_mark:a.can_mark,can_bonus:a.can_bonus}:bad();
  case 'teacher-remove':return id(a.user_id)?{user_id:id(a.user_id)}:bad();
  case 'teacher-invite':return typeof a.token_hash==='string'&&HEX64.test(a.token_hash)&&typeof a.can_mark==='boolean'&&typeof a.can_bonus==='boolean'&&(a.can_mark||a.can_bonus)?{token_hash:a.token_hash,can_mark:a.can_mark,can_bonus:a.can_bonus}:bad();
  case 'task-mode':{
   if(!id(a.mission_id)||!['self','teacher','both'].includes(a.mode)||!hhmm(a.window_start)||!hhmm(a.window_end))bad();
   const ws=a.window_start||null,we=a.window_end||null;
   if((ws===null)!==(we===null)||(ws&&we<=ws)||(a.mode==='teacher'&&ws))bad();
   return {mission_id:id(a.mission_id),mode:a.mode,window_start:ws,window_end:we};
  }
  case 'import':{
   if(!Array.isArray(a.rows)||a.rows.length<1||a.rows.length>2000)bad();
   const dry=a.dry_run===true;
   if(!dry&&!id(a.request_id))bad();
   const rows=a.rows.map(r=>{
    if(!isObj(r)||Object.keys(r).some(k=>!['class','name','key'].includes(k))||!plain(r.class,80)||!plain(r.name,50)||(r.key!=null&&!(typeof r.key==='string'&&HEX64.test(r.key))))bad();
    return r.key!=null?{class:r.class.trim().replace(/\s+/g,' '),name:r.name.trim().replace(/\s+/g,' '),key:r.key}:{class:r.class.trim().replace(/\s+/g,' '),name:r.name.trim().replace(/\s+/g,' ')};
   });
   return dry?{dry_run:true,rows}:{request_id:id(a.request_id),rows};
  }
  case 'cards':{
   if(!Array.isArray(a.items)||a.items.length<1||a.items.length>400||a.items.some(x=>!isObj(x)||!id(x.profile_id)||typeof x.hash!=='string'||!HEX64.test(x.hash)))bad();
   return {items:a.items.map(x=>({profile_id:id(x.profile_id),hash:x.hash}))};
  }
  case 'class-code':return id(a.group_id)&&(a.code_hash===null||(typeof a.code_hash==='string'&&HEX64.test(a.code_hash)))?{group_id:id(a.group_id),code_hash:a.code_hash}:bad();
  case 'remove-student':return id(a.profile_id)?{profile_id:id(a.profile_id)}:bad();
  case 'rename':return id(a.profile_id)&&plain(a.name,50)?{profile_id:id(a.profile_id),name:a.name.trim().replace(/\s+/g,' ')}:bad();
  default:return bad();
 }
}
export function teacherArgs(op,a){
 if(!isObj(a))bad();
 switch(op){
  case 'roster':return a.group_id==null?{}:id(a.group_id)?{group_id:id(a.group_id)}:bad();
  case 'mark':{
   if(!Array.isArray(a.items)||a.items.length<1||a.items.length>80||a.items.some(x=>!isObj(x)||!id(x.mission_id)||!id(x.profile_id)))bad();
   return {items:a.items.map(x=>({mission_id:id(x.mission_id),profile_id:id(x.profile_id)}))};
  }
  case 'unmark':return id(a.mission_id)&&id(a.profile_id)?{mission_id:id(a.mission_id),profile_id:id(a.profile_id)}:bad();
  case 'bonus':return id(a.profile_id)&&id(a.request_id)&&int(a.points,1,200)&&plain(a.reason,120)?{profile_id:id(a.profile_id),request_id:id(a.request_id),points:a.points,reason:a.reason.trim()}:bad();
  default:return bad();
 }
}

// ---------- answers (allowlists) ----------
const settingsView=s=>isObj(s)&&int(s.bonus_student_daily,1,200)&&int(s.bonus_teacher_daily,1,5000)&&int(s.undo_minutes,1,120)?{bonus_student_daily:s.bonus_student_daily,bonus_teacher_daily:s.bonus_teacher_daily,undo_minutes:s.undo_minutes}:shape();
const scopeView=s=>isObj(s)&&['owner','manager','guide','teacher','viewer'].includes(s.role)?{role:s.role,group_id:id(s.group_id),can_mark:s.can_mark===true,can_bonus:s.can_bonus===true,manage:s.manage===true}:shape();
const classRow=c=>isObj(c)&&id(c.id)&&typeof c.name==='string'?{id:id(c.id),name:c.name}:shape();
export function stateView(d){
 if(!isObj(d)||d.capability!=='schools_v1'||!Array.isArray(d.classes)||!Array.isArray(d.task_modes)||!Array.isArray(d.teachers))shape();
 return {capability:'schools_v1',scope:scopeView(d.scope),strategy:['together','competition','both'].includes(d.strategy)?d.strategy:shape(),timezone:String(d.timezone),
  settings:settingsView(d.settings),participant_limit:int(d.participant_limit,1,1e7)?d.participant_limit:null,enrolled:int(d.enrolled,0,1e7)?d.enrolled:0,
  task_modes:d.task_modes.map(t=>isObj(t)&&id(t.mission_id)&&['self','teacher','both'].includes(t.mode)?{mission_id:id(t.mission_id),mode:t.mode,window_start:hhmm(t.window_start)&&t.window_start?t.window_start:null,window_end:hhmm(t.window_end)&&t.window_end?t.window_end:null}:shape()),
  teachers:d.teachers.map(t=>isObj(t)&&id(t.user_id)?{user_id:id(t.user_id),group_id:id(t.group_id),can_mark:t.can_mark===true,can_bonus:t.can_bonus===true,active:t.active===true}:shape()),
  classes:d.classes.map(c=>({...classRow(c),students:int(c.students,0,1e6)?c.students:0,imported:int(c.imported,0,1e6)?c.imported:0,claimed:int(c.claimed,0,1e6)?c.claimed:0,class_code:c.class_code===true}))};
}
export function rosterView(d){
 if(!isObj(d)||!day(d.day)||!Array.isArray(d.students)||!Array.isArray(d.tasks)||!Array.isArray(d.classes))shape();
 return {day:d.day,run_id:id(d.run_id),scope:scopeView(d.scope),settings:settingsView(d.settings),group_id:id(d.group_id),classes:d.classes.map(classRow),
  tasks:d.tasks.map(t=>isObj(t)&&id(t.id)&&['teacher','both'].includes(t.mode)?{id:id(t.id),title:String(t.title),mode:t.mode,points:int(t.points,0,100000)?t.points:0,
   window_start:hhmm(t.window_start)&&t.window_start?t.window_start:null,window_end:hhmm(t.window_end)&&t.window_end?t.window_end:null,open:t.open!==false}:shape()),
  students:d.students.map(s=>isObj(s)&&id(s.id)&&typeof s.alias==='string'&&Array.isArray(s.marks)?{id:id(s.id),alias:s.alias,group_id:id(s.group_id),claimed:s.claimed===true,card_issued:s.card_issued===true,
   bonus_today:int(s.bonus_today,0,100000)?s.bonus_today:0,
   marks:s.marks.map(m=>isObj(m)&&id(m.mission_id)&&iso(m.marked_at)?{mission_id:id(m.mission_id),marked_at:m.marked_at,source:['teacher','self_approved','self_existing'].includes(m.source)?m.source:'teacher',undo_until:iso(m.undo_until)?m.undo_until:m.marked_at}:shape())}:shape()),
  my_bonus_today:int(d.my_bonus_today,0,1e6)?d.my_bonus_today:0};
}
export function statsView(d){
 if(!isObj(d)||!day(d.day)||!Array.isArray(d.classes))shape();
 return {day:d.day,days:int(d.days,1,31)?d.days:shape(),classes:d.classes.map(c=>({...classRow(c),students:int(c.students,0,1e6)?c.students:0,claimed:int(c.claimed,0,1e6)?c.claimed:0,
  series:Array.isArray(c.series)?c.series.map(s=>isObj(s)&&day(s.day)?{day:s.day,present:int(s.present,0,1e6)?s.present:0,marks:int(s.marks,0,1e7)?s.marks:0,self_reports:int(s.self_reports,0,1e7)?s.self_reports:0}:shape()):shape()}))};
}
function adminView(op,d){
 if(op==='state')return stateView(d);
 if(op==='import'){
  if(!isObj(d)||!int(d.rows,0,2000)||!int(d.new,0,2000))shape();
  return d.dry_run===true?{dry_run:true,rows:d.rows,new:d.new,existing:int(d.existing,0,2000)?d.existing:0,classes_new:int(d.classes_new,0,200)?d.classes_new:0,room:int(d.room,-1e7,1e7)?d.room:null,run_active:d.run_active===true}
   :{rows:d.rows,new:d.new,updated:int(d.updated,0,2000)?d.updated:0,unchanged:int(d.unchanged,0,2000)?d.unchanged:0,classes_new:int(d.classes_new,0,200)?d.classes_new:0,enrolled:int(d.enrolled,0,2000)?d.enrolled:0,run_active:d.run_active===true,replayed:d.replayed===true};
 }
 if(op==='cards')return isObj(d)&&int(d.issued,0,400)?{issued:d.issued}:shape();
 if(op==='remove-student')return isObj(d)&&d.removed===true?{removed:true,profile_id:id(d.profile_id),proofs_queued_for_deletion:int(d.proofs_queued_for_deletion,0,1e6)?d.proofs_queued_for_deletion:0}:shape();
 if(op==='rename')return isObj(d)&&id(d.profile_id)&&typeof d.alias==='string'?{profile_id:id(d.profile_id),alias:d.alias}:shape();
 if(op==='class-code')return isObj(d)&&d.ok===true?{ok:true,active:d.active===true}:shape();
 return isObj(d)&&d.ok===true?{ok:true}:shape();
}
function teacherView(op,d){
 if(op==='roster')return rosterView(d);
 if(op==='mark'){
  if(!isObj(d)||!day(d.day)||!Array.isArray(d.results))shape();
  return {day:d.day,results:d.results.map(r=>isObj(r)&&id(r.mission_id)&&id(r.profile_id)&&MARK_STATES.includes(r.state)?{mission_id:id(r.mission_id),profile_id:id(r.profile_id),state:r.state}:shape())};
 }
 if(op==='unmark')return isObj(d)&&['UNDONE','ALREADY_UNDONE'].includes(d.state)?{state:d.state}:shape();
 if(op==='bonus')return isObj(d)&&id(d.bonus_id)&&typeof d.replayed==='boolean'&&int(d.points,1,200)?{bonus_id:id(d.bonus_id),replayed:d.replayed,points:d.points,
  student_today:int(d.student_today,0,1e6)?d.student_today:null,teacher_today:int(d.teacher_today,0,1e6)?d.teacher_today:null}:shape();
 return shape();
}

/** Organiser and teacher routes (verified Auth user). Returns a Response, or null when the action is not a school route. */
export async function adminSchoolRoute(b,userId,ctx){
 if(!['school-admin','school-teacher','school-stats'].includes(b?.action))return null;
 const c=id(b.campaign_id);
 const invalid=()=>ctx.respond({code:'INVALID'},400);
 if(!c)return invalid();
 try{
  if(b.action==='school-stats'){
   const days=b.days??7;
   if(!int(days,1,31))return invalid();
   const {data,response}=await call(ctx,'gm_r63_stats',{p_actor:userId,p_campaign:c,p_days:days});
   return response??ctx.respond(statsView(data),200);
  }
  const op=typeof b.op==='string'?b.op:'';
  const admin=b.action==='school-admin';
  const args=admin?adminArgs(op,b.args??{}):teacherArgs(op,b.args??{});
  if(admin&&op==='rename'){ // R129
   const {data,response}=await call(ctx,'gm_r129_rename',{p_actor:userId,p_campaign:c,p_profile:args.profile_id,p_name:args.name});
   return response??ctx.respond(adminView(op,data),200);
  }
  const {data,response}=await call(ctx,admin?'gm_r63_admin':'gm_r63_teacher',{p_actor:userId,p_campaign:c,p_action:op,p_args:args});
  return response??ctx.respond(admin?adminView(op,data):teacherView(op,data),200);
 }catch(e){if(e?.schoolInput)return invalid();throw e;}
}

/**
 * Public claim routes (no Auth user; rate limited as participant reads; the claim itself needs a fresh Turnstile challenge).
 * deps: verifyHuman(challenge), derive(purpose,key) -> secret (same HMAC family as enrollment, its own domain), tokenHash.
 * The class code is normalised (upper case, no spaces) and only its hash reaches the database.
 */
export const normalizeClassCode=x=>typeof x==='string'?x.toUpperCase().replace(/[\s-]/g,''):'';
export const classCodeHash=async(code,tokenHash)=>tokenHash('givemitz:r63:class:'+normalizeClassCode(code));
export async function participantSchoolRoute(b,ctx){
 if(!['participant-school-class','participant-school-claim'].includes(b?.action))return null;
 const c=id(b.campaign_id),code=normalizeClassCode(b.class_code);
 if(!c||!/^[A-Z2-9]{6,12}$/.test(code))return ctx.respond({code:'INVALID'},400);
 const codeHash=await classCodeHash(code,ctx.tokenHash);
 if(b.action==='participant-school-class'){
  const {data,response}=await call(ctx,'gm_r63_class_roster',{p_campaign:c,p_code_hash:codeHash});
  if(response)return response;
  if(!isObj(data)||!id(data.group_id)||!Array.isArray(data.students))shape();
  return ctx.respond({group_id:id(data.group_id),group_name:String(data.group_name??''),students:data.students.slice(0,400).map(s=>isObj(s)&&id(s.id)?{id:id(s.id),alias:String(s.alias)}:shape())},200);
 }
 const profile=id(b.profile_id),key=typeof b.claim_key==='string'?b.claim_key.toLowerCase():'';
 if(!profile||!HEX64.test(key))return ctx.respond({code:'INVALID'},400);
 await ctx.verifyHuman(b.challenge);
 const token=await ctx.derive('session',key),recovery=await ctx.derive('recovery',key);
 const {data,response}=await call(ctx,'gm_r63_class_claim',{p_campaign:c,p_code_hash:codeHash,p_profile:profile,p_request_hash:await ctx.tokenHash('givemitz:r63:claim:v1:'+key),
  p_credential_hash:await ctx.tokenHash(token),p_recovery_hash:await ctx.tokenHash(recovery)});
 if(response)return response;
 if(!isObj(data)||id(data.profile_id)!==profile||!id(data.run_id)||typeof data.alias!=='string')shape();
 return ctx.respond({profile_id:profile,run_id:id(data.run_id),alias:data.alias,group_id:id(data.group_id),device_token:token,recovery_key:`${profile}.${recovery}`,replayed:data.replayed===true},201);
}
