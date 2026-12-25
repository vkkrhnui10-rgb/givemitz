// GiveMitz Live (R72): campaign-api routes for live quizzes. The rules are the app's own engine (live-quiz-engine.gen.mjs,
// generated from src/features/quiz/engine.ts), so states, points and views are the same code in the app and here.
// Fails closed: without candidates/r72_live_quiz_candidate.sql the RPCs are missing (PGRST202) -> 409 MODULE_LOCKED.
//
// Routes (action names):
//   owner/host  admin-live-list | -save | -archive | -duplicate | -start | -host | -act | -report | -media
//   participant participant-live-join | -state | -answer | -media
//   public      public-live-lookup | -screen | -teasers   (by game code / campaign; public data only, never answers)
// Realtime: when GIVEMITZ_QUIZ_RT_SECRET (the project's JWT secret) is set, joins return a short token for the PRIVATE
//   topic 'quiz:<run>' (claim quiz_run); without it, clients poll (the same stored public view).
// Media: Cloudflare Realtime SFU, only when GIVEMITZ_QUIZ_MEDIA_ENABLED=true and GIVEMITZ_CF_RT_APP_ID/SECRET are set.
//   Camera needs GIVEMITZ_QUIZ_VIDEO_ENABLED=true (premium, enforced HERE, not by hiding a button).
import * as E from './live-quiz-engine.gen.mjs';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=x=>typeof x==='string'&&UUID.test(x)?x.toLowerCase():null;
const isObj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const str=(x,max)=>typeof x==='string'&&x.length<=max&&!/[<>\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
const bad=(code='BAD_INPUT')=>{const e=new Error(code);e.liveInput=code;throw e;};
const ms=t=>t==null?null:typeof t==='number'?t:Date.parse(t);

// ---------------------------------------------------------------- input validation (shape; content problems are E.quizProblems)
const KINDS=['single','truefalse','multi'],POINTS=['standard','double','none'];
// A question's picture is only ever a file of THIS campaign on our own media origin (campaign-media uploads it; nothing else can be shown).
export function imageInput(x,media){
  if(!isObj(x)||!str(x.alt,120)||typeof x.url!=='string'||x.url.length>512||!media?.origin||!media.campaign)bad();
  const m=x.url.startsWith(media.origin+'/')?/^\/campaigns\/([0-9a-f-]{36})\/cover-([0-9a-f-]{36})\.png$/.exec(x.url.slice(media.origin.length)):null;
  if(!m||m[1]!==media.campaign||!id(m[2]))bad();
  return {url:x.url,alt:x.alt.trim()};
}
export function quizInput(x,media=null){
  if(!isObj(x))bad();
  if(!str(x.title,80)||!x.title.trim()||!str(x.description??'',300)||!str(x.cover_emoji??'🎯',8))bad();
  if(x.scheduled_at!=null&&!Number.isFinite(Date.parse(x.scheduled_at)))bad();
  if(!Array.isArray(x.questions)||x.questions.length<1||x.questions.length>E.LIMITS.questions)bad();
  const s=x.settings;
  if(!isObj(s))bad();
  const settings={...E.DEFAULT_SETTINGS};
  for(const [k,ok] of [['scoring',['speed','accuracy']],['competition',['solo','teams','none']],['teamScore',['sum','average']],['flow',['board_then_reveal','reveal_then_board']],['theme',E.THEMES.map(t=>t.id)]])
    {if(!ok.includes(s[k]))bad();settings[k]=s[k];}
  if(!int(s.boardEvery,1,20)||!int(s.autoAdvanceSec,0,60))bad();
  settings.boardEvery=s.boardEvery;settings.autoAdvanceSec=s.autoAdvanceSec;
  for(const k of ['shuffleOptions','streakBonus','lateJoin']){if(typeof s[k]!=='boolean')bad();settings[k]=s[k];}
  const c=s.campaign;
  if(!isObj(c)||typeof c.affects!=='boolean'||!int(c.participation,0,5000)||!int(c.ratePer100,0,100)||!int(c.perCorrect??0,0,5000)||!int(c.cap,1,5000)||!Array.isArray(c.winners)||c.winners.length<1||c.winners.length>10||(c.mode!==undefined&&c.mode!=='all'&&c.mode!=='winners')||!c.winners.every(w=>int(w,0,5000)))bad();
  settings.campaign={affects:c.affects,participation:c.participation,perCorrect:c.perCorrect??0,ratePer100:c.ratePer100,winners:[...c.winners],mode:c.mode==='winners'?'winners':'all',cap:c.cap};
  const questions=x.questions.map(q=>{
    if(!isObj(q)||!str(q.id,40)||!/^[A-Za-z0-9_-]{1,40}$/.test(q.id)||!KINDS.includes(q.kind)||!str(q.text,E.LIMITS.question)||!POINTS.includes(q.points)||!int(q.timeSec,E.LIMITS.minTime,E.LIMITS.maxTime))bad();
    if(!Array.isArray(q.options)||q.options.length<E.LIMITS.minOptions||q.options.length>E.LIMITS.maxOptions)bad();
    const options=q.options.map(o=>{if(!isObj(o)||!/^o[0-9]{1,2}$/.test(o.id)||!str(o.text,E.LIMITS.option))bad();return {id:o.id,text:o.text};});
    if(new Set(options.map(o=>o.id)).size!==options.length)bad();
    if(!Array.isArray(q.correct)||q.correct.length>6||!q.correct.every(c=>options.some(o=>o.id===c)))bad();
    if(q.explanation!=null&&!str(q.explanation,E.LIMITS.explanation))bad();
    if(q.emoji!=null&&!str(q.emoji,8))bad();
    return {id:q.id,kind:q.kind,text:q.text,options,correct:[...new Set(q.correct)],timeSec:q.timeSec,points:q.points,...(q.explanation?{explanation:q.explanation}:{}),...(q.emoji?{emoji:q.emoji}:{}),...(q.image!=null?{image:imageInput(q.image,media)}:{})};
  });
  if(new Set(questions.map(q=>q.id)).size!==questions.length)bad();
  return {...(id(x.id)?{id:id(x.id),version:int(x.version,1,1e9)?x.version:bad()}:{}),title:x.title.trim(),description:(x.description??'').trim(),cover_emoji:x.cover_emoji||'🎯',scheduled_at:x.scheduled_at??null,settings,questions};
}
const quizOut=z=>({id:z.id,campaignId:z.campaign_id,title:z.title,description:z.description,coverEmoji:z.cover_emoji,scheduledAt:z.scheduled_at,settings:z.settings,questions:z.questions,version:z.version,updatedAt:z.updated_at});

// ---------------------------------------------------------------- run rows → engine objects
export function runOf(row,players){
  return {id:row.id,quizId:row.quiz_id,campaignId:row.campaign_id,title:row.title,practice:row.practice,code:row.code,settings:row.settings,questions:row.questions,
    state:row.state,version:Number(row.version),q:row.q,openedAt:ms(row.opened_at),endsAt:ms(row.ends_at),pausedFrom:row.paused_from,pausedRemainingMs:row.paused_remaining_ms,
    locked:row.locked,stateAt:ms(row.state_at),players:(players??[]).map(p=>({id:p.id,name:p.name,avatar:p.avatar,teamId:p.teamId??null,joinedAt:0,removed:!!p.removed})),
    answers:[],awardedAt:ms(row.awarded_at),host:isObj(row.host)&&row.host.name?row.host:{name:'המנחה',avatar:'star.4.1'},media:isObj(row.media)?row.media:{mode:'none',live:false,micOn:false},
    // R76 columns. Before R76 is applied they do not exist: every answer counts as already shown (Space opens the question at once)
    shown:row.shown===undefined?99:Number(row.shown),fx:isObj(row.fx)?row.fx:undefined,r76:row.shown!==undefined};
}
const ranked=rows=>E.rankRows((rows??[]).map(r=>({...r,streak:0})));
function aggOf(load,run,before,dist){
  const live=run.players.filter(p=>!p.removed);
  return {standings:ranked(load.standings),before:before?ranked(before):null,dist:dist??null,players:live.length,lobby:live.slice(-E.LOBBY_SAMPLE).map(p=>({name:p.name,avatar:p.avatar})),answeredNow:Number(load.answered_now??0)};
}
/** The stored public view is computed at commit time; reads only refresh the clock, the head count and the lobby sample. */
function freshPublic(pub,{now,players,lobby,answered}){
  if(!isObj(pub))return null;
  const v={...pub,serverNow:now};
  if(Number.isFinite(players))v.players=players;
  if(v.state==='LOBBY'&&Array.isArray(lobby))v.lobby=lobby;
  // R104: who answered so far (the stored view was written when the question opened)
  if(v.state==='QUESTION_OPEN'&&isObj(answered)&&Array.isArray(answered.recent))v.answered={n:Number(answered.n)||0,recent:answered.recent};
  if(v.state==='QUESTION_OPEN'&&v.endsAt!=null&&now>=v.endsAt){v.state='QUESTION_LOCKED';v.endsAt=null;}
  return v;
}

// ---------------------------------------------------------------- errors
async function call(ctx,name,args){
  const {data,error}=await ctx.rpc(name,args);
  if(!error)return {data};
  const m=String(error.message??''),c=error.code;
  const r=(code,st)=>({response:ctx.respond({code},st)});
  if(c==='PGRST202')return r('MODULE_LOCKED',409);
  if(c==='42501')return r(/Removed/.test(m)?'REMOVED':/Not player/.test(m)?'NOT_PLAYER':'FORBIDDEN',403);
  if(c==='P0002')return r('NOT_FOUND',404);
  if(c==='40001'||c==='GM409')return r('VERSION',409);
  if(c==='23505')return r('ALREADY_RUNNING',409);
  if(c==='22023')return r('BAD_INPUT',400);
  if(c==='23514')return r(/Closed/.test(m)?'CLOSED':/Locked/.test(m)?'LOCKED':/Late/.test(m)?'LATE':/Ended/.test(m)?'ENDED':/Quota/.test(m)?'QUOTA':/not active/.test(m)?'CAMPAIGN_INACTIVE':'BAD_STATE',409);
  throw error;
}

// ---------------------------------------------------------------- realtime token (HS256, 15 minutes, one run, no account)
// M2 (finish 2): the token is NOT an account token. Its role is the database role gm_quiz_rt (no privileges except the quiz
// Realtime policies, candidate R90), its audience is gm-quiz, and its subject is a random id made for this token only, never
// the user's or the participant's id. It lives 15 minutes; the page asks for a new one before that (startSync renew).
// campaign-api and campaign-workspace refuse any token with these claims before they look up a user.
export const QUIZ_RT_ROLE='gm_quiz_rt',QUIZ_RT_AUD='gm-quiz',QUIZ_RT_TTL=15*60;
const b64u=buf=>btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const b64uStr=s=>b64u(new TextEncoder().encode(s));
const hmac=async(secret,text)=>{
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return b64u(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode(text)));
};
export async function channelFor(env,runId,role){
  const secret=env('GIVEMITZ_QUIZ_RT_SECRET'),url=env('SUPABASE_URL'),key=env('GIVEMITZ_PUBLISHABLE_KEY')||env('SUPABASE_ANON_KEY');
  if(!secret||!url||!key||!['host','player','screen'].includes(role))return null;
  const now=Math.floor(Date.now()/1000),exp=now+QUIZ_RT_TTL;
  const head=b64uStr(JSON.stringify({alg:'HS256',typ:'JWT'})),body=b64uStr(JSON.stringify({role:QUIZ_RT_ROLE,aud:QUIZ_RT_AUD,sub:crypto.randomUUID(),quiz_run:runId,quiz_role:role,iat:now,exp}));
  const sig=await hmac(secret,`${head}.${body}`);
  // rx: the reactions topic (R76). Players may only send there; the host and the screen may only listen.
  return {topic:`quiz:${runId}`,rx:`quizrx:${runId}`,token:`${head}.${body}.${sig}`,url:url.replace(/^http/,'ws')+'/realtime/v1',key,expiresAt:exp*1000};
}
/** True for a quiz Realtime token (any of its marks). Server auth helpers refuse these before looking up a user. */
export function isQuizToken(token){
  try{const p=String(token).split('.');if(p.length!==3)return false;const c=JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')));
    return c!==null&&typeof c==='object'&&(c.quiz_run!==undefined||c.quiz_role!==undefined||c.role===QUIZ_RT_ROLE||c.aud===QUIZ_RT_AUD||(Array.isArray(c.aud)&&c.aud.includes(QUIZ_RT_AUD)));}
  catch{return false;}
}
// M1 (finish 2): a listener's SFU session is bound to (live run, participant). listen returns a signed handle; answer and close
// need it, after the database says this participant still plays this run. Without the secret there is no handle: media is off.
export async function mediaHandle(env,run,profile,session){
  const secret=env('GIVEMITZ_QUIZ_RT_SECRET');if(!secret)return null;
  return hmac(secret,`quiz-media|${run}|${profile}|${session}`);
}
// F-01: names on the big screen are for the room the host is in. The host's own link carries this key; whoever only has (or guessed)
// the six digits sees the same quiz with the drawn characters and no names. Nothing is stored: the key is computed from the run.
export async function screenKey(env,run){
  const secret=env('GIVEMITZ_QUIZ_RT_SECRET')||env('SUPABASE_SERVICE_ROLE_KEY');if(!secret)return null;
  return (await hmac(secret,`quiz-screen|${run}`)).slice(0,24);
}
const unnamed=l=>Array.isArray(l)?l.map(p=>({...p,name:''})):l;
export function withoutNames(v){
  return v&&{...v,namesHidden:true,lobby:unnamed(v.lobby),board:unnamed(v.board),all:undefined,...(v.answered?{answered:{...v.answered,recent:unnamed(v.answered.recent)}}:{}),...(v.reactions?{reactions:unnamed(v.reactions)}:{})};
}
const sameText=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};

// ---------------------------------------------------------------- Cloudflare Realtime SFU (server side only)
const CF='https://rtc.live.cloudflare.com/v1/apps/';
function sfu(env,fetchImpl=fetch){
  const app=env('GIVEMITZ_CF_RT_APP_ID'),secret=env('GIVEMITZ_CF_RT_APP_SECRET');
  if(env('GIVEMITZ_QUIZ_MEDIA_ENABLED')!=='true'||!app||!secret)return null;
  const req=async(path,method,body)=>{
    const r=await fetchImpl(CF+app+path,{method,headers:{authorization:`Bearer ${secret}`,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
    const j=await r.json().catch(()=>null);
    if(!r.ok||!j||j.errorCode)throw new Error('SFU '+(j?.errorCode??r.status));
    return j;
  };
  return {
    newSession:async(offerSdp)=>req('/sessions/new','POST',offerSdp?{sessionDescription:{type:'offer',sdp:offerSdp}}:undefined),
    tracks:async(session,body)=>req(`/sessions/${encodeURIComponent(session)}/tracks/new`,'POST',body),
    renegotiate:async(session,sdp)=>req(`/sessions/${encodeURIComponent(session)}/renegotiate`,'PUT',{sessionDescription:{type:'answer',sdp}}),
    close:async(session,mids)=>req(`/sessions/${encodeURIComponent(session)}/tracks/close`,'PUT',{tracks:mids.map(mid=>({mid})),force:false}),
  };
}
const sdpOk=s=>typeof s==='string'&&s.length>20&&s.length<20000&&s.startsWith('v=0');

// ---------------------------------------------------------------- owner / host
/** The phone line callers dial (R103). Null until the owner of the system connected one: then no screen mentions a phone. */
export const phoneLine=env=>{const n=env('GIVEMITZ_PHONE_NUMBER');return env('GIVEMITZ_PHONE_ENABLED')==='true'&&typeof n==='string'&&/^[0-9*+-]{3,20}$/.test(n)?n:null;};
/** Set/read a campaign's phone switch. Null when there is no line or R103 is not applied. */
async function phoneOf(ctx,userId,cid,enabled=null){
  const number=phoneLine(ctx.env);if(!number)return null;
  const {data,error}=await ctx.rpc('gm_r103_phone_setting',{p_user:userId,p_campaign:cid,p_enabled:enabled});
  if(error){if(error.code==='PGRST202')return null;throw error;}
  return {number,enabled:data?.enabled===true,callers:Number(data?.callers??0)};
}
export async function adminLiveRoute(b,userId,ctx){
  if(typeof b.action!=='string'||!b.action.startsWith('admin-live-'))return null;
  const cid=id(b.campaign_id);
  if(!cid)return ctx.respond({code:'BAD_INPUT'},400);
  try{
    switch(b.action){
      case 'admin-live-list':{
        const {data,response}=await call(ctx,'gm_r72_quiz_list',{p_user:userId,p_campaign:cid});if(response)return response;
        return ctx.respond({quizzes:(data.quizzes??[]).map(quizOut),runs:(data.runs??[]).map(r=>({runId:r.run_id,quizId:r.quiz_id,title:r.title,code:r.code,state:r.state,practice:r.practice,createdAt:r.created_at,players:Number(r.players)})),phone:await phoneOf(ctx,userId,cid)},200);
      }
      case 'admin-live-phone':{
        if(typeof b.enabled!=='boolean')bad();
        const phone=await phoneOf(ctx,userId,cid,b.enabled);
        return phone?ctx.respond({phone},200):ctx.respond({code:'MODULE_LOCKED'},409);
      }
      case 'admin-live-save':{
        const q=quizInput(b.quiz,{origin:ctx.env('GIVEMITZ_R2_PUBLIC_ORIGIN'),campaign:cid});
        const {data,response}=await call(ctx,'gm_r72_quiz_save',{p_user:userId,p_campaign:cid,p_quiz:q});if(response)return response;
        return ctx.respond(quizOut(data),200);
      }
      case 'admin-live-archive':{
        const z=id(b.quiz_id);if(!z)bad();
        const {response}=await call(ctx,'gm_r72_quiz_archive',{p_user:userId,p_campaign:cid,p_quiz:z});if(response)return response;
        return ctx.respond({ok:true},200);
      }
      case 'admin-live-duplicate':{
        const z=id(b.quiz_id);if(!z)bad();
        const g=await call(ctx,'gm_r72_quiz_get',{p_user:userId,p_campaign:cid,p_quiz:z});if(g.response)return g.response;
        const src=quizOut(g.data);
        const copy=quizInput({title:(src.title+' (עותק)').slice(0,80),description:src.description,cover_emoji:src.coverEmoji,scheduled_at:null,settings:src.settings,questions:src.questions},{origin:ctx.env('GIVEMITZ_R2_PUBLIC_ORIGIN'),campaign:cid});
        const {data,response}=await call(ctx,'gm_r72_quiz_save',{p_user:userId,p_campaign:cid,p_quiz:copy});if(response)return response;
        return ctx.respond(quizOut(data),200);
      }
      case 'admin-live-start':{
        const z=id(b.quiz_id);if(!z||typeof b.practice!=='boolean')bad();
        const g=await call(ctx,'gm_r72_quiz_get',{p_user:userId,p_campaign:cid,p_quiz:z});if(g.response)return g.response;
        const quiz=quizOut(g.data);
        const probs=E.quizProblems(quiz);
        if(probs.length)return ctx.respond({code:'INVALID_QUIZ',problems:probs.slice(0,5)},409);
        const runSeed=crypto.randomUUID(); // the shuffle seed; the run id itself is made by the database
        const host={name:str(b.host_name,40)&&b.host_name.trim()?b.host_name.trim():'המנחה',avatar:typeof b.host_avatar==='string'&&/^[a-z]{3,8}\.[0-7]\.[0-7]$/.test(b.host_avatar)?b.host_avatar:'star.4.1'};
        const phone=await phoneOf(ctx,userId,cid);if(phone?.enabled)host.phone=phone.number; // the lobby shows it beside the code
        const {data,response}=await call(ctx,'gm_r72_run_start',{p_user:userId,p_campaign:cid,p_quiz:z,p_quiz_version:quiz.version,p_practice:b.practice,
          p_questions:E.freezeQuestions(quiz,runSeed),p_settings:quiz.settings,p_host:host});
        if(response)return response;
        // the first public view (lobby) is stored right away, so players see the room before any host action
        const run=id(data.run_id);
        const l=await call(ctx,'gm_r72_host_load',{p_user:userId,p_campaign:cid,p_run:run});if(l.response)return l.response;
        const r=runOf(l.data.run,l.data.players);
        await call(ctx,'gm_r72_commit',{p_user:userId,p_campaign:cid,p_run:run,p_expected:r.version,p_request:crypto.randomUUID(),p_core:core(r),p_effect:{},p_public:E.publicView(r,l.data.now,aggOf(l.data,r,null,null))});
        return ctx.respond({runId:run,code:data.code},200);
      }
      case 'admin-live-host':{
        const run=id(b.run_id);if(!run)bad();
        const l=await call(ctx,'gm_r72_host_load',{p_user:userId,p_campaign:cid,p_run:run});if(l.response)return l.response;
        const r=runOf(l.data.run,l.data.players);
        let dist=null; // the split of the answers is part of the reveal: without it the host reads "0 of 0"
        if(r.state==='ANSWER_REVEAL'){const d=await call(ctx,'gm_r72_distribution',{p_run:run,p_q:r.q});if(d.response)return d.response;dist=d.data;}
        return ctx.respond({view:E.hostView(r,l.data.now,aggOf(l.data,r,null,dist)),channel:await channelFor(ctx.env,run,'host'),screenKey:await screenKey(ctx.env,run)},200);
      }
      case 'admin-live-act':return await act(b,userId,cid,ctx);
      case 'admin-live-report':{
        const run=id(b.run_id);if(!run)bad();
        const {data,response}=await call(ctx,'gm_r72_report',{p_user:userId,p_campaign:cid,p_run:run});if(response)return response;
        const r=runOf(data.run,[]);
        return ctx.respond(E.reportFrom(r,ranked(data.standings),data.dist,data.run.awarded_at?Object.fromEntries(Object.entries(data.awards??{}).map(([k,v])=>[k,Number(v)])):null),200);
      }
      case 'admin-live-media':return await hostMedia(b,userId,cid,ctx);
      default:return null;
    }
  }catch(e){
    if(e?.liveInput)return ctx.respond({code:e.liveInput},400);
    throw e;
  }
}
const core=r=>({state:r.state,q:r.q,opened_at:r.openedAt,ends_at:r.endsAt,paused_from:r.pausedFrom,paused_remaining_ms:r.pausedRemainingMs,locked:r.locked,media:r.media,
  ...(r.r76?{shown:Math.min(Math.max(r.shown??0,0),10),...(r.fx?{fx:r.fx}:{})}:{})});

const ACTIONS=['start','next','close','extend','pause','resume','void','lock','end','cancel','kick','media','fx'];
function actionInput(a){
  if(!isObj(a)||!ACTIONS.includes(a.t))bad();
  switch(a.t){
    case 'extend':return int(a.sec,5,60)?{t:'extend',sec:a.sec}:bad();
    case 'lock':return typeof a.locked==='boolean'?{t:'lock',locked:a.locked}:bad();
    case 'kick':return id(a.playerId)?{t:'kick',playerId:id(a.playerId)}:bad();
    case 'media':return ['mic','camera','none'].includes(a.mode)&&typeof a.live==='boolean'&&typeof a.micOn==='boolean'?{t:'media',mode:a.mode,live:a.live,micOn:a.micOn}:bad();
    case 'fx':return E.FX.includes(a.k)?{t:'fx',k:a.k}:bad();
    default:return {t:a.t};
  }
}
async function act(b,userId,cid,ctx){
  const run=id(b.run_id),req=id(b.request_id);
  if(!run||!req||!int(b.expected,1,Number.MAX_SAFE_INTEGER))bad();
  const a=actionInput(b.a);
  if(a.t==='media'&&a.mode==='camera'&&ctx.env('GIVEMITZ_QUIZ_VIDEO_ENABLED')!=='true')return ctx.respond({code:'VIDEO_NOT_INCLUDED'},403);
  const l=await call(ctx,'gm_r72_host_load',{p_user:userId,p_campaign:cid,p_run:run});if(l.response)return l.response;
  const r0=runOf(l.data.run,l.data.players),now=Number(l.data.now);
  if(a.t==='fx'&&!r0.r76)return ctx.respond({code:'NOT_SUPPORTED'},409);   // sound effects need R76
  if(l.data.run.last_request===req)return ctx.respond(E.hostView(r0,now,aggOf(l.data,r0,null,null)),200); // the same tap again
  if(r0.version!==b.expected)return ctx.respond({code:'VERSION'},409);
  let r;
  try{r=E.reduce(r0,a,now);}catch(e){if(e instanceof E.QuizRuleError)return ctx.respond({code:e.code==='ENDED'?'ENDED':'BAD_STATE',message:e.message},409);throw e;}
  // aggregates for the new public view: standings now (and before this question, for "climbed"), the answer split at reveal/board
  const st=E.effectiveState(r,now);
  const needBoard=['LEADERBOARD','PODIUM','COMPLETED'].includes(st);
  const needDist=['ANSWER_REVEAL','LEADERBOARD','QUESTION_LOCKED'].includes(st);
  let standings=l.data.standings,before=null,dist=null;
  // a void zeroes the current question's points (in SQL, in the same commit); answers exist only up to this question,
  // so the standings without it are exactly the standings before it
  if(a.t==='void'){const s=await call(ctx,'gm_r72_standings',{p_run:run,p_before:r.q});if(s.response)return s.response;standings=s.data;}
  if(needBoard&&r.q>0){const s=await call(ctx,'gm_r72_standings',{p_run:run,p_before:r.q});if(s.response)return s.response;before=s.data;}
  if(needDist){const d=await call(ctx,'gm_r72_distribution',{p_run:run,p_q:r.q});if(d.response)return d.response;dist=d.data;}
  const effect={};
  if(a.t==='kick'){effect.kick=a.playerId;}
  if(a.t==='void'){effect.void=true;}
  const agg=aggOf({...l.data,standings},r,before,dist);
  if(st==='COMPLETED'&&!r.practice&&r.settings.campaign.affects){
    effect.awards=agg.standings.map(s=>({profile_id:s.playerId,points:E.campaignAward(r.settings.campaign,s,r.practice)})).filter(x=>x.points>0);
  }
  const pub=E.publicView(r,now,agg);
  const c=await call(ctx,'gm_r72_commit',{p_user:userId,p_campaign:cid,p_run:run,p_expected:r0.version,p_request:req,p_core:core(r),p_effect:effect,p_public:pub});
  if(c.response)return c.response;
  const done={...r,version:Number(c.data)};
  return ctx.respond(E.hostView(done,now,agg),200);
}

async function hostMedia(b,userId,cid,ctx){
  const run=id(b.run_id);if(!run)bad();
  const cf=sfu(ctx.env,ctx.fetch);
  if(b.op==='stop'){const {response}=await call(ctx,'gm_r72_media_set',{p_user:userId,p_campaign:cid,p_run:run,p_session:null,p_tracks:null});return response??ctx.respond({ok:true},200);}
  if(!cf)return ctx.respond({code:'MEDIA_OFF'},409);
  if(b.op!=='publish'||!sdpOk(b.offer)||!Array.isArray(b.tracks)||b.tracks.length<1||b.tracks.length>2)bad();
  const tracks=b.tracks.map(t=>{if(!isObj(t)||!str(t.mid,10)||!['audio','video'].includes(t.kind))bad();return {mid:t.mid,kind:t.kind};});
  if(tracks.some(t=>t.kind==='video')&&ctx.env('GIVEMITZ_QUIZ_VIDEO_ENABLED')!=='true')return ctx.respond({code:'VIDEO_NOT_INCLUDED'},403);
  // only the run's host may publish (access check inside the SQL), and only into this run's session
  const chk=await call(ctx,'gm_r72_host_load',{p_user:userId,p_campaign:cid,p_run:run});if(chk.response)return chk.response;
  const s=await cf.newSession();
  const names=tracks.map(t=>({location:'local',mid:t.mid,trackName:`${t.kind}-${run.slice(0,8)}`}));
  const t=await cf.tracks(s.sessionId,{sessionDescription:{type:'offer',sdp:b.offer},tracks:names});
  const set=await call(ctx,'gm_r72_media_set',{p_user:userId,p_campaign:cid,p_run:run,p_session:s.sessionId,p_tracks:names.map((n,i)=>({trackName:n.trackName,kind:tracks[i].kind}))});
  if(set.response)return set.response;
  return ctx.respond({answer:t.sessionDescription?.sdp},200);
}

// ---------------------------------------------------------------- participant
export async function participantLiveRoute(b,ctx){
  if(typeof b.action!=='string'||!b.action.startsWith('participant-live-'))return null;
  const c=id(b.campaign_id),cr=id(b.run_id),p=id(b.profile_id),run=id(b.live_run_id);
  if(!c||!cr||!p||!run||typeof b.device_token!=='string'||!/^[0-9a-f]{64}$/i.test(b.device_token))return ctx.respond({code:'BAD_INPUT'},400);
  const who={p_campaign:c,p_campaign_run:cr,p_profile:p,p_cred:await ctx.tokenHash(b.device_token)};
  try{
    switch(b.action){
      case 'participant-live-join':{
        if(typeof b.avatar!=='string'||!/^[a-z]{3,8}\.[0-7]\.[0-7]$/.test(b.avatar))bad();
        const {data,response}=await call(ctx,'gm_r72_join',{...who,p_run:run,p_avatar:b.avatar});if(response)return response;
        return ctx.respond({...playerState(data),channel:await channelFor(ctx.env,run,'player')},200);
      }
      case 'participant-live-state':{
        const {data,response}=await call(ctx,'gm_r72_state',{...who,p_run:run});if(response)return response;
        // renew: a joined player asks for a fresh 15-minute channel token before the old one ends
        if(b.renew===true){
          if(!data?.me?.player||data.me.player.removed)return ctx.respond({code:'NOT_PLAYER'},403);
          return ctx.respond({...playerState(data),channel:await channelFor(ctx.env,run,'player')},200);
        }
        return ctx.respond(playerState(data),200);
      }
      case 'participant-live-answer':{
        if(!int(b.q,0,59)||!Array.isArray(b.choice)||b.choice.length<1||b.choice.length>6||!b.choice.every(x=>typeof x==='string'&&/^o[0-9]{1,2}$/.test(x)))bad();
        const {response}=await call(ctx,'gm_r72_answer',{...who,p_run:run,p_q:b.q,p_choice:b.choice});if(response)return response;
        return ctx.respond({accepted:true},200);   // never says right or wrong before the reveal
      }
      case 'participant-live-media':{
        const cf=sfu(ctx.env,ctx.fetch);if(!cf)return ctx.respond({code:'MEDIA_OFF'},409);
        if(b.op==='listen'){
          const {data,response}=await call(ctx,'gm_r72_media_get',{...who,p_run:run});if(response)return response;
          if(!data)return ctx.respond({code:'HOST_NOT_LIVE'},409);
          const want=data.tracks.filter(t=>t.kind==='audio'||(b.video===true&&t.kind==='video'));
          const s=await cf.newSession();
          const t=await cf.tracks(s.sessionId,{tracks:want.map(x=>({location:'remote',sessionId:data.host_session,trackName:x.trackName}))});
          const mids={};for(const [i,x] of (t.tracks??[]).entries())if(want[i])mids[want[i].kind]=x.mid;
          const handle=await mediaHandle(ctx.env,run,p,s.sessionId);if(!handle)return ctx.respond({code:'MEDIA_OFF'},409);
          return ctx.respond({sessionId:s.sessionId,handle,offer:t.requiresImmediateRenegotiation?t.sessionDescription?.sdp:null,mids},200);
        }
        if(b.op==='answer'||b.op==='close'){
          if(!str(b.session,200)||!str(b.handle,100))bad();
          if(b.op==='answer'&&!sdpOk(b.answer))bad();
          if(b.op==='close'&&(!Array.isArray(b.mids)||b.mids.length<1||b.mids.length>4||!b.mids.every(m=>str(m,10))))bad();
          // M1: the caller still plays this run (credential checked in the database) and the session is the one made for them
          const {data,response}=await call(ctx,'gm_r72_media_get',{...who,p_run:run});if(response)return response;
          if(!data)return ctx.respond({code:'HOST_NOT_LIVE'},409);
          const want=await mediaHandle(ctx.env,run,p,b.session);
          if(!want||!sameText(want,b.handle))return ctx.respond({code:'FORBIDDEN'},403);
          if(b.op==='answer')await cf.renegotiate(b.session,b.answer);else await cf.close(b.session,b.mids);
          return ctx.respond({ok:true},200);
        }
        bad();
      }
      default:return null;
    }
  }catch(e){
    if(e?.liveInput)return ctx.respond({code:e.liveInput},400);
    throw e;
  }
}
export function playerState(d){
  const now=Number(d.now);
  const view=freshPublic(d.public,{now,players:Number(d.players),lobby:d.lobby});
  if(!view)return {view:null,me:null};
  // the participant's own numbers, through the same engine code as the demo
  return {view,me:meFrom(view,d.me??{},now)};
}
/** MyView from gm_r72_me without the frozen questions (the view carries what the player may know). */
function meFrom(view,m,now){
  const st=view.state, q=view.question?.index??0;
  if(!m.player)return {joined:false,removed:false,name:'',avatar:'',score:0,rank:null,answeredCurrent:null,last:null,streak:0,achievements:[],award:null,correctCount:0};
  const answers=Array.isArray(m.answers)?m.answers:[];
  const cur=answers.find(a=>a.q===q);
  const revealed=['ANSWER_REVEAL','LEADERBOARD','PODIUM','COMPLETED'].includes(st)||(st==='QUESTION_INTRO'&&q>0);
  const lastQ=st==='QUESTION_INTRO'?q-1:q;
  const last=revealed?answers.find(a=>a.q===lastQ):undefined;
  const done=st==='PODIUM'||st==='COMPLETED';
  const s=m.standing;
  let streak=0;for(let i=revealed?q:q-1;i>=0;i--){const a=answers.find(x=>x.q===i);if(a?.correct)streak++;else break;}
  return {joined:true,removed:!!m.player.removed,name:m.player.name,avatar:m.player.avatar,
    score:(s?Number(s.score):0)-(revealed?0:cur?.points??0),
    rank:view.competition!=='none'&&(done||st==='LEADERBOARD'||st==='ANSWER_REVEAL')?Number(m.rank):null,
    answeredCurrent:cur?cur.choice:null,last:last?{correct:last.correct,points:last.points}:revealed&&lastQ>=0?{correct:false,points:0}:null,
    streak,// after the last question the view has no question: the quiz is as long as the last one this player answered, so somebody
    // who came in the middle is not told they answered everything
    achievements:done?achievementsLite(answers,view.question?.total??answers.reduce((n,a)=>Math.max(n,a.q+1),0)):[],award:done?(m.award??null):null,correctCount:(s?Number(s.correct):0)-(revealed||!cur?.correct?0:1)}; // R105: like the score, without the open question
}
function achievementsLite(answers,total){
  const out=[];let best=0,cur=0;
  for(let i=0;i<total;i++){const a=answers.find(x=>x.q===i);if(a?.correct){cur++;best=Math.max(best,cur);}else cur=0;}
  if(total&&answers.length>=total)out.push('🎯 השתתפות מלאה: ענית על כל השאלות');
  if(best>=3)out.push(`🔥 רצף של ${best} תשובות נכונות`);
  if(answers.length&&answers.every(a=>a.correct))out.push('🌟 בלי טעות אחת');
  if(!out.length&&answers.length)out.push('💪 השתתפת ונתת את כל הכוח');
  return out;
}

// ---------------------------------------------------------------- public (by code / campaign)
export async function publicLiveRoute(b,ctx){
  if(typeof b.action!=='string'||!b.action.startsWith('public-live-'))return null;
  switch(b.action){
    case 'public-live-lookup':case 'public-live-screen':{
      if(typeof b.code!=='string'||!/^[1-8][0-9]{5}$/.test(b.code))return ctx.respond({code:'NOT_FOUND'},404);
      const {data,response}=await call(ctx,'gm_r72_public',{p_code:b.code});if(response)return response;
      if(!data)return ctx.respond({code:'NOT_FOUND'},404);
      if(b.action==='public-live-lookup')return ctx.respond({campaignId:data.campaign_id,slug:data.slug,runId:data.run_id,title:data.title,state:data.state,demo:false},200);
      const view=freshPublic(data.public,{now:Number(data.now),players:Number(data.players),lobby:data.lobby,answered:data.answered});
      // the projector: a listen-only token (state pushes + reactions); it can send nothing
      // the pushes carry the names too, so a screen without the host's key gets no channel and asks every few seconds
      const want=await screenKey(ctx.env,data.run_id);
      if(want&&!sameText(want,b.key))return ctx.respond({view:withoutNames(view),channel:null},200);
      return ctx.respond({view,channel:await channelFor(ctx.env,data.run_id,'screen')},200);
    }
    case 'public-live-teasers':{
      const c=id(b.campaign_id);if(!c)return ctx.respond({code:'BAD_INPUT'},400);
      const {data,response}=await call(ctx,'gm_r72_teasers',{p_campaign:c});if(response)return response;
      return ctx.respond((data??[]).map(t=>({quizId:t.quiz_id,title:t.title,coverEmoji:t.cover_emoji,scheduledAt:t.scheduled_at,live:t.live?{code:t.live.code,state:t.live.state,players:Number(t.live.players)}:null,lastResult:null})),200);
    }
    default:return null;
  }
}
