// The same participant report facade, with one durable queue; proof bytes remain in memory. No automatic sends.
import {packReports} from './report-batch-client.mjs';
import {createRecoverableReportOutbox,openBrowserReportStore} from './recoverable-report-outbox.mjs';
const fail=code=>{throw Error(code)};
export function createDurableReportSession({scope,batchClient,check,openStore=openBrowserReportStore,proofClient=null}){
 let storage,outbox,closed=false,busy=false,ready=false,ids=[],needsImage=[],terminal=new Set();
 const guard=()=>{if(closed)fail('SESSION_CLOSED');check()};
 async function init(){if(outbox)return;const s=await openStore();if(closed){s.close?.();fail('SESSION_CLOSED')}storage=s;try{guard();outbox=await createRecoverableReportOutbox({scope,batchClient,store:s.store,exclusive:s.exclusive,check:guard,proofClient});guard()}catch(e){s.close?.();storage=undefined;outbox=undefined;throw e}}
 async function refresh(){const current=await outbox.state();guard();ids=current.ids;needsImage=current.needsImage;terminal=new Set([...terminal].filter(x=>ids.includes(x)));ready=true;return ids.slice()}
 async function run(fn){guard();if(busy)fail('REPORT_BATCH_BUSY');busy=true;try{await init();guard();const result=await fn();await refresh();return result}catch(e){ready=false;throw e}finally{busy=false}}
 function invalidate(){closed=true;outbox?.close();storage?.close?.();ids=[];needsImage=[];terminal.clear()}
 return Object.freeze({
  ready:()=>run(async()=>undefined),
  enqueue(report,{mode='NONE',image=null}={}){guard();if(!['NONE','OPTIONAL','REQUIRED'].includes(mode)||(!proofClient&&(mode!=='NONE'||image!==null))||(mode==='NONE'&&image!==null)||(mode==='REQUIRED'&&image===null))fail('PROOF_NOT_ALLOWED_OR_REQUIRED');if(image!==null&&(!(image instanceof Blob)||image.type!=='image/png'||!image.size||image.size>2*1024*1024))fail('INVALID_IMAGE');const {mission_id,client_request_id,quantity,answers}=packReports([{...report,...scope}])[0][0];return run(()=>outbox.enqueue({mission_id,client_request_id,quantity,answers},{image}))},
  provideImage:(request,image)=>run(()=>outbox.provideImage(request,image)),
  discardUnsentProof:(request,options)=>run(()=>outbox.discardUnsentProof(request,options)),
  flush:()=>run(async()=>{const ack=await outbox.flush();for(const a of ack){if(a.status==='retry')terminal.delete(a.client_request_id);else terminal.add(a.client_request_id)}return ack}),
  acknowledge:id=>run(async()=>{await outbox.acknowledge(id);terminal.delete(id)}),
  status:()=>({ready,pending:ids.filter(x=>!terminal.has(x)).length,terminal:terminal.size,proofNeedsImage:needsImage.slice(),busy,closed}),
  close(){guard();if(busy||!ready||ids.length)fail('REPORT_UNCONFIRMED');invalidate()},
  invalidate
 });
}
