import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {housekeeping} from '../_shared/housekeeping.mjs';
import {config,signedDelete} from '../campaign-media/core.mjs';
import {retentionKeyOk} from '../campaign-proof/core.mjs';
// Server to server only (the publisher's job secret). No browser origin is ever allowed.
const env=(k:string)=>Deno.env.get(k)||'';
const api=createClient(env('SUPABASE_URL')||'https://localhost.invalid',env('SUPABASE_SERVICE_ROLE_KEY')||'not-configured',{auth:{persistSession:false,autoRefreshToken:false}});
const reply=(x:unknown,status=200)=>new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
Deno.serve(async req=>{
 const secret=env('GIVEMITZ_SNAPSHOT_JOB_SECRET');
 if(req.method!=='POST'||!retentionKeyOk(req.headers.get('x-givemitz-job-secret'),secret))return reply({code:'FORBIDDEN'},403);
 if(env('GIVEMITZ_HOUSEKEEPING_ENABLED')!=='true')return reply({code:'DISABLED'},409);
 const media=config(env);
 return reply(await housekeeping({
  rpc:(n:string,a:Record<string,unknown>)=>api.rpc(n,a),
  // soft delete: the row stays for the ledgers that point at it, without the email, the password or any sign-in method
  closeAccount:async(id:string)=>{const {error}=await api.auth.admin.deleteUser(id,true);return !error||error.status===404},
  deletePicture:async(key:string)=>{if(!media)return false;const d=await signedDelete(media,key);const r=await fetch(d.url,{method:'DELETE',headers:d.headers,redirect:'error',signal:AbortSignal.timeout(15000)});await r.body?.cancel();return r.ok||r.status===404},
  sweepProofs:async()=>{
   if(env('GIVEMITZ_PRIVATE_PROOF_ENABLED')!=='true')return null;
   const r=await fetch(`${env('SUPABASE_URL')}/functions/v1/campaign-proof`,{method:'POST',headers:{'x-proof-action':'retention','x-retention-key':env('GIVEMITZ_PROOF_RETENTION_KEY')||secret},signal:AbortSignal.timeout(60000)});
   if(!r.ok)throw Error('Proof sweep failed');const x=await r.json();return {deleted:Number(x.deleted)||0,failed:Number(x.failed)||0};
  },
 }));
});
