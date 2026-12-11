// R66 (ws-mcp): the manager's in-app inbox of drafts that Claude prepared through the givemitz-mcp connector.
// campaign-api routes, registered with one line after the signed-in user is verified (callerUser):
//   mcp-drafts      {campaign_id?}                     → {drafts:[...], campaign_id, role}   (no campaign = new-campaign drafts)
//   mcp-draft-decide {draft_id, op:'applied'|'dismissed', ref_id?} → {draft}
// Every route passes the VERIFIED user id to a service-role-only gm_r66_* function that enforces the scope itself.
// "applied" only records the manager's decision: the app applies a draft through its own normal paths first (create
// campaign, save rules paused, save boxes inactive). Nothing here publishes, approves, grants or sends anything.
// Without R66 every route fails closed with MODULE_LOCKED (409), never with a fake success.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const MCP_DRAFT_ACTIONS=Object.freeze(['mcp-drafts','mcp-draft-decide']);
const KINDS=['campaign','automations','boxes','flyer_brief','whatsapp_pack'];
const uuid=v=>typeof v==='string'&&UUID.test(v)?v.toLowerCase():null;
const isObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);

export function mcpDraftsError(error){
 const code=String(error?.code??'');
 if(code==='PGRST202'||code==='42883')return [409,{code:'MODULE_LOCKED'}];
 if(code==='42501')return [403,{code:'FORBIDDEN'}];
 if(code==='23514')return [409,{code:'CONFLICT'}];
 if(['22023','22P02'].includes(code))return [400,{code:'INVALID_INPUT'}];
 return null;
}
/** One stored draft, checked and reduced to what the inbox shows. Throws on a malformed acknowledgment. */
export function draftOut(d){
 if(!isObj(d)||!uuid(d.id)||!KINDS.includes(d.kind)||!['pending','applied','dismissed'].includes(d.status)||typeof d.title!=='string'||!isObj(d.payload)
  ||(d.campaign_id!==null&&!uuid(d.campaign_id)))throw new Error('Invalid MCP draft acknowledgment');
 return {id:d.id,campaign_id:d.campaign_id,kind:d.kind,title:d.title,summary:typeof d.summary==='string'?d.summary:'',prompt:typeof d.prompt==='string'?d.prompt:'',
  payload:d.payload,status:d.status,applied_ref:uuid(d.applied_ref),created_at:String(d.created_at??''),decided_at:d.decided_at??null,mine:d.mine!==false};
}
/** @returns a Response, or null when the action is not an MCP drafts action. */
export async function handleMcpDraftsAction(b,{userId,rpc,respond}){
 if(!MCP_DRAFT_ACTIONS.includes(b?.action))return null;
 const actor=uuid(userId);if(!actor)return respond({code:'UNAUTHENTICATED'},401);
 const bad=()=>respond({code:'INVALID_INPUT'},400);
 const run=async(fn,args,shape)=>{const {data,error}=await rpc(fn,args);if(error){const m=mcpDraftsError(error);if(m)return respond(m[1],m[0]);throw error;}return respond(shape(data),200);};
 if(b.action==='mcp-drafts'){
  const c=b.campaign_id==null?null:uuid(b.campaign_id);if(b.campaign_id!=null&&!c)return bad();
  return run('gm_r66_drafts_list',{p_actor:actor,p_campaign:c},d=>{
   if(!isObj(d)||!Array.isArray(d.drafts)||d.drafts.length>40||(d.campaign_id??null)!==c)throw new Error('Invalid MCP drafts acknowledgment');
   return {campaign_id:c,role:d.role??'owner',drafts:d.drafts.map(draftOut)};
  });
 }
 const id=uuid(b.draft_id),ref=b.ref_id==null?null:uuid(b.ref_id);
 if(!id||!['applied','dismissed'].includes(b.op)||(b.ref_id!=null&&!ref)||(b.op==='dismissed'&&ref))return bad();
 return run('gm_r66_draft_decide',{p_actor:actor,p_draft:id,p_op:b.op,p_ref:ref},d=>{const x=draftOut(d);if(x.id!==id||x.status!==b.op)throw new Error('Invalid MCP decide acknowledgment');return {draft:x,changed:d.changed===true};});
}
