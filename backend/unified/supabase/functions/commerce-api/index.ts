// R60 commerce-api (candidate, NOT deployed). Logic and validation live in core.mjs (tested in node: tests/r60-commerce.test.mjs).
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {createCommerceHandler} from './core.mjs';
const env=(k:string)=>Deno.env.get(k)||'';
const client=createClient(env('SUPABASE_URL')||'https://localhost.invalid',env('SUPABASE_SERVICE_ROLE_KEY')||'unconfigured',{auth:{persistSession:false,autoRefreshToken:false}});
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await client.rpc(name,args);if(error)throw error;return data;}
Deno.serve(createCommerceHandler({env,rpc,getUser:(t:string)=>client.auth.getUser(t)}));
