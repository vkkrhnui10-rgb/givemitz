const MAX_BYTES=2*1024*1024;
export async function prepareProofImage(file){
 if(!(file instanceof Blob)||!file.size||file.size>12*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('INVALID_IMAGE');
 const bitmap=await createImageBitmap(file);try{
  if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>32000000)throw Error('INVALID_IMAGE');
  const scale=Math.min(1,1600/bitmap.width,1600/bitmap.height,Math.sqrt(2000000/(bitmap.width*bitmap.height)));
  let w=Math.max(1,Math.floor(bitmap.width*scale)),h=Math.max(1,Math.floor(bitmap.height*scale));
  for(let i=0;i<5;i++){const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d',{alpha:false});if(!ctx)throw Error('INVALID_IMAGE');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(bitmap,0,0,w,h);const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));if(blob&&blob.size<=MAX_BYTES)return blob;w=Math.max(1,Math.floor(w*0.75));h=Math.max(1,Math.floor(h*0.75));}
  throw Error('REQUEST_TOO_LARGE');
 }finally{bitmap.close()}
}
export function createPrivateProofClient({supabaseUrl,publishableKey,getAccessToken,fetchImpl=fetch}){
 const url=new URL('/functions/v1/campaign-proof',supabaseUrl);if(url.protocol!=='https:')throw Error('INVALID_URL');
 async function send(action,campaignId,extra,body,admin=false){
  const token=admin?await getAccessToken():null;if(admin&&!token)throw Error('UNAUTHENTICATED');
  const response=await fetchImpl(url,{method:'POST',headers:{apikey:publishableKey,'x-proof-action':action,'x-campaign-id':campaignId,...extra,...(token?{authorization:`Bearer ${token}`}:{})},body,cache:'no-store',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(30000)});
  if(!response.ok){const error=await response.json().catch(()=>({}));throw Error(error.code||'UNAVAILABLE')}
  return response;
 }
 return {
  async upload({campaignId,runId,missionId,profileId,deviceToken,requestId,file}){if(!(file instanceof Blob)||file.type!=='image/png'||file.size>MAX_BYTES||!file.size)throw Error('INVALID_IMAGE');const response=await send('upload',campaignId,{'x-run-id':runId,'x-mission-id':missionId,'x-profile-id':profileId,'x-device-token':deviceToken,'x-request-id':requestId,'content-type':'image/png'},file);const result=await response.json();if(result.status!=='READY'||result.request_id!==requestId)throw Error('INVALID_ACK');return result;},
  async read({campaignId,submissionId}){const r=await send('read',campaignId,{'x-submission-id':submissionId},undefined,true);if(r.headers.get('content-type')!=='image/png')throw Error('INVALID_ACK');const blob=await r.blob();if(!blob.size||blob.size>MAX_BYTES)throw Error('INVALID_ACK');return blob;},
  async inventory({campaignId,beforeAt,beforeId}){if(Boolean(beforeAt)!==Boolean(beforeId))throw Error('INVALID_CURSOR');const r=await send('inventory',campaignId,beforeAt?{'x-before-at':beforeAt,'x-before-id':beforeId}:{},undefined,true);const data=await r.json();if(!Array.isArray(data.proofs))throw Error('INVALID_ACK');return data.proofs;},
  async remove({campaignId,proofId}){const r=await send('delete',campaignId,{'x-proof-id':proofId},undefined,true);const data=await r.json();if(data.deleted!==true)throw Error('INVALID_ACK');return data;}
 };
}
