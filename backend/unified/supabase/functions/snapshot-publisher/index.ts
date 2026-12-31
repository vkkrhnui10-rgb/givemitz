/** S14 CDN snapshot publisher. Trusted scheduled requests ONLY.
 * Split immutable campaign config from tiny refreshable live statistics.
 * No direct client writes; backend service key is never exposed to the browser.
 */
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
const URL=Deno.env.get('SUPABASE_URL')||'';
const SERVICE_KEY=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const SECRET=Deno.env.get('GIVEMITZ_SNAPSHOT_JOB_SECRET')||'';
// The outside clock may hold its own random value; the server then keeps only its SHA-256, which is not a secret.
const CLOCK_SHA256=Deno.env.get('GIVEMITZ_SNAPSHOT_CLOCK_SHA256')||'';
async function fromClock(value:string){
  if(!/^[0-9a-f]{64}$/.test(CLOCK_SHA256)||value.length<32||value.length>128)return false;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return equalSecret(Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join(''),CLOCK_SHA256);
}
const BUCKET='givemitz-public-snapshots';
const MAX_BYTES=125_000;
const R2_ORIGIN=Deno.env.get('GIVEMITZ_R2_PUBLIC_ORIGIN')||'';
// Claim just one wave at a time: leases start at claim, not at execution.
// Budget is an admission cutoff, not a promise of remote cancellation.
function boundedSetting(raw:string|undefined,defaultValue:number,min:number,max:number){
  if(!raw||!/^\d{1,2}$/.test(raw))return defaultValue;
  const n=Number(raw);return n>=min&&n<=max?n:defaultValue;
}
const PUBLISH_MAX_PARALLEL=boundedSetting(Deno.env.get('GIVEMITZ_PUBLISH_MAX_PARALLEL'),4,1,8);
const PUBLISH_MAX_JOBS=boundedSetting(Deno.env.get('GIVEMITZ_PUBLISH_MAX_JOBS'),40,1,40);
async function runClaimWaves(claim:(limit:number)=>Promise<any>,work:(job:any)=>Promise<boolean>,maxJobs:number,deadline:number,now=Date.now,maxParallel=4){
  const cap=Math.max(1,Math.min(8,maxParallel));let parallel=Math.min(4,cap);
  let claimed=0, succeeded=0, failed=0, claimError=false;
  while(claimed<maxJobs&&now()<deadline){
    const start=now();const limit=Math.min(parallel,maxJobs-claimed);
    let result;
    try{result=await claim(limit);}catch{claimError=true;break;}
    if(result?.error||!Array.isArray(result?.data)||result.data.length>limit){claimError=true;break;}
    const jobs=result.data;
    if(!jobs.length)break;
    claimed+=jobs.length;
    // All acquired leases are processed, even if the admission deadline passes.
    const settled=await Promise.allSettled(jobs.map((job:any)=>Promise.resolve().then(()=>work(job))));
    let waveFailed=0;
    for(const item of settled){if(item.status==='fulfilled'&&item.value===true)succeeded++;else {failed++;waveFailed++;}}
    const elapsed=Math.max(0,now()-start);
    if(jobs.length<limit)break;
    // Additive increase on fast healthy waves; halve on failure or slow waves.
    if(waveFailed||elapsed>5000)parallel=Math.max(1,Math.floor(parallel/2));
    else if(elapsed<1500)parallel=Math.min(cap,parallel+1);
  }
  return {claimed,succeeded,failed,claimError};
}
// Per HTTP hop timeout. Remote side effects already accepted cannot be undone.
function boundedFetch(input:RequestInfo|URL,init?:RequestInit){
  const signals=[AbortSignal.timeout(6000)];
  if(init?.signal)signals.push(init.signal);
  if(input instanceof Request)signals.push(input.signal);
  return fetch(input,{...init,signal:AbortSignal.any(signals)});
}
function approvedMedia(v:unknown,kind:string,campaign:string){
  if(typeof v!=='string'||!isUuid(campaign)||!['logo','cover'].includes(kind))return null;
  const oldPrefix=`${URL}/storage/v1/object/public/${kind==='logo'?'givemitz-campaign-logos':'givemitz-campaign-media'}/`;
  let prefix=oldPrefix;
  if(!v.startsWith(oldPrefix)){
    try{const origin=new globalThis.URL(R2_ORIGIN);if(origin.protocol!=='https:'||origin.origin!==R2_ORIGIN||origin.username||origin.password||!v.startsWith(origin.origin+'/'))return null;prefix=origin.origin+'/';}catch{return null;}
  }
  const path=v.slice(prefix.length);
  const expected=`campaigns/${campaign}/${kind}-`;
  if(!path.startsWith(expected))return null;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$/.test(path.slice(expected.length))?v:null;
}
// Keep a shared CDN cache, but shorten its lifetime in the final stretch.
// Never trust a browser-provided deadline. Use the server's own projection.
function liveCacheSeconds(endAt:unknown,status:unknown,now=Date.now()){
  const end=typeof endAt==='string'?Date.parse(endAt):NaN;
  if(!Number.isFinite(end)||status!=='RUNNING')return '90';
  const remaining=end-now;
  if(remaining<=120000)return '5';
  if(remaining<=1200000)return String(Math.max(1,Math.min(15,Math.ceil((remaining-120000)/1000))));
  return String(Math.max(1,Math.min(90,Math.ceil((remaining-1200000)/1000))));
}
function json(data:unknown,status=200){return new Response(JSON.stringify(data),{
  status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff'}
});}
function equalSecret(left:string,right:string){
  if(!left||!right||left.length!==right.length)return false;
  let result=0;for(let i=0;i<left.length;i++)result|=left.charCodeAt(i)^right.charCodeAt(i);
  return result===0;
}
async function digest(s:string){
  const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));
  return Array.from(new Uint8Array(raw),x=>x.toString(16).padStart(2,'0')).join('');
}
const isUuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const isSlug=(v:unknown)=>typeof v==='string'&&/^[a-z0-9-]{6,100}$/.test(v);
function curatedSnapshot(data:any){
  const c=data?.config;
  if(!data||!c||!Array.isArray(c.missions)||!Array.isArray(c.group_options)||
     !Array.isArray(data.groups)||!Array.isArray(data.feed)||
     !Array.isArray(data.totals?.by_unit)||
     c.missions.length>100||c.group_options.length>100||
     data.groups.length>40||data.feed.length>6||data.totals.by_unit.length>25)
    throw new Error('Unexpected projection shape');
  // Field-level allowlists all the way down. A new private DB field can NEVER
  // become public merely because a JSONB SQL projector changes in the future.
  const cfg={version:1,slug:data.slug,campaign_id:c.campaign_id,strategy:c.strategy,
    theme_key:typeof c.theme_key==='string'?c.theme_key:'midnight',
    description:typeof c.description==='string'?c.description.slice(0,1500):'',
    name_privacy:['full','initials','hidden'].includes(c.name_privacy)?c.name_privacy:'hidden',
    run:c.run?{id:c.run.id,mode:c.run.mode,starts_at:c.run.starts_at,ends_at:c.run.ends_at}:null,
    missions:c.missions.map((m:any)=>({id:m.id,title:m.title,impact_unit:m.impact_unit,
      verify_mode:m.verify_mode,
      description:typeof m.description==='string'?m.description.slice(0,500):'',
      repeat_mode:['ONCE','DAILY','UNLIMITED'].includes(m.repeat_mode)?m.repeat_mode:'UNLIMITED',
      daily_limit:m.repeat_mode==='DAILY'&&Number.isInteger(m.daily_limit)&&
        m.daily_limit>=1&&m.daily_limit<=100?m.daily_limit:null,
      scheduled_from:typeof m.scheduled_from==='string'&&
        Number.isFinite(Date.parse(m.scheduled_from))?m.scheduled_from:null,
      is_special:m.is_special===true,
      field_schema:Array.isArray(m.field_schema)?m.field_schema.map((f:any)=>({
        id:f.id,type:f.type,required:f.required===true,
        ...(typeof f.min==='number'?{min:f.min}:{}),
        ...(typeof f.max==='number'?{max:f.max}:{}),
        ...(typeof f.maxLength==='number'?{maxLength:f.maxLength}:{}),
        ...(Array.isArray(f.options)?{options:f.options.filter((x:unknown)=>typeof x==='string').slice(0,50)}:{})
      })):[]})),
    group_options:c.group_options.map((g:any)=>({id:g.id,name:g.name}))};
  const live={version:1,slug:data.slug,generated_at:data.generated_at,
    campaign:{name:data.campaign?.name,status:data.campaign?.status,
      goal:data.campaign?.goal??null,goal_unit:data.campaign?.goal_unit??null,
      end_at:data.campaign?.end_at},
    totals:{participants:data.totals.participants,points:data.totals.points,
      approved_reports:data.totals.approved_reports,goal_impact:data.totals.goal_impact,
      by_unit:data.totals.by_unit.map((u:any)=>({unit:u.unit,amount:u.amount}))},
    groups:data.groups.map((g:any)=>({name:g.name,points:g.points})),
    feed:data.feed.map((f:any)=>({kind:'approved_task',minute:f.minute,mission:f.mission}))};
  return {cfg,live};
}
const isDate=(v:unknown)=>typeof v==='string'&&v.length<=40&&Number.isFinite(Date.parse(v));
const isWindow=(w:any)=>!!w&&typeof w==='object'&&isDate(w.starts_at)&&isDate(w.ends_at)&&Date.parse(w.starts_at)<Date.parse(w.ends_at);
// R46/R48/R49/R54 campaign fields. Until now the allowlist dropped levels, personal_goal_enabled and double_hour.
// Field-level allowlist again: each value is rebuilt, never copied; a key is published only when SQL sends it.
function campaignExtras(c:any,missionIds:Set<unknown>){
  const out:Record<string,unknown>={};
  if('levels' in c){
    const ok=Array.isArray(c.levels)&&c.levels.length<=8&&c.levels.every((l:any)=>l&&typeof l.name==='string'&&l.name.length>=1&&l.name.length<=16&&
      typeof l.icon==='string'&&l.icon.length>=1&&l.icon.length<=8&&!/[<>]/.test(l.name+l.icon)&&Number.isSafeInteger(l.at)&&l.at>=0&&l.at<=1e9);
    out.levels=ok?c.levels.map((l:any)=>({name:l.name,icon:l.icon,at:l.at})):[];
  }
  if('personal_goal_enabled' in c)out.personal_goal_enabled=c.personal_goal_enabled===true;
  if('double_hour' in c)out.double_hour=isWindow(c.double_hour)?{starts_at:c.double_hour.starts_at,ends_at:c.double_hour.ends_at}:null;
  if('daily_challenge' in c){
    const d=c.daily_challenge;
    const ok=d&&d.multiplier===2&&Array.isArray(d.days)&&d.days.length>=1&&d.days.length<=3&&d.days.every((x:any)=>isWindow(x)&&isUuid(x.mission_id)&&missionIds.has(x.mission_id));
    out.daily_challenge=ok?{multiplier:2,days:d.days.map((x:any)=>({mission_id:x.mission_id,starts_at:x.starts_at,ends_at:x.ends_at}))}:null;
  }
  if('reward_shop' in c)out.reward_shop=c.reward_shop===true;
  if('results_certified' in c)out.results_certified=c.results_certified===true; // R126
  if('has_quiz' in c)out.has_quiz=c.has_quiz===true; // R113
  return out;
}
// V2 contains opted-in names only in a short-lived live object. Defense in depth:
// do not trust arbitrary fields from the SQL projector or carry its raw objects.
function curatedSnapshotV2(data:any,cfg:any,stats:any,flags:Record<string,boolean>,story:any){
  const c=data?.campaign;
  if(data?.version!==2||data.slug!==stats.slug||!c||c.id!==cfg.campaign_id||
     !Array.isArray(data.groups)||data.groups.length>40||!Array.isArray(data.missions)||data.missions.length>100||
     !Array.isArray(data.feed)||data.feed.length>12||!Array.isArray(data.people)||data.people.length>200)
    throw new Error('Invalid V2 projection');
  // V1 and V2 are fetched separately. During a privacy change never publish
  // a more permissive projection than either read allows.
  const levels=['hidden','initials','full'];
  const v1Privacy=Math.max(0,levels.indexOf(cfg.name_privacy));
  const v2Privacy=Math.max(0,levels.indexOf(c.name_privacy));
  const privacy=levels[Math.min(v1Privacy,v2Privacy)];
  const name=(v:unknown)=>typeof v==='string'&&v.length>0?(privacy==='initials'?Array.from(v)[0]+'.':v.slice(0,50)):null;
  const media=(v:unknown,kind:string)=>approvedMedia(v,kind,c.id);
  const groups=data.groups.map((g:any)=>{
    if(!isUuid(g.id)||typeof g.name!=='string'||!Number.isFinite(g.points)||!Number.isSafeInteger(g.participants)||g.participants<0)throw new Error('Invalid group projection');
    return {id:g.id,name:g.name,color:['spark','sky','coral','sun'].includes(g.color)?g.color:'spark',points:g.points,participants:g.participants};
  });
  const groupIds=new Set(groups.map((g:any)=>g.id));
  const groupId=(v:unknown)=>v===null?null:groupIds.has(v)?v:null;
  const missionById=new Map(cfg.missions.map((m:any)=>[m.id,m]));
  const missions=data.missions.map((m:any)=>{
    const base:any=missionById.get(m.id);if(!base)throw new Error('Mismatched V2 mission');
    return {id:base.id,title:base.title,description:typeof m.description==='string'?m.description.slice(0,400):'',impact_unit:base.impact_unit,
      task_kind:['tehillim','torah','good-deed','volunteer','quiz','group','event','custom'].includes(m.task_kind)?m.task_kind:'custom',
      repeat_mode:['once','daily','unlimited'].includes(m.repeat_mode)?m.repeat_mode:'unlimited',
      daily_limit:m.repeat_mode==='daily'&&Number.isInteger(m.daily_limit)&&m.daily_limit>=1&&m.daily_limit<=50?m.daily_limit:null,
      scheduled_from:base.scheduled_from,is_special:base.is_special,verify_mode:base.verify_mode,field_schema:base.field_schema,
      // R52/R54: only the proof TYPE (never a proof detail), the public task points, the flash end, and whether the
      // server grades a quiz. Each key is published only when the SQL projector sends it (capability = key present).
      ...(['NONE','OPTIONAL','REQUIRED'].includes(m.proof_mode)?{proof_mode:m.proof_mode}:{}),
      ...('points_per_step' in m&&Number.isSafeInteger(m.points_per_step)&&m.points_per_step>=0&&m.points_per_step<=100000?{points_per_step:m.points_per_step}:{}),
      ...('available_until' in m?{available_until:isDate(m.available_until)?m.available_until:null}:{}),
      ...(m.reported_by==='teacher'?{reported_by:'teacher'}:{}),
      ...([m.report_from,m.report_to].every((x:any)=>typeof x==='string'&&/^[0-2]\d:[0-5]\d$/.test(x))?{report_from:m.report_from,report_to:m.report_to}:{}), // R128
      ...('quiz' in m?{quiz:m.quiz===true}:{})};
  });
  const missionIds=new Set(missions.map((m:any)=>m.id));
  const feed=flags.approved_activity_feed?data.feed.map((f:any)=>{
    if(typeof f.mission!=='string'||!Number.isFinite(f.points)||typeof f.minute!=='string'||!Number.isFinite(Date.parse(f.minute))||Date.parse(f.minute)>Date.now()-120000)throw new Error('Invalid delayed feed');
    const n=privacy==='hidden'?null:name(f.name);
    return {mission:f.mission,points:f.points,group_id:groupId(f.group_id),minute:f.minute,...(n?{name:n}:{})};
  }):[];
  const maxPerGroup=groups.length===0?20:groups.length>10?5:8;
  const counts=new Map<unknown,number>();
  const people=privacy!=='hidden'&&flags.individual_leaderboard?data.people.flatMap((p:any)=>{
    const gid=groupId(p.group_id),n=name(p.name);if(!n||!Number.isFinite(p.points)||(groups.length>0&&gid===null))return [];
    const count=counts.get(gid)||0;if(count>=maxPerGroup)return [];counts.set(gid,count+1);
    return [{name:n,group_id:gid,points:p.points}];
  }):[];
  return {version:2,slug:data.slug,generated_at:stats.generated_at,campaign:{id:c.id,name:stats.campaign.name,
    description:typeof c.description==='string'?c.description.slice(0,600):'',org_kind:c.org_kind,theme_key:c.theme_key,
    cover_url:media(c.cover_url,'cover'),logo_url:media(c.logo_url,'logo'),status:stats.campaign.status,
    starts_at:c.starts_at,end_at:stats.campaign.end_at,goal:stats.campaign.goal,goal_unit:stats.campaign.goal_unit,name_privacy:privacy,
    ...campaignExtras(c,missionIds)},
    totals:stats.totals,groups,missions,feed,people,modules:flags,story};
}
// Retire public objects using the SAME scheduled invocation as the publisher:
// zero extra Edge invocations when no campaign has been cancelled.
async function purgePublicObjects(api:any,slug:string){
  if(!isSlug(slug))throw new Error('Invalid purge slug');
  const storage=api.storage.from(BUCKET);
  // Remove the discoverable live snapshot first. CDN cache expiry remains eventual.
  const {error:liveError}=await storage.remove([`snapshots/${slug}.json`,`snapshots-v2/${slug}.json`]);
  if(liveError)throw liveError;
  // Versioned config objects cannot be invalidated by overwriting live.json;
  // enumerate ALL known versions in bounded pages (retry on large collections).
  for(let page=0;page<4;page++){
    const {data,error}=await storage.list(`configs/${slug}`,{limit:100});
    if(error||!Array.isArray(data))throw error||new Error('Invalid storage list');
    if(data.length===0)return;
    const paths=data.map((entry:any)=>{
      if(typeof entry?.name!=='string'||!/^[a-f0-9]{64}\.json$/.test(entry.name))
        throw new Error('Unexpected public config object');
      return `configs/${slug}/${entry.name}`;
    });
    const {error:removeError}=await storage.remove(paths);
    if(removeError)throw removeError;
  }
  const {data:stillPresent,error:listError}=await storage.list(`configs/${slug}`,{limit:1});
  if(listError||!Array.isArray(stillPresent)||stillPresent.length!==0)
    throw new Error('More config objects remain; reschedule purge');
}
Deno.serve(async(req:Request)=>{
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  if(!URL||!SERVICE_KEY||SECRET.length<32)return json({error:'Publisher not configured'},503);
  const sent=req.headers.get('x-givemitz-job-secret')||'';
  if(!equalSecret(sent,SECRET)&&!await fromClock(sent))return json({error:'Forbidden'},403);
  // R102: once an hour the same clock also wakes the clean-up function. It runs on its own and never delays or fails a publish.
  if(Deno.env.get('GIVEMITZ_HOUSEKEEPING_ENABLED')==='true'&&new Date().getUTCMinutes()===7){
    const job=fetch(`${URL}/functions/v1/housekeeping`,{method:'POST',headers:{'x-givemitz-job-secret':SECRET}}).then(r=>r.body?.cancel()).catch(()=>console.error('Housekeeping unreachable'));
    (globalThis as {EdgeRuntime?:{waitUntil(p:Promise<unknown>):void}}).EdgeRuntime?.waitUntil(job);
  }
  if(Number(req.headers.get('content-length')||0)>512)return json({error:'Unexpected request body'},413);
  const deadline=Date.now()+45_000;
  const api=createClient(URL,SERVICE_KEY,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:boundedFetch}});
  // Revocations are privacy-sensitive. Process them before ordinary refreshes,
  // so a broken snapshot claim cannot indefinitely prevent a takedown attempt.
  // A publisher may have started before cancellation and raced the first purge.
  // SQL requeues purges for 15 minutes so that subsequent invocations delete
  // any objects resurrected by an older publisher. This does NOT invalidate
  // third-party CDN caches instantly; do not claim a zero-second takedown SLA.
  const purge=await runClaimWaves(limit=>api.rpc('gm_claim_public_revocations',{p_limit:limit}),async job=>{
    if(!isUuid(job?.campaign_id)||!isUuid(job?.claim_token)||!isSlug(job?.slug))return false;
    let success=false;
    try{await purgePublicObjects(api,job.slug);success=true;}
    catch(e){console.error('Public takedown failed',e instanceof Error?e.name:'UNKNOWN');}
    const {data:ack,error:ackError}=await api.rpc('gm_complete_public_revocation',{
      p_campaign:job.campaign_id,p_claim:job.claim_token,p_success:success
    });
    if(ackError||ack!==true){console.error('Public takedown lease acknowledgment failed');return false;}
    return success;
  },10,deadline);
  const purgeStats={purge_claimed:purge.claimed,purged:purge.succeeded,purge_failed:purge.failed};
  if(purge.claimError)return json({error:'Public revocation unavailable',...purgeStats},503);
  // No ordinary publication before revocation claims have been processed.
  const publish=await runClaimWaves(limit=>api.rpc('gm_claim_public_snapshots',{p_limit:limit}),async job=>{
    if(!isUuid(job?.campaign_id)||!isUuid(job?.claim_token))return false;
    let ok=false,hash:string|null=null,generatedAt:string|null=null;
    try{
      const {data,error}=await api.rpc('gm_public_snapshot_payload',{p_campaign:job.campaign_id});
      if(error)throw error;
      if(!data||data.version!==1||!isSlug(data.slug)||!data.config||!data.totals||
         typeof data.generated_at!=='string'||!Number.isFinite(Date.parse(data.generated_at))||
         Date.parse(data.generated_at)>Date.now()+5000||Date.parse(data.generated_at)<Date.now()-300000)
        throw new Error('Invalid snapshot projection');
      // Deliberate allowlist: unrecognized DB fields NEVER go to a public object.
      const {cfg,live:stats}=curatedSnapshot(data);
      // A privileged projection must still match the leased campaign exactly.
      // If SQL/regression ever returns the wrong tenant, publish nothing.
      if(!isUuid(cfg.campaign_id)||cfg.campaign_id!==job.campaign_id)
        throw new Error('Snapshot campaign identity mismatch');
      // Exactly one service-only RPC per published campaign, never per viewer.
      // Do not publish a stale/default config when its module state is unknown.
      const {data:moduleData,error:moduleErr}=await api.rpc('gm_public_campaign_modules',
        {p_campaign:job.campaign_id});
      if(moduleErr||!moduleData||moduleData.version!==8||!moduleData.flags||
         typeof moduleData.flags!=='object'||Array.isArray(moduleData.flags))
        throw new Error('Campaign module projection unavailable');
      const allowed=['countdown','mission_cards','goal_progress',
        'group_leaderboard','approved_activity_feed','private_progress',
        'personal_levels','streaks','daily_surprise_button','random_raffle',
        'leader_change_alert','campaign_finish','big_screen_mode','share_buttons',
        'campaign_rules','campaign_notifications','prize_gallery','dynamic_mission_spotlight',
        'individual_leaderboard','raffle_tickets','team_challenges'];
      if(Object.keys(moduleData.flags).length!==allowed.length||
         !allowed.every(k=>typeof moduleData.flags[k]==='boolean'))
        throw new Error('Campaign module projection rejected');
      (cfg as typeof cfg & {modules:{version:number;flags:Record<string,boolean>}}).modules={
        version:8,flags:Object.fromEntries(allowed.map(k=>[k,moduleData.flags[k]]))};
      const {data:storyData,error:storyError}=await api.rpc('gm_public_campaign_story',{
        p_campaign:job.campaign_id
      });
      if(storyError||!storyData||storyData.version!==1||
         typeof storyData.rules!=='string'||storyData.rules.length>1800||
         !Array.isArray(storyData.announcements)||storyData.announcements.length>4||
         !Array.isArray(storyData.prizes)||storyData.prizes.length>8||
         !Array.isArray(storyData.spotlights)||storyData.spotlights.length>6)
        throw new Error('Campaign story projection rejected');
      const win=(x:any)=>x&&typeof x.starts_at==='string'&&typeof x.ends_at==='string'&&
        Number.isFinite(Date.parse(x.starts_at))&&Number.isFinite(Date.parse(x.ends_at))&&
        Date.parse(x.starts_at)<Date.parse(x.ends_at);
      if(!storyData.announcements.every((x:any)=>win(x)&&typeof x.text==='string'&&
           x.text.length<=220&&!/[<>]/.test(x.text))||
         !storyData.prizes.every((x:any)=>x&&typeof x.title==='string'&&
           typeof x.description==='string'&&x.title.length<=90&&x.description.length<=260&&
           !/[<>]/.test(x.title+x.description))||
         !storyData.spotlights.every((x:any)=>win(x)&&isUuid(x.mission_id)&&
           cfg.missions.some((m:any)=>m.id===x.mission_id)))
        throw new Error('Invalid public campaign story details');
      (cfg as typeof cfg & {story:unknown}).story={version:1,rules:storyData.rules,
        announcements:storyData.announcements.map((x:any)=>({text:x.text,starts_at:x.starts_at,ends_at:x.ends_at})),
        prizes:storyData.prizes.map((x:any)=>({title:x.title,description:x.description})),
        spotlights:storyData.spotlights.map((x:any)=>({mission_id:x.mission_id,
          starts_at:x.starts_at,ends_at:x.ends_at}))};
      const {data:v2Data,error:v2Error}=await api.rpc('gm_public_snapshot_payload_v2',{p_campaign:job.campaign_id});
      if(v2Error)throw v2Error;
      const v2=JSON.stringify(curatedSnapshotV2(v2Data,cfg,stats,moduleData.flags,(cfg as typeof cfg & {story:unknown}).story));
      if(new TextEncoder().encode(v2).byteLength>MAX_BYTES)throw new Error('V2 projection too large');
      const config=JSON.stringify(cfg);
      if(new TextEncoder().encode(config).byteLength>MAX_BYTES)throw new Error('Config too large');
      hash=await digest(config);
      if(job.config_hash!==hash){
        // 5-minute max-age, NOT 1 year: a public config can be withdrawn.
        const {error:configError}=await api.storage.from(BUCKET).upload(
          `configs/${data.slug}/${hash}.json`,new Blob([config],{type:'application/json'}),
          {contentType:'application/json',cacheControl:'300',upsert:false});
        // Previous publisher may have stored identical immutable content before losing its DB ack.
        if(configError&&String(configError.statusCode)!=='409')throw configError;
      }
      const live=JSON.stringify({...stats,config_hash:hash});
      const cacheSeconds=liveCacheSeconds(stats.campaign.end_at,stats.campaign.status);
      if(new TextEncoder().encode(live).byteLength>MAX_BYTES)throw new Error('Live projection too large');
      const {error:liveError}=await api.storage.from(BUCKET).upload(
        `snapshots/${data.slug}.json`,new Blob([live],{type:'application/json'}),
        {contentType:'application/json',cacheControl:cacheSeconds,upsert:true});
      if(liveError)throw liveError;
      const {error:v2UploadError}=await api.storage.from(BUCKET).upload(
        `snapshots-v2/${data.slug}.json`,new Blob([v2],{type:'application/json'}),
        {contentType:'application/json',cacheControl:cacheSeconds,upsert:true});
      if(v2UploadError)throw v2UploadError;
      generatedAt=data.generated_at;
      ok=true;
    }catch(e){
      console.error('Snapshot publish failed',e instanceof Error?e.name:'UNKNOWN');
    }
    const {data:ack,error:ackError}=await api.rpc('gm_complete_public_snapshot',{
      p_campaign:job.campaign_id,p_claim:job.claim_token,p_success:ok,p_config_hash:hash,p_generated_at:generatedAt
    });
    if(ackError||ack!==true){console.error('Snapshot lease completion failed');return false;}
    return ok;
  },PUBLISH_MAX_JOBS,deadline,Date.now,PUBLISH_MAX_PARALLEL);
  // ws-city (R67): one public JSON per city campaign (cities/<slug>.json) + a small badge per unit campaign (city-badges/<id>.json),
  // same bucket, after every campaign snapshot. Off unless GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1 (set after R67 is applied and accepted).
  // gm_r67_claim_city_snapshots throttles (90 s after a publish, 15 min heartbeat); the payload folds the unit counters first.
  const cityOn=Deno.env.get('GIVEMITZ_CITY_SNAPSHOTS_ENABLED')==='1';
  const cityMod:any=cityOn&&Date.now()<deadline?await import('../_shared/city.mjs').catch(()=>null):null;
  const {curatedCitySnapshot,badgeOps,CITY_MAX_BYTES}=cityMod??{};
  const city=cityMod?await runClaimWaves(async limit=>{
    const r=await api.rpc('gm_r67_claim_city_snapshots',{p_limit:limit});
    return (r.error as {code?:string}|null)?.code==='PGRST202'?{data:[],error:null}:r;
  },async job=>{
    if(!isUuid(job?.city_id)||!isUuid(job?.claim_token)||typeof job?.slug!=='string'||!/^city-[a-z0-9]{10}$/.test(job.slug))return false;
    let ok=false,generatedAt:string|null=null;const done:{campaign_id:string;version:number}[]=[];
    try{
      const {data,error}=await api.rpc('gm_r67_city_snapshot_payload',{p_city:job.city_id,p_claim:job.claim_token});
      if(error)throw error;
      const pub=curatedCitySnapshot(data,job.slug);
      const body=JSON.stringify(pub);
      if(new TextEncoder().encode(body).byteLength>CITY_MAX_BYTES)throw new Error('City projection too large');
      const {error:upErr}=await api.storage.from(BUCKET).upload(`cities/${job.slug}.json`,new Blob([body],{type:'application/json'}),
        {contentType:'application/json',cacheControl:pub.city.phase==='RUNNING'?'60':'300',upsert:true});
      if(upErr)throw upErr;
      for(const b of badgeOps(data,pub)){
        const path=`city-badges/${b.campaign_id}.json`;
        const {error:bErr}=b.op==='put'
          ?await api.storage.from(BUCKET).upload(path,new Blob([JSON.stringify(b.body)],{type:'application/json'}),{contentType:'application/json',cacheControl:'300',upsert:true})
          :await api.storage.from(BUCKET).remove([path]);
        if(!bErr)done.push({campaign_id:b.campaign_id,version:b.version});
      }
      generatedAt=pub.generated_at;ok=true;
    }catch(e){console.error('City snapshot publish failed',e instanceof Error?e.name:'UNKNOWN');}
    const {data:ack,error:ackError}=await api.rpc('gm_r67_complete_city_snapshot',{p_city:job.city_id,p_claim:job.claim_token,p_success:ok,p_generated_at:generatedAt,p_badges:done});
    if(ackError||ack!==true){console.error('City snapshot lease completion failed');return false;}
    return ok;
  },10,deadline):{claimed:0,succeeded:0,failed:0,claimError:false};
  const cityStats=cityOn?{city_claimed:city.claimed,city_published:city.succeeded,city_failed:city.failed,...(cityMod?{}:{city_error:'City module unavailable'})}:{};
  return json({claimed:publish.claimed,published:publish.succeeded,failed:publish.failed,...purgeStats,...cityStats,
    ...(publish.claimError?{error:'Publisher unavailable'}:{})},publish.claimError||publish.failed||purge.failed||(cityOn&&(!cityMod||city.failed||city.claimError))?503:200);
});
