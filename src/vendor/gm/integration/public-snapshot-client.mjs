// Public CDN only. No private auth, database fallback, or persistent cache.
// A running page must be fresh. A final results page changes only by a removal, and that republishes it (R101), so it stays 90 days.
const MAX_BYTES=125_000, MAX_AGE=20*60_000, ENDED_AGE=90*24*60*60_000, POLL=90_000;
const maxAge=data=>data?.campaign?.status==='ENDED'?ENDED_AGE:MAX_AGE;
// The countdown is presentation only. The server decides admission and scores.
export function snapshotFinishState(data,now=Date.now()){
 const end=Date.parse(data?.campaign?.end_at), generated=Date.parse(data?.generated_at);
 const remaining=Number.isFinite(end)?end-now:Infinity;
 const status=data?.campaign?.status;
 const phase=status==='ENDED'?'ended':status!=='RUNNING'?'normal':remaining<=0?'closing':remaining<=120_000?'last_two':remaining<=1_200_000?'final_twenty':'normal';
 const ageMs=Number.isFinite(generated)?Math.max(0,now-generated):null;
 return {phase,ageMs,delayed:ageMs!==null&&ageMs>(['last_two','closing'].includes(phase)?45_000:phase==='final_twenty'?90_000:180_000),
  // Even an ended snapshot may still change after moderation/corrections.
  resultsProvisional:true};
}
function nextPoll(data,now,jitter){
 const {phase}=snapshotFinishState(data,now);
 const interval=phase==='final_twenty'?20_000+Math.floor(jitter*5_000):['last_two','closing'].includes(phase)?10_000+Math.floor(jitter*5_000):POLL+Math.floor(jitter*30_000);
 const end=Date.parse(data?.campaign?.end_at);
 if(data?.campaign?.status==='RUNNING'&&Number.isFinite(end)){
  const nextBoundary=[end-1_200_000,end-120_000,end].find(t=>t>now);
  if(nextBoundary!==undefined)return Math.min(interval,Math.max(1000,nextBoundary-now));
 }
 return interval;
}
const slugOK=s=>typeof s==='string'&&/^[a-z0-9-]{6,100}$/.test(s);
const uuidOK=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
export class SnapshotError extends Error{constructor(code){super(code);this.code=code;}}
function valid(data,slug,now){
 const date=Date.parse(data?.generated_at);
 if(data?.version!==2||data.slug!==slug||!uuidOK(data.campaign?.id)||typeof data.campaign.name!=='string'||!['UPCOMING','RUNNING','ENDED'].includes(data.campaign.status)||!Number.isFinite(date)||date>now+5000||date<now-maxAge(data)||!finite(data.totals?.participants)||!finite(data.totals?.approved_reports)||!Array.isArray(data.groups)||data.groups.length>40||!Array.isArray(data.missions)||data.missions.length>100||!Array.isArray(data.feed)||data.feed.length>12||!Array.isArray(data.people)||data.people.length>200) throw new SnapshotError('INVALID_OR_EXPIRED');
 return date;
}
async function readLimited(res){
 if(Number(res.headers.get('content-length')||0)>MAX_BYTES||!res.body)throw new SnapshotError('INVALID_PAYLOAD');
 const r=res.body.getReader();let n=0;const decoder=new TextDecoder('utf-8',{fatal:true});let s='';
 try{while(true){const {done,value}=await r.read();if(done)break;n+=value.byteLength;if(n>MAX_BYTES)throw new SnapshotError('INVALID_PAYLOAD');s+=decoder.decode(value,{stream:true});}s+=decoder.decode();return JSON.parse(s);}
 finally{try{await r.cancel();}catch{}r.releaseLock();}
}
function freezeTree(v){if(v&&typeof v==='object'){for(const child of Object.values(v))freezeTree(child);Object.freeze(v);}return v;}
export function createPublicSnapshotClient({projectUrl,fetchImpl=fetch,now=Date.now,random=Math.random,setTimer=setTimeout,clearTimer=clearTimeout,visibility=globalThis.document}={}){
 const base=new URL(projectUrl);if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash||!base.hostname.endsWith('.supabase.co'))throw new Error('Invalid public origin');
 const entries=new Map();let closed=false;
 const visible=()=>!visibility||visibility.visibilityState!=='hidden';
 const emit=(e,state)=>{e.state=Object.freeze(state);for(const cb of [...e.listeners]){try{cb(e.state);}catch{/* One consumer must not stop another. */}}};
 const clear=e=>{if(e.timer!==null){clearTimer(e.timer);e.timer=null;}};
 const active=e=>!closed&&entries.get(e.slug)===e&&e.listeners.size>0;
 const schedule=e=>{clear(e);if(!active(e)||!visible()||e.inflight)return;const expiry=e.state.status==='ready'?e.date+maxAge(e.state.data)+1:Infinity;e.timer=setTimer(()=>{e.timer=null;tick(e);},Math.max(0,Math.min(e.due,expiry)-now()));};
 function tick(e){if(!active(e)||!visible())return;if(e.state.status==='ready'&&now()>e.date+maxAge(e.state.data))emit(e,{status:'unavailable',code:'EXPIRED',data:null});if(now()>=e.due)void load(e);else schedule(e);}
 async function load(e){
  if(!active(e)||!visible()||e.inflight||now()<e.due)return;
  clear(e);const controller=new AbortController();e.inflight=controller;
  const timeout=setTimer(()=>controller.abort(),12_000);
  try{
   const url=new URL('/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/'+e.slug+'.json',base);
   const res=await fetchImpl(url,{method:'GET',credentials:'omit',redirect:'error',cache:'default',signal:controller.signal});
   if([404,410,403].includes(res.status))throw new SnapshotError('NOT_AVAILABLE');
   if(!res.ok)throw new SnapshotError('TEMPORARY');
   const data=await readLimited(res);const date=valid(data,e.slug,now());
   if(!active(e))return;if(controller.signal.aborted)throw new SnapshotError('TEMPORARY');
   if(date<e.date)throw new SnapshotError('OLDER_SNAPSHOT');
   e.date=date;e.failures=0;e.due=now()+nextPoll(data,now(),random());
   emit(e,{status:'ready',data:freezeTree(data)});
  }catch(err){
   if(!active(e))return;
   e.failures=Math.min(e.failures+1,5);const code=err instanceof SnapshotError?err.code:'TEMPORARY';
   // Fail closed even on temporary errors; do not redisplay data after takedown or malformed payload.
   // a link that was opened before the launch: looked for every 12-15 s in the first three minutes, so the page opens by itself
   e.misses=code==='NOT_AVAILABLE'?(e.misses||0)+1:0;const early=e.misses>0&&e.misses<=14;
   e.due=now()+(early?12_000:code==='NOT_AVAILABLE'?POLL:Math.min(300_000,15_000*2**(e.failures-1)))+Math.floor(random()*(early?3_000:15_000));
   emit(e,{status:'unavailable',code,data:null});
  }finally{clearTimer(timeout);e.inflight=null;schedule(e);}
 }
 const onVisibility=()=>{for(const e of entries.values()){if(visible())tick(e);else clear(e);}};
 visibility?.addEventListener?.('visibilitychange',onVisibility);
 function subscribe(slug,listener){
  if(closed||!slugOK(slug)||typeof listener!=='function')throw new Error('Invalid subscription');
  let e=entries.get(slug);if(!e){e={slug,listeners:new Set(),state:Object.freeze({status:'loading',data:null}),timer:null,inflight:null,due:now(),date:-Infinity,failures:0};entries.set(slug,e);}
  // Independent subscription identities even when a caller passes the same callback twice.
  if(e.state.status==='ready'&&now()>e.date+maxAge(e.state.data))emit(e,{status:'unavailable',code:'EXPIRED',data:null});
  const cb=s=>listener(s);e.listeners.add(cb);try{cb(e.state);}catch{}tick(e);
  let done=false;return ()=>{if(done)return;done=true;e.listeners.delete(cb);if(!e.listeners.size){clear(e);e.inflight?.abort();entries.delete(slug);}};
 }
 function dispose(){closed=true;visibility?.removeEventListener?.('visibilitychange',onVisibility);for(const e of entries.values()){clear(e);e.inflight?.abort();e.listeners.clear();}entries.clear();}
 return Object.freeze({subscribe,dispose});
}
