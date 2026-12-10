// One participant scope per queue. The server remains the authority for all writes.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
const body=reports=>({action:'submit-report-batch',reports});
const invalid=()=>{throw new Error('INVALID_REPORT');};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function normalize(r){
 if(!r||!['campaign_id','run_id','mission_id','profile_id','client_request_id'].every(k=>typeof r[k]==='string'&&UUID.test(r[k]))||typeof r.device_token!=='string'||! /^[0-9a-f]{64}$/i.test(r.device_token)||!Number.isFinite(r.quantity)||r.quantity<=0||r.quantity>5000||!r.answers||typeof r.answers!=='object'||Array.isArray(r.answers)||Object.getPrototypeOf(r.answers)!==Object.prototype)invalid();
 // Snapshot immutable JSON; do not include unrecognized fields (e.g. photo proof IDs).
 if(Object.keys(r).some(k=>!['campaign_id','run_id','mission_id','profile_id','client_request_id','device_token','quantity','answers'].includes(k)))invalid();
 const {campaign_id,run_id,mission_id,profile_id,client_request_id,device_token,quantity,answers}=r;
 return JSON.parse(JSON.stringify({campaign_id:campaign_id.toLowerCase(),run_id:run_id.toLowerCase(),mission_id:mission_id.toLowerCase(),profile_id:profile_id.toLowerCase(),client_request_id:client_request_id.toLowerCase(),device_token,quantity,answers}));
}
// UUIDs are case-insensitive; device tokens are hashed as exact bytes by campaign-api.
function scope(r){return [...[r.campaign_id,r.run_id,r.profile_id].map(x=>x.toLowerCase()),r.device_token].join(':');}
export function packReports(input){
 if(!Array.isArray(input)||input.length<1||input.length>100)invalid();
 const reports=input.map(normalize),seen=new Set(),key=scope(reports[0]);
 const batches=[];let batch=[];
 for(const r of reports){const id=r.client_request_id.toLowerCase();if(scope(r)!==key||seen.has(id)||bytes(body([r]))>16384)invalid();seen.add(id);
 if(batch.length===20||bytes(body([...batch,r]))>16384){batches.push(batch);batch=[];}batch.push(r);}
 if(batch.length)batches.push(batch);return batches;
}
const retryCodes=new Set(['UNAVAILABLE','RATE_LIMITED']);
const rejectCodes=new Set(['INVALID_INPUT','FORBIDDEN','CAMPAIGN_NOT_ACTIVE','DAILY_LIMIT_REACHED','CAPACITY_FULL','IDEMPOTENCY_CONFLICT']);
function ackMap(result,batch){
 if(!result||!Array.isArray(result.results)||result.results.length!==batch.length)return null;
 const expected=new Set(batch.map(r=>r.client_request_id));const m=new Map();
 for(const a of result.results){if(!a||!expected.has(a.client_request_id)||m.has(a.client_request_id))return null;
 if(a.status==='accepted'&&typeof a.submission_id==='string'&&UUID.test(a.submission_id))m.set(a.client_request_id,{client_request_id:a.client_request_id,status:'accepted',submission_id:a.submission_id});
 else if(a.status==='rejected'&&rejectCodes.has(a.code))m.set(a.client_request_id,{client_request_id:a.client_request_id,status:'rejected',code:a.code});
 else if(a.status==='retry'&&(!a.code||retryCodes.has(a.code)))m.set(a.client_request_id,{client_request_id:a.client_request_id,status:'retry',code:a.code||'UNAVAILABLE'});
 else return null;
 }return m;
}
// transport returns {status, data, retryAfterMs}; never logs request content.
// Limit one in-flight operation per instance, no auto-persistence of child data.
export function createReportBatchClient({transport,wait=sleep,random=Math.random,now=Date.now,maxAttempts=3}={}){
 if(typeof transport!=='function'||!Number.isInteger(maxAttempts)||maxAttempts<1||maxAttempts>4)throw new Error('INVALID_CONFIG');
 let busy=false, boundScope=null, cooldownUntil=0;
 return {async submit(input){
 if(busy)throw new Error('REPORT_BATCH_BUSY');
 const batches=packReports(input),out=new Map();
 const key=scope(batches[0][0]);if(boundScope!==null&&boundScope!==key)throw new Error('REPORT_SCOPE_CHANGED');boundScope=key;
 if(now()<cooldownUntil)return batches.flat().map(r=>({client_request_id:r.client_request_id,status:'retry',code:'RATE_LIMITED'}));busy=true;
 try{for(const batch of batches){let pending=batch;let rateBlocked=false;
 for(let attempt=0;pending.length&&attempt<maxAttempts;attempt++){
 let response;try{response=await transport(body(pending));}catch{response=null;}
 const a=response?.status===200?ackMap(response.data,pending):null;
 const next=[];let rate=response?.status===429;
 // A failed HTTP request may have committed. Preserve IDs; never claim rejection from ambiguous ACK.
 for(const r of pending){const id=r.client_request_id;const item=a?.get(id);
 if(item&&item.status!=='retry')out.set(id,item);
 else{const code=item?.code||(rate?'RATE_LIMITED':'UNAVAILABLE');rate ||= code==='RATE_LIMITED';out.set(id,{client_request_id:id,status:'retry',code});next.push(r);}}
 pending=next;
 if(rate){cooldownUntil=now()+Math.max(60000,Number(response?.retryAfterMs)||0);rateBlocked=true;break;} // Explicit retry after server cooldown; do not hammer quota.
 if(pending.length&&attempt+1<maxAttempts){
 // Do not retry permanent HTTP 4xx automatically. Uncertain requests remain recoverable.
 if(response&&response.status>=400&&response.status<500&&response.status!==408)break;
 const hint=Number(response?.retryAfterMs)||0; if(hint>60000)break;
 await wait(Math.max(1000,Math.min(60000,hint),Math.round(1000*2**attempt*(1+Math.max(0,Math.min(1,random()))))));
 }
 }
 if(rateBlocked||pending.length){ // Stop further batches until the outstanding result is reconciled.
 for(const later of batches.slice(batches.indexOf(batch)+1))for(const r of later)out.set(r.client_request_id,{client_request_id:r.client_request_id,status:'retry',code:rateBlocked?'RATE_LIMITED':'UNAVAILABLE'});
 break;}
 }return batches.flat().map(r=>out.get(r.client_request_id));}finally{busy=false;}
 }};
}
// Fetch adapter for the public campaign-api Edge route. No service-role or account token.
export function createReportTransport({url,publishableKey,fetchImpl=globalThis.fetch,timeoutMs=12000}){
 const endpoint=new URL(url);if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.search||endpoint.hash||!endpoint.pathname.endsWith('/functions/v1/campaign-api')||typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_'))throw new Error('INVALID_CONFIG');
 return async payload=>{const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{const r=await fetchImpl(endpoint.href,{method:'POST',headers:{'content-type':'application/json',apikey:publishableKey},body:JSON.stringify(payload),signal:controller.signal,cache:'no-store',credentials:'omit',redirect:'error'});
 let data=null;try{data=await r.json();}catch{} const hint=r.headers.get('retry-after');return {status:r.status,data,retryAfterMs:hint&&/^\d+$/.test(hint)?Number(hint)*1000:0};}finally{clearTimeout(timer);}};
}
