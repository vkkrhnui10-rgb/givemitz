// R67 city campaigns ("מבצע עירוני"): campaign-api routes + the public city snapshot curation used by snapshot-publisher.
// Registered from campaign-api/index.ts with one guarded line after the signed-in user is verified; every route passes the
// VERIFIED user id to a service-role-only gm_r67_* function that enforces the scope itself (city owner / campaign owner).
// Inputs are validated here AND again in PostgreSQL; every answer is rebuilt from an allowlist. Fails closed: without
// candidates/r67_city_campaigns_candidate.sql the RPCs are missing (PGRST202) -> 409 MODULE_LOCKED, never a fake success.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HEX64=/^[0-9a-f]{64}$/;
const id=x=>typeof x==='string'&&UUID.test(x)?x.toLowerCase():null;
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const fin=(x,min,max)=>typeof x==='number'&&Number.isFinite(x)&&x>=min&&x<=max;
const iso=x=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
/** Plain short text: no markup, no control characters, no long digit runs (ID / phone), no e-mail. Same rule as gm_r67_plain. */
export const plain=(x,min,max)=>typeof x==='string'&&x.trim().length>=min&&x.trim().length<=max&&!/[<>@]|[\u0000-\u001f\u007f]|\d{5,}/.test(x);
export const CITY_ACTIONS=Object.freeze(['city-admin','city-unit']);
export const MODES=['schools','movements','open','city_goal'];
export const METRICS=['approved','points','impact'];
export const NORMS=['none','per_participant','per_capita'];
export const KINDS=['school','movement','other'];
export const CONSENT_VERSION='city-consent-v1';
const ADMIN_OPS=['capability','list','create','get','update','publish','end','invite','invite-revoke','member-approve','member-decline','member-remove','message-add','message-remove','export'];
const UNIT_OPS=['preview','join','status','leave'];
const WRITES=new Set(['create','update','publish','end','invite','invite-revoke','member-approve','member-decline','member-remove','message-add','message-remove','join','leave']);
const CODES=[['City limit reached','CITY_LIMIT'],['Invite limit reached','INVITE_LIMIT'],['Unit limit reached','UNIT_LIMIT'],['Message limit reached','MESSAGE_LIMIT'],
 ['City ended','CITY_ENDED'],['Mode locked','MODE_LOCKED'],['Start locked','START_LOCKED'],['Not pending','NOT_PENDING'],['Already in a city campaign','ALREADY_IN_CITY'],
 ['Population required','POPULATION_REQUIRED'],['Consent required','CONSENT_REQUIRED'],['Invite unavailable','INVITE_UNAVAILABLE']];

/** A database error → [status, body], or null (a real fault: campaign-api maps it to 503 without details). */
export function cityError(error){
 const code=String(error?.code??''),msg=String(error?.message??'');
 if(code==='PGRST202')return [409,{code:'MODULE_LOCKED'}];
 const known=CODES.find(([m])=>msg.startsWith(m));
 if(known)return [known[1]==='INVITE_UNAVAILABLE'?404:409,{code:known[1]}];
 if(code==='42501')return [403,{code:'FORBIDDEN'}];
 if(code==='40001'||code==='GM409')return [409,{code:'VERSION_CONFLICT'}];
 if(code==='23505')return [409,{code:'ALREADY_IN_CITY'}];
 if(code==='23514')return [409,{code:'CONFLICT'}];
 if(['22023','22P02','22007','22008','22003'].includes(code))return [400,{code:'INVALID_INPUT'}];
 return null;
}

// ---------- input validation (exact objects sent to the database) ----------
const bad=()=>{const e=new Error('INVALID_CITY_REQUEST');e.cityInput=true;throw e;};
function citySpec(a){
 if(!plain(a.name,3,80)||!plain(a.city_name,2,40)||!MODES.includes(a.mode)||!METRICS.includes(a.metric??'approved')||!NORMS.includes(a.normalization??'per_participant'))bad();
 if(a.description!=null&&a.description!==''&&!plain(a.description,2,400))bad();
 if((a.metric==='impact')!==(typeof a.impact_unit==='string'&&a.impact_unit!==''))bad();
 if(a.metric==='impact'&&!plain(a.impact_unit,1,40))bad();
 if(a.min_participants!=null&&!int(a.min_participants,1,500))bad();
 if(a.goal_amount!=null&&!fin(a.goal_amount,0.000001,1e12))bad();
 if(a.mode==='city_goal'&&a.goal_amount==null)bad();
 if(!iso(a.starts_at)||!iso(a.ends_at)||Date.parse(a.ends_at)<=Date.parse(a.starts_at)||Date.parse(a.ends_at)-Date.parse(a.starts_at)>366*864e5)bad();
 return {name:a.name.trim(),city_name:a.city_name.trim(),mode:a.mode,metric:a.metric??'approved',...(a.metric==='impact'?{impact_unit:a.impact_unit.trim()}:{}),
  normalization:a.normalization??'per_participant',min_participants:a.min_participants??5,goal_amount:a.goal_amount??null,description:(a.description??'').trim(),
  starts_at:new Date(a.starts_at).toISOString(),ends_at:new Date(a.ends_at).toISOString()};
}
export function adminArgs(op,a){
 if(!ADMIN_OPS.includes(op)||!isObj(a))bad();
 const city=()=>id(a.city_id)??bad();
 switch(op){
  case 'capability':case 'list':return {};
  case 'create':return citySpec(a);
  case 'update':return int(a.version,1,1000000)?{city_id:city(),version:a.version,...citySpec(a)}:bad();
  case 'get':case 'export':case 'publish':case 'end':return {city_id:city()};
  case 'invite':
   if(typeof a.token_hash!=='string'||!HEX64.test(a.token_hash)||!plain(a.label,1,60)||!KINDS.includes(a.kind)||(a.max_uses!=null&&!int(a.max_uses,1,200))||(a.days!=null&&!int(a.days,1,60)))bad();
   return {city_id:city(),token_hash:a.token_hash,label:a.label.trim(),kind:a.kind,max_uses:a.max_uses??1,days:a.days??14};
  case 'invite-revoke':return {city_id:city(),invite_id:id(a.invite_id)??bad()};
  case 'member-approve':case 'member-decline':case 'member-remove':return {city_id:city(),member_id:id(a.member_id)??bad()};
  case 'message-add':return plain(a.text,2,200)?{city_id:city(),text:a.text.trim()}:bad();
  case 'message-remove':return {city_id:city(),message_id:id(a.message_id)??bad()};
 }
 return bad();
}
export function unitArgs(op,a){
 if(!UNIT_OPS.includes(op)||!isObj(a))bad();
 switch(op){
  case 'preview':return typeof a.token_hash==='string'&&HEX64.test(a.token_hash)?{token_hash:a.token_hash}:bad();
  case 'join':
   if(typeof a.token_hash!=='string'||!HEX64.test(a.token_hash)||!id(a.campaign_id)||a.consent!==true||a.consent_version!==CONSENT_VERSION)bad();
   if(a.display_name!=null&&a.display_name!==''&&!plain(a.display_name,2,60))bad();
   if(a.population!=null&&!int(a.population,1,200000))bad();
   return {token_hash:a.token_hash,campaign_id:id(a.campaign_id),consent:true,consent_version:CONSENT_VERSION,
    ...(a.display_name?{display_name:a.display_name.trim()}:{}),...(a.population!=null?{population:a.population}:{})};
  case 'status':case 'leave':return id(a.campaign_id)?{campaign_id:id(a.campaign_id)}:bad();
 }
 return bad();
}

// ---------- answers, rebuilt from allowlists ----------
const shape=()=>{throw new Error('Invalid city acknowledgment');};
const num=x=>typeof x==='number'&&Number.isFinite(x)?x:shape();
const nnum=x=>x===null||x===undefined?null:num(x);
const str=(x,max=400)=>typeof x==='string'&&x.length<=max?x:shape();
const nstr=(x,max)=>x===null||x===undefined?null:str(x,max);
export function cityOut(c){
 if(!isObj(c)||!id(c.id)||!/^city-[a-z0-9]{10}$/.test(c.slug)||!MODES.includes(c.mode)||!METRICS.includes(c.metric)||!NORMS.includes(c.normalization)||!['DRAFT','LIVE','ENDED'].includes(c.status))shape();
 return {id:c.id,slug:c.slug,name:str(c.name,80),city_name:str(c.city_name,40),mode:c.mode,metric:c.metric,impact_unit:nstr(c.impact_unit,40),normalization:c.normalization,
  min_participants:num(c.min_participants),goal_amount:nnum(c.goal_amount),description:str(c.description??'',400),starts_at:str(c.starts_at,40),ends_at:str(c.ends_at,40),
  status:c.status,phase:['UPCOMING','RUNNING','ENDED'].includes(c.phase)?c.phase:shape(),version:num(c.version),
  ...(c.units!==undefined?{units:num(c.units),requests:num(c.requests)}:{})};
}
const unitRow=u=>({key:id(u.key)??shape(),name:str(u.name,60),kind:KINDS.includes(u.kind)?u.kind:shape(),participants:num(u.participants),points:num(u.points),approved:num(u.approved),
 impact:num(u.impact),value:num(u.value),score:nnum(u.score),rank:nnum(u.rank),population:nnum(u.population),pending:u.pending===true});
export function boardOut(b){
 if(!isObj(b)||!Array.isArray(b.units)||b.units.length>200||!isObj(b.totals))shape();
 const t=b.totals;
 return {units:b.units.map(unitRow),totals:{units:num(t.units),participants:num(t.participants),points:num(t.points),approved:num(t.approved),impact:num(t.impact),value:num(t.value)},
  goal:b.goal==null?null:{amount:num(b.goal.amount),value:num(b.goal.value),milestones:(Array.isArray(b.goal.milestones)?b.goal.milestones:shape()).map(m=>({pct:num(m.pct),reached:m.reached===true}))}};
}
function adminOut(op,d){
 switch(op){
  case 'capability':return d?.capability==='city_v1'?{capability:'city_v1',consent_version:CONSENT_VERSION,max_units:num(d.max_units)}:shape();
  case 'list':return {cities:(Array.isArray(d?.cities)&&d.cities.length<=20?d.cities:shape()).map(cityOut)};
  case 'create':case 'update':return {city:cityOut(d?.city)};
  case 'publish':case 'end':return {city:cityOut(d?.city),replayed:d?.replayed===true};
  case 'export':return {city:cityOut(d?.city),board:boardOut(d?.board),generated_at:str(d?.generated_at,40)};
  case 'get':
   if(!Array.isArray(d?.members)||d.members.length>400||!Array.isArray(d?.invites)||d.invites.length>200||!Array.isArray(d?.messages)||d.messages.length>5)shape();
   return {city:cityOut(d.city),board:boardOut(d.board),
    members:d.members.map(m=>({key:id(m.key)??shape(),name:str(m.name,60),kind:KINDS.includes(m.kind)?m.kind:shape(),status:['requested','active','declined','left','removed'].includes(m.status)?m.status:shape(),
     population:nnum(m.population),consented_at:str(m.consented_at,40),activated_at:nstr(m.activated_at,40),ended_at:nstr(m.ended_at,40),invite:nstr(m.invite,60)})),
    invites:d.invites.map(i=>({id:id(i.id)??shape(),label:str(i.label,60),kind:KINDS.includes(i.kind)?i.kind:shape(),max_uses:num(i.max_uses),uses:num(i.uses),expires_at:str(i.expires_at,40),revoked:i.revoked===true,open:i.open===true})),
    messages:d.messages.map(x=>({id:id(x.id)??shape(),text:str(x.text,200),created_at:str(x.created_at,40)})),
    published_at:nstr(d.published_at,40),generated_at:str(d.generated_at,40)};
  case 'invite':{const i=d?.invite;return {invite:{id:id(i?.id)??shape(),label:str(i.label,60),kind:i.kind,max_uses:num(i.max_uses),uses:num(i.uses),expires_at:str(i.expires_at,40),revoked:false,open:true}};}
  case 'message-add':return {id:id(d?.id)??shape()};
  default:return {ok:d?.ok===true?true:shape(),replayed:d?.replayed===true};
 }
}
function unitOut(op,d){
 switch(op){
  case 'preview':{
   const c=d?.city;if(!isObj(c)||!MODES.includes(c.mode)||!Array.isArray(d.campaigns)||d.campaigns.length>50||d.consent_version!==CONSENT_VERSION)shape();
   return {city:{name:str(c.name,80),city_name:str(c.city_name,40),mode:c.mode,metric:METRICS.includes(c.metric)?c.metric:shape(),impact_unit:nstr(c.impact_unit,40),
     normalization:NORMS.includes(c.normalization)?c.normalization:shape(),min_participants:num(c.min_participants),starts_at:str(c.starts_at,40),ends_at:str(c.ends_at,40),description:str(c.description??'',400)},
    invite:{kind:KINDS.includes(d.invite?.kind)?d.invite.kind:shape(),needs_approval:d.invite.needs_approval===true,expires_at:str(d.invite.expires_at,40)},consent_version:CONSENT_VERSION,
    campaigns:d.campaigns.map(x=>({id:id(x.id)??shape(),name:str(x.name,100),status:str(x.status,20),in_city:x.in_city===true}))};
  }
  case 'join':return {status:['requested','active'].includes(d?.status)?d.status:shape(),replayed:d?.replayed===true};
  case 'status':{
   const m=d?.membership;if(m===null)return {membership:null};
   if(!isObj(m)||!isObj(m.city))shape();
   return {membership:{status:['requested','active'].includes(m.status)?m.status:shape(),kind:KINDS.includes(m.kind)?m.kind:shape(),display_name:str(m.display_name,60),population:nnum(m.population),consented_at:str(m.consented_at,40),
    city:{name:str(m.city.name,80),city_name:str(m.city.city_name,40),mode:MODES.includes(m.city.mode)?m.city.mode:shape(),slug:m.city.slug===null?null:/^city-[a-z0-9]{10}$/.test(m.city.slug)?m.city.slug:shape(),
     phase:['UPCOMING','RUNNING','ENDED'].includes(m.city.phase)?m.city.phase:shape(),metric:m.city.metric,normalization:m.city.normalization}}};
  }
  case 'leave':return {ok:true,replayed:d?.replayed===true};
 }
 return shape();
}

/**
 * @param b   parsed body {action:'city-admin'|'city-unit', op, args}
 * @param ctx {userId, rpc(name,args)->Promise<{data,error}>, respond(data,status)->Response}
 * @returns a Response, or null when the action is not a city action.
 */
export async function handleCityAction(b,ctx){
 if(!CITY_ACTIONS.includes(b?.action))return null;
 const {userId,rpc,respond}=ctx;
 const admin=b.action==='city-admin';
 let args;
 try{args=admin?adminArgs(b.op,b.args??{}):unitArgs(b.op,b.args??{});}catch(e){if(e?.cityInput)return respond({code:'INVALID_INPUT'},400);throw e;}
 const {data,error}=await rpc(admin?'gm_r67_city_admin':'gm_r67_unit',{p_actor:userId,p_op:b.op,p_args:args});
 if(error){const m=cityError(error);if(m)return respond(m[1],m[0]);throw error;}
 return respond(admin?adminOut(b.op,data):unitOut(b.op,data),200);
}
export const isCityWrite=(b)=>WRITES.has(String(b?.op));

// ---------- public city snapshot (scheduled snapshot-publisher only) ----------
export const CITY_MAX_BYTES=125_000;
/**
 * The public city JSON, rebuilt field by field from the SQL projection (a new private DB field can never become public).
 * Units are keyed by their membership id; no campaign id, no participant, no group, no report.
 */
export function curatedCitySnapshot(data,slug,now=Date.now()){
 if(!isObj(data)||data.version!==1||data.slug!==slug||!/^city-[a-z0-9]{10}$/.test(slug)||!iso(data.generated_at)||Date.parse(data.generated_at)>now+5000||Date.parse(data.generated_at)<now-300000)throw new Error('Invalid city projection');
 const c=data.city;
 if(!isObj(c)||!MODES.includes(c.mode)||!METRICS.includes(c.metric)||!NORMS.includes(c.normalization)||!['UPCOMING','RUNNING','ENDED'].includes(c.phase))throw new Error('Invalid city projection');
 if(!Array.isArray(data.units)||data.units.length>200||!Array.isArray(data.messages)||data.messages.length>5||!isObj(data.totals))throw new Error('Invalid city projection');
 const safe=(x,max)=>typeof x==='string'&&x.length<=max&&!/[<>]/.test(x)?x:(()=>{throw new Error('Invalid city text');})();
 const n=x=>typeof x==='number'&&Number.isFinite(x)&&x>=0?x:(()=>{throw new Error('Invalid city number');})();
 const nn=x=>x===null||x===undefined?null:n(x);
 // review round 2 (P2-R2-02): a unit's window value can be NEGATIVE (a correction inside the window for points earned before
 // it). Counts stay >= 0; value / score may be any finite number, else one unit would stop the whole board from publishing.
 const f=x=>typeof x==='number'&&Number.isFinite(x)?x:(()=>{throw new Error('Invalid city number');})();
 const fn=x=>x===null||x===undefined?null:f(x);
 return {version:1,slug,generated_at:data.generated_at,
  city:{name:safe(c.name,80),city_name:safe(c.city_name,40),mode:c.mode,metric:c.metric,impact_unit:c.impact_unit==null?null:safe(c.impact_unit,40),normalization:c.normalization,
   min_participants:n(c.min_participants),description:safe(c.description??'',400),starts_at:iso(c.starts_at)?c.starts_at:null,ends_at:iso(c.ends_at)?c.ends_at:null,phase:c.phase},
  totals:{units:n(data.totals.units),participants:n(data.totals.participants),value:f(data.totals.value)},
  goal:data.goal==null?null:{amount:n(data.goal.amount),value:f(data.goal.value),milestones:(Array.isArray(data.goal.milestones)?data.goal.milestones:[]).slice(0,4).map(m=>({pct:n(m.pct),reached:m.reached===true}))},
  units:data.units.map(u=>({key:id(u.key)??(()=>{throw new Error('Invalid unit');})(),name:safe(u.name,60),kind:KINDS.includes(u.kind)?u.kind:'other',participants:n(u.participants),
   value:f(u.value),score:fn(u.score),rank:nn(u.rank),population:c.normalization==='per_capita'?nn(u.population):null})),
  messages:data.messages.map(m=>({text:safe(m.text,200),at:iso(m.at)?m.at:null}))};
}
/** Badge operations for unit campaign pages (public: city name + city slug only). */
export function badgeOps(data,city){
 if(!Array.isArray(data?.badges)||data.badges.length>20)return [];
 return data.badges.filter(b=>id(b.campaign_id)&&['put','remove'].includes(b.op)&&int(b.version,1,1e9)).map(b=>({campaign_id:id(b.campaign_id),op:b.op,version:b.version,
  body:b.op==='put'?{version:1,campaign_id:id(b.campaign_id),city:{name:city.city.name,city_name:city.city.city_name,slug:city.slug,mode:city.city.mode,phase:city.city.phase}}:null}));
}
