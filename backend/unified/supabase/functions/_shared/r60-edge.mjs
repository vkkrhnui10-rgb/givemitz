// R60 (ws-commerce): small request/auth helpers shared by commerce-api and platform-admin. Pure JS, no Deno API,
// so node tests run the real code. Never logs tokens or bodies.
export const UUID_RE=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const uuid=x=>typeof x==='string'&&UUID_RE.test(x);
export const MAX_BODY=8192;

export function json(status,data,origin='',extra={}){
 return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','vary':'Origin',
  ...(origin?{'access-control-allow-origin':origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type'}:{}),
  ...(status===503?{'retry-after':'3'}:{}),...extra}});
}
const HE={INVALID_INPUT:'פרטי הבקשה אינם תקינים.',FORBIDDEN:'אין הרשאה לפעולה זו.',UNAUTHENTICATED:'יש להתחבר מחדש.',CONFLICT:'לא ניתן להשלים את הפעולה במצב הנוכחי.',UNAVAILABLE:'השירות אינו זמין זמנית.',DISABLED:'האפשרות עוד לא פתוחה.',METHOD_NOT_ALLOWED:'שיטת הבקשה אינה נתמכת.',MFA_REQUIRED:'נדרש אימות דו-שלבי.',REAUTH_REQUIRED:'לפעולה הזאת צריך לאמת שוב את הקוד מהאפליקציה.',REQUEST_TOO_LARGE:'הבקשה גדולה מדי.'};
export const fail=(status,code,origin='')=>json(status,{code,error:HE[code]??HE.CONFLICT},origin);

export async function readBody(req,max=MAX_BODY){
 const reader=req.body?.getReader();if(!reader)throw new Error('INVALID_INPUT');
 let size=0;const chunks=[];
 try{while(true){const {value,done}=await reader.read();if(done)break;if(value){size+=value.byteLength;if(size>max)throw new Error('REQUEST_TOO_LARGE');chunks.push(value);}}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 const bytes=new Uint8Array(size);let off=0;for(const c of chunks){bytes.set(c,off);off+=c.length;}
 return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
}
export function claimsOf(token){
 try{const p=String(token).split('.');if(p.length!==3||!p.every(Boolean))return null;const s=p[1].replace(/-/g,'+').replace(/_/g,'/');return JSON.parse(atob(s.padEnd(Math.ceil(s.length/4)*4,'=')));}catch{return null}
}
/** A first-party browser session of this user (not an OAuth/MCP token, not another audience, not expired). */
export function firstParty(c,actor,now=Date.now()/1000){
 return !!c&&c.sub===actor&&c.role==='authenticated'&&c.client_id==null&&c.aud==='authenticated'&&Number.isFinite(c.exp)&&c.exp>now;
}
/** Owner's decision, 1.1.2027: the second factor is optional. It is demanded only from a user who has set one up. */
export const hasSecondFactor=user=>(Array.isArray(user?.factors)?user.factors:[]).some(f=>f?.status==='verified');
/** Seconds since the last second-factor check in this session (amr), or Infinity. */
export function mfaAge(c,now=Date.now()/1000){
 const list=Array.isArray(c?.amr)?c.amr:[];let best=Infinity;
 for(const m of list){if(m&&typeof m==='object'&&['totp','mfa/totp','webauthn','mfa/webauthn','phone','mfa/phone'].includes(m.method)&&Number.isFinite(m.timestamp)){const age=now-m.timestamp;if(age>=-60&&age<best)best=Math.max(0,age);}}
 return best;
}
/** Authenticate a browser request: verified e-mail, first-party claims, not suspended. Returns {actor,claims,second} or a Response. */
export async function authenticate(req,{getUser,rpc,origin}){
 const bearer=/^Bearer ([^ ]+)$/i.exec(req.headers.get('authorization')||'');
 if(!bearer||bearer[1].length>16384||bearer[1].split('.').length!==3||!bearer[1].split('.').every(Boolean))return fail(401,'UNAUTHENTICATED',origin);
 const {data,error}=await getUser(bearer[1]);const user=data?.user;
 if(error||!user||!uuid(user.id)||!user.email_confirmed_at)return fail(401,'UNAUTHENTICATED',origin);
 const claims=claimsOf(bearer[1]);
 if(!firstParty(claims,user.id))return fail(403,'FORBIDDEN',origin);
 if(await rpc('gm_s46_actor_allowed',{p_actor:user.id})!==true)return fail(403,'FORBIDDEN',origin);
 return {actor:user.id.toLowerCase(),claims,second:hasSecondFactor(user)};
}
/** Database errors → HTTP. Known business refusals keep a stable code; everything unknown is "try again". */
export function dbFailure(e,origin,known={}){
 const code=e&&typeof e==='object'&&'code' in e?String(e.code):'';const msg=e&&typeof e==='object'&&'message' in e?String(e.message):'';
 if(code==='42501')return fail(403,'FORBIDDEN',origin);
 if(code==='22023'||code==='22P02'||code==='22007'||code==='22008')return fail(400,'INVALID_INPUT',origin);
 if(code==='23505'||code==='23514'){const k=known[msg];return k?json(409,{code:k,error:HE.CONFLICT},origin):fail(409,'CONFLICT',origin);}
 return fail(503,'UNAVAILABLE',origin);
}
/** Text from a person: trimmed, bounded, no control characters except line breaks. */
export function text(x,min,max){
 if(typeof x!=='string')return null;const t=x.replace(/\r\n?/g,'\n').trim();
 // eslint-disable-next-line no-control-regex
 return t.length>=min&&t.length<=max&&!/[\x00-\x09\x0b-\x1f\x7f]/.test(t)?t:null;
}
export const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
export const iso=x=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
export function safeHttps(u,hosts){
 if(typeof u!=='string'||u.length>2000)return null;
 try{const x=new URL(u);return x.protocol==='https:'&&!x.username&&!x.password&&!x.port&&!x.hash&&hosts.includes(x.hostname)?x.href:null}catch{return null}
}
