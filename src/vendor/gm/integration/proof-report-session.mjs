// One immutable participant scope. Proof bytes live in memory only; the DB owns scoring.
import {packReports} from './report-batch-client.mjs';
const fail=code=>{throw new Error(code)};
const MAX=20, MAX_BYTES=8*1024*1024;
export function createProofReportSession({proofClient,batchClient,proofEnabled=false}={}){
 if(typeof batchClient?.submit!=='function'||typeof proofClient?.upload!=='function'||typeof proofEnabled!=='boolean')fail('INVALID_CONFIG');
 let entries=new Map(),scope=null,busy=false,closed=false;
 const check=()=>{if(closed)fail('SESSION_CLOSED');if(busy)fail('REPORT_BATCH_BUSY')};
 const identity=r=>[r.campaign_id,r.run_id,r.profile_id].map(x=>x.toLowerCase()).join(':')+':'+r.device_token;
 const result=(e,status,code)=>({client_request_id:e.report.client_request_id,status,code});
 return Object.freeze({
  enqueue(report,{mode='NONE',image=null}={}){
   check();const r=packReports([report])[0][0],id=r.client_request_id.toLowerCase(),key=identity(r);
   if(scope!==null&&scope!==key)fail('REPORT_SCOPE_CHANGED');
   if(!['NONE','OPTIONAL','REQUIRED'].includes(mode)||(!proofEnabled&&(mode!=='NONE'||image!==null))||(mode==='NONE'&&image!==null)||(mode==='REQUIRED'&&image===null))fail('PROOF_NOT_ALLOWED_OR_REQUIRED');
   if(image!==null&&(!(image instanceof Blob)||image.type!=='image/png'||!image.size||image.size>2*1024*1024))fail('INVALID_IMAGE');
   if(entries.has(id))fail('DUPLICATE_REQUEST');
   if(entries.size>=MAX||[...entries.values()].reduce((n,e)=>n+(e.image?.size||0),0)+(image?.size||0)>MAX_BYTES)fail('QUEUE_LIMIT');
   scope=key;entries.set(id,{report:r,image,ready:image===null,state:'queued',ack:null});return id;
  },
  async flush(){
   check();busy=true;try{
    const pending=[...entries.values()].filter(e=>e.state!=='terminal');const out=[];
    // Stop on an uncertain proof upload. Same Blob and UUID retained; never silently downgrade.
    for(const e of pending){if(e.ready)continue;const r=e.report;
     try{const a=await proofClient.upload({campaignId:r.campaign_id,runId:r.run_id,profileId:r.profile_id,missionId:r.mission_id,deviceToken:r.device_token,requestId:r.client_request_id,file:e.image});
      if(closed)return [];
      if(a?.status!=='READY'||a.request_id!==r.client_request_id)fail('INVALID_ACK');e.ready=true;e.image=null;
     }catch{if(closed)return [];return pending.map(x=>result(x,'retry',x===e?'PROOF_UPLOAD_UNCONFIRMED':'NOT_SENT'));}
    }
    if(closed||!pending.length)return [];
    let ack;try{ack=await batchClient.submit(pending.map(e=>e.report));}catch{if(closed)return [];return pending.map(e=>result(e,'retry','REPORT_UNCONFIRMED'));}
    if(closed)return [];
    if(!Array.isArray(ack)||ack.length!==pending.length||ack.some((a,i)=>a?.client_request_id!==pending[i].report.client_request_id||!['accepted','rejected','retry'].includes(a.status)))return pending.map(e=>result(e,'retry','REPORT_UNCONFIRMED'));
    for(let i=0;i<pending.length;i++){const e=pending[i],a=ack[i];if(a.status!=='retry'){e.state='terminal';e.ack=structuredClone(a);}out.push(a);}return out;
   }finally{busy=false;}
  },
  // Remove only terminal entries explicitly. Never silently drop an uncertain submission.
  acknowledge(id){check();const e=entries.get(String(id).toLowerCase());if(e?.state!=='terminal')fail('REPORT_UNCONFIRMED');entries.delete(String(id).toLowerCase());},
  status(){return {pending:[...entries.values()].filter(e=>e.state!=='terminal').length,terminal:[...entries.values()].filter(e=>e.state==='terminal').length,busy,closed};},
  // Logout/recovery must invalidate even during a network request. In-flight server writes cannot be undone.
  invalidate(){closed=true;for(const e of entries.values())e.image=null;entries.clear();scope=null;},
  close(){check();if([...entries.values()].some(e=>e.state!=='terminal'))fail('REPORT_UNCONFIRMED');entries.clear();scope=null;closed=true;}
 });
}
