// Local, deterministic reference analysis. References are never used as artwork.
import {validateBrand,contrast} from './brand-model.mjs';
import {composeVariants,validatePro,sizeEstimate,shapeLayer} from './pro-model.mjs';
import {importImage} from './pro-render.mjs';
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.split(' ').sort().join('|');
const hex=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
const rgb=h=>h.slice(1).match(/../g).map(x=>parseInt(x,16));
const toHex=a=>'#'+a.map(x=>Math.round(x).toString(16).padStart(2,'0')).join('');
const light=a=>(.2126*a[0]+.7152*a[1]+.0722*a[2])/255;
const sat=a=>(Math.max(...a)-Math.min(...a))/255;
const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i]));
const styles=['bold','editorial','balanced'];
export const referenceLimits=Object.freeze({count:5,fileBytes:12000000,pixels:16000000,sample:96});
export function analyzePixels({data,width,height}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>9216||data?.length!==width*height*4)throw Error('REFERENCE_PIXELS');
 const bins=new Map(),zones=[[],[],[]];let count=0,dark=0;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=(y*width+x)*4;if(data[i+3]<220)continue;const a=[data[i],data[i+1],data[i+2]],k=a.map(c=>c>>5).join(',');const b=bins.get(k)||{sum:[0,0,0],n:0};a.forEach((v,j)=>b.sum[j]+=v);b.n++;bins.set(k,b);count++;const l=light(a);dark+=l<.45?1:0;zones[Math.min(2,Math.floor(y*3/height))].push(l);}
 if(count<Math.max(1,width*height*.1))throw Error('REFERENCE_EMPTY');
 const colors=[...bins.values()].sort((a,b)=>b.n-a.n).map(b=>({rgb:b.sum.map(s=>s/b.n),share:b.n/count}));const palette=[];for(const c of colors){if(palette.every(p=>dist(p.rgb,c.rgb)>42))palette.push(c);if(palette.length===8)break;}
 const bg=palette[0];const accents=palette.slice(1).filter(p=>contrast(toHex(bg.rgb),toHex(p.rgb))>=3).sort((a,b)=>(sat(b.rgb)*.7+b.share)-(sat(a.rgb)*.7+a.share));const accent=accents[0]||{rgb:light(bg.rgb)<.5?[255,255,255]:[20,32,51]};
 const quiet=zones.map(z=>{if(!z.length)return 1;const m=z.reduce((a,b)=>a+b,0)/z.length;return z.reduce((a,b)=>a+(b-m)**2,0)/z.length;});
 return {palette:palette.map(p=>({color:toHex(p.rgb),share:Math.round(p.share*10000)/10000})),suggested:{bg:toHex(bg.rgb),accent:toHex(accent.rgb)},tone:dark/count>.55?'dark':dark/count<.35?'light':'mixed',quietZone:['top','middle','bottom'][quiet.indexOf(Math.min(...quiet))]};
}
export async function analyzeReference(file,{canvasFactory=()=>document.createElement('canvas')}={}){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<=0||file.size>referenceLimits.fileBytes)throw Error('REFERENCE_FILE');
 const im=await createImageBitmap(file);try{if(!im.width||!im.height||im.width*im.height>referenceLimits.pixels)throw Error('IMAGE_DIMENSIONS');const c=canvasFactory();const f=Math.min(1,96/Math.max(im.width,im.height));c.width=Math.max(1,Math.round(im.width*f));c.height=Math.max(1,Math.round(im.height*f));const ctx=c.getContext('2d');ctx.drawImage(im,0,0,c.width,c.height);return analyzePixels(ctx.getImageData(0,0,c.width,c.height));}finally{im.close();}
}
export async function analyzeReferences(files){const a=Array.from(files||[]);if(!a.length||a.length>referenceLimits.count)throw Error('REFERENCE_COUNT');const results=[];for(const file of a)results.push(await analyzeReference(file));return suggestStyle(results);}
export function suggestStyle(results){if(!Array.isArray(results)||!results.length||results.length>5||results.some(r=>!hex(r?.suggested?.bg)||!hex(r?.suggested?.accent)||!['dark','light','mixed'].includes(r.tone)||!['top','middle','bottom'].includes(r.quietZone)))throw Error('REFERENCE_ANALYSIS');const majority=key=>[...new Set(results.map(r=>r[key]))].sort((a,b)=>results.filter(r=>r[key]===b).length-results.filter(r=>r[key]===a).length)[0];const tone=majority('tone');const primary=results.find(r=>r.tone===tone);return {palette:{...primary.suggested},style:tone==='dark'?'bold':tone==='light'?'editorial':'balanced',preferredMode:tone==='dark'?'photo-hero':tone==='light'?'editorial':'split',quietZone:majority('quietZone'),referenceCount:results.length,method:'pixel-heuristic',needsReview:true};}
// Kit is a generation input, not a parallel design document or persisted schema.
export function validateKit(k){if(!exact(k,'schema brand style preferredMode frame cropX cropY')||k.schema!==1||!styles.includes(k.style)||!['photo-hero','editorial','split','minimal'].includes(k.preferredMode)||typeof k.frame!=='boolean'||![k.cropX,k.cropY].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1))throw Error('BRAND_KIT');const brand=validateBrand(k.brand);if((brand.logo?.length||0)+(brand.background?.length||0)>2200000)throw Error('PRO_QUOTA');return {...structuredClone(k),brand};}
export function createKit(brand,{suggestion=null,acceptPalette=false,style,preferredMode,frame=true,cropX=.5,cropY=.5}={}){brand=validateBrand(brand);if(acceptPalette){if(!hex(suggestion?.palette?.bg)||!hex(suggestion?.palette?.accent))throw Error('REFERENCE_ANALYSIS');brand.palette={...suggestion.palette};}return validateKit({schema:1,brand,style:style??suggestion?.style??'balanced',preferredMode:preferredMode??suggestion?.preferredMode??'photo-hero',frame,cropX,cropY});}
export async function importBrandImage(file,kit,key){kit=validateKit(kit);if(!['logo','background'].includes(key))throw Error('IMAGE_KEY');const d=composeVariants({type:'achievement',title:'בדיקה',headline:'בדיקה',metrics:[]},{brand:{...kit.brand,[key]:null}})[0].document;const a=await importImage(file,d,{id:'brand-import'});kit.brand[key]=a.data;return validateKit(kit);}
export function composeKitVariants(draft,{kit,format='square',milestone=null}={}){kit=validateKit(kit);const out=composeVariants(draft,{brand:kit.brand,format,milestone});for(const v of out){const d=v.document;for(const l of d.scene){if(l.kind==='image'&&l.source==='background'){l.cropX=kit.cropX;l.cropY=kit.cropY;}if(l.kind==='text'){if(kit.style==='bold'&&['headline','milestoneHeadline','value'].includes(l.binding)){l.weight=900;l.size=Math.min(600,l.size*1.1);}if(kit.style==='editorial'&&['headline','milestoneHeadline','unit'].includes(l.binding)){l.weight=700;l.size*=.95;}if(d.base.background&&['headline','milestoneHeadline','unit','title'].includes(l.binding)&&!l.gradient)l.scrim=true;}}
 const frame=d.scene.find(l=>l.id==='frame');if(!kit.frame&&frame)d.scene=d.scene.filter(l=>l!==frame);if(kit.frame&&!frame)d.scene.splice(1,0,shapeLayer('kit-frame',{x:.5,y:.5,w:.94,h:.94,fill:'@bg',stroke:'@accent',strokeWidth:4,gradient:{from:'@bg',to:'@bg',angle:0,fromOpacity:0,toOpacity:0}})); // move frame above background, but below text
 const added=d.scene.find(l=>l.id==='kit-frame');if(added){d.scene=d.scene.filter(l=>l!==added);const firstText=d.scene.findIndex(l=>l.kind==='text');d.scene.splice(firstText<0?d.scene.length:firstText,0,added);}
 v.document=validatePro(d);v.why+=' · '+({bold:'טיפוגרפיה מודגשת',editorial:'טיפוגרפיה מאופקת',balanced:'מיתוג מאוזן'})[kit.style];if(sizeEstimate(d).remaining<0)throw Error('PRO_QUOTA');}
 return out.sort((a,b)=>Number(b.mode===kit.preferredMode)-Number(a.mode===kit.preferredMode));}
