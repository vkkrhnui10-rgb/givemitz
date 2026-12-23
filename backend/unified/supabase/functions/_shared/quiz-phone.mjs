// A live quiz by phone call (R103). Three separate parts, so another phone company needs only a new `render`/`read`:
//   read(params)  what the phone company sent          (here: ימות המשיח, module API)
//   talk(x)       what to say and which key to wait for (no phone company, no database: pure)
//   render(step)  the answer in the phone company's words
// Nothing is remembered between requests: the phone company sends back every key pressed in this call, and the names of the
// waits (w_...) say what the caller has already heard. No phone number is stored or logged: only an HMAC of it reaches the database.
import {playerState} from './live-quiz.mjs';
const clean=s=>String(s??'').replace(/[\u0590-\u05c7]/g,m=>/[\u05d0-\u05ea]/.test(m)?m:'').replace(/[.\-"'׳״&=,|\u0000-\u001f<>*#]+/g,' ').replace(/\s+/g,' ').trim();
const last=(p,k)=>p.getAll(k).at(-1)??null;

export function read(p){
  const codes=['code','code2','code3'].map(k=>last(p,k)).filter(x=>x&&x!=='N');
  const heard=new Set([...p.keys()].filter(k=>k.startsWith('w_')).flatMap(k=>k.slice(2).split('__')));
  let q=null,keys=null;
  for(const k of p.keys()){const m=/^a([0-9]{1,2})$/.exec(k);if(m&&(q===null||Number(m[1])>q)){q=Number(m[1]);keys=last(p,k);}}
  const g=last(p,'group');
  return {hangup:last(p,'hangup')==='yes',phone:(last(p,'ApiPhone')??'').replace(/\D/g,''),codes,heard,group:/^[0-9]{1,2}$/.test(g??'')?Number(g):null,
    q,digits:keys&&/^[1-6]{1,6}$/.test(keys)?[...new Set(keys)].map(Number):null,badKeys:!!keys&&keys!=='N'&&!/^[1-6]{1,6}$/.test(keys)};
}

const wait=(name,say,sec)=>({say,ask:{name:'w_'+name,max:1,min:1,sec:Math.max(2,Math.min(12,Math.round(sec))),optional:true}});
const bye=(...say)=>({say,hangup:true});
const askCode=n=>({say:n?['לא מצאתי משחק פתוח עם הקוד הזה','הקישו שוב את שש הספרות של הקוד']:['שלום וברוכים הבאים לחידון','הקישו את שש הספרות של קוד המשחק'],ask:{name:['code','code2','code3'][n],max:6,min:6,sec:15}});
const CLOSED={FULL:'הקמפיין מלא ואי אפשר להצטרף אליו',LOCKED:'ההצטרפות לחידון נסגרה',ENDED:'החידון כבר הסתיים',REMOVED:'המנחה הוציא אותך מהחידון',CAMPAIGN:'הקמפיין לא פעיל כרגע'};

/** in: read(), and the database's answer to this step (null = no code yet). */
export function talk(c,x){
  if(!x)return c.codes.length>=3?bye('לא מצאתי את המשחק','להתראות'):askCode(c.codes.length);
  if(x.step==='NO_GAME')return c.codes.length>=3?bye('לא מצאתי את המשחק','להתראות'):askCode(c.codes.length);
  if(x.step==='OFF')return bye('בקמפיין הזה אי אפשר להשתתף בשיחת טלפון','אפשר להיכנס מהמחשב או מטלפון עם אינטרנט');
  if(x.step==='CLOSED')return bye(CLOSED[x.reason]??CLOSED.CAMPAIGN);
  if(x.step==='GROUP'){
    if(!x.groups.length)return bye(CLOSED.CAMPAIGN);
    const n=x.groups.length;
    return {say:['לאיזו קבוצה שייכים',...x.groups.map((g,i)=>`ל${clean(g)} הקישו ${i+1}`),...(n>9?['ובסיום סולמית']:[])],ask:{name:'group',max:n>9?2:1,min:1,sec:15}};
  }
  const {view:v,me}=playerState(x.state);
  if(!v)return wait('hold',['מיד מתחילים'],6);
  if(me.removed)return bye(CLOSED.REMOVED);
  const said=n=>c.heard.has(n),q=v.question,n=q?.index??0,left=v.endsAt?Math.max(0,(v.endsAt-v.serverNow)/1000):0;
  const hello=said('in')?[]:['נכנסת לחידון',clean(v.title),`השם שלך על המסך הוא ${clean(x.name)}`];
  // the greeting is said together with the first thing that happens, and the wait after it carries both names
  const once=(tag,say,sec)=>hello.length?wait('in__'+tag,[...hello,...say],sec):wait(tag,said(tag)?[]:say,sec);
  const total=`סך הכול ${me.score} נקודות`;
  switch(v.state){
    case 'LOBBY':case 'STARTING':return once('lobby',['ממתינים שכולם ייכנסו','אפשר להישאר על הקו'],v.state==='LOBBY'?10:3);
    case 'QUESTION_INTRO':return once('i'+n,intro(q),2);
    case 'QUESTION_OPEN':{
      if(me.answeredCurrent)return once('n'+n,['קיבלנו את התשובה'],Math.min(left+1,6));
      const multi=q.kind==='multi';
      return {say:[...hello,...(c.q===n&&(c.badKeys||c.digits)?['אין תשובה כזאת']:[]),...(said('i'+n)?[]:intro(q)),...q.options.map((o,i)=>`${clean(o.text)} הקישו ${i+1}`),...(multi?['אפשר לבחור כמה תשובות','ובסיום סולמית']:[])],
        ask:{name:'a'+n,max:multi?q.options.length:1,min:1,sec:Math.max(3,Math.min(30,Math.ceil(left))),keys:q.options.map((_,i)=>i+1).join(''),optional:true}};
    }
    case 'QUESTION_LOCKED':return once('l'+n,['הזמן נגמר'],3);
    case 'ANSWER_REVEAL':{
      const r=v.reveal;if(!r)return once('r'+n,[],4);
      if(r.voided)return once('r'+n,['השאלה בוטלה והיא לא נספרת'],5);
      const right=q.options.filter(o=>r.correct.includes(o.id)).map(o=>clean(o.text));
      return once('r'+n,me.last?.correct?['נכון מאוד',`קיבלת ${me.last.points} נקודות`]:[me.answeredCurrent?'לא הפעם':'לא התקבלה תשובה','התשובה הנכונה היא',...right],5);
    }
    case 'LEADERBOARD':return once('b'+n,[...(me.rank?[`המקום שלך הוא ${me.rank}`]:[]),total],5);
    case 'PAUSED':return once('p'+n,['המנחה עצר לרגע','תכף ממשיכים'],10);
    case 'PODIUM':return once('end',['החידון הסתיים','מכריזים על המנצחים'],6);
    case 'COMPLETED':return bye(...hello,'החידון הסתיים',...(me.rank?[`סיימת במקום ${me.rank}`]:[]),total,...(me.award?[`${me.award} נקודות נוספו לקמפיין`]:[]),'תודה שהשתתפתם ולהתראות');
    default:return bye('החידון נסגר','להתראות');
  }
}
const intro=q=>[`שאלה ${q.index+1} מתוך ${q.total}`,...(q.points==='double'?['ניקוד כפול']:[]),clean(q.text),...(q.image?.alt?['בתמונה רואים',clean(q.image.alt)]:[])];

/** ימות המשיח: read=<what to say>=<name>,,max,min,seconds,No,block *,block 0,,keys,times,Ok,empty value,,no confirmation. Pieces are joined with a dot. */
export function render(s,waitFile=null){
  const parts=s.say.map(clean).filter(Boolean).map(t=>'t-'+t);
  if(s.hangup)return `id_list_message=${parts.join('.')}&go_to_folder=hangup`;
  if(!parts.length)parts.push(waitFile&&/^[A-Za-z0-9_]{1,40}$/.test(waitFile)?'f-'+waitFile:'t-ממתינים');
  const a=s.ask;
  return `read=${parts.join('.')}=${[a.name,'',a.max,a.min,a.sec,'No','yes','','',a.keys??'',1,a.optional?'Ok':'',a.optional?'N':'','','no'].join(',')}`;
}

const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
/** One request of the phone company → the text to answer with, or a refusal. env: GIVEMITZ_PHONE_ENABLED, GIVEMITZ_PHONE_KEY (>=32 characters, sent as `key`), GIVEMITZ_PHONE_WAIT_FILE. */
export async function phoneRequest(params,{env,rpc}){
  const key=env('GIVEMITZ_PHONE_KEY')||'';
  if(env('GIVEMITZ_PHONE_ENABLED')!=='true'||key.length<32)return {status:503,text:'not configured'};
  if(!same(last(params,'key'),key))return {status:403,text:'forbidden'};
  const c=read(params);
  if(c.hangup)return {status:200,text:'noop=bye'};
  const out=s=>({status:200,text:render(s,env('GIVEMITZ_PHONE_WAIT_FILE'))});
  if(!/^[0-9]{6,15}$/.test(c.phone))return out(bye('כדי להשתתף צריך להתקשר ממספר מזוהה','להתראות'));
  const code=c.codes.at(-1);
  if(!code)return out(talk(c,null));
  if(!/^[1-8][0-9]{5}$/.test(code))return out(talk(c,{step:'NO_GAME'}));
  const k=await crypto.subtle.importKey('raw',new TextEncoder().encode(key),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const phone=hex(await crypto.subtle.sign('HMAC',k,new TextEncoder().encode('givemitz:phone:v1:'+c.phone)));
  const {data,error}=await rpc('gm_r103_phone_step',{p_code:code,p_phone:phone,p_group:c.group,p_q:c.q,p_digits:c.digits});
  if(error||!data)return out(c.heard.size?wait('hold',['רגע אחד'],4):bye('יש תקלה זמנית','אפשר להתקשר שוב בעוד רגע'));
  return out(talk(c,data));
}
