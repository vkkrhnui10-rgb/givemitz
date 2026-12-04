// One durable report queue. Explicit recovery only; no photos or plaintext credentials on disk.
import {packReports} from './report-batch-client.mjs';
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
const fail=c=>{throw Error(c)};
const maxCipher=20*16384+8192;
const maxImage=2*1024*1024,maxMemory=8*1024*1024;
const digestImage=async image=>{if(!(image instanceof Blob)||image.type!=='image/png'||!image.size||image.size>maxImage)fail('INVALID_IMAGE');return hex(await crypto.subtle.digest('SHA-256',await image.arrayBuffer()))};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const rejected=new Set(['INVALID_INPUT','FORBIDDEN','CAMPAIGN_NOT_ACTIVE','DAILY_LIMIT_REACHED','CAPACITY_FULL','IDEMPOTENCY_CONFLICT']);
const validAck=(a,r)=>a?.client_request_id===r.client_request_id&&(a.status==='accepted'&&typeof a.submission_id==='string'&&uuid.test(a.submission_id)||a.status==='rejected'&&rejected.has(a.code)||a.status==='retry');
export async function createRecoverableReportOutbox({scope,batchClient,store,exclusive,check=()=>{},proofClient=null}){
 if(typeof batchClient?.submit!=='function'||typeof store?.get!=='function'||typeof store?.put!=='function'||typeof store?.remove!=='function'||typeof exclusive!=='function')fail('INVALID_CONFIG');
 const sample=packReports([{...scope,mission_id:scope.campaign_id,client_request_id:scope.campaign_id,quantity:1,answers:{}}])[0][0];
 const {campaign_id,run_id,profile_id,device_token}=sample;
 const context=encoder.encode(`givemitz:r20:${campaign_id}:${run_id}:${profile_id}`);
 const material=await crypto.subtle.importKey('raw',encoder.encode(device_token),'HKDF',false,['deriveKey','deriveBits']);
 const params=info=>({name:'HKDF',hash:'SHA-256',salt:context,info:encoder.encode(info)});
 const key=await crypto.subtle.deriveKey(params('encryption'),material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
 const slot=hex(await crypto.subtle.deriveBits(params('lookup'),material,256));
 // R20 text records remain readable without a format migration. Proof metadata is encrypted
 // in the same record; never serialize the Blob, a URL or an object key.
 const normalize=r=>{if(!r||Object.keys(r).some(k=>!['mission_id','client_request_id','quantity','answers','proof'].includes(k)))fail('INVALID_REPORT');const {proof,...report}=r;const f=packReports([{...report,campaign_id,run_id,profile_id,device_token}])[0][0];const {mission_id,client_request_id,quantity,answers}=f;const row={mission_id,client_request_id,quantity,answers};if(proof!==undefined){if(!proof||Object.keys(proof).sort().join(',')!=='digest,ready'||typeof proof.digest!=='string'||!/^[a-f0-9]{64}$/.test(proof.digest)||typeof proof.ready!=='boolean')fail('INVALID_REPORT');row.proof={digest:proof.digest,ready:proof.ready}}return row};
 const full=({proof,...r})=>({...r,campaign_id,run_id,profile_id,device_token});
 const immutable=({proof,...r})=>JSON.stringify({...r,...(proof?{proof:proof.digest}:{})});
 let closed=false;const terminal=new Map(),images=new Map();
 function keepImage(id,image){if([...images].reduce((n,[k,v])=>n+(k===id?0:v.size),0)+image.size>maxMemory)fail('QUEUE_LIMIT');images.set(id,image)}
 const guard=()=>{if(closed)fail('SCOPE_CLOSED');check()};
 async function load(){const record=await store.get(slot);guard();if(record==null)return [];try{if(!(record.iv instanceof Uint8Array)||record.iv.length!==12||!(record.cipher instanceof ArrayBuffer)||record.cipher.byteLength>maxCipher)fail('RECOVERY_CORRUPT');const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:record.iv,additionalData:context},key,record.cipher);const data=JSON.parse(decoder.decode(plain));if(!Array.isArray(data)||data.length>20)fail('RECOVERY_CORRUPT');const seen=new Set();return data.map(e=>{const r=normalize(e);if(seen.has(r.client_request_id))fail('RECOVERY_CORRUPT');seen.add(r.client_request_id);return r});}catch{fail('RECOVERY_CORRUPT')}}
 async function save(rows){guard();if(!rows.length){await store.remove(slot);guard();return;}const plain=encoder.encode(JSON.stringify(rows));if(plain.length+16>maxCipher)fail('QUEUE_LIMIT');const iv=crypto.getRandomValues(new Uint8Array(12));const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context},key,plain);guard();await store.put(slot,{iv,cipher});guard();}
 const run=fn=>{guard();return exclusive('givemitz-report-'+slot,async()=>{guard();return fn()})};
 return Object.freeze({
  enqueue:(r,{image=null}={})=>{
   // Snapshot synchronously before waiting for the shared lock.
   const entry=normalize(r);if(entry.proof)fail('INVALID_REPORT');if(image!==null&&!proofClient)fail('PROOF_NOT_ALLOWED_OR_REQUIRED');
   return run(async()=>{const rows=await load();if(image!==null){entry.proof={digest:await digestImage(image),ready:false};guard()}
    const prior=rows.find(x=>x.client_request_id===entry.client_request_id);if(prior){if(immutable(prior)!==immutable(entry))fail('REQUEST_CONFLICT');if(prior.proof&&!prior.proof.ready&&image!==null)keepImage(entry.client_request_id,image);return entry.client_request_id;}
    if(rows.length>=20)fail('QUEUE_LIMIT');if(image!==null)keepImage(entry.client_request_id,image);
    try{await save([...rows,entry])}catch(e){images.delete(entry.client_request_id);throw e}return entry.client_request_id;});},
  // Explicit re-selection after reload. Never replace the original evidence with other bytes.
  provideImage:(request,image)=>run(async()=>{if(!proofClient)fail('PROOF_NOT_ALLOWED_OR_REQUIRED');const rows=await load(),r=rows.find(x=>x.client_request_id===request);if(!r?.proof||r.proof.ready)fail('PROOF_IMAGE_NOT_NEEDED');if(await digestImage(image)!==r.proof.digest)fail('PROOF_IMAGE_MISMATCH');guard();keepImage(request,image);}),
  pending:()=>run(async()=>{const rows=await load();return rows.map(r=>r.client_request_id)}),
  state:()=>run(async()=>{const rows=await load();for(const id of images.keys())if(!rows.some(r=>r.client_request_id===id&&r.proof&&!r.proof.ready))images.delete(id);return {ids:rows.map(r=>r.client_request_id),needsImage:rows.filter(r=>r.proof&&!r.proof.ready&&!images.has(r.client_request_id)).map(r=>r.client_request_id)}}),
  // A false ready marker proves this implementation never invoked batch submit for this row.
  // The upload alone may have committed; its orphan is handled by existing private cleanup.
  discardUnsentProof:(request,{confirmed=false}={})=>run(async()=>{if(confirmed!==true)fail('CONFIRM_REQUIRED');const rows=await load(),r=rows.find(x=>x.client_request_id===request);if(!r?.proof||r.proof.ready)fail('REPORT_UNCONFIRMED');await save(rows.filter(x=>x!==r));images.delete(request);terminal.delete(request);}),
  flush:()=>run(async()=>{const rows=await load();if(!rows.length)return [];guard();
   const retry=(id,code)=>rows.map(r=>({client_request_id:r.client_request_id,status:'retry',code:r.client_request_id===id?code:'NOT_SENT'}));
   // A disabled build must never submit a proof-bearing row as a text-only report.
   if(rows.some(r=>r.proof)&&!proofClient)return rows.map(r=>({client_request_id:r.client_request_id,status:'retry',code:'PROOF_NOT_AVAILABLE'}));
   // All photo uploads are confirmed and durably marked before the existing batch transport.
   // If the photo ACK was lost, retry the same request and bytes; no silent downgrade.
   for(const r of rows){if(!r.proof||r.proof.ready)continue;const id=r.client_request_id,image=images.get(id);if(!image)return retry(id,'PROOF_IMAGE_REQUIRED');
    try{if(await digestImage(image)!==r.proof.digest)fail('PROOF_IMAGE_MISMATCH');guard();const a=await proofClient.upload({campaignId:campaign_id,runId:run_id,profileId:profile_id,missionId:r.mission_id,deviceToken:device_token,requestId:id,file:image});guard();if(a?.status!=='READY'||a.request_id!==id)fail('INVALID_ACK');}
    catch{guard();return retry(id,'PROOF_UPLOAD_UNCONFIRMED')}
    r.proof.ready=true;await save(rows);images.delete(id);
   }
   guard();let ack;try{ack=await batchClient.submit(rows.map(full))}catch{guard();return rows.map(r=>({client_request_id:r.client_request_id,status:'retry',code:'REPORT_UNCONFIRMED'}))}guard();if(!Array.isArray(ack)||ack.length!==rows.length||ack.some((a,i)=>!validAck(a,rows[i])))return rows.map(r=>({client_request_id:r.client_request_id,status:'retry',code:'REPORT_UNCONFIRMED'}));
   // Keep all records until explicit acknowledgement, including terminal results. Replaying
   // a report after its server commit must not re-upload an already attached image.
   for(let i=0;i<ack.length;i++){const a=ack[i];if(a.status!=='retry')terminal.set(a.client_request_id,JSON.stringify(rows[i]));else terminal.delete(a.client_request_id);}return ack; }),
  acknowledge:request=>run(async()=>{if(!terminal.has(request))fail('REPORT_UNCONFIRMED');const rows=await load();const current=rows.find(r=>r.client_request_id===request);if(current&&JSON.stringify(current)!==terminal.get(request))fail('REQUEST_CONFLICT');await save(rows.filter(r=>r.client_request_id!==request));terminal.delete(request);images.delete(request);}),
  discard:({confirmed=false}={})=>run(async()=>{if(confirmed!==true)fail('CONFIRM_REQUIRED');await store.remove(slot);guard();terminal.clear();images.clear();}),
  close(){closed=true;terminal.clear();images.clear();}
 });
}
// Browser adapter: durable IDB commits, cross-tab lock. Fail closed if Web Locks/IDB unavailable.
export async function openBrowserReportStore({indexedDB=globalThis.indexedDB,locks=globalThis.navigator?.locks}={}){
 if(!indexedDB||typeof locks?.request!=='function')fail('RECOVERY_UNAVAILABLE');
 const db=await new Promise((resolve,reject)=>{const req=indexedDB.open('givemitz-report-recovery-v1',1);req.onupgradeneeded=()=>{req.result.createObjectStore('outbox')};req.onerror=()=>reject(Error('RECOVERY_UNAVAILABLE'));req.onblocked=()=>reject(Error('RECOVERY_UNAVAILABLE'));req.onsuccess=()=>resolve(req.result)});
 db.onversionchange=()=>db.close();
 function tx(mode,operation){return new Promise((resolve,reject)=>{let result;try{const t=db.transaction('outbox',mode),req=operation(t.objectStore('outbox'));req.onsuccess=()=>{result=req.result};t.oncomplete=()=>resolve(result);t.onabort=t.onerror=()=>reject(Error('RECOVERY_STORAGE_FAILED'));}catch{reject(Error('RECOVERY_STORAGE_FAILED'))}})}
 return {store:{get:k=>tx('readonly',s=>s.get(k)),put:(k,v)=>tx('readwrite',s=>s.put(v,k)),remove:k=>tx('readwrite',s=>s.delete(k))},exclusive:(k,fn)=>locks.request(k,{mode:'exclusive'},fn),close:()=>db.close()};
}
