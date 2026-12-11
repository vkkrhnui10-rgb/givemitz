// Restricted PNG profile; canonical output excludes every ancillary chunk.
export const MAX_BYTES=2*1024*1024, MAX_DIM=1600, MAX_PIXELS=2000000;
export const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const enc=new TextEncoder(), dec=new TextDecoder();
const sig=Uint8Array.of(137,80,78,71,13,10,26,10);
const concat=(parts)=>{const b=new Uint8Array(parts.reduce((n,x)=>n+x.length,0));let i=0;for(const p of parts){b.set(p,i);i+=p.length}return b};
const u32=(b,i)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(i);
const put32=n=>{const b=new Uint8Array(4);new DataView(b.buffer).setUint32(0,n);return b};
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let k=0;k<8;k++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0});
const crc=b=>{let c=0xffffffff;for(const x of b)c=crcTable[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0};
const chunk=(name,data)=>{const p=concat([enc.encode(name),data]);return concat([put32(data.length),p,put32(crc(p))])};
export async function boundedRead(stream,max){if(!stream)throw Error('INVALID_IMAGE');const r=stream.getReader();let n=0;const parts=[];try{for(;;){const {done,value}=await r.read();if(done)break;n+=value.length;if(n>max)throw Error('SIZE');parts.push(value)}}finally{await r.cancel().catch(()=>{});r.releaseLock()}return concat(parts)}
export async function normalizePNG(b){
 if(!(b instanceof Uint8Array)||b.length>MAX_BYTES||b.length<45||!sig.every((x,i)=>b[i]===x))throw Error('INVALID_IMAGE');
 let pos=8,head=null,parts=[],ended=false,idatEnded=false,stride=0,height=0,channels=0;
 while(pos<b.length){if(b.length-pos<12)throw Error('INVALID_IMAGE');const n=u32(b,pos),end=pos+12+n;if(end>b.length)throw Error('INVALID_IMAGE');const t=dec.decode(b.subarray(pos+4,pos+8)),data=b.subarray(pos+8,pos+8+n);if(!/^[A-Za-z]{4}$/.test(t)||crc(b.subarray(pos+4,end-4))!==u32(b,end-4))throw Error('INVALID_IMAGE');
  if(!head&&t!=='IHDR')throw Error('INVALID_IMAGE');
  if(t==='IHDR'){if(head||n!==13)throw Error('INVALID_IMAGE');const w=u32(data,0);height=u32(data,4);channels=data[9]===2?3:data[9]===6?4:0;if(!w||!height||w>MAX_DIM||height>MAX_DIM||w*height>MAX_PIXELS||data[8]!==8||!channels||data[10]||data[11]||data[12])throw Error('INVALID_IMAGE');head=data.slice();stride=w*channels+1;}
  else if(t==='IDAT'){if(idatEnded||!n)throw Error('INVALID_IMAGE');parts.push(data);}
  else if(t==='IEND'){if(n||!parts.length||end!==b.length)throw Error('INVALID_IMAGE');ended=true;break;}
  else {if(t[0]===t[0].toUpperCase()||['acTL','fcTL','fdAT','tRNS'].includes(t))throw Error('INVALID_IMAGE');if(parts.length)idatEnded=true;}
  pos=end;
 }
 if(!ended)throw Error('INVALID_IMAGE');
 const raw=await boundedRead(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')),stride*height);
 if(raw.length!==stride*height)throw Error('INVALID_IMAGE');
 // Every row is a complete 8-bit RGB/RGBA scanline with a defined PNG filter.
 for(let y=0;y<height;y++)if(raw[y*stride]>4)throw Error('INVALID_IMAGE');
 const compressed=await boundedRead(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate')),MAX_BYTES);
 const out=concat([sig,chunk('IHDR',head),chunk('IDAT',compressed),chunk('IEND',new Uint8Array())]);if(out.length>MAX_BYTES)throw Error('SIZE');return out;
}
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');
export const sha=async b=>hex(await crypto.subtle.digest('SHA-256',typeof b==='string'?enc.encode(b):b));
const hmac=async(k,v)=>new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',k,{name:'HMAC',hash:'SHA-256'},false,['sign']),enc.encode(v)));
export function config(env){const account=env('GIVEMITZ_R2_ACCOUNT_ID'),bucket=env('GIVEMITZ_R2_PRIVATE_BUCKET'),pub=env('GIVEMITZ_R2_PUBLIC_BUCKET'),access=env('GIVEMITZ_R2_PRIVATE_ACCESS_KEY_ID'),secret=env('GIVEMITZ_R2_PRIVATE_SECRET_ACCESS_KEY');if(env('GIVEMITZ_PRIVATE_PROOF_ENABLED')!=='true'||!/^[a-f0-9]{32}$/.test(account)||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)||!pub||pub===bucket||!/^[A-Za-z0-9]{16,128}$/.test(access)||typeof secret!=='string'||secret.length<32)return null;return {account,bucket,access,secret}}
export function firstParty(token,actor,now=Date.now()/1000){try{const p=token.split('.');if(p.length!==3||!p.every(Boolean))return false;const c=JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/')));return uuid(actor)&&c.sub===actor&&c.role==='authenticated'&&c.aud==='authenticated'&&c.client_id==null&&Number.isFinite(c.exp)&&c.exp>now}catch{return false}}
export async function signedRequest(cfg,method,key,body=new Uint8Array(),now=new Date()){
 if(!['PUT','GET','DELETE'].includes(method)||!/^proofs\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.png$/.test(key)||!uuid(key.split('/')[1])||!uuid(key.split('/')[2].slice(0,-4)))throw Error('INVALID_KEY');
 const host=`${cfg.account}.r2.cloudflarestorage.com`,path=`/${cfg.bucket}/${key}`,date=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),hash=await sha(body),scope=`${day}/auto/s3/aws4_request`;
 const headers={host,'x-amz-content-sha256':hash,'x-amz-date':date,...(method==='PUT'?{'cache-control':'private, no-store','content-type':'image/png'}:{})};const names=Object.keys(headers).sort(),signed=names.join(';'),canonical=[method,path,'',names.map(k=>`${k}:${headers[k]}\n`).join(''),signed,hash].join('\n');
 const signing=await hmac(await hmac(await hmac(await hmac(enc.encode('AWS4'+cfg.secret),day),'auto'),'s3'),'aws4_request');const signature=hex(await hmac(signing,['AWS4-HMAC-SHA256',date,scope,await sha(canonical)].join('\n')));const {host:_,...send}=headers;return {url:`https://${host}${path}`,headers:{...send,authorization:`AWS4-HMAC-SHA256 Credential=${cfg.access}/${scope}, SignedHeaders=${signed}, Signature=${signature}`}};
}
// R59 retention sweep helpers. The key is a private scheduler secret (>=32 chars); compared in constant time.
export const RETENTION_BATCH=25, RETENTION_ROUNDS=4;
export function retentionKeyOk(given,secret){if(typeof secret!=='string'||secret.length<32||typeof given!=='string'||given.length!==secret.length)return false;let d=0;for(let i=0;i<secret.length;i++)d|=given.charCodeAt(i)^secret.charCodeAt(i);return d===0}
export function retentionRow(r){if(!r||typeof r!=='object'||!uuid(r.id)||typeof r.key!=='string')return null;const m=/^proofs\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.png$/.exec(r.key);return m&&uuid(m[1])&&m[2]===String(r.id).toLowerCase()?{id:String(r.id).toLowerCase(),key:r.key}:null}
