import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {uuid,MAX_BYTES,boundedRead,normalizePNG,sha,config,signedRequest,firstParty,retentionKeyOk,retentionRow,RETENTION_BATCH,RETENTION_ROUNDS} from './core.mjs';
// ws-infra (R62): abuse limits
import {createAbuseGuard} from '../_shared/abuse-guard.mjs';
const env=(k:string)=>Deno.env.get(k)||'';
const api=createClient(env('SUPABASE_URL')||'https://localhost.invalid',env('SUPABASE_SERVICE_ROLE_KEY')||'not-configured',{auth:{persistSession:false,autoRefreshToken:false}});
// ws-infra (R62); typeof: the Edge test harnesses strip imports.
const guard=typeof createAbuseGuard==='function'?createAbuseGuard({env,rpc:(n:string,a:Record<string,unknown>)=>api.rpc(n,a)}):null;
const origins=env('GIVEMITZ_ALLOWED_ORIGINS').split(',').map(x=>x.trim()).filter(Boolean);
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','vary':'Origin',...(origins.includes(origin)?{'access-control-allow-origin':origin}:{}),'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type, x-proof-action, x-campaign-id, x-run-id, x-mission-id, x-profile-id, x-request-id, x-device-token, x-submission-id, x-proof-id, x-before-at, x-before-id, x-delete-on-reject, x-policy-version'};
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,'content-type':'application/json; charset=utf-8'}});
 const fail=(code:string,status:number)=>reply({code,error:'לא ניתן להשלים את פעולת התמונה'},status);
 // R59 retention sweep: server-to-server only (scheduler with a private key, no browser origin). Deletes proofs whose
 // retention ended (30 days after the run, delete-on-reject, unattached uploads), object first, verified 404, then DELETED.
 if(req.headers.get('x-proof-action')==='retention'){
  if(req.method!=='POST'||!retentionKeyOk(req.headers.get('x-retention-key'),env('GIVEMITZ_PROOF_RETENTION_KEY')||env('GIVEMITZ_SNAPSHOT_JOB_SECRET')))return fail('FORBIDDEN',403);
  const rcfg=config(env);if(!rcfg||!env('SUPABASE_URL')||!env('SUPABASE_SERVICE_ROLE_KEY'))return fail('PROOF_NOT_CONFIGURED',503);
  let deleted=0,failed=0,more=false;
  try{
   for(let round=0;round<RETENTION_ROUNDS;round++){
    const {data:rows,error}=await api.rpc('gm_r59_proof_retention_claim',{p_limit:RETENTION_BATCH});if(error)throw error;
    if(!Array.isArray(rows)||rows.length>RETENTION_BATCH)throw Error('Invalid DB acknowledgment');
    for(const row of rows){
     const r=retentionRow(row);if(!r){failed++;continue}
     try{
      const del=await signedRequest(rcfg,'DELETE',r.key);const removed=await fetch(del.url,{method:'DELETE',headers:del.headers,redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!removed.ok&&removed.status!==404)throw Error('Unavailable');
      const get=await signedRequest(rcfg,'GET',r.key);const check=await fetch(get.url,{method:'GET',headers:get.headers,redirect:'error',signal:AbortSignal.timeout(15000)});
      if(check.status!==404)throw Error('Deletion not confirmed');
      const {data:done,error:e2}=await api.rpc('gm_r59_proof_retention_finish',{p_id:r.id});if(e2||done!==true)throw Error('Invalid DB acknowledgment');
      deleted++;
     }catch{failed++}
    }
    more=rows.length===RETENTION_BATCH;if(!more)break;
   }
  }catch(e){return String((e as {code?:unknown}|null)?.code??'')==='PGRST202'?fail('MODULE_LOCKED',409):fail('UNAVAILABLE',503)}
  // A failed row stays DELETING (never readable) and is claimed again on the next run.
  return reply({deleted,failed,more});
 }
 if(!origins.includes(origin))return fail('FORBIDDEN',403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return fail('METHOD_NOT_ALLOWED',405);
 const cfg=config(env);if(!cfg||!env('SUPABASE_URL')||!env('SUPABASE_SERVICE_ROLE_KEY'))return fail('PROOF_NOT_CONFIGURED',503);
 const action=req.headers.get('x-proof-action'),campaign=req.headers.get('x-campaign-id');
 if(!uuid(campaign)||!['upload','read','delete','inventory','policy'].includes(action||''))return fail('INVALID_INPUT',400);
 const call=async(name:string,args:Record<string,unknown>)=>{const {data,error}=await api.rpc(name,args);if(error)throw error;return data};
 const objectKey=(key:unknown)=>typeof key==='string'&&key.startsWith(`proofs/${campaign!.toLowerCase()}/`)&&uuid(key.slice(44,-4))&&key.endsWith('.png');
 const requestObject=async(method:string,key:string,body?:Uint8Array)=>{if(!objectKey(key))throw Error('Invalid DB acknowledgment');const signed=await signedRequest(cfg,method,key,body);return fetch(signed.url,{method,headers:signed.headers,...(method==='PUT'?{body}:{}),redirect:'error',signal:AbortSignal.timeout(15000)})};
 const verifiedGet=async(key:string,hash:string,bytes:number)=>{if(!/^[a-f0-9]{64}$/.test(hash)||!Number.isInteger(bytes)||bytes<1||bytes>MAX_BYTES)throw Error('Invalid DB acknowledgment');const r=await requestObject('GET',key);if(!r.ok||r.headers.get('content-type')!=='image/png')throw Error('Unavailable');const data=await boundedRead(r.body,MAX_BYTES);if(data.length!==bytes||await sha(data)!==hash)throw Error('Integrity error');return data};
 try{
  if(action==='upload'){
   const run=req.headers.get('x-run-id'),mission=req.headers.get('x-mission-id'),profile=req.headers.get('x-profile-id'),request=req.headers.get('x-request-id'),credential=req.headers.get('x-device-token')||'';
   if(!uuid(run)||!uuid(mission)||!uuid(profile)||!uuid(request)||!/^[0-9a-f]{64}$/i.test(credential)||req.headers.get('content-type')!=='image/png')return fail('INVALID_INPUT',400);
   const declared=req.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_BYTES))return fail('REQUEST_TOO_LARGE',413);
   // ---- ws-infra (R62): uploads are limited per network and per device credential before any DB or storage work.
   const limited=guard?await guard.check(req,'proof',credential.toLowerCase()):null;if(limited){const r=fail('RATE_LIMITED',429);r.headers.set('retry-after',String(limited.retryAfter));return r;}
   const credentialHash=await sha(credential);
   if(await call('gm_proof_preflight',{p_campaign:campaign,p_run:run,p_mission:mission,p_profile:profile,p_credential:credentialHash})!==true)return fail('FORBIDDEN',403);
   let body;try{body=await normalizePNG(await boundedRead(req.body,MAX_BYTES))}catch(e){return fail((e as Error).message==='SIZE'?'REQUEST_TOO_LARGE':'INVALID_IMAGE',(e as Error).message==='SIZE'?413:400)}
   const hash=await sha(body);
   const reservation=await call('gm_proof_reserve',{p_campaign:campaign,p_run:run,p_mission:mission,p_profile:profile,p_credential:credentialHash,p_request:request,p_hash:hash,p_bytes:body.length});
   if(!reservation||!uuid(reservation.id)||!objectKey(reservation.key)||reservation.key!==`proofs/${campaign!.toLowerCase()}/${reservation.id}.png`||typeof reservation.ready!=='boolean')throw Error('Invalid DB acknowledgment');
   if(!reservation.ready){const put=await requestObject('PUT',reservation.key,body);if(!put.ok)throw Error('Unavailable')}
   // Do not accept a PUT response alone. Verify actual persisted bytes; no public URL.
   await verifiedGet(reservation.key,hash,body.length);
   if(await call('gm_proof_commit',{p_id:reservation.id,p_profile:profile,p_credential:credentialHash,p_hash:hash})!==true)throw Error('Invalid DB acknowledgment');
   return reply({request_id:request,status:'READY'});
  }
  const token=req.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];if(!token||token.length>16384)return fail('UNAUTHENTICATED',401);
  const {data,error}=await api.auth.getUser(token);if(error||!data.user?.email_confirmed_at)return fail('UNAUTHENTICATED',401);
  const actor=data.user.id;if(!firstParty(token,actor))return fail('FORBIDDEN',403);
  if(action==='read'){
   const id=req.headers.get('x-submission-id');if(!uuid(id))return fail('INVALID_INPUT',400);
   const args={p_actor:actor,p_campaign:campaign,p_submission:id}, proof=await call('gm_proof_read',args);
   const body=await verifiedGet(proof.key,proof.hash,proof.bytes);
   const check=await call('gm_proof_read',args);if(check.key!==proof.key||check.hash!==proof.hash||check.bytes!==proof.bytes)throw Error('Proof changed');
   return new Response(body,{status:200,headers:{...headers,'content-type':'image/png','content-security-policy':"default-src 'none'; sandbox",'content-disposition':'inline; filename="proof.png"'}});
  }
  if(action==='policy'){
   // R59: the campaign's photo deletion choice (owner only). No header = read.
   const want=req.headers.get('x-delete-on-reject'),ver=req.headers.get('x-policy-version');
   if(want!==null&&(!['true','false'].includes(want)||ver===null||!/^\d{1,10}$/.test(ver)||Number(ver)>2147483646))return fail('INVALID_INPUT',400);
   const p=await call('gm_r59_proof_settings',{p_actor:actor,p_campaign:campaign,p_delete_on_reject:want===null?null:want==='true',p_version:want===null?null:Number(ver)});
   if(!p||typeof p.delete_on_reject!=='boolean'||!Number.isSafeInteger(p.version)||!Number.isSafeInteger(p.retention_days_after_end)||typeof p.changed!=='boolean')throw Error('Invalid DB acknowledgment');
   return reply({policy:{delete_on_reject:p.delete_on_reject,version:p.version,retention_days_after_end:p.retention_days_after_end,changed:p.changed}});
  }
  if(action==='inventory'){
   const before=req.headers.get('x-before-at'),beforeId=req.headers.get('x-before-id');if((before===null)!==(beforeId===null)||(before!==null&&(!Number.isFinite(Date.parse(before))||!uuid(beforeId))))return fail('INVALID_INPUT',400);
   const rows=await call('gm_proof_inventory',{p_actor:actor,p_campaign:campaign,p_before:before,p_before_id:beforeId});if(!Array.isArray(rows)||rows.length>50)throw Error('Invalid DB acknowledgment');
   return reply({proofs:rows.map((r:any)=>({id:r.id,submission_id:r.submission_id,state:r.state,created_at:r.created_at,expires_at:r.expires_at,report_status:r.report_status,can_delete:r.can_delete===true}))});
  }
  const id=req.headers.get('x-proof-id');if(!uuid(id))return fail('INVALID_INPUT',400);
  const args={p_actor:actor,p_campaign:campaign,p_id:id};const proof=await call('gm_proof_delete',{...args,p_finish:false});if(proof.deleted===true)return reply({deleted:true});if(proof.deleted!==false)throw Error('Invalid DB acknowledgment');
  const removed=await requestObject('DELETE',proof.key);if(!removed.ok&&removed.status!==404)throw Error('Unavailable');
  const check=await requestObject('GET',proof.key);if(check.status!==404)throw Error('Deletion not confirmed');
  const done=await call('gm_proof_delete',{...args,p_finish:true});if(done.deleted!==true)throw Error('Invalid DB acknowledgment');return reply({deleted:true});
 }catch(e){const code=String((e as {code?:unknown}|null)?.code??'');return code==='42501'?fail('FORBIDDEN',403):code==='22023'?fail('INVALID_INPUT',400):['23505','23514'].includes(code)?fail('LIMIT_OR_CONFLICT',409):fail('UNAVAILABLE',503)}
});
