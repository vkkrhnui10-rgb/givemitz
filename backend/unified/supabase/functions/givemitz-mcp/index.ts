import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {dispatch,oauthClaimsAllowed,versions,uuid,parseClaims,validResource,metadata,readTool} from './core.mjs';
const env=(k:string)=>Deno.env.get(k)||'';
const project=env('SUPABASE_URL').replace(/\/$/,'');const issuer=project+'/auth/v1';const resource=env('GIVEMITZ_MCP_RESOURCE');
const clients=env('GIVEMITZ_MCP_CLIENT_IDS').split(',').map(s=>s.trim()).filter(Boolean);
const origins=env('GIVEMITZ_MCP_ALLOWED_ORIGINS').split(',').map(s=>s.trim()).filter(Boolean);
const api=createClient(project,env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(async req=>{
 const reply=(data:unknown,status=200,extra={})=>new Response(data===null?null:JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',...extra}});
 // Fail closed by default. No browser CORS or public unauthenticated tools.
 if(env('GIVEMITZ_MCP_ENABLED')!=='true'||!validResource(resource)||!clients.length||!clients.every(uuid))return reply({error:'MCP not configured'},503);
 const origin=req.headers.get('origin');if(origin&&!origins.includes(origin))return reply({error:'Forbidden'},403);
 const path=new URL(req.url).pathname;
 if(req.method==='GET'&&path.endsWith('/oauth-protected-resource'))return reply(metadata(resource,issuer));
 const challenge=()=>reply({error:'Unauthorized'},401,{'www-authenticate':`Bearer resource_metadata="${resource}/oauth-protected-resource"`});
 const token=req.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];if(!token||token.length>16384)return challenge();
 let claims;try{const {data,error}=await api.auth.getUser(token);if(error||!data.user?.email_confirmed_at)return challenge();claims=parseClaims(token);if(!oauthClaimsAllowed(claims,{issuer,resource,clients,actor:data.user.id}))return challenge()}catch{return reply({error:'Unavailable'},503)}
 const rpc=async(action:string,campaign:string|null)=>{const {data,error}=await api.rpc('gm_s50_mcp_read',{p_actor:claims.sub,p_client:claims.client_id,p_session:claims.session_id,p_action:action,p_campaign:campaign});if(error)throw error;return data};
 try{if((await rpc('authorize',null))?.ok!==true)return challenge()}catch(e){return (e as any)?.code==='42501'?challenge():reply({error:'Unavailable'},503)}
 if(req.method!=='POST')return reply({error:'Method not allowed'},405,{'allow':'POST'});
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return reply({error:'Content type required'},415);
 const version=req.headers.get('mcp-protocol-version');if(version&&!versions.includes(version))return reply({error:'Unsupported protocol version'},400);
 const accept=req.headers.get('accept')||'';if(!accept.includes('application/json')||!accept.includes('text/event-stream'))return reply({error:'Unsupported accept header'},406);
 let msg;try{const reader=req.body?.getReader();if(!reader)return reply({error:'Invalid body'},400);let raw='',size=0;const decoder=new TextDecoder('utf-8',{fatal:true});try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)return reply({error:'Too large'},413);raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}msg=JSON.parse(raw)}catch{return reply({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
 const out=await dispatch(msg,(name,args)=>readTool(rpc,name,args));return out===null?reply(null,202):reply(out);
});
