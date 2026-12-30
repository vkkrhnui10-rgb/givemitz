// R62 (worker "infra", phase 2): abuse limits for the public / participant Edge routes. Candidate, NOT deployed.
//
// Two layers, both free on Supabase Free:
//  1. a per-isolate in-memory token bucket (no DB call; stops a flood that lands on one isolate, bounded to MAX_KEYS keys)
//  2. for writes, one Postgres call gm_r62_rate_take(route, ip_key, cred_key) (R62): shared by every isolate.
// A refusal is HTTP 429 with Retry-After (seconds) and code RATE_LIMITED; the client shows a Hebrew text with the wait.
//
// Privacy: no IP address or credential leaves this file. Memory keys use a random per-isolate salt; DB keys are
//   HMAC-SHA256(secret, 'givemitz:rl:v1:<kind>:<UTC day>:<value>') cut to 32 hex (unlinkable across days).
// The secret is GIVEMITZ_RATE_LIMIT_SECRET, or else the existing GIVEMITZ_RECOVERY_DERIVATION_SECRET under its own
// domain string (the same pattern campaign-api already uses for enrollment). With neither, only the memory layer runs.
//
// Fail-open on purpose: if the DB guard errors (R62 not applied = PGRST202, pool busy, timeout) the request goes on.
// The DB keeps its own per-profile limits (reports, proofs, coupons, service requests); turning a guard outage into a
// full outage would hurt every participant to stop a hypothetical flood. R62 missing disables the DB layer for 5 min.
//
// Env: GIVEMITZ_R62_RATE_LIMIT = 'off' | 'memory' | (anything else / unset = 'on': memory + DB)
//      GIVEMITZ_CLIENT_IP_HEADER (optional, default: cf-connecting-ip, then x-real-ip, then the first x-forwarded-for)

/** Same numbers as gm_r62_rate_rules (the DB is authoritative for writes; memory never refuses earlier than the DB would). */
export const RULES={
 join:{ip:[1000,500]}, // R83: a whole school / branch / event hall joins from one network (Turnstile + the campaign limit guard floods)
 recover:{ip:[30,10],cred:[10,1]},report:{ip:[1200,600],cred:[60,30]},quiz:{ip:[600,300],cred:[20,10]},
 box:{ip:[600,300],cred:[20,10]},pwrite:{ip:[600,300],cred:[30,15]},proof:{ip:[120,60],cred:[10,5]},
 coupon:{ip:[60,20],cred:[15,5]},support:{ip:[30,10],cred:[10,2]},transfer:{ip:[30,10],cred:[10,2]},
 // memory-only: participant reads (progress, missions, history, shop view...) and the public join projection
 read:{ip:[1800,1200]},
 // GiveMitz Live: many players may share one school/branch network, so the IP bucket is wide and the per-credential one decides
 live:{ip:[20000,12000],cred:[150,90]},livea:{ip:[20000,12000],cred:[40,20]},lookup:{ip:[2000,1000]},
};
export const DB_ROUTES=new Set(['join','recover','report','quiz','box','pwrite','proof','coupon','support','transfer']);
const MAX_KEYS=5000;
const HEX64=/^[0-9a-f]{64}$/i, UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** campaign-api body → {route, cred} (cred = the participant credential or target, never stored as is). null = not limited here. */
export function campaignApiRoute(b){
 const a=typeof b?.action==='string'?b.action:'';
 const tok=v=>typeof v==='string'&&HEX64.test(v)?v.toLowerCase():null;
 switch(a){
  case 'enroll-participant':return {route:'join',cred:null};
  case 'recover-profile':{const p=typeof b.recovery_key==='string'?b.recovery_key.split('.')[0]:'';return {route:'recover',cred:UUID.test(p)?'profile:'+p.toLowerCase():null};}
  case 'submit-report':return {route:'report',cred:tok(b.device_token)};
  // L3: every distinct participant credential in a batch counts (not only the first one); `extra` is checked per credential only
  case 'submit-report-batch':{const ts=Array.isArray(b.reports)?[...new Set(b.reports.slice(0,100).map(r=>tok(r?.device_token)).filter(Boolean))]:[];return ts.length>1?{route:'report',cred:ts[0],extra:ts.slice(1)}:{route:'report',cred:ts[0]??null};}
  case 'participant-quiz-answer':return {route:'quiz',cred:tok(b.device_token)};
  case 'participant-box-open':return {route:'box',cred:tok(b.device_token)};
  case 'participant-set-goal':case 'participant-shop-buy':case 'participant-daily-surprise-claim':return {route:'pwrite',cred:tok(b.device_token)};
  case 'participant-tehillim-claim':case 'participant-tehillim-release':case 'participant-tehillim-done':case 'participant-tehillim-book':case 'participant-wheel-spin':return {route:'pwrite',cred:tok(b.device_token)};
  case 'public-tehillim':return {route:'read',cred:null};
  case 'participant-live-answer':return {route:'livea',cred:tok(b.device_token)};
  case 'participant-live-join':case 'participant-live-state':case 'participant-live-media':return {route:'live',cred:tok(b.device_token)};
  case 'public-live-lookup':return {route:'lookup',cred:null};
  case 'public-live-screen':case 'public-live-teasers':return {route:'read',cred:null};
  case 'public-get':case 'public-list':case 'emergency':return {route:'read',cred:null};
  default:return a.startsWith('participant-')?{route:'read',cred:null}:null;
 }
}

/** The client address as the platform reports it. Never returned to anyone, never stored. */
export function clientIp(headers,preferred){
 const get=n=>{const v=headers.get(n);return v&&v.trim()?v.trim():null};
 const order=preferred?[String(preferred).toLowerCase()]:['cf-connecting-ip','x-real-ip'];
 for(const n of order){const v=get(n);if(v)return n==='x-forwarded-for'?v.split(',')[0].trim():v;}
 const xff=get('x-forwarded-for');return xff?xff.split(',')[0].trim():null;
}

/** What one network is counted by: an IPv4 address, or the first 64 bits of an IPv6 address (one home or phone gets a whole /64). */
export function ipBucket(ip){
 if(typeof ip!=='string'||!ip.includes(':'))return ip;
 const v=ip.trim().toLowerCase().replace(/^\[|\](:\d+)?$/g,'').replace(/%.*$/,'');
 const v4=/^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
 const s=v4?`${v4[1]}${(v4[2]*256+ +v4[3]).toString(16)}:${(v4[4]*256+ +v4[5]).toString(16)}`:v;
 const halves=s.split('::');if(halves.length>2)return ip;
 const head=halves[0]?halves[0].split(':'):[],tail=halves[1]?halves[1].split(':'):[],gap=8-head.length-tail.length;
 if(halves.length===2?gap<1:gap!==0)return ip;
 const g=[...head,...Array(halves.length===2?gap:0).fill('0'),...tail];
 if(!g.every(x=>/^[0-9a-f]{1,4}$/.test(x)))return ip;
 const n=g.map(x=>parseInt(x,16));
 if(n.slice(0,5).every(x=>x===0)&&n[5]===0xffff)return [n[6]>>8,n[6]&255,n[7]>>8,n[7]&255].join('.');
 return n.slice(0,4).map(x=>x.toString(16)).join(':')+'::/64';
}

const hex=buf=>Array.from(new Uint8Array(buf),x=>x.toString(16).padStart(2,'0')).join('');

/**
 * deps: {env(name), rpc(name,args) → {data,error} | data (throws), now?() ms, crypto?}
 * check(req, route, cred?, {db=true}) → null (go on) | {retryAfter:int seconds, scope:'ip'|'cred', layer:'memory'|'db'}
 */
export function createAbuseGuard({env,rpc,now=()=>Date.now(),cryptoImpl=globalThis.crypto}){
 const mode=String(env('GIVEMITZ_R62_RATE_LIMIT')||'on').toLowerCase();
 const secret=env('GIVEMITZ_RATE_LIMIT_SECRET')||env('GIVEMITZ_RECOVERY_DERIVATION_SECRET')||'';
 const ipHeader=env('GIVEMITZ_CLIENT_IP_HEADER')||'';
 const salt=hex(cryptoImpl.getRandomValues(new Uint8Array(16)));
 const mem=new Map();let dbOffUntil=0,keyPromise=null;
 const enc=new TextEncoder();
 async function hmac(msg){
  keyPromise??=cryptoImpl.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(await cryptoImpl.subtle.sign('HMAC',await keyPromise,enc.encode(msg))).slice(0,32);
 }
 async function memKey(kind,value){return hex(await cryptoImpl.subtle.digest('SHA-256',enc.encode(`${salt}:${kind}:${value}`))).slice(0,32);}
 function take(id,[cap,perMin]){
  const t=now(),b=mem.get(id);
  let tokens=cap;
  if(b){tokens=Math.min(cap,b.tokens+(t-b.t)/60000*perMin);mem.delete(id);}  // re-insert = most recently used last
  const ok=tokens>=1;
  mem.set(id,{tokens:ok?tokens-1:tokens,t});
  if(mem.size>MAX_KEYS)mem.delete(mem.keys().next().value);
  return ok?0:Math.min(3600,Math.max(1,Math.ceil((1-tokens)*60/perMin)));
 }
 return {
  mode,
  async check(req,route,cred,opts={}){
   if(mode==='off')return null;
   const rule=RULES[route];if(!rule)return null;
   const ip=ipBucket(clientIp(req.headers,ipHeader));
   // memory layer: network first, then credential
   const useIp=opts.ip!==false;  // ip:false = count this credential only (the network was already counted for the same request)
   if(useIp&&ip&&rule.ip){const w=take(`${route}:ip:${await memKey('ip',ip)}`,rule.ip);if(w)return {retryAfter:w,scope:'ip',layer:'memory'};}
   if(cred&&rule.cred){const w=take(`${route}:cred:${await memKey('cred',cred)}`,rule.cred);if(w)return {retryAfter:w,scope:'cred',layer:'memory'};}
   if(mode==='memory'||opts.db===false||!DB_ROUTES.has(route)||!secret||secret.length<32||now()<dbOffUntil)return null;
   const day=new Date(now()).toISOString().slice(0,10);
   const ipKey=useIp&&ip&&rule.ip?await hmac(`givemitz:rl:v1:ip:${day}:${ip}`):null;
   const credKey=cred&&rule.cred?await hmac(`givemitz:rl:v1:cred:${day}:${cred}`):null;
   if(!ipKey&&!credKey)return null;
   try{
    const res=await rpc('gm_r62_rate_take',{p_route:route,p_ip_key:ipKey,p_cred_key:credKey});
    const data=res&&typeof res==='object'&&'error' in res?(res.error?(()=>{throw res.error})():res.data):res;
    if(data&&data.allowed===false&&Number.isInteger(data.retry_after)&&data.retry_after>=1&&data.retry_after<=3600)
     return {retryAfter:data.retry_after,scope:data.scope==='cred'?'cred':'ip',layer:'db'};
    return null;
   }catch(e){
    if(e&&typeof e==='object'&&e.code==='PGRST202')dbOffUntil=now()+300000;  // R62 not applied on this project yet
    return null;  // fail open (see header)
   }
  },
  /** test hook */
  size:()=>mem.size,
 };
}

/** The 429 every route returns (Hebrew text comes from the caller's own error table). */
export function tooManyHeaders(limited){return {'retry-after':String(limited.retryAfter),'cache-control':'no-store'};}
