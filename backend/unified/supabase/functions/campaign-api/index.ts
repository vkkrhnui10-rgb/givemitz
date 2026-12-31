import {finalTicketEntries} from '../_shared/final-ticket-wallet.mjs';
import {accountRoute} from '../_shared/account.mjs';
import {participantView,purchaseReceipt} from '../_shared/reward-shop.mjs';
// ws-boxes (R56): surprise boxes routes (participant-box*, admin-box*)
import {participantBoxRoute,adminBoxRoute} from '../_shared/surprise-boxes.mjs';
// GiveMitz Live (R72): live quizzes (admin-live-*, participant-live-*, public-live-*)
import {adminLiveRoute,participantLiveRoute,publicLiveRoute} from '../_shared/live-quiz.mjs';
// R73 tehillim, R74 daily wheel, R75 raffle tickets (participant-tehillim-*, participant-wheel-*, participant-tickets, public-tehillim, admin-tehillim-*, admin-wheel-*, admin-tickets)
import {participantExtrasRoute,publicExtrasRoute,adminExtrasRoute} from '../_shared/campaign-extras.mjs';
// ---- ws-generator (R57) ----
import {generatorAction} from '../_shared/campaign-generator.mjs';
import {handleOpsAction} from '../_shared/ops-routes.mjs';
import {handleMcpDraftsAction} from '../_shared/mcp-drafts.mjs';
// ---- ws-participant (R59) ----
import {missionRulesInput,participantMissions,adminMissionRules,savedMissionRules} from '../_shared/mission-rules.mjs';
// ---- ws-infra (R62): abuse limits (per-isolate memory + Postgres token buckets) ----
import {createAbuseGuard,campaignApiRoute} from '../_shared/abuse-guard.mjs';
// ---- ws-fixes ---- hidden bonus tasks never in public-get (review P2-R1-06)
import {publicMissions} from '../_shared/public-missions.mjs';
// ---- ws-schools (R63): teacher marking, bonus, roster import, class-code claim (school-*, participant-school-*) ----
import {adminSchoolRoute,participantSchoolRoute} from '../_shared/schools.mjs';
// ---- ws-city (R67): city campaigns (city-admin, city-unit) ----
import {handleCityAction} from '../_shared/city.mjs';
/** GiveMitz S23 staging release candidate. COMMERCIAL_RELEASE_BLOCKED.
 * Deliberately fail-closed API. No live billing; participant enrollment requires Turnstile.
 * All private table access uses a secret kept inside the Edge Function, never in a browser.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.57.4';

const SUPABASE_URL=Deno.env.get('SUPABASE_URL')||'';
const SERVICE_KEY=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const allowedOrigins=(Deno.env.get('GIVEMITZ_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean);
const api=createClient(SUPABASE_URL||'https://localhost.invalid',SERVICE_KEY||'not-configured',{auth:{persistSession:false,autoRefreshToken:false}});
const MAX_REQUEST_BYTES=16_384;
// GiveMitz Live: a whole quiz (up to 60 questions) is saved in one request; only that owner action may be this big.
const LIVE_SAVE_MAX_BYTES=131_072;
// ---- ws-infra (R62): typeof keeps the Edge test harnesses (which strip imports) working without the guard.
const abuseGuard=typeof createAbuseGuard==='function'?createAbuseGuard({env:(k:string)=>Deno.env.get(k)||'',rpc:(n:string,a:Record<string,unknown>)=>api.rpc(n,a)}):null;
function tooMany(limited:{retryAfter:number},origin:string){const r=respond({code:'RATE_LIMITED'},429,origin);r.headers.set('retry-after',String(limited.retryAfter));return r;}
const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuid=(x:unknown)=>typeof x==='string'&&UUID_RE.test(x)?x:null;
async function tokenHash(token:string){
 const d=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return Array.from(new Uint8Array(d),x=>x.toString(16).padStart(2,'0')).join('');
}
// A random client-held enrollment key is a private proof, not a profile name or UUID.
// The existing server-only recovery secret is reused with a disjoint HMAC domain.
async function enrollmentDerivedSecret(purpose:'session'|'recovery',requestKey:string){
 const secret=Deno.env.get('GIVEMITZ_RECOVERY_DERIVATION_SECRET')||'';
 if(secret.length<32)throw new Error('Enrollment service not configured');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signed=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(`givemitz:enrollment:v1:${purpose}:${requestKey}`));
 return Array.from(new Uint8Array(signed),x=>x.toString(16).padStart(2,'0')).join('');
}
async function verifyHuman(challenge:unknown, requestOrigin:string){
 const secret=Deno.env.get('GIVEMITZ_TURNSTILE_SECRET')||'';
 if(!secret)throw new Error('Enrollment protection not configured');
 if(typeof challenge!=='string'||challenge.length<10||challenge.length>2048)throw new Error('Enrollment challenge required');
 // An unavailable verifier is a transient infrastructure fault, not a bad
 // challenge. Fail closed AND let the client retry instead of treating it as
 // a permanently rejected enrollment; never issue a profile without success.
 let payload:unknown;
 try{
   const result=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
     method:'POST',signal:typeof AbortSignal!=='undefined'&&typeof AbortSignal.timeout==='function'?AbortSignal.timeout(6000):undefined,
     headers:{'content-type':'application/x-www-form-urlencoded'},
     body:new URLSearchParams({secret,response:challenge})
   });
   if(!result.ok)throw new Error('Enrollment challenge unavailable');
   payload=await result.json();
 }catch{
   throw new Error('Enrollment challenge unavailable');
 }
 if(!payload||typeof payload!=='object'||Array.isArray(payload)||
    typeof (payload as Record<string,unknown>).success!=='boolean')
   throw new Error('Enrollment challenge unavailable');
 const verified=payload as {success:boolean;hostname?:unknown};
 if(!verified.success)throw new Error('Enrollment challenge rejected');
 // A challenge issued for another allowed (e.g. staging) hostname may not be
 // redeemed on this origin. Match the raw hostname exactly; do not parse an
 // attacker-controlled hostname as a URL (which could interpret @ as userinfo).
 const verifiedHostname=typeof verified.hostname==='string'?verified.hostname.toLowerCase():'';
 const expectedHostname=new URL(requestOrigin).hostname.toLowerCase();
 if (!verifiedHostname || verifiedHostname.length>253 ||
     !/^[a-z0-9-]+(?:\.[a-z0-9-]+)*$/.test(verifiedHostname) ||
     verifiedHostname!==expectedHostname) {
   throw new Error('Enrollment challenge hostname mismatch');
 }
}

// Deterministic, domain-separated HMAC preserves idempotent recovery retries
// when the database committed but the HTTP response was lost. Requires a stable
// server-only secret (never in Vite/browser variables). No deterministic public hash.
async function recoveryDerivedSecret(purpose:string,campaign:string,profile:string,oldSecret:string){
 const secret=Deno.env.get('GIVEMITZ_RECOVERY_DERIVATION_SECRET')||'';
 if(secret.length<32)throw new Error('Recovery service not configured');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),
   {name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signed=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(
   `givemitz:v1:${purpose}:${campaign}:${profile}:${oldSecret.toLowerCase()}`));
 return Array.from(new Uint8Array(signed),x=>x.toString(16).padStart(2,'0')).join('');
}

const safe=(s:unknown,max=150)=>typeof s==='string'?s.trim().slice(0,max):'';
const ERROR_MESSAGES:Record<string,string>={
  UNAUTHENTICATED:'יש להתחבר מחדש.',DRAFT_LIMIT:'יש כבר 30 טיוטות בחשבון. מחקו או הפעילו אחת, ואז פתחו קמפיין חדש.',FORBIDDEN:'אין הרשאה לפעולה זו.',
  // R87 (M6): the run's end time passed; R85 (M4): a staff member's daily limit of manual boxes
  RAFFLE_DATES:'יש בקמפיין הגרלה שאושרה, ולכן התאריכים שלו קבועים ואי אפשר לשנות אותם.',START_DATE:'הקמפיין מתוכנן לתאריך מאוחר יותר. כדי להפעיל אותו עכשיו, שנו את מועד ההתחלה להיום.',
  REFUND_DUE:'החבילה הזאת כבר לא מתאימה לקמפיין. התשלום מחכה להחזר, ואפשר לכתוב לנו.',
  RUN_OVER:'הקמפיין הסתיים. אי אפשר לקבל או לתת עוד נקודות, כרטיסים או תיבות.',BOX_DAILY_LIMIT:'חילקת היום את כל 20 התיבות שלך. מחר אפשר שוב.',
  EMAIL_NOT_VERIFIED:'יש לאמת את כתובת הדוא״ל לפני ההפעלה.',INVALID_INPUT:'פרטי הבקשה אינם תקינים.',
  INVALID_SLUG:'כתובת הקמפיין אינה תקינה.',SLUG_TAKEN:'כתובת הקמפיין תפוסה.',SLUG_LOCKED:'כתובת הקמפיין נעולה.',
  NOT_FOUND:'המשאב המבוקש אינו זמין.',CAMPAIGN_NOT_ACTIVE:'הקמפיין או המשימה אינם פעילים כעת.',
  CAMPAIGN_LOCKED:'הגדרה זו נעולה לאחר הפעלת הקמפיין.',CAPACITY_FULL:'מכסת המשתתפים או המשימות מלאה.',
  DAILY_LIMIT_REACHED:'הגעת למכסת הדיווחים במשימה.',VERSION_CONFLICT:'הנתונים השתנו. יש לטעון מחדש.',
  ALREADY_DECIDED:'הדיווח כבר הוכרע.',CHALLENGE_FAILED:'בדיקת האבטחה נכשלה. יש לנסות שוב.',
  RATE_LIMITED:'בוצעו יותר מדי בקשות. יש להמתין ולנסות שוב.',PAYMENT_REQUIRED:'נדרשת זכאות בתשלום.',
  UNAVAILABLE:'השירות אינו זמין זמנית. יש לנסות שוב.',IDEMPOTENCY_CONFLICT:'מזהה הבקשה כבר שויך לפעולה אחרת.',
  METHOD_NOT_ALLOWED:'שיטת הבקשה אינה נתמכת.',REQUEST_TOO_LARGE:'הבקשה גדולה מדי.',
  MODULE_LOCKED:'מודול זה אינו זמין להפעלה.',CONFLICT:'לא ניתן לבצע את הפעולה במצב הנוכחי.',
  // Codes the route modules send (_shared/*.mjs). Each one reaches the app as is: the app reacts to some (the quiz host
  // retries on VERSION, a removed player sees it) and shows the text of all. A code missing here became CONFLICT/FORBIDDEN.
  // Live quiz (live-quiz.mjs)
  VERSION:'המשחק התקדם בינתיים. יש לנסות שוב.',REMOVED:'המנחה הוציא אותך מהמשחק.',NOT_PLAYER:'צריך להצטרף למשחק לפני שעונים.',
  ALREADY_RUNNING:'כבר יש משחק פתוח. יש לסיים אותו לפני שמתחילים חדש.',CLOSED:'השאלה כבר נסגרה.',LOCKED:'הפעולה נעולה כרגע.',
  LATE:'הזמן לשאלה הזאת נגמר.',ENDED:'המשחק הסתיים.',QUOTA:'הגעתם למכסה של המשחק.',CAMPAIGN_INACTIVE:'הקמפיין אינו פעיל כעת.',
  BAD_STATE:'אי אפשר לעשות את זה בשלב הזה של המשחק.',BAD_INPUT:'פרטי הבקשה אינם תקינים.',INVALID_QUIZ:'יש בחידון שאלה שאינה תקינה.',
  MEDIA_OFF:'שידור הקול והווידאו אינו פעיל.',VIDEO_NOT_INCLUDED:'וידאו אינו כלול בחבילה הזאת.',HOST_NOT_LIVE:'המנחה עוד לא משדר.',
  NOT_SUPPORTED:'האפשרות הזאת עוד לא זמינה.',
  // Account deletion (account.mjs)
  EMAIL_MISMATCH:'האימייל לא תואם לאימייל של החשבון.',RUNNING_CAMPAIGN:'יש קמפיין פעיל. אפשר למחוק את החשבון אחרי שהוא מסתיים.',OPERATOR:'חשבון של מפעיל המערכת לא נמחק מכאן.',
  // Campaign generator (campaign-generator.mjs)
  QUOTA_EXCEEDED:'נגמרה המכסה היומית של הכתיבה האוטומטית. אפשר לנסות שוב מחר.',
  // Tehillim, wheel, raffle tickets (campaign-extras.mjs)
  OFF:'האפשרות כבויה בקמפיין הזה.',TAKEN:'מישהו אחר לקח את זה הרגע. יש לבחור שוב.',TOO_MANY_PENDING:'יש כבר יותר מדי בקשות שמחכות לאישור.',
  GRANT_LIMIT:'הגעתם למכסת הכרטיסים למשתתף.',STAFF_TICKETS_OFF:'מתן כרטיסים על ידי הצוות כבוי בקמפיין הזה.',
  DAILY_GIVE_LIMIT:'הגעתם למכסת הכרטיסים שאפשר לתת היום.',STUDENT_DAY_LIMIT:'המשתתף כבר קיבל היום את מכסת הכרטיסים.',
  REQUEST_REUSED:'הבקשה הזאת כבר נשלחה.',RUN_CLOSED:'הקמפיין כבר הסתיים.',
  // City campaigns (city.mjs)
  CITY_LIMIT:'הגעתם למספר המבצעים העירוניים המרבי.',INVITE_LIMIT:'הגעתם למספר ההזמנות המרבי.',UNIT_LIMIT:'הגעתם למספר היחידות המרבי במבצע.',
  MESSAGE_LIMIT:'הגעתם למספר ההודעות המרבי.',CITY_ENDED:'המבצע העירוני הסתיים.',MODE_LOCKED:'אי אפשר לשנות את סוג המבצע אחרי שהתחיל.',
  START_LOCKED:'אי אפשר לשנות את מועד ההתחלה אחרי שהמבצע התחיל.',NOT_PENDING:'הבקשה כבר טופלה.',ALREADY_IN_CITY:'הקמפיין כבר משתתף במבצע עירוני.',
  POPULATION_REQUIRED:'יש למלא את מספר החברים ביחידה.',CONSENT_REQUIRED:'יש לאשר את תנאי ההשתתפות.',INVITE_UNAVAILABLE:'ההזמנה אינה זמינה. ייתכן שפג תוקפה.',
  // Schools (schools.mjs)
  INVALID:'פרטי הבקשה אינם תקינים.',UNDO_CLOSED:'עבר הזמן שבו אפשר לבטל.',BONUS_STUDENT_CAP:'התלמיד כבר קיבל היום את מכסת הבונוס.',
  BONUS_TEACHER_CAP:'נגמרה מכסת הבונוס היומית שלך.',ROSTER_CAPACITY:'הרשימה עוברת את מספר המשתתפים בחבילה.',CLASSES_OFF:'כיתות אינן פעילות בקמפיין הזה.',
  TOO_MANY_CLASSES:'יש יותר מדי כיתות.',ROSTER_DUPLICATE:'יש ברשימה שמות כפולים.',ROSTER_ROW:'יש ברשימה שורה שאינה תקינה.',ROSTER_FIELDS:'יש ברשימה עמודות שאינן מוכרות.',
  TEACHER_NEEDS_CLASS_REVIEW:'מורה צריך כיתה כדי לאשר דיווחים.',PROOF_NEEDS_SELF:'משימה עם תמונה צריכה דיווח עצמי של המשתתף.',
  ALREADY_CLAIMED:'התלמיד הזה כבר התחבר ממכשיר אחר.',CLAIM_NOT_STARTED:'הקמפיין עוד לא התחיל.'
};
const STATUS_CODES:Record<number,string>={400:'INVALID_INPUT',401:'UNAUTHENTICATED',402:'PAYMENT_REQUIRED',403:'FORBIDDEN',404:'NOT_FOUND',405:'METHOD_NOT_ALLOWED',409:'CONFLICT',413:'REQUEST_TOO_LARGE',415:'INVALID_INPUT',429:'RATE_LIMITED',503:'UNAVAILABLE'};
function respond(data:unknown,status:number,origin:string){
  if(status>=400){
    const raw=data&&typeof data==='object'&&!Array.isArray(data)?data as Record<string,unknown>:{};
    const code=typeof raw.code==='string'&&Object.prototype.hasOwnProperty.call(ERROR_MESSAGES,raw.code)?raw.code:STATUS_CODES[status]||'UNAVAILABLE';
    data={error:ERROR_MESSAGES[code],code};
  }
  return new Response(JSON.stringify(data),{status,headers:{
    'content-type':'application/json; charset=utf-8','cache-control':'no-store',
    ...(status===429?{'retry-after':'60'}:status===503?{'retry-after':'3'}:{}),
    ...(origin?{'access-control-allow-origin':origin}:{}),'vary':'Origin',
    'access-control-allow-headers':'authorization, x-client-info, apikey, content-type',
    'access-control-allow-methods':'POST, OPTIONS','x-content-type-options':'nosniff'
  }});
}
// Reads at most `max` bytes of the body; null when it is larger. Decoding is non-fatal, as req.text() was.
async function readBounded(req:Request,max:number):Promise<string|null>{
  const reader=req.body?.getReader();if(!reader)return '';
  const chunks:Uint8Array[]=[];let total=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)return null;chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=new Uint8Array(total);let o=0;for(const c of chunks){bytes.set(c,o);o+=c.byteLength;}
  return new TextDecoder().decode(bytes);
}
function failure(e:unknown):{status:number;code:string}{
  const sqlstate=typeof e==='object'&&e!==null&&'code' in e?String((e as {code:unknown}).code):'';
  const message=typeof e==='object'&&e!==null&&'message' in e?String((e as {message:unknown}).message):'';
  // Exact trusted SQLSTATE/message pairs, never exposing database error text.
  if(sqlstate==='P0001'&&message==='GIVEMITZ_REPORT_RATE_LIMIT')return {status:429,code:'RATE_LIMITED'};
  // F-03: text the database cannot keep (a NUL, half an emoji) is a bad request, not an outage: nobody should send it again
  if(['22P05','22021','PGRST102'].includes(sqlstate))return {status:400,code:'INVALID_INPUT'};
  if(['P2101','P2102'].includes(sqlstate))return {status:409,code:'DAILY_LIMIT_REACHED'};
  if(sqlstate==='P2103')return {status:409,code:'CAMPAIGN_NOT_ACTIVE'};
  if(sqlstate==='P2201'||(['40001','GM409'].includes(sqlstate)&&message==='Mission changed by another editor'))return {status:409,code:'VERSION_CONFLICT'};
  if(sqlstate==='P2301')return {status:409,code:'CAMPAIGN_LOCKED'};
  if(sqlstate==='P2302')return {status:409,code:'MODULE_LOCKED'};
  if(sqlstate==='P2606')return {status:409,code:'RUN_OVER'};
  if(sqlstate==='P2607')return {status:409,code:'BOX_DAILY_LIMIT'};
  // an approved raffle fixes the run's dates (R29/R36 guards, R107)
  if(sqlstate==='23514'&&['Approved final plan fixes run window','Approved daily schedule fixes run window','Approved raffle fixes run window','Approved daily dates outside run'].includes(message))return {status:409,code:'RAFFLE_DATES'};
  if(sqlstate==='23514'&&message==='Free campaign must start now and last 1–3 days')return {status:409,code:'START_DATE'};
  if(sqlstate==='23514'&&message==='Draft limit reached')return {status:409,code:'DRAFT_LIMIT'};
  if(sqlstate==='23514'&&['Participant capacity full','Mission capacity reached'].includes(message))return {status:409,code:'CAPACITY_FULL'};
  if(['23514','22023'].includes(sqlstate)&&['Campaign does not accept participants','Campaign run not active','Campaign no longer accepts reports','Campaign not active','Mission unavailable','Campaign is not free active'].includes(message))return {status:409,code:'CAMPAIGN_NOT_ACTIVE'};
  if(sqlstate==='23514'&&['Submission not pending','Report already decided','Rejection reason already recorded'].includes(message))return {status:409,code:'ALREADY_DECIDED'};
  // R51: a late purchase whose whole paid period already passed; R54: a quiz is locked once answered.
  if(sqlstate==='23514'&&['Paid activation period passed','Quiz locked after answers','Quiz needs no proof'].includes(message))return {status:409,code:'CONFLICT'};
  if(sqlstate==='23514'&&['Campaign branding locked','Campaign settings are read-only','Free activation requires draft'].includes(message))return {status:409,code:'CAMPAIGN_LOCKED'};
  if((sqlstate==='42501'&&message==='Payment not verified')||(sqlstate==='23514'&&message==='Free campaign already used for this organization'))return {status:402,code:'PAYMENT_REQUIRED'};
  if(sqlstate==='42501')return {status:403,code:'FORBIDDEN'};
  if(sqlstate==='23505')return {status:409,code:message==='Idempotency key reused with different payload'?'IDEMPOTENCY_CONFLICT':'VERSION_CONFLICT'};
  if(transientDbFailure(e))return {status:503,code:'UNAVAILABLE'};
  if(['23514','22023','22P02','22P05','22021','23502','22003','22007','P0001'].includes(sqlstate))return {status:400,code:'INVALID_INPUT'};
  if(!sqlstate&&message==='Unauthorized')return {status:401,code:'UNAUTHENTICATED'};
  if(!sqlstate&&['Enrollment challenge required','Enrollment challenge rejected','Enrollment challenge hostname mismatch'].includes(message))return {status:403,code:'CHALLENGE_FAILED'};
  if(e instanceof SyntaxError||(!sqlstate&&message==='Invalid report request'))return {status:400,code:'INVALID_INPUT'};
  return {status:503,code:'UNAVAILABLE'};
}
function firstPartyClaims(token:string,actor:string):boolean {
 try {const p=token.split('.');if(p.length!==3||!p.every(Boolean))return false;const c=JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')));return c.sub===actor&&c.role==='authenticated'&&c.client_id==null&&c.aud==='authenticated'&&Number.isFinite(c.exp)&&c.exp>Date.now()/1000;}catch{return false;}
}
// M2 (finish 2): a live quiz Realtime token (role gm_quiz_rt, aud gm-quiz, quiz_run/quiz_role claims) is never an account token.
// Checked here, before any user lookup, and kept inline so this file has no extra import (same rule as _shared/live-quiz.mjs isQuizToken).
function quizToken(token:string):boolean {
 try {const p=token.split('.');if(p.length!==3)return false;const c=JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')));
  return c!==null&&typeof c==='object'&&(c.quiz_run!==undefined||c.quiz_role!==undefined||c.role==='gm_quiz_rt'||c.aud==='gm-quiz'||(Array.isArray(c.aud)&&c.aud.includes('gm-quiz')));}catch{return false;}
}
async function callerUser(req:Request){
  const header=req.headers.get('authorization')||'';
  // L6: the same token shape check as the other functions (one value, at most 16384 characters, three JWT parts)
  const m=/^Bearer ([^ ]+)$/i.exec(header);
  if(!m||m[1].length>16384||m[1].split('.').length!==3||!m[1].split('.').every(Boolean))throw new Error('Unauthorized');
  if(quizToken(m[1]))throw new Error('Unauthorized');
  const {data,error}=await api.auth.getUser(m[1]);
  if(error||!data.user)throw new Error('Unauthorized');
  if(!firstPartyClaims(m[1],data.user.id))throw {code:'42501',message:'Forbidden token type'};
  const allowed=await api.rpc('gm_s46_actor_allowed',{p_actor:data.user.id});
  if(allowed.error)throw allowed.error;
  if(allowed.data!==true)throw {code:'42501',message:'Account unavailable'};
  return data.user;
}
// Reused by single-submit and batched-submit routes. Every item goes through the
// SAME PostgreSQL idempotency, identity and campaign enforcement function.
async function processReportRequest(b:Record<string,unknown>){
  const campaign=uuid(b.campaign_id),run=uuid(b.run_id),mission=uuid(b.mission_id);
  const profile=uuid(b.profile_id),requestId=uuid(b.client_request_id);
  const token=typeof b.device_token==='string'?b.device_token:'';
  const quantity=b.quantity;
  if(!campaign||!run||!mission||!profile||!requestId||!/^[0-9a-f]{64}$/i.test(token)||
     quantity!==1|| // R105: one report = one step (points are quantity / step_size)
     !b.answers||typeof b.answers!=='object'||Array.isArray(b.answers))
    throw new Error('Invalid report request');
  const {data,error}=await api.rpc('gm_submit',{
    p_campaign:campaign,p_run:run,p_mission:mission,p_profile:profile,
    p_credential_hash:await tokenHash(token),p_client_request_id:requestId,
    p_quantity:quantity,p_answers:b.answers
  });
  if(error)throw error;
  return {submission_id:data,status:'PENDING'};
}
function transientDbFailure(e:unknown){
  const code=typeof e==='object'&&e!==null&&'code' in e?String((e as {code:unknown}).code):'';
  // PostgREST pool/connection/gateway and PostgreSQL timeout/lock conditions
  // must never be shown as client validation failures. An offline outbox retries
  // the SAME idempotency key instead of discarding a potentially committed report.
  // GM409 = our own "changed meanwhile" (R109); the ones with a clear answer were already mapped above
  return ['40001','GM409','40P01','53300','53400','55P03','57014','57P01','57P02','57P03',
    '08000','08001','08003','08004','08006','08007','08P01',
    'PGRST000','PGRST001','PGRST002','PGRST003','PGRST504'].includes(code);
}

// One page of a participant asks for several small private reads in the same moment. They arrive together (one function call
// instead of six) and each one still passes through the whole route by itself: its own checks, credential and rate limit.
const BUNDLED=new Set(['participant-achievements','participant-private-rank','participant-progress','participant-report-history','participant-boxes','participant-missions',
  'participant-tehillim-state','participant-tickets','participant-wheel-state','participant-shop-view','public-tehillim','public-live-teasers']);
async function readBundle(req:Request,b:Record<string,unknown>,origin:string){
  const calls=b.calls;
  if(!Array.isArray(calls)||calls.length<2||calls.length>12||calls.some(c=>!c||typeof c!=='object'||Array.isArray(c)||!BUNDLED.has(String(c.action))))return respond({error:'Invalid read bundle'},400,origin);
  const headers=new Headers(req.headers);headers.delete('content-length');headers.delete('authorization');
  const results=await Promise.all(calls.map(async c=>{
    const r=await route(new Request(req.url,{method:'POST',headers,body:JSON.stringify(c)}));
    return {status:r.status,retry:r.headers.get('retry-after'),body:await r.text()};
  }));
  return respond({results},200,origin);
}

const route=async(req:Request):Promise<Response>=>{
  const origin=req.headers.get('origin')||'';
  // During configuration outages, never reflect an untrusted Origin.
  // Preserve the existing 503 backend-unavailable contract for callers.
  if(!SUPABASE_URL||!SERVICE_KEY)return respond({error:'Backend not configured'},503,
    origin&&allowedOrigins.includes(origin)?origin:'');
  if(!origin||!allowedOrigins.includes(origin))return respond({error:'Origin is not allowed'},403,'');
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:{...(origin?{'access-control-allow-origin':origin}:{}),'vary':'Origin','access-control-allow-headers':'authorization, x-client-info, apikey, content-type','access-control-allow-methods':'POST, OPTIONS'}});
  if(req.method!=='POST')return respond({error:'Method not allowed'},405,origin);
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return respond({error:'JSON required'},415,origin);
  // L7 (finish 3): only a signed-in owner may send the big quiz save, so a request without a bearer is bounded at 16 KB
  // before its body is read or parsed. Public and participant calls never send authorization.
  const readMax=/^Bearer /i.test(req.headers.get('authorization')||'')?LIVE_SAVE_MAX_BYTES:MAX_REQUEST_BYTES;
  const size=Number(req.headers.get('content-length')||0);
  if(size>readMax)return respond({error:'Request too large'},413,origin);
  try{
    // W5 S3: bounded read. A chunked body (no content-length) is cut off at the bound instead of buffered whole.
    const raw=await readBounded(req,readMax);
    if(raw===null)return respond({error:'Request too large'},413,origin);
    const b=JSON.parse(raw);
    // every action except a quiz save keeps the 16 KB bound (checked on the actual bytes, not the header)
    if(new TextEncoder().encode(raw).length>MAX_REQUEST_BYTES&&b?.action!=='admin-live-save')return respond({error:'Request too large'},413,origin);
    if(!b||typeof b!=='object'||Array.isArray(b))return respond({error:'Invalid object'},400,origin);
    if(b.action==='read-bundle')return await readBundle(req,b,origin);
    // ---- ws-infra (R62): participant/public routes are limited per network and per credential before any other work.
    const rl=abuseGuard&&typeof campaignApiRoute==='function'?campaignApiRoute(b):null;
    if(rl){const limited=await abuseGuard!.check(req,rl.route,rl.cred);if(limited)return tooMany(limited,origin);
      for(const c of (rl as {extra?:string[]}).extra??[]){const more=await abuseGuard!.check(req,rl.route,c,{ip:false});if(more)return tooMany(more,origin);}}  // L3
    // Direct public SQL reads are operationally unsafe as a viewer fallback:
    // a missing CDN object during a 5,000-viewer spike can stampede the DB.
    // Opt in explicitly for controlled staging/support only; no public production
    // read is allowed to depend on an Origin header as authorization.
    if(['public-list','public-get'].includes(String(b.action))&&
       Deno.env.get('GIVEMITZ_ALLOW_DYNAMIC_PUBLIC_READS')!=='true'){
      const response=respond({error:'Public CDN projection required'},503,origin);
      response.headers.set('retry-after','60');
      return response;
    }
    // R122: the war's name while the platform is in emergency mode, '' otherwise (and '' before R122 is applied)
    if(b.action==='emergency'){
      const {data,error}=await api.rpc('gm_r122_emergency_get');
      return respond({name:!error&&typeof data==='string'?data:''},200,origin);
    }
    if(b.action==='public-list'){
      const lim=Math.min(24,Math.max(1,Number(b.limit)||12));
      const {data,error}=await api.from('campaigns').select('slug,name,org_kind,status,created_at')
        .eq('public_listing',true).in('status',['FREE_ACTIVE','LIVE','ENDED']).order('created_at',{ascending:false}).limit(lim);
      if(error)throw error;
      return respond({campaigns:data||[]},200,origin);
    }
    if(b.action==='public-get'){
      const slug=typeof b.slug==='string'?b.slug:'';
      if(!/^[a-z0-9-]{6,100}$/.test(slug))return respond({error:'Invalid slug',code:'INVALID_SLUG'},400,origin);
      const {data:campaign,error}=await api.from('campaigns').select('id,slug,name,org_kind,status,goal_unit,goal_amount,strategy,theme_key,description,name_privacy')
        .eq('slug',slug).in('status',['FREE_ACTIVE','LIVE','ENDED']).maybeSingle();
      if(error)throw error;
      if(!campaign)return respond({error:'Not found'},404,origin);
      const [{data:missions,error:missionsError},{data:groups,error:groupsError},{data:runs,error:runsError},{data:hiddenRows,error:hiddenError}]=await Promise.all([
        api.from('missions').select('id,title,impact_unit,field_schema,verify_mode,description,repeat_mode,daily_limit,scheduled_from,is_special,proof_mode').eq('campaign_id',campaign.id).eq('is_active',true).limit(100),
        api.from('campaign_groups').select('id,name').eq('campaign_id',campaign.id).limit(100),
        api.from('campaign_runs').select('id,mode,starts_at,ends_at,participant_limit').eq('campaign_id',campaign.id)
          .eq('status','ACTIVE').order('created_at',{ascending:false}).limit(1),
        api.from('gm_r56_hidden_missions').select('mission_id').eq('campaign_id',campaign.id).limit(200)
      ]);
      if(missionsError||groupsError||runsError)throw new Error('Campaign projection unavailable');
      return respond({campaign_id:campaign.id,campaign:{slug:campaign.slug,name:campaign.name,status:campaign.status,
        goal_unit:campaign.goal_unit,goal_amount:campaign.goal_amount,strategy:campaign.strategy,theme_key:campaign.theme_key,description:campaign.description,name_privacy:campaign.name_privacy},
        missions:publicMissions(missions,hiddenRows,hiddenError),groups,run:campaign.status==='ENDED'?null:(runs?.[0]||null)},200,origin);
    }
    // Participant endpoints use a server-issued random bearer secret, NEVER just a profile name or IP.
    if(b.action==='enroll-participant'){
      const campaign=uuid(b.campaign_id),asked=b.run_id==null?null:uuid(b.run_id),group=b.group_id==null?null:uuid(b.group_id);
      const alias=safe(b.alias,51);
      const requestKey=typeof b.enrollment_key==='string'?b.enrollment_key.toLowerCase():'';
      if(!campaign||(b.run_id!=null&&!asked)||!alias||alias.length>50||(b.group_id!=null&&!group)||!/^[0-9a-f]{64}$/.test(requestKey))
        return respond({error:'Invalid enrollment request'},400,origin);
      if(!Deno.env.get('GIVEMITZ_TURNSTILE_SECRET')||(Deno.env.get('GIVEMITZ_RECOVERY_DERIVATION_SECRET')||'').length<32)return respond({error:'Enrollment not configured'},503,origin);
      // Every explicit attempt, including replay, requires a fresh verified challenge.
      await verifyHuman(b.challenge,origin);
      // The app does not know the run (the public page is a file without it, and public-get is closed): the server finds the open one.
      let run=asked;
      if(!run){
        const found=await api.from('campaign_runs').select('id').eq('campaign_id',campaign).eq('status','ACTIVE').gt('ends_at',new Date().toISOString()).order('created_at',{ascending:false}).limit(1);
        if(found.error)throw found.error;
        run=uuid(found.data?.[0]?.id);
        if(!run)return respond({code:'CAMPAIGN_NOT_ACTIVE'},409,origin);
      }
      const token=await enrollmentDerivedSecret('session',requestKey);
      const recoverySecret=await enrollmentDerivedSecret('recovery',requestKey);
      const {data,error}=await api.rpc('gm_enroll_idempotent',{p_campaign:campaign.toLowerCase(),p_run:run.toLowerCase(),p_alias:alias,
        p_group:group?.toLowerCase()??null,p_request_hash:await tokenHash(`givemitz:enrollment:v1:request:${requestKey}`),p_credential_hash:await tokenHash(token),
        p_recovery_hash:await tokenHash(recoverySecret)});
      if(error)throw error;
      if(!uuid(data?.profile_id)||typeof data.replayed!=='boolean')throw new Error('Invalid enrollment acknowledgment');
      return respond({profile_id:data.profile_id,device_token:token,run_id:run.toLowerCase(),
        recovery_key:`${data.profile_id}.${recoverySecret}`,replayed:data.replayed},201,origin);
    }
    if(b.action==='recover-profile'){
      const campaign=uuid(b.campaign_id);
      const recovery=typeof b.recovery_key==='string'?b.recovery_key.split('.'):[];
      const profile=uuid(recovery[0]);
      const recoveryCode=recovery[1];
      if(!campaign||recovery.length!==2||!profile||!recoveryCode||
         !/^[0-9a-f]{64}$/i.test(recoveryCode))
        return respond({error:'Invalid recovery key'},400,origin);
      if((Deno.env.get('GIVEMITZ_RECOVERY_DERIVATION_SECRET')||'').length<32)
        return respond({error:'Recovery not configured'},503,origin);
      // F-02: a used code answers again (a lost answer) only to the device that used it: its own random mark is part of what the next
      // secrets are made of, so for anybody else the hashes do not match and the database refuses the used code.
      if(b.device_mark!==undefined&&(typeof b.device_mark!=='string'||!/^[0-9a-f]{32}$/.test(b.device_mark)))
        return respond({error:'Invalid recovery key'},400,origin);
      const mark=b.device_mark?`:${b.device_mark}`:'';
      const nextToken=await recoveryDerivedSecret(`session${mark}`,campaign,profile,recoveryCode);
      const nextRecovery=await recoveryDerivedSecret(`next-recovery${mark}`,campaign,profile,recoveryCode);
      const {data,error}=await api.rpc('gm_recover_profile',{
        p_campaign:campaign,p_profile:profile,
        p_recovery_hash:await tokenHash(recoveryCode),
        p_new_credential_hash:await tokenHash(nextToken),
        p_next_recovery_hash:await tokenHash(nextRecovery)
      });
      if(error)throw error;
      if(!data||data.profile_id!==profile||!uuid(data.run_id)||typeof data.alias!=='string')
        throw new Error('Invalid DB recovery acknowledgment');
      // the group comes back with the profile; without it the points of the next report would look like nobody's
      const {data:own}=await api.from('participant_profiles').select('group_id').eq('id',profile).maybeSingle();
      return respond({profile_id:profile,run_id:data.run_id,alias:data.alias,group_id:uuid(own?.group_id)||null,
        device_token:nextToken,recovery_key:`${profile}.${nextRecovery}`},200,origin);
    }
    if(b.action==='submit-report'){
      const result=await processReportRequest(b);
      return respond(result,200,origin);
    }
    if(b.action==='submit-report-batch'){
      if(!Array.isArray(b.reports)||b.reports.length<1||b.reports.length>20){
        return respond({error:'Invalid batch size'},400,origin);
      }
      const hashedReports:Record<string,unknown>[]=[];
      const rejected:Record<string,unknown>[]=[];
      // Duplicate client IDs would make per-item acknowledgments ambiguous.
      // Reject before any DB write, including the case of two different profiles
      // accidentally sharing a request UUID in the same HTTP batch.
      const seenIds=new Set<string>();
      for(const report of b.reports){
        const id=report&&typeof report==='object'&&!Array.isArray(report)?uuid(report.client_request_id):null;
        if(!id||seenIds.has(id))return respond({error:'Duplicate or invalid batch operation ID'},400,origin);
        seenIds.add(id);
      }
      for(const report of b.reports){
        const id=report.client_request_id as string;
        const campaign=uuid(report.campaign_id),run=uuid(report.run_id),mission=uuid(report.mission_id);
        const profile=uuid(report.profile_id),token=typeof report.device_token==='string'?report.device_token:'';
        const quantity=report.quantity;
        if(!campaign||!run||!mission||!profile||!/^[0-9a-f]{64}$/i.test(token)||
           quantity!==1|| // R105: one report = one step
           !report.answers||typeof report.answers!=='object'||Array.isArray(report.answers)){
          rejected.push({client_request_id:id,status:'rejected',code:'INVALID_INPUT',error:'פרטי הדיווח אינם תקינים.'});
          continue;
        }
        hashedReports.push({campaign_id:campaign,run_id:run,mission_id:mission,profile_id:profile,
          client_request_id:id,quantity,answers:report.answers,credential_hash:await tokenHash(token)});
      }
      let accepted: Array<{client_request_id:string;status:string;submission_id?:string;error?:string}>=[];
      if(hashedReports.length){
        // One Postgres RPC per browser batch; each row still goes through gm_submit.
        const {data,error}=await api.rpc('gm_submit_batch',{p_reports:hashedReports});
        if(error)throw error;
        if(!Array.isArray(data)||data.length!==hashedReports.length)
          throw new Error('Invalid DB batch acknowledgment');
        const expectedIds=new Set(hashedReports.map(x=>x.client_request_id));
        const seenAck=new Set<string>();
        for(const ack of data){
          if(!ack||typeof ack.client_request_id!=='string'||
             !expectedIds.has(ack.client_request_id)||seenAck.has(ack.client_request_id)||
             !['accepted','rejected','retry'].includes(ack.status))
            throw new Error('Invalid DB batch acknowledgment');
          seenAck.add(ack.client_request_id);
        }
        accepted=data;
      }
      const byId=new Map([...rejected,...accepted].map(x=>[x.client_request_id,x]));
      return respond({results:b.reports.map((x:{client_request_id:string})=>byId.get(x.client_request_id)||
        {client_request_id:x.client_request_id,status:'retry'})},200,origin);
    }
    if(b.action==='participant-ticket-wallet'||b.action==='participant-private-rank'){
      const run=uuid(b.run_id),profile=uuid(b.profile_id);
      const token=typeof b.device_token==='string'?b.device_token:'';
      if(!run||!profile||!/^[0-9a-f]{64}$/i.test(token))
        return respond({error:'Invalid profile credential'},400,origin);
      const isRank=b.action==='participant-private-rank';
      const {data,error}=await api.rpc(isRank?'gm_participant_private_rank':'gm_participant_ticket_wallet',{
        p_run:run,p_profile:profile,p_credential_hash:await tokenHash(token)
      });
      if(error)throw error;
      if(!data||typeof data!=='object'||typeof data.available!=='boolean')
        throw new Error('Invalid private insight response');
      if(data.available===false){
        if(data.reason!=='MODULE_DISABLED')throw new Error('Invalid private insight response');
        return respond({insight:{available:false,reason:'MODULE_DISABLED'}},200,origin);
      }
      const bounded=(v:unknown,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max?v:null;
      if(isRank){
        const rank=bounded(data.rank,100_000),count=bounded(data.participants,100_000);
        const points=bounded(data.approved_points,Number.MAX_SAFE_INTEGER);
        const ties=bounded(data.tied_at_rank,100_000);
        if(!rank||!count||rank>count||points===null||!ties||data.privacy_mode!=='SELF_ONLY')
          throw new Error('Invalid private rank response');
        return respond({insight:{available:true,rank,participants:count,
          approved_points:points,tied_at_rank:ties,privacy_mode:'SELF_ONLY'}},200,origin);
      }
      const tickets=bounded(data.issued_tickets,365);
      if(tickets===null||typeof data.claimed_today!=='boolean'||
         typeof data.campaign_day!=='string'||!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(data.campaign_day)||
         data.tickets_are_draw_entries_only!==true)
        throw new Error('Invalid private ticket wallet response');
      return respond({insight:{available:true,issued_tickets:tickets,
        claimed_today:data.claimed_today,campaign_day:data.campaign_day,
        tickets_are_draw_entries_only:true,...finalTicketEntries(data)}},200,origin);
    }
    if(b.action==='participant-achievements'){
      const run=uuid(b.run_id),profile=uuid(b.profile_id);
      const token=typeof b.device_token==='string'?b.device_token:'';
      if(!run||!profile||!/^[0-9a-f]{64}$/i.test(token))
        return respond({error:'Invalid profile credential'},400,origin);
      const {data,error}=await api.rpc('gm_participant_achievements',{
        p_run:run,p_profile:profile,p_credential_hash:await tokenHash(token)
      });
      if(error)throw error;
      if(!data||typeof data!=='object'||typeof data.available!=='boolean')
        throw new Error('Invalid DB achievements acknowledgment');
      // Return a field-level privacy allowlist: new SQL fields can never silently
      // turn an authenticated private summary into a PII or token disclosure.
      const bounded=(v:unknown,max:number)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max?v:null;
      if(data.available===false){
        if(data.reason!=='MODULE_DISABLED')throw new Error('Invalid DB achievements acknowledgment');
        return respond({achievements:{available:false,reason:'MODULE_DISABLED'}},200,origin);
      }
      if(typeof data.levels_enabled!=='boolean'||typeof data.streaks_enabled!=='boolean')
        throw new Error('Invalid DB achievements acknowledgment');
      const level=data.levels_enabled?bounded(data.level,6):null;
      const points=data.levels_enabled?bounded(data.approved_points,Number.MAX_SAFE_INTEGER):null;
      const streak=data.streaks_enabled?bounded(data.streak_days,90):null;
      const date=data.streaks_enabled&&data.last_activity_day!=null?String(data.last_activity_day):null;
      if((data.levels_enabled&&(level===null||level<1||points===null))||
         (data.streaks_enabled&&(streak===null||
           (date!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(date)))))
        throw new Error('Invalid DB achievements acknowledgment');
      return respond({achievements:{available:true,
        levels_enabled:data.levels_enabled,streaks_enabled:data.streaks_enabled,
        level,approved_points:data.levels_enabled?data.approved_points:null,
        streak_days:streak,last_activity_day:date,streak_window_days:90}},200,origin);
    }
    if(b.action==='participant-shop-view'||b.action==='participant-shop-buy'){
      if(Deno.env.get('GIVEMITZ_R30_REWARD_SHOP_ENABLED')!=='true')return respond({code:'MODULE_LOCKED',error:'החנות אינה זמינה.'},409,origin);
      const campaign=uuid(b.campaign_id),run=uuid(b.run_id),profile=uuid(b.profile_id),token=typeof b.device_token==='string'?b.device_token:'';
      const buy=b.action==='participant-shop-buy',item=buy?uuid(b.item_id):null,request=buy?uuid(b.request_id):null;
      if(!campaign||!run||!profile||!/^[0-9a-f]{64}$/i.test(token)||buy&&(!item||!request||b.confirmed!==true||!Number.isSafeInteger(b.version)||b.version<1||b.version>2147483647))return respond({code:'INVALID_INPUT',error:'פרטי המימוש אינם תקינים.'},400,origin);
      const {data,error}=await api.rpc('gm_r30_participant',{p_campaign:campaign,p_run:run,p_profile:profile,p_hash:await tokenHash(token),p_action:buy?'buy':'view',p_item:item,p_version:buy?b.version:null,p_request:request});
      if(error)throw error;
      return respond(buy?purchaseReceipt(data,campaign.toLowerCase(),run.toLowerCase(),profile.toLowerCase(),item!.toLowerCase(),request!.toLowerCase()):participantView(data,campaign.toLowerCase(),run.toLowerCase(),profile.toLowerCase()),200,origin);
    }
    if(b.action==='participant-daily-surprise-state'||b.action==='participant-daily-surprise-claim'){
      const run=uuid(b.run_id),profile=uuid(b.profile_id);
      const token=typeof b.device_token==='string'?b.device_token:'';
      if(!run||!profile||!/^[0-9a-f]{64}$/i.test(token))
        return respond({error:'Invalid profile credential'},400,origin);
      const isClaim=b.action==='participant-daily-surprise-claim';
      if(isClaim&&Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true')return respond({error:'Daily ticket claiming is not enabled',code:'MODULE_LOCKED'},409,origin);
      // This is a credential-gated private action; there is no unauthenticated
      // or public-CDN route to award a daily ticket.
      const {data,error}=await api.rpc(isClaim?'gm_claim_daily_surprise':'gm_daily_surprise_state',{
        p_run:run,p_profile:profile,p_credential_hash:await tokenHash(token)
      });
      if(error)throw error;
      const dateOk=(d:unknown)=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d);
      if(!data||typeof data!=='object'||!dateOk(data.campaign_day)||
         data.award_kind!=='BONUS_TICKET')
        throw new Error('Invalid daily surprise acknowledgment');
      if(isClaim){
        if(typeof data.claimed!=='boolean'||typeof data.already_claimed!=='boolean'||
           data.claimed===data.already_claimed||!uuid(data.award_id)||data.amount!==1)
          throw new Error('Invalid daily surprise acknowledgment');
        return respond({surprise:{claimed:data.claimed,already_claimed:data.already_claimed,
          award_id:data.award_id,campaign_day:data.campaign_day,award_kind:'BONUS_TICKET',amount:1}},200,origin);
      }
      if(typeof data.available!=='boolean'||typeof data.claimed_today!=='boolean'||
         typeof data.enabled!=='boolean'||(data.available&&(!data.enabled||data.claimed_today)))
        throw new Error('Invalid daily surprise acknowledgment');
      return respond({surprise:{available:data.available,claimed_today:data.claimed_today,
        enabled:data.enabled,campaign_day:data.campaign_day,award_kind:'BONUS_TICKET'}},200,origin);
    }
    if(b.action==='participant-report-history'){
      const campaign=uuid(b.campaign_id),profile=uuid(b.profile_id);
      const token=typeof b.device_token==='string'?b.device_token:'';
      const cursor=b.cursor??null,limit=b.limit??30;
      if(!campaign||!profile||!/^[0-9a-f]{64}$/i.test(token)||
        (cursor!==null&&(typeof cursor!=='string'||cursor.length>100))||!Number.isSafeInteger(limit)||limit<1||limit>100)
        return respond({error:'פרטי בקשת ההיסטוריה אינם תקינים.'},400,origin);
      const hash=await tokenHash(token),run=b.run_id===undefined?null:uuid(b.run_id);
      // points_total: everything this participant has (reports, quizzes, bonuses, boxes), not the sum of this page of reports.
      // Same request, so the page makes no extra call; without it (no run, or a run that is not theirs) the list still answers.
      const [{data,error},progress]=await Promise.all([api.rpc('gm_participant_report_history',{
        p_campaign:campaign,p_profile:profile,p_credential_hash:hash,p_cursor:cursor,p_limit:limit
      }),run&&cursor===null?api.rpc('gm_participant_progress',{p_run:run,p_profile:profile,p_credential_hash:hash}):null]);
      if(error)throw error;
      const total=progress&&!progress.error?(progress.data as {score?:unknown}|null)?.score:undefined;
      if(!data||!Array.isArray(data.reports)||data.reports.length>limit||
        !(data.next_cursor===null||typeof data.next_cursor==='string'))throw new Error('Invalid DB batch acknowledgment');
      return respond({reports:data.reports.map((x:any)=>({submission_id:x.submission_id,client_request_id:x.client_request_id,
        mission_id:x.mission_id,mission_title:x.mission_title,quantity:x.quantity,status:x.status,points:x.points,
        reason:x.status==='REJECTED'?x.reason:null,created_at:x.created_at,decided_at:x.decided_at})),next_cursor:data.next_cursor,
        ...(Number.isSafeInteger(total)?{points_total:total}:{}),
        // R126: the group they are in now (the organiser may have moved them). An older database has no such key, and the phone keeps what it knows.
        ...(progress&&!progress.error&&progress.data&&'group_id' in progress.data?{group_id:uuid(progress.data.group_id)}:{})},200,origin);
    }
    if(b.action==='participant-progress'){
      const run=uuid(b.run_id),profile=uuid(b.profile_id);
      const token=typeof b.device_token==='string'?b.device_token:'';
      if(!run||!profile||!/^[0-9a-f]{64}$/i.test(token))
        return respond({error:'Invalid profile credential'},400,origin);
      const {data,error}=await api.rpc('gm_participant_progress',{
        p_run:run,p_profile:profile,p_credential_hash:await tokenHash(token)
      });
      if(error)throw error;
      // W5 S5: field allowlist, like the other participant routes, so a new SQL field never reaches the browser unreviewed.
      // goal_enabled/goal only when the database reports them (R48): the client uses their absence to keep the goal local.
      const d=data as Record<string,unknown>|null;
      const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v);
      if(!d||typeof d!=='object'||Array.isArray(d)||!['score','entries','impact','approved','pending'].every(k=>num(d[k])))
        throw new Error('Invalid progress acknowledgment');
      return respond({progress:{score:d.score,entries:d.entries,impact:d.impact,approved:d.approved,pending:d.pending,
        ...(typeof d.goal_enabled==='boolean'?{goal_enabled:d.goal_enabled,goal:Number.isSafeInteger(d.goal)?d.goal:null}:{})}},200,origin);
    }
    if(b.action==='participant-set-goal'){
      // R48: the participant's private personal goal. Needs candidates/r48_personal_goal_candidate.sql; the database validates again.
      const run=uuid(b.run_id),profile=uuid(b.profile_id);
      const token=typeof b.device_token==='string'?b.device_token:'';
      const goal=b.goal;
      if(!run||!profile||!/^[0-9a-f]{64}$/i.test(token)||!(goal===null||(Number.isSafeInteger(goal)&&goal>=1&&goal<=1_000_000)))
        return respond({error:'Invalid goal'},400,origin);
      const {data,error}=await api.rpc('gm_set_personal_goal',{p_run:run,p_profile:profile,p_credential_hash:await tokenHash(token),p_target:goal});
      if(error){const code=(error as {code?:string}).code;if(code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);if(code==='22023')return respond({error:'Invalid goal'},400,origin);
        if(code==='42501')return respond({error:'Unauthorized profile'},403,origin);if(code==='23514')return respond({error:'Personal goal is off'},409,origin);throw error;}
      if(!data||!(data.goal===null||Number.isSafeInteger(data.goal))||typeof data.changed!=='boolean')throw new Error('Invalid goal acknowledgment');
      return respond({goal:data.goal,changed:data.changed},200,origin);
    }
    if(b.action==='participant-quiz-answer'){
      // R54 quiz: the SAME report path (gm_submit) + the server's grade. The correct answer is never returned.
      const campaign=uuid(b.campaign_id),run=uuid(b.run_id),mission=uuid(b.mission_id),profile=uuid(b.profile_id),request=uuid(b.client_request_id);
      const token=typeof b.device_token==='string'?b.device_token:'',answer=b.answer;
      if(!campaign||!run||!mission||!profile||!request||!/^[0-9a-f]{64}$/i.test(token)||typeof answer!=='string'||answer.length<1||answer.length>80)
        return respond({error:'Invalid quiz answer'},400,origin);
      const {data,error}=await api.rpc('gm_r54_quiz_answer',{p_campaign:campaign.toLowerCase(),p_run:run.toLowerCase(),p_mission:mission.toLowerCase(),
        p_profile:profile.toLowerCase(),p_credential_hash:await tokenHash(token),p_request:request.toLowerCase(),p_answer:answer});
      if(error){if((error as {code?:string}).code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);throw error;}
      if(!data||!uuid(data.submission_id)||typeof data.correct!=='boolean'||!['APPROVED','REJECTED'].includes(data.status)||
         data.correct!==(data.status==='APPROVED')||!Number.isSafeInteger(data.points)||typeof data.replayed!=='boolean')throw new Error('Invalid quiz acknowledgment');
      return respond({submission_id:data.submission_id,correct:data.correct,status:data.status,points:data.points,replayed:data.replayed},200,origin);
    }
    if(typeof b.action==='string'&&(b.action.startsWith('participant-live-')||b.action.startsWith('public-live-'))&&typeof participantLiveRoute==='function'){ const lctx={rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),tokenHash,respond:(d:unknown,st:number)=>respond(d,st,origin),env:(k:string)=>Deno.env.get(k),fetch}; const lv=b.action.startsWith('public-live-')?await publicLiveRoute(b,lctx):await participantLiveRoute(b,lctx); if(lv)return lv; } // GiveMitz Live (R72)
    if(typeof b.action==='string'&&(b.action.startsWith('participant-tehillim-')||b.action.startsWith('participant-wheel-')||b.action==='participant-tickets'||b.action==='public-tehillim')&&typeof participantExtrasRoute==='function'){ const ectx={rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),tokenHash,respond:(d:unknown,st:number)=>respond(d,st,origin)}; const ex=b.action==='public-tehillim'?await publicExtrasRoute(b,ectx):await participantExtrasRoute(b,ectx); if(ex)return ex; } // R73/R74/R75
    if(typeof b.action==='string'&&b.action.startsWith('participant-box')){ const boxes=await participantBoxRoute(b,{rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),tokenHash,respond:(d:unknown,st:number)=>respond(d,st,origin)}); if(boxes)return boxes; } // ws-boxes (R56)
    // ---- ws-participant (R59): own progress on multi-step / unlocked-by / group / shared tasks (credential only) ----
    if(b.action==='participant-missions'){
      const run=uuid(b.run_id),profile=uuid(b.profile_id),token=typeof b.device_token==='string'?b.device_token:'';
      if(!run||!profile||!/^[0-9a-f]{64}$/i.test(token))return respond({error:'Invalid profile credential'},400,origin);
      const {data,error}=await api.rpc('gm_r59_participant_missions',{p_run:run,p_profile:profile,p_credential_hash:await tokenHash(token)});
      if(error){if((error as {code?:string}).code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);throw error;}
      return respond({missions:participantMissions(data)},200,origin);
    }
    if(typeof b.action==='string'&&b.action.startsWith('participant-school-')){ if(b.action==='participant-school-claim'&&(!Deno.env.get('GIVEMITZ_TURNSTILE_SECRET')||(Deno.env.get('GIVEMITZ_RECOVERY_DERIVATION_SECRET')||'').length<32))return respond({error:'Enrollment not configured'},503,origin); const sch=typeof participantSchoolRoute==='function'?await participantSchoolRoute(b,{rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),tokenHash,verifyHuman:(ch:unknown)=>verifyHuman(ch,origin),derive:(p:'session'|'recovery',k:string)=>enrollmentDerivedSecret(p,'r63-claim:'+k),respond:(d:unknown,st:number)=>respond(d,st,origin)}):null; if(sch)return sch; } // ws-schools (R63)
    // Everything below this line requires a verified Supabase Auth token.
    const user=await callerUser(req);
    if(typeof b.action==='string'&&b.action.startsWith('admin-box')){ const boxes=await adminBoxRoute(b,user.id,{rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),tokenHash,respond:(d:unknown,st:number)=>respond(d,st,origin)}); if(boxes)return boxes; } // ws-boxes (R56)
    if(b.action==='account-deletion'&&typeof accountRoute==='function'){ const ac=await accountRoute(b,user,{rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),respond:(d:unknown,st:number)=>respond(d,st,origin)}); if(ac)return ac; } // R102
    if(typeof b.action==='string'&&(b.action.startsWith('admin-tehillim-')||b.action.startsWith('admin-wheel-')||b.action==='admin-tickets'||b.action==='admin-tickets-grant'||b.action.startsWith('admin-tickets-staff-')||b.action==='staff-tickets'||b.action==='staff-tickets-grant')&&typeof adminExtrasRoute==='function'){ const ex=await adminExtrasRoute(b,user.id,{rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),respond:(d:unknown,st:number)=>respond(d,st,origin)}); if(ex)return ex; } // R73/R74/R75
    if(typeof b.action==='string'&&b.action.startsWith('admin-live-')&&typeof adminLiveRoute==='function'){ const lv=await adminLiveRoute(b,user.id,{rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),tokenHash,respond:(d:unknown,st:number)=>respond(d,st,origin),env:(k:string)=>Deno.env.get(k),fetch}); if(lv)return lv; } // GiveMitz Live (R72)
    if(typeof b.action==='string'&&b.action.startsWith('school-')&&typeof adminSchoolRoute==='function'){ const sch=await adminSchoolRoute(b,user.id,{rpc:(n:string,a:unknown)=>api.rpc(n,a as Record<string,unknown>),respond:(d:unknown,st:number)=>respond(d,st,origin)}); if(sch)return sch; } // ws-schools (R63)
    // ---- ws-generator: R57 plan / templates / duplication / AI draft adapter (off). Returns null for other actions.
    if(/^(generator|plan|template|duplicate)-[a-z-]{3,40}$/.test(String(b.action))){const g=await generatorAction(b,user.id,(fn:string,args:unknown)=>api.rpc(fn,args as Record<string,unknown>),Deno.env,fetch);if(g)return respond(g.body,g.status,origin);}
    // R58 (ws-ops): analytics, automations, organization and transfer routes (ops-*). The SQL enforces every scope.
    // (typeof: the Edge test harnesses strip imports and inject only what they use.)
    // ---- ws-infra (R62): accepting an ownership transfer is limited per network and per signed-in account.
    if(abuseGuard&&b.action==='ops-transfer'&&(b.op==='accept'||b.op==='decline')){const limited=await abuseGuard.check(req,'transfer','user:'+user.id);if(limited)return tooMany(limited,origin);}
    const opsResponse=typeof handleOpsAction==='function'?await handleOpsAction(b,{userId:user.id,second:(user.factors??[]).some((f:{status?:string})=>f?.status==='verified'),token:(req.headers.get('authorization')||'').replace(/^Bearer /i,''),rpc:(n:string,a:Record<string,unknown>)=>api.rpc(n,a),respond:(d:unknown,st:number)=>respond(d,st,origin)}):null;
    if(opsResponse)return opsResponse;
    // ws-city (R67): city organiser and unit-owner routes. The SQL enforces every scope (city owner / campaign owner).
    const cityResponse=typeof handleCityAction==='function'?await handleCityAction(b,{userId:user.id,rpc:(n:string,a:Record<string,unknown>)=>api.rpc(n,a),respond:(d:unknown,st:number)=>respond(d,st,origin)}):null;
    if(cityResponse)return cityResponse;
    // ws-mcp (R66): the manager's inbox of drafts prepared by Claude (mcp-drafts, mcp-draft-decide). The SQL enforces every scope.
    const mcpDrafts=typeof handleMcpDraftsAction==='function'?await handleMcpDraftsAction(b,{userId:user.id,rpc:(n:string,a:Record<string,unknown>)=>api.rpc(n,a),respond:(d:unknown,st:number)=>respond(d,st,origin)}):null;
    if(mcpDrafts)return mcpDrafts;
    if(b.action==='admin-list-participants'){
      const campaign=uuid(b.campaign_id),group=b.group_id==null?null:uuid(b.group_id);
      const cursor=b.cursor??null,limit=b.limit??50,q=b.q??'';
      if(!campaign||(b.group_id!=null&&!group)||(cursor!==null&&(typeof cursor!=='string'||cursor.length>100))||
        !Number.isSafeInteger(limit)||limit<1||limit>100||typeof q!=='string'||q.length>80)
        return respond({error:'פרטי חיפוש המשתתפים אינם תקינים.'},400,origin);
      const {data,error}=await api.rpc('gm_admin_list_participants',{
        p_owner:user.id,p_campaign:campaign,p_cursor:cursor,p_limit:limit,p_group:group,p_q:q
      });
      if(error)throw error;
      if(!data||!Array.isArray(data.participants)||data.participants.length>limit||
        !(data.next_cursor===null||typeof data.next_cursor==='string'))throw new Error('Invalid DB batch acknowledgment');
      return respond({participants:data.participants.map((x:any)=>({profile_id:x.profile_id,alias:x.alias,group_id:x.group_id,
        approved_points:x.approved_points,approved_reports:x.approved_reports,pending_reports:x.pending_reports,
        last_report_at:x.last_report_at,created_at:x.created_at})),next_cursor:data.next_cursor},200,origin);
    }
    if(b.action==='reject-submissions-batch'){
      const ids=b.submission_ids,reason=typeof b.reason==='string'?b.reason.trim():'';
      if(!Array.isArray(ids)||ids.length<1||ids.length>50||ids.some(x=>!uuid(x))||
        new Set(ids.map(x=>x.toLowerCase())).size!==ids.length||reason.length<3||reason.length>300)
        return respond({error:'יש לבחור דיווחים וסיבת דחייה תקינה.'},400,origin);
      const {data,error}=await api.rpc('gm_reject_submissions_batch',{p_owner:user.id,p_submission_ids:ids,p_reason:reason});
      if(error)throw error;
      if(!Array.isArray(data)||data.length!==ids.length||data.some((x:any,i:number)=>!x||
        x.submission_id!==ids[i].toLowerCase()||!['REJECTED','ALREADY_REJECTED','NOT_PENDING','FORBIDDEN'].includes(x.result)))
        throw new Error('Invalid DB batch acknowledgment');
      return respond({results:data.map((x:any)=>({submission_id:x.submission_id,result:x.result}))},200,origin);
    }
    if(b.action==='slug-available'){
      const slug=typeof b.slug==='string'?b.slug:'';
      if(!/^[a-z0-9-]{6,100}$/.test(slug))
        return respond({error:'Invalid slug',code:'INVALID_SLUG'},400,origin);
      // Advisory only. Race-safe reservation occurs at the unique DB index.
      const {data,error}=await api.from('campaigns').select('id').eq('slug',slug).limit(1).maybeSingle();
      if(error)throw error;
      return respond({slug,available:data===null},200,origin);
    }
    if(b.action==='admin-set-slug'){
      const campaign=uuid(b.campaign_id),slug=typeof b.slug==='string'?b.slug:'';
      if(!campaign||!/^[a-z0-9-]{6,100}$/.test(slug))
        return respond({error:'Invalid slug',code:'INVALID_SLUG'},400,origin);
      const {data,error}=await api.rpc('gm_set_draft_campaign_slug',{
        p_owner:user.id,p_campaign:campaign,p_slug:slug
      });
      if(error){
        if(error.code==='23505')return respond({error:'Slug unavailable',code:'SLUG_TAKEN'},409,origin);
        if(error.code==='23514')return respond({error:'Campaign permalink is locked',code:'SLUG_LOCKED'},409,origin);
        throw error;
      }
      if(!data||data.campaign_id!==campaign||data.slug!==slug||
         typeof data.unchanged!=='boolean')throw new Error('Invalid slug acknowledgment');
      return respond({campaign:{id:campaign,slug,unchanged:data.unchanged}},200,origin);
    }
    if(b.action==='create-campaign'){
      const requestId=uuid(b.client_request_id);
      if(!requestId||!b.draft||typeof b.draft!=='object'||Array.isArray(b.draft))return respond({error:'Invalid creation request'},400,origin);
      const {data,error}=await api.rpc('gm_create_campaign_idempotent',{p_owner:user.id,p_request_id:requestId.toLowerCase(),p_draft:b.draft});
      if(error)throw error;
      if(!uuid(data?.campaign_id)||typeof data.replayed!=='boolean')throw new Error('Invalid creation acknowledgment');
      // DRAFT is the original creation receipt, not the current campaign state.
      return respond({campaign_id:data.campaign_id,status:'DRAFT',replayed:data.replayed},200,origin);
    }
    if(b.action==='list-my-campaigns'){
      const {data,error}=await api.rpc('gm_admin_list_campaigns',{p_owner:user.id});
      if(error)throw error;
      if(!Array.isArray(data)||data.length>100)throw new Error('Invalid campaign list acknowledgment');
      return respond({campaigns:data},200,origin);
    }
    if(b.action==='get-admin-campaign'){
      const id=uuid(b.campaign_id);
      if(!id)return respond({error:'Invalid campaign'},400,origin);
      const {data,error}=await api.rpc('gm_admin_campaign_record',{p_owner:user.id,p_campaign:id});
      if(error)throw error;
      if(!data||data.id!==id.toLowerCase()||!Number.isSafeInteger(data.version))throw new Error('Invalid campaign acknowledgment');
      // R54: capabilities come from the database; features that also need an Edge flag are reported off until it is set.
      if(data.capabilities&&typeof data.capabilities==='object'&&!Array.isArray(data.capabilities))
        data.capabilities={...data.capabilities,reward_shop:data.capabilities.reward_shop===true&&Deno.env.get('GIVEMITZ_R30_REWARD_SHOP_ENABLED')==='true',
          studio_history_v1:data.capabilities.studio_history_v1===true&&Deno.env.get('GIVEMITZ_R28_STUDIO_HISTORY_ENABLED')==='true',raffles:false,wheel:false};
      return respond({campaign:data},200,origin);
    }
    if(b.action==='admin-update-campaign'){
      const campaign=uuid(b.campaign_id),revision=b.expected_version??b.expected_revision;
      const patch=b.patch;
      if(!campaign||!Number.isSafeInteger(revision as number)||(revision as number)<1||(revision as number)>1000000000||
         (b.expected_version!==undefined&&b.expected_revision!==undefined&&b.expected_version!==b.expected_revision)||
         !patch||typeof patch!=='object'||Array.isArray(patch)||new TextEncoder().encode(JSON.stringify(patch)).length>16000)
        return respond({error:'Invalid campaign request'},400,origin);
      // Legacy S37 callers use expected_revision, and retain the prior idempotent brand behavior.
      if(b.expected_version===undefined&&Object.keys(patch).every(k=>['name','description','theme_key','name_privacy'].includes(k))){
        const {data:legacy,error:legacyError}=await api.rpc('gm_update_campaign_brand',{p_owner:user.id,p_campaign:campaign,p_expected_revision:revision,p_patch:patch});
        if(legacyError)throw legacyError;
        if(!legacy||legacy.campaign_id!==campaign.toLowerCase()||!Number.isSafeInteger(legacy.revision))throw new Error('Invalid branding acknowledgment');
        const {data:record,error:recordError}=await api.rpc('gm_admin_campaign_record',{p_owner:user.id,p_campaign:campaign});
        if(recordError)throw recordError;
        return respond({campaign:{...record,revision:legacy.revision,unchanged:legacy.unchanged}},200,origin);
      }
      const {data,error}=await api.rpc('gm_update_campaign_s39',{p_owner:user.id,p_campaign:campaign,p_expected_version:revision,p_patch:patch});
      if(error)throw error;
      if(!data||data.id!==campaign.toLowerCase()||!Number.isSafeInteger(data.version))throw new Error('Invalid campaign update acknowledgment');
      return respond({campaign:data},200,origin);
    }
    if(b.action==='admin-set-levels'){
      // R46: owner-defined display ranks. Needs candidates/r46_levels_candidate.sql; the database validates again.
      const campaign=uuid(b.campaign_id),levels=b.levels;
      if(!campaign||!(levels===null||(Array.isArray(levels)&&levels.length>=2&&levels.length<=8&&JSON.stringify(levels).length<=1200)))
        return respond({error:'Invalid campaign request'},400,origin);
      const {data,error}=await api.rpc('gm_set_campaign_levels',{p_owner:user.id,p_campaign:campaign,p_levels:levels});
      if(error){const code=(error as {code?:string}).code;if(code==='22023')return respond({error:'Invalid levels'},400,origin);if(code==='42501')return respond({error:'Levels are not available for this campaign'},403,origin);throw error;}
      if(!data||data.campaign_id!==campaign.toLowerCase()||!Array.isArray(data.levels))throw new Error('Invalid levels acknowledgment');
      return respond({levels:data.levels,changed:data.changed===true},200,origin);
    }
    if(b.action==='admin-set-personal-goal'){
      // R48: organizer switch for the private personal goal. Needs candidates/r48_personal_goal_candidate.sql; fails closed without it.
      const campaign=uuid(b.campaign_id);
      if(!campaign||typeof b.on!=='boolean')return respond({error:'Invalid campaign request'},400,origin);
      const {data,error}=await api.rpc('gm_set_campaign_personal_goal',{p_owner:user.id,p_campaign:campaign,p_on:b.on});
      if(error){const code=(error as {code?:string}).code;if(code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);if(code==='42501')return respond({error:'Personal goal switch is not available for this campaign'},403,origin);throw error;}
      if(!data||data.campaign_id!==campaign.toLowerCase()||typeof data.personal_goal_enabled!=='boolean')throw new Error('Invalid personal goal acknowledgment');
      return respond({personal_goal_enabled:data.personal_goal_enabled,changed:data.changed===true},200,origin);
    }
    if(b.action==='admin-double-hour'){
      // R49: "שעת כפל". Needs candidates/r49_double_hour_candidate.sql (on R33's bonus windows); fails closed without it.
      const campaign=uuid(b.campaign_id),op=b.op;
      if(!campaign||!['read','start','stop'].includes(op as string))return respond({error:'Invalid campaign request'},400,origin);
      const {data,error}=await api.rpc('gm_r49_double_hour',{p_actor:user.id,p_campaign:campaign,p_action:op});
      if(error){const code=(error as {code?:string}).code;if(code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);if(code==='42501')return respond({error:'Double hour is not available for this campaign'},403,origin);
        if(code==='23505'||code==='23514')return respond({code:'CONFLICT',error:'Double hour cannot start now'},409,origin);throw error;}
      const iso=(x:unknown)=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x);
      const w=data?.window;
      if(!data||data.campaign_id!==campaign.toLowerCase()||typeof data.active!=='boolean'||typeof data.changed!=='boolean'||
         !Number.isSafeInteger(data.used)||!Number.isSafeInteger(data.max)||!(w===null||(w&&iso(w.starts_at)&&iso(w.ends_at))))
        throw new Error('Invalid double hour acknowledgment');
      return respond({double_hour:{active:data.active,window:w?{starts_at:w.starts_at,ends_at:w.ends_at}:null,used:data.used,max:data.max,multiplier:2,changed:data.changed}},200,origin);
    }
    if(b.action==='admin-set-daily-challenge'){
      // R54: daily challenge switch (owner). Fails closed (MODULE_LOCKED) without candidates/r54_game_modules_candidate.sql.
      const campaign=uuid(b.campaign_id);
      if(!campaign||typeof b.on!=='boolean')return respond({error:'Invalid campaign request'},400,origin);
      const {data,error}=await api.rpc('gm_r54_set_daily_challenge',{p_owner:user.id,p_campaign:campaign,p_on:b.on});
      if(error){const code=(error as {code?:string}).code;if(code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);throw error;}
      if(!data||data.campaign_id!==campaign.toLowerCase()||typeof data.daily_challenge_enabled!=='boolean'||typeof data.changed!=='boolean')throw new Error('Invalid daily challenge acknowledgment');
      return respond({daily_challenge_enabled:data.daily_challenge_enabled,changed:data.changed},200,origin);
    }
    if(b.action==='admin-flash-window'){
      // R54: flash task window (owner). starts_at null = now; ends_at null clears the window.
      const campaign=uuid(b.campaign_id),mission=uuid(b.mission_id),version=b.expected_version;
      const when=(x:unknown)=>x===null||(typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x)));
      if(!campaign||!mission||!Number.isSafeInteger(version as number)||(version as number)<1||(version as number)>2147483646||
         !when(b.starts_at??null)||!when(b.ends_at??null)||(b.ends_at==null&&b.starts_at!=null))
        return respond({error:'Invalid flash window'},400,origin);
      const iso=(x:unknown)=>x==null?null:new Date(x as string).toISOString();
      const {data,error}=await api.rpc('gm_r54_flash_window',{p_owner:user.id,p_campaign:campaign,p_mission:mission,p_version:version,p_starts:iso(b.starts_at),p_ends:iso(b.ends_at)});
      if(error){const code=(error as {code?:string}).code;if(code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);throw error;}
      if(!data||data.mission_id!==mission.toLowerCase()||!Number.isSafeInteger(data.version)||typeof data.changed!=='boolean')throw new Error('Invalid flash acknowledgment');
      return respond({mission_id:data.mission_id,version:data.version,scheduled_from:data.scheduled_from??null,available_until:data.available_until??null,changed:data.changed},200,origin);
    }
    if(b.action==='admin-mission-rules'){
      // ---- ws-participant (R59): owner reads all rules (+progress) or saves one mission's rules (optimistic version) ----
      const campaign=uuid(b.campaign_id),op=b.op,mission=op==='save'?uuid(b.mission_id):null,version=b.expected_version;
      const rules=op==='save'?missionRulesInput(b.rules):null;
      if(!campaign||!['read','save'].includes(op as string)||(op==='save'&&(!mission||!rules||!Number.isSafeInteger(version as number)||(version as number)<0||(version as number)>2147483646)))
        return respond({error:'Invalid mission rules'},400,origin);
      const {data,error}=op==='read'?await api.rpc('gm_r59_admin_mission_rules',{p_owner:user.id,p_campaign:campaign})
        :await api.rpc('gm_r59_save_mission_rules',{p_owner:user.id,p_campaign:campaign,p_mission:mission,p_version:version,p_rules:rules});
      if(error){if((error as {code?:string}).code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);throw error;}
      return respond(op==='read'?{mission_rules:adminMissionRules(data)}:{mission_rule:savedMissionRules(data,mission!)},200,origin);
    }
    if(b.action==='admin-quiz'){
      // R54: quiz answer key (owner only). The key is returned only here, to the owner.
      const campaign=uuid(b.campaign_id),mission=uuid(b.mission_id),op=b.op,version=b.expected_version;
      const opts=b.options;
      if(!campaign||!mission||!['read','save','clear'].includes(op as string)||
         (op!=='read'&&(!Number.isSafeInteger(version as number)||(version as number)<1||(version as number)>2147483646))||
         (op==='save'&&(!Array.isArray(opts)||opts.length<2||opts.length>6||opts.some(x=>typeof x!=='string'||x.length<1||x.length>80)||typeof b.correct!=='string'||b.correct.length>80)))
        return respond({error:'Invalid quiz request'},400,origin);
      const {data,error}=await api.rpc('gm_r54_quiz',{p_owner:user.id,p_campaign:campaign,p_action:op,p_mission:mission,
        p_version:op==='read'?null:version,p_options:op==='save'?opts:null,p_correct:op==='save'?b.correct:null});
      if(error){const code=(error as {code?:string}).code;if(code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);throw error;}
      if(!data||data.mission_id!==mission.toLowerCase()||typeof data.configured!=='boolean'||typeof data.locked!=='boolean'||!Number.isSafeInteger(data.version))throw new Error('Invalid quiz acknowledgment');
      return respond({quiz:{mission_id:data.mission_id,configured:data.configured,options:data.configured?data.options:null,correct:data.configured?data.correct:null,
        version:data.version,locked:data.locked,changed:data.changed===true}},200,origin);
    }
    if(b.action==='admin-set-search'){
      // R44: owner opt-in for appearing in Google. Needs candidates/r44_campaign_search_candidate.sql; fails closed without it.
      const campaign=uuid(b.campaign_id);
      if(!campaign||typeof b.on!=='boolean')return respond({error:'Invalid campaign request'},400,origin);
      const {data,error}=await api.rpc('gm_set_campaign_search',{p_owner:user.id,p_campaign:campaign,p_on:b.on});
      if(error){if((error as {code?:string}).code==='42501')return respond({error:'Search appearance is not available for this campaign'},403,origin);throw error;}
      if(!data||data.campaign_id!==campaign.toLowerCase())throw new Error('Invalid search acknowledgment');
      return respond({search:data},200,origin);
    }
    if(b.action==='admin-assign-group'){
      const campaign=uuid(b.campaign_id),profile=uuid(b.profile_id),group=b.group_id===null?null:uuid(b.group_id);
      if(!campaign||!profile||(b.group_id!==null&&!group))return respond({error:'Invalid group assignment'},400,origin);
      const {data,error}=await api.rpc('gm_admin_assign_group',{p_owner:user.id,p_campaign:campaign,p_profile:profile,p_group:group});
      if(error)throw error;
      if(!data||data.profile_id!==profile.toLowerCase()||data.group_id!==(group?.toLowerCase()??null)||typeof data.unchanged!=='boolean')throw new Error('Invalid group assignment acknowledgment');
      return respond({participant:{profile_id:data.profile_id,group_id:data.group_id,unchanged:data.unchanged}},200,origin);
    }
    if(b.action==='admin-media-upload-url'){
      // W5 S2: legacy path, raw bytes into a public bucket (no re-encode, so photo metadata such as GPS would stay public).
      // The app uploads through campaign-media (canonical PNG). Off unless explicitly re-enabled.
      if(Deno.env.get('GIVEMITZ_LEGACY_STORAGE_UPLOAD_ENABLED')!=='true')return respond({code:'MODULE_LOCKED',error:ERROR_MESSAGES.MODULE_LOCKED},409,origin);
      const campaign=uuid(b.campaign_id),kind=b.kind,contentType=b.content_type,bytes=b.bytes;
      if(!campaign||!['cover','logo'].includes(kind)||!['image/webp','image/jpeg','image/png'].includes(contentType)||!Number.isSafeInteger(bytes)||bytes<1||bytes>(kind==='logo'?524288:2097152))return respond({error:'Invalid media request'},400,origin);
      const {data:path,error}=await api.rpc('gm_admin_media_path',{p_owner:user.id,p_campaign:campaign,p_kind:kind,p_content_type:contentType,p_bytes:bytes});
      if(error)throw error;
      const ext=contentType==='image/webp'?'webp':contentType==='image/jpeg'?'jpg':'png';
      if(typeof path!=='string'||!path.startsWith(`campaigns/${campaign.toLowerCase()}/${kind}-`)||!path.endsWith('.'+ext)||!uuid(path.slice(`campaigns/${campaign.toLowerCase()}/${kind}-`.length,-ext.length-1)))throw new Error('Invalid signed upload path');
      const bucket=api.storage.from(kind==='logo'?'givemitz-campaign-logos':'givemitz-campaign-media');
      const {data:signed,error:signError}=await bucket.createSignedUploadUrl(path,{upsert:false});
      if(signError)throw signError;
      if(!signed||typeof signed.signedUrl!=='string'||typeof signed.token!=='string')throw new Error('Invalid signed upload acknowledgment');
      const {data:publicData}=bucket.getPublicUrl(path);
      return respond({path,signed_url:signed.signedUrl,token:signed.token,public_url:publicData.publicUrl},200,origin);
    }
    if(b.action==='admin-get-modules'){
      const campaign=uuid(b.campaign_id);
      if(!campaign)return respond({error:'Invalid campaign'},400,origin);
      const {data,error}=await api.rpc('gm_get_campaign_modules',{
        p_owner:user.id,p_campaign:campaign
      });
      if(error)throw error;
      // Only server-computed and campaign-owned configuration is returned.
      return respond({modules:data},200,origin);
    }
    if(b.action==='admin-set-modules'){
      const campaign=uuid(b.campaign_id);
      const changes=b.overrides;
      if(!campaign||!changes||typeof changes!=='object'||Array.isArray(changes)||
        new TextEncoder().encode(JSON.stringify(changes)).length>1024)
        return respond({error:'Invalid campaign module changes'},400,origin);
      const {data,error}=await api.rpc('gm_set_campaign_modules',{
        p_owner:user.id,p_campaign:campaign,p_patch:changes
      });
      if(error)throw error;
      return respond({modules:data},200,origin);
    }
    if(b.action==='admin-get-story'||b.action==='admin-set-story'){
      const campaign=uuid(b.campaign_id);
      if(!campaign)return respond({error:'Invalid campaign'},400,origin);
      const change=b.action==='admin-set-story';
      if(change&&(!b.patch||typeof b.patch!=='object'||Array.isArray(b.patch)||
         JSON.stringify(b.patch).length>9000))return respond({error:'Invalid story'},400,origin);
      const {data,error}=await api.rpc(change?'gm_set_campaign_story':'gm_get_campaign_story',{
        p_owner:user.id,p_campaign:campaign,...(change?{p_patch:b.patch}:{})
      });
      if(error)throw error;
      if(!data||data.campaign_id!==campaign||data.version!==1||
         typeof data.rules!=='string'||data.rules.length>1800||
         !Array.isArray(data.announcements)||data.announcements.length>4||
         !Array.isArray(data.prizes)||data.prizes.length>8||
         !Array.isArray(data.spotlights)||data.spotlights.length>6||
         !Number.isSafeInteger(data.revision)||data.revision<0)
        throw new Error('Invalid campaign story response');
      // Explicit field allowlist: internal metadata and personal data never escape.
      return respond({story:{version:1,campaign_id:campaign,revision:data.revision,
        rules:data.rules,announcements:data.announcements.map((a:{text:string;starts_at:string;ends_at:string})=>({
          text:a.text,starts_at:a.starts_at,ends_at:a.ends_at})),
        prizes:data.prizes.map((p:{title:string;description:string})=>({title:p.title,description:p.description})),
        spotlights:data.spotlights.map((p:{mission_id:string;starts_at:string;ends_at:string})=>({
          mission_id:p.mission_id,starts_at:p.starts_at,ends_at:p.ends_at}))}},200,origin);
    }
    if(b.action==='admin-raffle-status'){
      const run=uuid(b.run_id);
      if(!run)return respond({error:'Invalid run'},400,origin);
      // Manager-only SQL RPC verifies ownership; no public winner identities.
      const {data,error}=await api.rpc('gm_raffle_admin_status',{
        p_owner:user.id,p_run:run
      });
      if(error)throw error;
      if(b.campaign_id!=null&&(!uuid(b.campaign_id)||data?.campaign_id!==b.campaign_id.toLowerCase()))return respond({error:'Campaign context mismatch',code:'FORBIDDEN'},403,origin);
      if(!data||data.run_id!==run||typeof data.eligible_tickets!=='number'||
         typeof data.closed!=='boolean'||typeof data.enabled!=='boolean')
        throw new Error('Invalid raffle status response');
      // Explicit field allowlist: even a future SQL return must not smuggle
      // private tokens, email, or cross-tenant rows into an admin response.
      let draw:null|Record<string,unknown>=null;
      if(data.draw!==null&&data.draw!==undefined){
        const d=data.draw;
        if(!d||!uuid(d.id)||!uuid(d.winning_claim_id)||
           typeof d.prize_name!=='string'||d.prize_name.length>100||
           (d.winner_alias!==null&&d.winner_alias!==undefined&&
             (typeof d.winner_alias!=='string'||d.winner_alias.length>50))||
           typeof d.terms_sha256!=='string'||!/^[a-f0-9]{64}$/.test(d.terms_sha256)||
           !Number.isSafeInteger(d.eligible_tickets)||d.eligible_tickets<1||
           !Number.isSafeInteger(d.selected_index)||d.selected_index<0||
           d.selected_index>=d.eligible_tickets||typeof d.entropy_hex!=='string'||
           !/^[a-f0-9]{16}$/.test(d.entropy_hex))
          throw new Error('Invalid raffle receipt');
        draw={id:d.id,prize_name:d.prize_name,winning_claim_id:d.winning_claim_id,
          winner_alias:d.winner_alias??null,terms_sha256:d.terms_sha256,
          eligible_tickets:d.eligible_tickets,selected_index:d.selected_index,
          entropy_hex:d.entropy_hex,algorithm:'crypto_rejection_sampling_64bit_v1',
          drawn_at:d.drawn_at};
      }
      return respond({raffle:{run_id:run,eligible_tickets:data.eligible_tickets,
        closed:data.closed,enabled:data.enabled,draw}},200,origin);
    }
    if(b.action==='admin-raffle-draw'){
      const run=uuid(b.run_id),requestId=uuid(b.request_id);
      const prize=typeof b.prize_name==='string'?b.prize_name.trim():'';
      const terms=typeof b.terms_text==='string'?b.terms_text.trim():'';
      // An irreversible draw requires an explicit owner click; never a polling
      // call, implicit component mount, or client-generated random number.
      if(!run||!requestId||b.confirm!=='DRAW_ONCE'||prize.length<3||prize.length>100||
         terms.length<40||terms.length>2000)
        return respond({error:'Explicit draw confirmation, prize and campaign terms required'},400,origin);
      // Feature gate OFF by default even for staging. Enable only after
      // test evidence and campaign-specific launch review.
      if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true')
        return respond({error:'Raffle drawing is not enabled',code:'MODULE_LOCKED'},409,origin);
      if(b.campaign_id!=null){const campaign=uuid(b.campaign_id);if(!campaign)return respond({error:'Invalid campaign'},400,origin);const {data:matching,error:scopeError}=await api.from('campaign_runs').select('id').eq('id',run).eq('campaign_id',campaign).maybeSingle();if(scopeError)throw scopeError;if(!matching)return respond({error:'Campaign context mismatch',code:'FORBIDDEN'},403,origin);}
      const {data,error}=await api.rpc('gm_raffle_draw',{
        p_owner:user.id,p_run:run,p_request_id:requestId,
        p_prize_name:prize,p_terms:terms
      });
      if(error)throw error;
      if(!data||data.run_id!==run||!uuid(data.winning_claim_id)||
         !uuid(data.id)||!Number.isSafeInteger(data.eligible_tickets)||
         data.eligible_tickets<1||data.eligible_tickets>500000||
         !Number.isSafeInteger(data.selected_index)||data.selected_index<0||
         data.selected_index>=data.eligible_tickets||
         typeof data.entropy_hex!=='string'||!/^[a-f0-9]{16}$/.test(data.entropy_hex)||
         typeof data.terms_sha256!=='string'||!/^[a-f0-9]{64}$/.test(data.terms_sha256)||
         typeof data.already_drawn!=='boolean')
        throw new Error('Invalid raffle draw receipt');
      return respond({raffle:{id:data.id,run_id:run,winning_claim_id:data.winning_claim_id,
        eligible_tickets:data.eligible_tickets,selected_index:data.selected_index,
        entropy_hex:data.entropy_hex,terms_sha256:data.terms_sha256,
        algorithm:'crypto_rejection_sampling_64bit_v1',already_drawn:data.already_drawn}},200,origin);
    }
    if(b.action==='admin-overview'){
      // Private owner-only read, even though the source projection is public-safe.
      // Reusing the PG aggregate avoids an unbounded service-role client-side scan.
      const id=uuid(b.campaign_id);
      if(!id)return respond({error:'Invalid campaign'},400,origin);
      const {data:org,error:orgErr}=await api.from('organizations').select('id').eq('owner_id',user.id).maybeSingle();
      if(orgErr)throw orgErr;
      if(!org)return respond({error:'Not found'},404,origin);
      const {data:owned,error:ownErr}=await api.from('campaigns').select('id,status')
        .eq('id',id).eq('organization_id',org.id).maybeSingle();
      if(ownErr)throw ownErr;
      if(!owned)return respond({error:'Not found'},404,origin);
      // Drafts and cancelled campaigns are deliberately not projected into
      // the public CDN. An unavailable projection is UNKNOWN, never fake zeroes.
      if(!['FREE_ACTIVE','LIVE','ENDED'].includes(owned.status))
        return respond({overview:{available:false,reason:'NO_ACTIVE_PUBLIC_RUN'}},200,origin);
      const {data,error}=await api.rpc('gm_public_snapshot_payload',{p_campaign:id});
      if(error)throw error;
      if(!data||data?.config?.campaign_id!==id||!data?.totals||!Array.isArray(data.groups))
        return respond({overview:{available:false,reason:'PROJECTION_UNAVAILABLE'}},200,origin);
      const t=data.totals;
      // No personal aliases, report answers, email, tokens, or payment rows.
      return respond({overview:{available:true,
        participants:t.participants,approved_reports:t.approved_reports,
        goal_impact:t.goal_impact,points:t.points,
        goal_unit:data.campaign?.goal_unit??null,
        groups:data.groups.slice(0,40).map((g:any)=>({name:g.name,points:g.points,id:g.id,color:g.color,participants:g.participants,impact_by_unit:g.impact_by_unit})),
        generated_at:data.generated_at}},200,origin);
    }
    if(b.action==='admin-mission-catalog'||b.action==='admin-submission-queue'||
       b.action==='admin-campaign-analytics'){
      const campaign=uuid(b.campaign_id);
      if(!campaign)return respond({error:'Invalid campaign'},400,origin);
      const mode=String(b.action);
      if(mode==='admin-mission-catalog'){
        const {data,error}=await api.rpc('gm_admin_mission_catalog',{
          p_owner:user.id,p_campaign:campaign
        });
        if(error)throw error;
        if(!data||data.campaign_id!==campaign||!Array.isArray(data.missions)||
           data.missions.length>100||typeof data.editable!=='boolean')
          throw new Error('Invalid mission catalog acknowledgment');
        return respond({catalog:data},200,origin);
      }
      if(mode==='admin-campaign-analytics'){
        const {data,error}=await api.rpc('gm_admin_campaign_analytics',{
          p_owner:user.id,p_campaign:campaign
        });
        if(error)throw error;
        if(!data||data.campaign_id!==campaign||typeof data.available!=='boolean'||
           (data.available&&(!data.reports||!data.ledgers||
             !Array.isArray(data.daily_approved)||data.daily_approved.length>31||
             !Array.isArray(data.top_missions)||data.top_missions.length>20||
             !Array.isArray(data.impact_by_unit)||data.impact_by_unit.length>25)))
          throw new Error('Invalid campaign analytics acknowledgment');
        return respond({analytics:data},200,origin);
      }
      const status=b.status??'PENDING';
      const limit=b.limit??20;
      const after=b.next_cursor;
      if(typeof status!=='string'||!['ALL','PENDING','APPROVED','REJECTED'].includes(status)||
         !Number.isSafeInteger(limit)||Number(limit)<1||Number(limit)>50||
         (after!==undefined&&after!==null&&(
           typeof after!=='object'||Array.isArray(after)||
           typeof (after as {before_at?:unknown}).before_at!=='string'||
           !Number.isFinite(Date.parse((after as {before_at:string}).before_at))||
           !uuid((after as {before_id?:unknown}).before_id))))
        return respond({error:'Invalid report query'},400,origin);
      const {data,error}=await api.rpc('gm_admin_submission_queue',{
        p_owner:user.id,p_campaign:campaign,p_status:status,p_limit:limit,
        p_before_at:after?(after as {before_at:string}).before_at:null,
        p_before_id:after?(after as {before_id:string}).before_id:null
      });
      if(error)throw error;
      if(!data||data.campaign_id!==campaign||!Array.isArray(data.submissions)||
         data.submissions.length>Number(limit)||typeof data.has_more!=='boolean'||
         (data.has_more&&(!data.next_cursor||!uuid(data.next_cursor.before_id)||
           typeof data.next_cursor.before_at!=='string')))
        throw new Error('Invalid submission queue acknowledgment');
      return respond({queue:data},200,origin);
    }
    if(b.action==='admin-save-draft-mission'){
      const campaign=uuid(b.campaign_id),mission=uuid(b.mission_id);
      const version=b.expected_version;
      if(!campaign||!mission||!Number.isSafeInteger(version as number)||
         (version as number)<0||(version as number)>100000||
         !b.spec||typeof b.spec!=='object'||Array.isArray(b.spec))
        return respond({error:'Invalid draft mission request'},400,origin);
      if(b.spec.proof_mode!=null&&b.spec.proof_mode!=='NONE'&&Deno.env.get('GIVEMITZ_PRIVATE_PROOF_ENABLED')!=='true')
        return respond({error:'Private proof is not enabled',code:'MODULE_LOCKED'},409,origin);
      const {data,error}=await api.rpc('gm_save_mission_s39',{
        p_owner:user.id,p_campaign:campaign,p_mission:mission,
        p_expected_version:version,p_spec:b.spec
      });
      if(error)throw error;
      if(!data||data.mission_id!==mission||!Number.isSafeInteger(data.version)||
         data.version<1||typeof data.created!=='boolean'||typeof data.unchanged!=='boolean')
        throw new Error('Invalid mission save acknowledgment');
      return respond({mission:{id:mission,version:data.version,created:data.created,
        unchanged:data.unchanged}},200,origin);
    }
    if(b.action==='admin-pending-submissions'){
      // W5 S6: deprecated direct table read; the app uses admin-submission-queue. Off unless explicitly re-enabled.
      if(Deno.env.get('GIVEMITZ_LEGACY_PENDING_READ_ENABLED')!=='true')return respond({code:'MODULE_LOCKED',error:ERROR_MESSAGES.MODULE_LOCKED},409,origin);
      const id=uuid(b.campaign_id);
      if(!id)return respond({error:'Invalid campaign'},400,origin);
      const {data:org,error:orgErr}=await api.from('organizations').select('id').eq('owner_id',user.id).maybeSingle();
      if(orgErr)throw orgErr;
      if(!org)return respond({error:'Not found'},404,origin);
      const {data:owned,error:ownErr}=await api.from('campaigns').select('id').eq('id',id).eq('organization_id',org.id).maybeSingle();
      if(ownErr)throw ownErr;
      if(!owned)return respond({error:'Not found'},404,origin);
      const {data,error}=await api.from('submissions').select('id,status,quantity,created_at,participant_profiles(alias),missions(title)')
        .eq('campaign_id',id).eq('status','PENDING').order('created_at',{ascending:false}).limit(50);
      if(error)throw error;
      const response=respond({submissions:data||[],page_limit:50},200,origin);
      response.headers.set('Deprecation','true');
      console.info('GiveMitz deprecated action: admin-pending-submissions');
      return response;
    }
    if(b.action==='activate-free'){
      const campaign=uuid(b.campaign_id);
      if(!campaign)return respond({error:'Invalid campaign'},400,origin);
      // Free activation is available after email verification, not organization vetting.
      // Paid upgrades and repeated free launches are prevented in the DB transaction.
      if(!user.email_confirmed_at)return respond({error:'Email verification required',code:'EMAIL_NOT_VERIFIED'},403,origin);
      const {data,error}=await api.rpc('gm_activate_free',{p_owner:user.id,p_campaign:campaign});
      if(error)throw error;
      return respond({activation:data,status:'FREE_ACTIVE'},200,origin);
    }
    if(b.action==='extend-free'){
      const campaign=uuid(b.campaign_id);
      const date=typeof b.new_end==='string'?new Date(b.new_end):null;
      if(!campaign||!date||!Number.isFinite(date.getTime()))
        return respond({error:'Invalid extension date'},400,origin);
      const {data,error}=await api.rpc('gm_extend_free',{
        p_owner:user.id,p_campaign:campaign,p_new_end:date.toISOString()
      });
      if(error)throw error;
      return respond({extension:data},200,origin);
    }
    if(b.action==='activate-paid'){
      // Only redeems an order that a separate, trusted payment integration has
      // ALREADY marked VERIFIED. This route cannot verify or charge an order.
      const campaign=uuid(b.campaign_id),order=uuid(b.order_id),days=b.days??null;
      if(!campaign||!order||(days!==null&&(!Number.isSafeInteger(days)||(days as number)<1||(days as number)>30)))return respond({error:'Invalid paid redemption'},400,origin);
      // R107: the whole paid period, or the days the owner chose
      const now=await api.rpc('gm_r107_activate_paid',{p_owner:user.id,p_campaign:campaign,p_order:order,p_days:days});
      if(now.error&&(now.error as {code?:string}).code!=='PGRST202')throw now.error;
      if(!now.error){
        if(now.data?.refund_due===true)return respond({code:'REFUND_DUE'},409,origin);
        return respond({entitlement:now.data},200,origin);
      }
      // before R107: the old activation runs at most campaigns.duration_days, so the end is moved right after it
      const {data,error}=await api.rpc('gm_apply_verified_order',{
        p_owner:user.id,p_campaign:campaign,p_order:order
      });
      if(error)throw error;
      const deadline=Date.parse(String(data?.deadline_at??''));
      if(data?.replayed===false&&data.kind!=='UPGRADE'&&Number.isFinite(deadline)){
        const end=Math.min(deadline,Date.now()+((days as number|null)??30)*86400000);
        // best effort: a campaign that already runs longer, or whose raffle fixes the dates, keeps its end
        const moved=await api.rpc('gm_extend_paid',{p_owner:user.id,p_campaign:campaign,p_new_end:new Date(end).toISOString()});
        if(moved.error)console.info('GiveMitz: the paid run kept its end');
      }
      return respond({entitlement:data},200,origin);
    }
    if(b.action==='extend-paid'){
      const campaign=uuid(b.campaign_id);
      const date=typeof b.new_end==='string'?new Date(b.new_end):null;
      if(!campaign||!date||!Number.isFinite(date.getTime()))
        return respond({error:'Invalid paid extension'},400,origin);
      const {data,error}=await api.rpc('gm_extend_paid',{
        p_owner:user.id,p_campaign:campaign,p_new_end:date.toISOString()
      });
      if(error)throw error;
      return respond({extension:data},200,origin);
    }
    if(b.action==='end-campaign'){
      // The owner ends the campaign now (R107): results stay public, the package stays, and a second tap changes nothing.
      const campaign=uuid(b.campaign_id);
      if(!campaign)return respond({error:'Invalid campaign'},400,origin);
      const {data,error}=await api.rpc('gm_r107_end_now',{p_owner:user.id,p_campaign:campaign});
      if(error){if((error as {code?:string}).code==='PGRST202')return respond({code:'MODULE_LOCKED'},409,origin);throw error;}
      if(!data||typeof data.ends_at!=='string'||typeof data.already_ended!=='boolean')throw new Error('Invalid end acknowledgment');
      return respond({ended:{ends_at:data.ends_at,already_ended:data.already_ended}},200,origin);
    }
    if(b.action==='cancel-public-campaign'){
      const campaign=uuid(b.campaign_id);
      if(!campaign)return respond({error:'Invalid campaign'},400,origin);
      // Irreversible: hide the public campaign and queue repeated CDN deletion.
      // Only a verified organizer reaches this route; the DB checks ownership again.
      const {data,error}=await api.rpc('gm_cancel_public_campaign',{
        p_owner:user.id,p_campaign:campaign
      });
      if(error)throw error;
      return respond({cancellation:data,cdn_purge:'QUEUED'},200,origin);
    }
    if(b.action==='admin-adjust-score'){
      const campaign=uuid(b.campaign_id),run=uuid(b.run_id),profile=uuid(b.profile_id),
        requestId=uuid(b.request_id);
      const delta=b.delta;
      const reason=typeof b.reason==='string'?b.reason.trim():'';
      if(!campaign||!run||!profile||!requestId||typeof delta!=='number'||
         !Number.isSafeInteger(delta)||delta===0||delta< -5000||delta>5000||
         reason.length<5||reason.length>300)
        return respond({error:'Invalid score correction'},400,origin);
      const {data,error}=await api.rpc('gm_adjust_score',{
        p_owner:user.id,p_campaign:campaign,p_run:run,p_profile:profile,
        p_request_id:requestId,p_delta:delta,p_reason:reason
      });
      if(error)throw error;
      if(!data||!uuid(data.correction_id)||typeof data.already_applied!=='boolean'||
         !Number.isSafeInteger(data.current_points)||data.current_points<0||
         data.current_points>1000000000)
        throw new Error('Invalid score correction acknowledgment');
      // Do not mirror private audit reasons or other DB fields into the client.
      return respond({correction:{id:data.correction_id,already_applied:data.already_applied,
        current_points:data.current_points}},200,origin);
    }
    if(b.action==='reject-submission'){
      const id=uuid(b.submission_id);
      const reason=typeof b.reason==='string'?b.reason.trim():'';
      if(!id||reason.length<3||reason.length>300)
        return respond({error:'A valid report and rejection reason are required'},400,origin);
      // Database locks the submission row before checking tenant ownership;
      // reject never awards or modifies any score, reward, or impact ledger.
      const {data,error}=await api.rpc('gm_reject_submission',{
        p_owner:user.id,p_submission:id,p_reason:reason
      });
      if(error)throw error;
      if(data!=='REJECTED'&&data!=='ALREADY_REJECTED')
        throw new Error('Invalid rejection acknowledgment');
      return respond({result:data},200,origin);
    }
    if(b.action==='approve-submissions-batch'){
      if(!Array.isArray(b.submission_ids)||b.submission_ids.length<1||b.submission_ids.length>20||
        b.submission_ids.some(x=>!uuid(x))||new Set(b.submission_ids.map((x:string)=>x.toLowerCase())).size!==b.submission_ids.length)
        return respond({error:'Invalid approval batch'},400,origin);
      const {data,error}=await api.rpc('gm_approve_batch',{
        p_owner:user.id,p_submission_ids:b.submission_ids
      });
      if(error)throw error;
      return respond({results:data},200,origin);
    }
    if(b.action==='approve-submission'){
      const submission=uuid(b.submission_id);
      if(!submission)return respond({error:'Invalid report'},400,origin);
      const {data,error}=await api.rpc('gm_approve',{p_owner:user.id,p_submission:submission});
      if(error)throw error;
      return respond({result:data},200,origin);
    }
    return respond({error:'Unsupported action. Charges and unrestricted prize draws remain blocked.'},400,origin);
  }catch(e){
    // Never leak SQL, credentials, hashes or other private details to the browser.
    console.error('GiveMitz cloud action failed:',e instanceof Error?e.name:'Error');
    const {status,code}=failure(e);
    return respond({error:ERROR_MESSAGES[code],code},status,origin);
  }
};
Deno.serve(route);
