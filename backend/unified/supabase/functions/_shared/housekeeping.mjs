// The hourly clean-up (R102): one small job for everything that has to be deleted on time. Called by snapshot-publisher, which
// a free Cloudflare Worker already wakes every minute: no new schedule and no new secret. Closed until GIVEMITZ_HOUSEKEEPING_ENABLED=true.
// Each part stands alone: one that fails (or whose SQL is not applied yet) never stops the others, and everything can be repeated.
export const ACCOUNT_BITES=20,ACCOUNT_BITE=100,MEDIA_BATCH=25;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** deps: rpc(name,args)->{data,error}; closeAccount(userId)->boolean; deletePicture(key)->boolean (gone, verified by the storage); sweepProofs()->{deleted,failed}|null; now() */
export async function housekeeping({rpc,closeAccount,deletePicture,sweepProofs,now=()=>Date.now(),budgetMs=50000}){
  const end=now()+budgetMs,out={};
  const part=async(name,fn)=>{try{out[name]=await fn();}catch(e){out[name]=e?.code==='PGRST202'?'not applied':'failed';}};
  const call=async(name,args)=>{const {data,error}=await rpc(name,args);if(error)throw error;return data;};
  await part('proofs',async()=>await sweepProofs()??'off');
  await part('accounts',async()=>{
    let closed=0,bites=0;
    while(bites<ACCOUNT_BITES&&now()<end){
      const x=await call('gm_r102_account_step',{p_limit:ACCOUNT_BITE});bites++;
      if(x?.idle===true)break;
      if(x?.emptied!==undefined){
        if(!UUID.test(x.emptied))throw Error('Invalid DB acknowledgment');
        if(await closeAccount(x.emptied)!==true)throw Error('Account not closed'); // stays EMPTIED: tried again after the lease
        if(await call('gm_r102_account_done',{p_user:x.emptied})!==true)throw Error('Invalid DB acknowledgment');
        closed++;
      }else if(x?.more!==true)throw Error('Invalid DB acknowledgment');
    }
    return {closed,bites};
  });
  await part('pictures',async()=>{
    let deleted=0,failed=0;
    for(const key of await call('gm_r102_media_claim',{p_limit:MEDIA_BATCH})){
      if(now()>=end)break;
      let ok=false;try{ok=await deletePicture(key)===true;}catch{/* comes back later */}
      if(ok&&await call('gm_r102_media_done',{p_key:key})===true)deleted++;else failed++;
    }
    return {deleted,failed};
  });
  await part('rate',()=>call('gm_r62_rate_cleanup',{p_limit:5000}));
  await part('claude_log',()=>call('gm_r66_mcp_cleanup',{p_limit:5000}));
  return out;
}
