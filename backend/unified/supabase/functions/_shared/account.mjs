// R102: an organiser deletes their own account (campaign-api, signed-in user only): account-deletion { op: status | request | cancel }.
// The request asks for the account's email once more: a tap by mistake, or on an open computer, deletes nothing. 14 days to change one's mind.
export async function accountRoute(b,user,{rpc,respond}){
  if(b?.action!=='account-deletion')return null;
  if(!['status','request','cancel'].includes(b.op))return respond({code:'INVALID_INPUT'},400);
  if(b.op==='request'&&(typeof b.email!=='string'||!user.email||b.email.trim().toLowerCase()!==String(user.email).toLowerCase()))return respond({code:'EMAIL_MISMATCH'},409);
  const {data,error}=await rpc('gm_r102_account',{p_actor:user.id,p_action:b.op});
  if(error){
    if(error.code==='PGRST202')return respond({code:'MODULE_LOCKED'},409);
    if(error.code==='23514')return respond({code:/OPERATOR/.test(error.message)?'OPERATOR':'RUNNING_CAMPAIGN'},409);
    throw error;
  }
  if(!data||typeof data.pending!=='boolean'||typeof data.cancellable!=='boolean')throw new Error('Invalid DB acknowledgment');
  return respond({pending:data.pending,cancellable:data.cancellable,due_at:data.due_at??null,blocker:data.blocker??null,campaigns:Number(data.campaigns)||0,participants:Number(data.participants)||0},200);
}
