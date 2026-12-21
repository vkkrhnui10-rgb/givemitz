import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {dispatch,oauthClaimsAllowed,versions,uuid,parseClaims,validResource,metadata,toolResult,toolGroup,grantedGroups,visibleTools,ToolError,SCOPE_DRAFT} from './core.mjs';
const env=(k:string)=>Deno.env.get(k)||'';
const project=env('SUPABASE_URL').replace(/\/$/,'');const issuer=project+'/auth/v1';const resource=env('GIVEMITZ_MCP_RESOURCE');
const clients=env('GIVEMITZ_MCP_CLIENT_IDS').split(',').map(s=>s.trim()).filter(Boolean);
// R66: OAuth clients the owner allowed to PREPARE DRAFTS (else only a token whose scope lists givemitz:draft). Default none.
const draftClients=env('GIVEMITZ_MCP_DRAFT_CLIENT_IDS').split(',').map(s=>s.trim()).filter(Boolean);
const origins=env('GIVEMITZ_MCP_ALLOWED_ORIGINS').split(',').map(s=>s.trim()).filter(Boolean);
const api=createClient(project,env('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
// Is R66 applied? Cached per isolate for a minute; a missing function (PGRST202) means the three S50 tools only.
let r66Cache:{at:number,on:boolean}|null=null;
Deno.serve(async req=>{
 const reply=(data:unknown,status=200,extra={})=>new Response(data===null?null:JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store','x-content-type-options':'nosniff',...extra}});
 // Fail closed by default. No browser CORS or public unauthenticated tools.
 if(env('GIVEMITZ_MCP_ENABLED')!=='true'||!validResource(resource)||!clients.length||!clients.every(uuid)||!draftClients.every(uuid))return reply({error:'MCP not configured'},503);
 const origin=req.headers.get('origin');if(origin&&!origins.includes(origin))return reply({error:'Forbidden'},403);
 const path=new URL(req.url).pathname;
 if(req.method==='GET'&&path.endsWith('/oauth-protected-resource'))return reply(metadata(resource,issuer,env('GIVEMITZ_MCP_SCOPES')==='true'));
 const challenge=()=>reply({error:'Unauthorized'},401,{'www-authenticate':`Bearer resource_metadata="${resource}/oauth-protected-resource"`});
 const token=req.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];if(!token||token.length>16384)return challenge();
 let claims;try{const {data,error}=await api.auth.getUser(token);if(error||!data.user?.email_confirmed_at)return challenge();claims=parseClaims(token);if(!oauthClaimsAllowed(claims,{issuer,resource,clients,actor:data.user.id}))return challenge()}catch{return reply({error:'Unavailable'},503)}
 const rpc=async(action:string,campaign:string|null)=>{const {data,error}=await api.rpc('gm_s50_mcp_read',{p_actor:claims.sub,p_client:claims.client_id,p_session:claims.session_id,p_action:action,p_campaign:campaign});if(error)throw error;return data};
 try{if((await rpc('authorize',null))?.ok!==true)return challenge()}catch(e){return String((e as {code?:unknown}|null)?.code??'')==='42501'?challenge():reply({error:'Unavailable'},503)}
 if(req.method!=='POST')return reply({error:'Method not allowed'},405,{'allow':'POST'});
 if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||''))return reply({error:'Content type required'},415);
 const version=req.headers.get('mcp-protocol-version');if(version&&!versions.includes(version))return reply({error:'Unsupported protocol version'},400);
 const accept=req.headers.get('accept')||'';if(!accept.includes('application/json')||!accept.includes('text/event-stream'))return reply({error:'Unsupported accept header'},406);
 let msg;try{const reader=req.body?.getReader();if(!reader)return reply({error:'Invalid body'},400);let raw='',size=0;const decoder=new TextDecoder('utf-8',{fatal:true});try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>16384)return reply({error:'Too large'},413);raw+=decoder.decode(value,{stream:true})}raw+=decoder.decode()}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}msg=JSON.parse(raw)}catch{return reply({jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}},400)}
 const groups=grantedGroups(claims,draftClients);
 // A draft tool without the draft grant: RFC 6750 insufficient_scope (the client may ask the owner for the wider consent).
 if(msg?.method==='tools/call'&&toolGroup(msg?.params?.name)==='draft'&&!groups.has('draft'))
  return reply({error:'insufficient_scope'},403,{'www-authenticate':`Bearer error="insufficient_scope", scope="${SCOPE_DRAFT}", resource_metadata="${resource}/oauth-protected-resource"`});
 const base={p_actor:claims.sub,p_client:claims.client_id,p_session:claims.session_id};
 const missing=(e:any)=>['PGRST202','42883'].includes(String(e?.code??''));
 const call=async(tool:string,campaign:string|null,args:Record<string,unknown>)=>{const {data,error}=await api.rpc('gm_r66_mcp_call',{...base,p_tool:tool,p_campaign:campaign,p_args:args,p_request:null});if(error)throw error;return data};
 const save=async(tool:string,campaign:string|null,request:string,d:any)=>{const {data,error}=await api.rpc('gm_r66_mcp_draft_save',{...base,p_tool:tool,p_campaign:campaign,p_request:request,p_title:d.title,p_summary:d.summary,p_payload:d.payload,p_prompt:d.prompt});if(error)throw error;return data};
 const r66=async()=>{if(r66Cache&&Date.now()-r66Cache.at<60000)return r66Cache.on;let on=false;try{on=(await call('capabilities',null,{}))?.ok===true}catch(e){if(!missing(e))throw e}r66Cache={at:Date.now(),on};return on};
 let out;
 try{
  const has=await r66();
  out=await dispatch(msg,{list:async()=>visibleTools(groups,has),call:(name:string,args:any)=>toolResult(name,args,{r66:has,call,save,legacy:rpc})});
 }catch(e){if(e instanceof ToolError&&e.code==='unauthorized')return challenge();return reply({error:'Unavailable'},503)}
 return out===null?reply(null,202):reply(out);
});
