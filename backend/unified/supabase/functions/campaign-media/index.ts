import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {uuid,maxBytes,config,canonicalPublicImage,validPath,sha,signedPut,firstParty,readBytes} from './core.mjs';
const env=(k:string)=>Deno.env.get(k)||'';
const api=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
const origins=env('GIVEMITZ_ALLOWED_ORIGINS').split(',').map(x=>x.trim()).filter(Boolean);
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','vary':'Origin',...(origins.includes(origin)?{'access-control-allow-origin':origin}:{}),'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type, x-campaign-id, x-media-kind, x-request-id'};
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});const fail=(code:string,status:number)=>reply({code,error:'לא ניתן להשלים את העלאת התמונה'},status);
 if(!origins.includes(origin))return fail('FORBIDDEN',403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return fail('METHOD_NOT_ALLOWED',405);
 const cfg=config(env);if(!cfg)return fail('R2_NOT_CONFIGURED',503);
 try{
  const token=req.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];if(!token||token.length>16384)return fail('UNAUTHENTICATED',401);
  const {data,error}=await api.auth.getUser(token);if(error||!data.user?.email_confirmed_at)return fail('UNAUTHENTICATED',401);
  const actor=data.user.id;if(!firstParty(token,actor))return fail('FORBIDDEN',403);
  const allowed=await api.rpc('gm_s46_actor_allowed',{p_actor:actor});if(allowed.error)return fail('UNAVAILABLE',503);if(allowed.data!==true)return fail('FORBIDDEN',403);
  const campaign=req.headers.get('x-campaign-id'),kind=req.headers.get('x-media-kind'),request=req.headers.get('x-request-id'),type=req.headers.get('content-type')||'';
  if(!uuid(campaign)||!uuid(request)||!maxBytes(kind)||type!=='image/png')return fail('INVALID_INPUT',400);
  let body;try{body=await readBytes(req,maxBytes(kind))}catch(e){return fail((e as Error).message==='SIZE'?'REQUEST_TOO_LARGE':'INVALID_INPUT',(e as Error).message==='SIZE'?413:400)}
  try{body=await canonicalPublicImage(body,type,kind!)}catch(e){return fail((e as Error).message==='SIZE'?'REQUEST_TOO_LARGE':'INVALID_INPUT',(e as Error).message==='SIZE'?413:400)}
  const hash=await sha(body),args={p_owner:actor,p_campaign:campaign,p_request:request};
  const reservation=await api.rpc('gm_r2_media_reserve',{...args,p_kind:kind,p_type:type,p_bytes:body.length,p_hash:hash,p_origin:cfg.origin});if(reservation.error)throw reservation.error;
  const m=reservation.data;if(!m||!validPath(m.key,campaign,kind,type)||m.public_url!==cfg.origin+'/'+m.key||typeof m.ready!=='boolean')return fail('UNAVAILABLE',503);
  if(m.ready)return reply({path:m.key,public_url:m.public_url,provider:'r2'});
  // Retries of the same request can only write identical bytes to the same immutable key.
  const put=await signedPut(cfg,m.key,body,type);const response=await fetch(put.url,{method:'PUT',headers:put.headers,body,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)return fail('UNAVAILABLE',503);
  const done=await api.rpc('gm_r2_media_commit',{...args,p_key:m.key,p_hash:hash});if(done.error)throw done.error;
  if(done.data?.public_url!==m.public_url||done.data?.path!==m.key||done.data?.provider!=='r2')return fail('UNAVAILABLE',503);
  return reply(done.data);
 }catch(e){const code=String((e as {code?:unknown}|null)?.code??'');return code==='42501'?fail('FORBIDDEN',403):code==='22023'?fail('INVALID_INPUT',400):['23505','23514'].includes(code)?fail('LIMIT_OR_CONFLICT',409):fail('UNAVAILABLE',503)}
});
