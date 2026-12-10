// Use this only for intentionally public campaign logos/covers. Private studio media is excluded.
export async function uploadCampaignMedia({supabaseUrl,publishableKey,getAccessToken,campaignId,kind,file,requestId,fetcher=fetch}){
 const u=new URL(supabaseUrl);if(u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co')||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash)throw Error('Invalid backend');
 const max=kind==='logo'?524288:kind==='cover'?2097152:0;
 if(!file||!max||file.type!=='image/png'||file.size<1||file.size>max)throw Error('תמונה לא תקינה או גדולה מדי');
 const token=await getAccessToken();if(!token)throw Error('יש להתחבר מחדש');
 const response=await fetcher(u.origin+'/functions/v1/campaign-media',{method:'POST',headers:{authorization:'Bearer '+token,apikey:publishableKey,'content-type':file.type,'x-campaign-id':campaignId,'x-media-kind':kind,'x-request-id':requestId},body:file,redirect:'error'});
 const d=await response.json();if(!response.ok)throw Object.assign(Error(d.error||'העלאה נכשלה'),{code:d.code,status:response.status});
 if(d.provider!=='r2'||typeof d.public_url!=='string'||!d.public_url.startsWith('https://')||typeof d.path!=='string')throw Error('Invalid upload acknowledgment');
 return d; // Save public_url using existing admin-update-campaign and expected_version.
}

// Explicit preparation: keep the resulting Blob and request ID together until acknowledged.
// Canvas re-encodes source pixels, retains transparent logos and drops source metadata.
export async function prepareCampaignMedia(file,kind){
 const max=kind==='logo'?524288:kind==='cover'?2097152:0;
 if(!(file instanceof Blob)||!max||!file.size||file.size>12*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('INVALID_IMAGE');
 const bitmap=await createImageBitmap(file);try{
  if(!bitmap.width||!bitmap.height||bitmap.width*bitmap.height>32000000)throw Error('INVALID_IMAGE');
  const scale=Math.min(1,1600/bitmap.width,1600/bitmap.height,Math.sqrt(2000000/(bitmap.width*bitmap.height)));
  let w=Math.max(1,Math.floor(bitmap.width*scale)),h=Math.max(1,Math.floor(bitmap.height*scale));
  for(let i=0;i<6;i++){const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');if(!ctx)throw Error('INVALID_IMAGE');ctx.drawImage(bitmap,0,0,w,h);const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));if(blob?.size&&blob.size<=max)return blob;w=Math.max(1,Math.floor(w*.75));h=Math.max(1,Math.floor(h*.75));}
  throw Error('REQUEST_TOO_LARGE');
 }finally{bitmap.close()}
}
