// Dedicated, on-demand R21/R22 facades. Server remains the authority.
// No polling, public-final claims, local scoring, or implicit retries.
const invalid=()=>{throw Error('INVALID_ACK');};
const input=()=>{throw Error('INVALID_INPUT');};
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const check=(condition,fail=invalid)=>{if(!condition)fail();};
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const version=v=>Number.isSafeInteger(v)&&v>=0&&v<=2147483647;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const integer=v=>typeof v==='string'&&/^-?\d{1,40}$/.test(v);
const decimal=v=>typeof v==='string'&&/^-?\d{1,40}(?:\.\d{1,20})?$/.test(v);
const time=v=>typeof v==='string'&&v.length<=64&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v));
const text=v=>typeof v==='string'&&v.length>0&&v.length<=500;
const bool=v=>typeof v==='boolean';
const select=(x,fields)=>Object.fromEntries(fields.map(k=>[k,x[k]]));
function counts(x,fields){check(record(x)&&fields.every(k=>count(x[k])));return select(x,fields);}
function snapshot(x,campaignId){
 check(record(x)&&x.schema===1&&x.campaign_id===campaignId&&uuid(x.run_id)&&time(x.ends_at)&&text(x.competition)&&count(x.config_revision)&&integer(x.points));
 check(!Object.hasOwn(x,'raffle_ready')||bool(x.raffle_ready));
 const totals=counts(x,['pending','approved','rejected','participants','score_entries']);
 check(record(x.impact)&&Object.entries(x.impact).every(([k,v])=>text(k)&&decimal(v))&&Array.isArray(x.groups)&&Array.isArray(x.group_score_leaders));
 const groups=x.groups.map(g=>{check(record(g)&&uuid(g.id)&&text(g.name)&&(g.color===null||text(g.color))&&Number.isSafeInteger(g.points)&&count(g.participants)&&Array.isArray(g.impact_by_unit));return {...select(g,['id','name','color','points','participants']),impact_by_unit:g.impact_by_unit.map(i=>{check(record(i)&&text(i.unit)&&typeof i.amount==='number'&&Number.isFinite(i.amount)&&Math.abs(i.amount)<=Number.MAX_SAFE_INTEGER);return select(i,['unit','amount']);})};});
 const groupIds=new Set(groups.map(g=>g.id));check(groupIds.size===groups.length&&new Set(x.group_score_leaders).size===x.group_score_leaders.length&&x.group_score_leaders.every(i=>groupIds.has(i)));
 return {...select(x,['schema','campaign_id','run_id','ends_at','competition','config_revision','points']),...totals,impact:Object.fromEntries(Object.entries(x.impact)),groups,group_score_leaders:[...x.group_score_leaders],...(Object.hasOwn(x,'raffle_ready')?{raffle_ready:x.raffle_ready}:{})};
}
function results(x,campaignId,approval=null){
 check(record(x)&&version(x.version)&&bool(x.eligible)&&bool(x.current_matches_certificate)&&bool(x.replayed)&&x.public_final===false);
 const snap=x.snapshot===null?null:snapshot(x.snapshot,campaignId);
 check((snap===null?x.digest===null:digest(x.digest))&&x.eligible===(snap!==null&&snap.pending===0&&snap.raffle_ready!==false));
 let certificate=null;
 if(x.certificate!==null){const c=x.certificate;check(record(c)&&version(c.version)&&c.version>0&&c.version===x.version&&digest(c.digest)&&time(c.approved_at));const payload=snapshot(c.payload,campaignId);check(payload.pending===0&&payload.raffle_ready!==false);certificate={...select(c,['version','digest','approved_at']),payload};}
 else check(x.version===0);
 check(x.current_matches_certificate===(x.digest!==null&&certificate!==null&&x.digest===certificate.digest));
 if(approval){
  check(certificate!==null&&x.approved_request_version===approval.version+1&&x.version>=x.approved_request_version);
  if(x.version===x.approved_request_version)check(certificate.digest===approval.digest);
  if(!x.replayed)check(x.version===x.approved_request_version&&x.current_matches_certificate&&x.eligible);
 }else check(x.approved_request_version===null&&x.replayed===false);
 return {...select(x,['digest','version','eligible','current_matches_certificate','replayed','approved_request_version','public_final']),snapshot:snap,certificate};
}
export function createResultsClient({campaignId,call}){
 return Object.freeze({async preview(){return results(await call('results-preview',{}),campaignId);},async approve(options={}){check(record(options)&&options.confirmed===true&&uuid(options.requestId)&&digest(options.digest)&&version(options.version)&&options.version<2147483647,input);const approval={digest:options.digest,version:options.version};return results(await call('results-approve',{confirmed:true,request_id:options.requestId.toLowerCase(),digest:approval.digest,version:approval.version}),campaignId,approval);}});
}
function health(x){
 check(record(x)&&time(x.as_of)&&record(x.ai)&&x.ai.units==='requests_not_money'&&record(x.public_media)&&integer(x.public_media.registered_ready_bytes)&&!x.public_media.registered_ready_bytes.startsWith('-')&&x.external_reconciliation===false);
 return {as_of:x.as_of,publication:counts(x.publication,['failed','expired_leases','active_never_published','cancelled_unpurged']),billing:counts(x.billing,['pending','pending_older_day','verified_unapplied','reversed_with_redemption']),ai:{...counts(x.ai,['reservations_today']),units:'requests_not_money'},public_media:{...counts(x.public_media,['unconfirmed_older_day']),registered_ready_bytes:x.public_media.registered_ready_bytes},external_reconciliation:false};
}
function cursor(x,fail){check(record(x)&&uuid(x.before_id)&&time(x.before_at),fail);return {before_id:x.before_id.toLowerCase(),before_at:x.before_at};}
function page(x,limit){
 check(record(x)&&Array.isArray(x.items)&&x.items.length<=limit);
 const items=x.items.map(i=>{check(record(i)&&uuid(i.id)&&text(i.name)&&text(i.status)&&(i.plan_code===null||text(i.plan_code))&&time(i.created_at));return select(i,['id','name','status','plan_code','created_at']);});
 check(new Set(items.map(i=>i.id)).size===items.length);
 const next=x.next_cursor===null?null:cursor(x.next_cursor,invalid);
 if(next)check(items.length===limit&&next.before_id===items.at(-1).id&&next.before_at===items.at(-1).created_at);
 return {items,next_cursor:next};
}
export function createControlHealthClient({call}){
 return Object.freeze({async read(){return health(await call('control-resource-health',{}));},async campaigns({limit=50,cursor:after=null}={}){check(Number.isSafeInteger(limit)&&limit>=1&&limit<=100,input);const fields=after===null?{}:cursor(after,input);return page(await call('control-campaigns-page',{...fields,limit}),limit);}});
}
