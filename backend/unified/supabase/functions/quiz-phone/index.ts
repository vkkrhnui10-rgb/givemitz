import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {phoneRequest} from '../_shared/quiz-phone.mjs';
// Called by the phone company, never by a browser. Closed until GIVEMITZ_PHONE_ENABLED=true and GIVEMITZ_PHONE_KEY are set.
const env=(k:string)=>Deno.env.get(k)||'';
const api=createClient(env('SUPABASE_URL')||'https://localhost.invalid',env('SUPABASE_SERVICE_ROLE_KEY')||'not-configured',{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(async req=>{
 const headers={'content-type':'text/plain; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
 if(!['GET','POST'].includes(req.method))return new Response('method',{status:405,headers});
 const params=new URL(req.url).searchParams;
 if(req.method==='POST'){
  const body=await req.text();if(body.length>32768)return new Response('too large',{status:413,headers});
  for(const [k,v] of new URLSearchParams(body))params.append(k,v);
 }
 try{const r=await phoneRequest(params,{env,rpc:(n:string,a:Record<string,unknown>)=>api.rpc(n,a)});return new Response(r.text,{status:r.status,headers})}
 catch{return new Response('id_list_message=t-יש תקלה זמנית&go_to_folder=hangup',{status:200,headers})}
});
