import {normalizePNG} from '../campaign-proof/core.mjs';
const enc=new TextEncoder();
export const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const types={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
export const maxBytes=kind=>kind==='logo'?524288:kind==='cover'?2097152:0;
export const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export const sha=async b=>hex(await crypto.subtle.digest('SHA-256',typeof b==='string'?enc.encode(b):b));
const hmac=async(k,v)=>new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',k,{name:'HMAC',hash:'SHA-256'},false,['sign']),enc.encode(v)));
export function config(env){
 const account=env('GIVEMITZ_R2_ACCOUNT_ID'),bucket=env('GIVEMITZ_R2_PUBLIC_BUCKET'),access=env('GIVEMITZ_R2_ACCESS_KEY_ID'),secret=env('GIVEMITZ_R2_SECRET_ACCESS_KEY'),origin=env('GIVEMITZ_R2_PUBLIC_ORIGIN');
 if(env('GIVEMITZ_R2_ENABLED')!=='true'||!/^[a-f0-9]{32}$/.test(account)||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)||!/^[A-Za-z0-9]{16,128}$/.test(access)||typeof secret!=='string'||secret.length<32||typeof origin!=='string'||!/^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?\.[a-z0-9-]+$/.test(origin)||origin.length>253)return null;
 return {account,bucket,access,secret,origin};
}
export function validImage(b,type){
 if(!Object.hasOwn(types,type)||!(b instanceof Uint8Array))return false;
 if(type==='image/png')return b.length>=33&&hex(b.slice(0,8))==='89504e470d0a1a0a'&&hex(b.slice(12,16))==='49484452'&&new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(8)===13;
 if(type==='image/jpeg')return b.length>=4&&b[0]===255&&b[1]===216&&b[2]===255&&b[b.length-2]===255&&b[b.length-1]===217;
 return b.length>=20&&hex(b.slice(0,4))==='52494646'&&hex(b.slice(8,12))==='57454250'&&['56503820','5650384c','56503858'].includes(hex(b.slice(12,16)))&&new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(4,true)===b.length-8;
}
export function validPath(key,campaign,kind,type){const prefix=`campaigns/${campaign.toLowerCase()}/${kind}-`,ext='.'+types[type];return typeof key==='string'&&key.startsWith(prefix)&&key.endsWith(ext)&&uuid(key.slice(prefix.length,-ext.length));}
/** DELETE of one public picture (housekeeping: a deleted account). */
export const signedDelete=(cfg,key,now=new Date())=>signed('DELETE',cfg,key,new Uint8Array(),null,now);
export async function signedPut(cfg,key,body,type,now=new Date()){if(!Object.hasOwn(types,type))throw Error('Invalid object');return signed('PUT',cfg,key,body,type,now)}
async function signed(method,cfg,key,body,type,now){
 if(!/^campaigns\/[0-9a-f-]{36}\/(?:logo|cover)-[0-9a-f-]{36}\.(?:jpg|png|webp)$/.test(key))throw Error('Invalid object');
 const host=`${cfg.account}.r2.cloudflarestorage.com`,path=`/${cfg.bucket}/${key}`,date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),hash=await sha(body),scope=`${day}/auto/s3/aws4_request`;
 const headers={...(type?{'cache-control':'public, max-age=86400','content-type':type}:{}),'host':host,'x-amz-content-sha256':hash,'x-amz-date':date};
 const names=Object.keys(headers).sort(),signedNames=names.join(';'),canonical=[method,path,'',names.map(k=>`${k}:${headers[k]}\n`).join(''),signedNames,hash].join('\n');
 const signing=await hmac(await hmac(await hmac(await hmac(enc.encode('AWS4'+cfg.secret),day),'auto'),'s3'),'aws4_request');
 const signature=hex(await hmac(signing,['AWS4-HMAC-SHA256',date,scope,await sha(canonical)].join('\n')));
 const {host:_,...send}=headers;
 return {url:`https://${host}${path}`,headers:{...send,authorization:`AWS4-HMAC-SHA256 Credential=${cfg.access}/${scope}, SignedHeaders=${signedNames}, Signature=${signature}`}};
}
export function firstParty(token,actor,now=Date.now()/1000){try{const p=token.split('.');if(p.length!==3||!p.every(Boolean))return false;const c=JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')));return uuid(actor)&&c.sub===actor&&c.role==='authenticated'&&c.aud==='authenticated'&&c.client_id==null&&Number.isFinite(c.exp)&&c.exp>now;}catch{return false}}
export async function readBytes(req,max){const raw=req.headers.get('content-length');if(raw!==null&&(!/^\d+$/.test(raw)||Number(raw)>max))throw Error('SIZE');const reader=req.body?.getReader();if(!reader)throw Error('INVALID');let total=0;const chunks=[];try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>max)throw Error('SIZE');chunks.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}if(!total)throw Error('INVALID');const b=new Uint8Array(total);let offset=0;for(const c of chunks){b.set(c,offset);offset+=c.length}return b;}

// Public uploads now use the same bounded canonical RGB/RGBA PNG profile as proofs.
// Never retain arbitrary ancillary chunks, metadata, animation, or compressed bombs.
export async function canonicalPublicImage(bytes,type,kind){
 if(type!=='image/png'||!maxBytes(kind)||bytes.length>maxBytes(kind))throw Error('INVALID_IMAGE');
 const result=await normalizePNG(bytes);
 if(result.length>maxBytes(kind))throw Error('SIZE');
 return result;
}
