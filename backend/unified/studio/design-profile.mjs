// R7: bounded, local-only visual heuristics -> reusable, data-only style profile.
// A profile is never a document, a font, a reference image, or an authorization grant.
import {analyzePixels,referenceLimits,validateKit,composeKitVariants} from './brand-reference.mjs';
import {validatePro,textLayer,imageLayer,shapeLayer} from './pro-model.mjs';
import {contrast} from './brand-model.mjs';
import {formats,factsFor} from './editor-model.mjs';
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===keys.split(' ').sort().join('|');
const num=(v,a,b)=>typeof v==='number'&&Number.isFinite(v)&&v>=a&&v<=b;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const round=x=>Math.round(x*1000)/1000;
const hex=s=>typeof s==='string'&&/^#[0-9a-f]{6}$/i.test(s);
export const profileLimits=Object.freeze({sample:96,borderSample:512,bytes:4096,version:1});
export function validateProfile(p){
 if(!exact(p,'schema name layout alignment frame emphasis treatment palette')||p.schema!==1||typeof p.name!=='string'||p.name.trim().length<1||p.name.length>80||/[\u0000-\u001f\u007f]/.test(p.name)||!['photo-top','photo-bottom','photo-full','graphic'].includes(p.layout)||!['center','right','left'].includes(p.alignment)||!exact(p.frame,'enabled inset width')||typeof p.frame.enabled!=='boolean'||!num(p.frame.inset,.025,.075)||!num(p.frame.width,2,8)||!exact(p.emphasis,'value headline')||!num(p.emphasis.value,.85,1.25)||!num(p.emphasis.headline,.85,1.2)||!['dark','light','solid'].includes(p.treatment)||!exact(p.palette,'bg accent')||!hex(p.palette.bg)||!hex(p.palette.accent))throw Error('DESIGN_PROFILE_INVALID');
 return structuredClone(p);
}
export function serializeProfile(p){const s=JSON.stringify(validateProfile(p));if(new TextEncoder().encode(s).length>profileLimits.bytes)throw Error('DESIGN_PROFILE_SIZE');return s;}
export function parseProfile(s){if(typeof s!=='string'||s.length>profileLimits.bytes||new TextEncoder().encode(s).length>profileLimits.bytes)throw Error('DESIGN_PROFILE_SIZE');let p;try{p=JSON.parse(s)}catch{throw Error('DESIGN_PROFILE_INVALID')}return validateProfile(p);}
const luma=(d,i)=>.2126*d[i]+.7152*d[i+1]+.0722*d[i+2];
export function inspectComposition(pixels){
 const basic=analyzePixels(pixels),{data,width:w,height:h}=pixels;
 if(w<16||h<16)throw Error('REFERENCE_RESOLUTION');
 const y=new Float32Array(w*h);const valid=new Uint8Array(w*h);for(let i=0;i<y.length;i++){y[i]=luma(data,i*4);valid[i]=data[i*4+3]>=220?1:0;}
 const rows=Array.from({length:8},()=>({n:0,edge:0,mean:0,sq:0}));let mass=0,xmass=0,ymass=0,totalEdge=0,n=0;
 for(let j=1;j<h-1;j++)for(let i=1;i<w-1;i++){const k=j*w+i;if(!valid[k]||!valid[k-1]||!valid[k+1]||!valid[k-w]||!valid[k+w])continue;const e=(Math.abs(y[k-1]-y[k+1])+Math.abs(y[k-w]-y[k+w]))/2;const b=rows[Math.min(7,Math.floor(j*8/h))];b.n++;b.mean+=y[k];b.sq+=y[k]*y[k];b.edge+=Math.min(100,e);n++;totalEdge+=Math.min(100,e);if(i>w*.10&&i<w*.90&&j>h*.16&&j<h*.87&&e>35){const m=Math.min(e,100);mass+=m;xmass+=m*i/w;ymass+=m*j/h;}}
 if(!n)throw Error('REFERENCE_EMPTY');const stats=rows.map(b=>({edge:b.n?b.edge/b.n:0,mean:b.n?b.mean/b.n:0,sd:b.n?Math.sqrt(Math.max(0,b.sq/b.n-(b.mean/b.n)**2)):0}));
 // Find thin straight borders, comparing a candidate line to both adjacent lines.
 const line=(vertical,pos)=>{const len=vertical?h:w,span=vertical?w:h;let hits=0,count=0;for(let i=Math.floor(len*.14);i<Math.ceil(len*.86);i++){const at=t=>vertical?i*w+t:t*w+i;if(pos<2||pos>=span-2)continue;const a=at(pos),b=at(pos-2),c=at(pos+2);if(!valid[a]||!valid[b]||!valid[c])continue;count++;if(Math.abs(y[a]-y[b])>19&&Math.abs(y[a]-y[c])>19&&(y[a]-y[b])*(y[a]-y[c])>0)hits++;}return count?hits/count:0;};
 const side=(vertical,far)=>{const span=vertical?w:h;let best={score:0,inset:.04};for(let p=2;p<=Math.max(2,Math.floor(span*.085));p++){const s=line(vertical,far?span-1-p:p);if(s>best.score)best={score:s,inset:p/span};}return best;};
 const sides=[side(true,false),side(true,true),side(false,false),side(false,true)];const detected=sides.filter(s=>s.score>=.48);const frame=detected.length>=3;const inset=frame?clamp(detected.reduce((a,b)=>a+b.inset,0)/detected.length,.025,.075):.04;
 const avg=(start,end,key)=>stats.slice(start,end).reduce((a,b)=>a+b[key],0)/(end-start);const top=avg(0,3,'edge'),bottom=avg(5,8,'edge'),topLight=avg(0,3,'mean'),bottomLight=avg(5,8,'mean');
 const layout=totalEdge/n<7?'graphic':topLight-bottomLight>38&&Math.min(top,bottom)>10?'photo-full':top>bottom*1.35?'photo-top':bottom>top*1.35?'photo-bottom':'photo-full';
 const center=mass?xmass/mass:.5,verticalCenter=mass?ymass/mass:.5;const middle=avg(2,6,'edge'),outer=(avg(0,2,'edge')+avg(6,8,'edge'))/2;const emphasis=round(clamp(1+(middle-outer)/100,.85,1.25));
 return {palette:basic.suggested,layout,alignment:center>.60?'right':center<.40?'left':'center',frame:{enabled:frame,inset:round(inset),width:4},emphasis:{value:emphasis,headline:round(clamp(1+(middle-outer)/180,.85,1.2))},treatment:basic.tone==='dark'||topLight-bottomLight>38?'dark':basic.tone==='light'?'light':'solid',signals:{colors:basic.palette.map(p=>p.color),edge:round(totalEdge/n),topEdge:round(top),bottomEdge:round(bottom),center:round(center),verticalCenter:round(verticalCenter),frameSides:detected.length},needsReview:true};
}
// Dedicated higher-resolution edge pass: thin frames vanish at 96 px. No full-resolution readback.
export function inspectBorder({data,width:w,height:h}){
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||w*h>512*512||data?.length!==w*h*4)throw Error('REFERENCE_PIXELS');
 const distance=(a,b)=>Math.hypot(data[a]-data[b],data[a+1]-data[b+1],data[a+2]-data[b+2]);
 const side=(vertical,far)=>{const span=vertical?w:h,len=vertical?h:w;let best={score:0,inset:.04};for(let p=Math.ceil(span*.015);p<=Math.floor(span*.085);p++){const pos=far?span-1-p:p,delta=Math.max(2,Math.round(span*.006));if(pos<delta||pos>=span-delta)continue;let hits=0,n=0;for(let i=Math.floor(len*.12);i<Math.ceil(len*.88);i+=2){const at=t=>4*(vertical?i*w+t:t*w+i),a=at(pos),b=at(pos-delta),c=at(pos+delta);if([a,b,c].some(k=>data[k+3]<220))continue;n++;if(distance(a,b)>35&&distance(a,c)>35&&distance(b,c)<Math.min(distance(a,b),distance(a,c))*.85)hits++;}const score=n?hits/n:0;if(score>best.score)best={score,inset:p/span};}return best;};
 const sides=[side(true,false),side(true,true),side(false,false),side(false,true)];const detected=sides.filter(s=>s.score>=.40);const enabled=detected.length>=3;return {enabled,inset:enabled?round(clamp(detected.reduce((n,s)=>n+s.inset,0)/detected.length,.025,.075)):.04,width:4,sides:detected.length};
}
export function proposeProfile(results,{name='סגנון חדש'}={}){
 if(!Array.isArray(results)||!results.length||results.length>referenceLimits.count)throw Error('REFERENCE_COUNT');
 const majority=key=>[...new Set(results.map(r=>r[key]))].sort((a,b)=>results.filter(r=>r[key]===b).length-results.filter(r=>r[key]===a).length)[0];
 const layout=majority('layout'),first=results.find(r=>r.layout===layout),frameVotes=results.filter(r=>r.frame.enabled);const profile=validateProfile({schema:1,name,layout,alignment:majority('alignment'),frame:{enabled:frameVotes.length>results.length/2,inset:first.frame.inset,width:4},emphasis:first.emphasis,treatment:majority('treatment'),palette:first.palette});
 return {profile,referenceCount:results.length,needsReview:true,method:'bounded-layout-heuristics-v1',signals:results.map(r=>r.signals),disagreement:['layout','alignment','treatment'].filter(k=>new Set(results.map(r=>r[k])).size>1)};
}
export async function analyzeDesignReferences(files,{name='סגנון חדש',canvasFactory=()=>document.createElement('canvas')}={}){
 const list=Array.from(files||[]);if(!list.length||list.length>referenceLimits.count)throw Error('REFERENCE_COUNT');const results=[];
 for(const file of list){if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<=0||file.size>referenceLimits.fileBytes)throw Error('REFERENCE_FILE');const im=await createImageBitmap(file);try{if(!im.width||!im.height||im.width*im.height>referenceLimits.pixels)throw Error('IMAGE_DIMENSIONS');const c=canvasFactory(),scale=Math.min(1,profileLimits.sample/Math.max(im.width,im.height));c.width=Math.max(1,Math.round(im.width*scale));c.height=Math.max(1,Math.round(im.height*scale));const ctx=c.getContext('2d');ctx.drawImage(im,0,0,c.width,c.height);const result=inspectComposition(ctx.getImageData(0,0,c.width,c.height));const borderScale=Math.min(1,profileLimits.borderSample/Math.max(im.width,im.height));c.width=Math.max(1,Math.round(im.width*borderScale));c.height=Math.max(1,Math.round(im.height*borderScale));ctx.drawImage(im,0,0,c.width,c.height);const border=inspectBorder(ctx.getImageData(0,0,c.width,c.height));result.frame={enabled:border.enabled,inset:border.inset,width:border.width};result.signals.frameSides=border.sides;results.push(result);}finally{im.close();}}
 return proposeProfile(results,{name});
}
const transparent=(color)=>({from:color,to:color,angle:0,fromOpacity:0,toOpacity:0});
const full={x:.5,y:.5,w:1,h:1};
// Four different content geometries. The same profile is applied to all; no copied source text/pixels.
export function composeProfileVariants(draft,{kit,profile,format='square',milestone=null,acceptPalette=false}={}){
 kit=validateKit(kit);profile=validateProfile(profile);if(typeof acceptPalette!=='boolean')throw Error('DESIGN_PROFILE_INVALID');if(acceptPalette)kit.brand.palette=structuredClone(profile.palette);
 const out=composeKitVariants(draft,{kit,format,milestone});const facts=factsFor(draft);const has=!!milestone||!!facts.value;const extras=!milestone?[...(facts.second?['second']:[]),...(facts.third?['third']:[])]:[];
 // Profile geometry is intentionally constrained: avoid interpreting unknown text or coordinates from a bitmap.
 for(const v of out){const d=v.document,s=[];const [W,H]=formats[format];const story=format==='story';const strong=profile.treatment==='dark'||profile.treatment==='solid';const fg=strong?'@fg':'#142033';const bg=strong?'@bg':'#f5f3ed';const accent=strong?'@highlight':contrast('#f5f3ed',d.base.palette.accent)>=3?'@accent':'#142033';const align=profile.alignment;const xx=align==='left'?.47:align==='right'?.53:.5;const text=(key,x,y,w,h,size,color=fg,more={})=>s.push(textLayer(key,{binding:key,text:'',x,y,w,h,size,weight:key==='footer'?700:900,align:key==='value'?'center':align,direction:key==='value'?'ltr':'rtl',font:key==='value'?'number':'brand',color,...more}));const shape=(id,o)=>s.push(shapeLayer(id,o));const photo=(o)=>s.push(imageLayer('photo',{cropX:kit.cropX,cropY:kit.cropY,...o}));
 const heading=milestone?'milestoneHeadline':'headline';const headlineSize=96*profile.emphasis.headline,valueSize=340*profile.emphasis.value;const scaled=(n)=>story?n*.88:n;
 const brand=(y,color=fg,x=.5,w=.83)=>{if(d.base.logo){shape('logo-card',{x,y,w:.26,h:.115,fill:'#ffffff',radius:.025});s.push(imageLayer('logo',{x,y,w:.225,h:.09,source:'logo',fit:'contain'}));}else text('title',x,y,w,.08,55,color,{align:'center',scrim:true});};
 const footer=(color=fg)=>{extras.forEach((key,i)=>text(key,.5,.835+i*.05,.82,.043,43,color,{align:'center',scrim:true}));text('footer',.5,.945,.85,.045,40,color,{align:'center',scrim:true});};
 shape('profile-base',{...full,fill:bg});
 if(v.mode==='photo-hero'){
  if(d.base.background&&profile.layout!=='graphic'){photo(full);shape('profile-veil',{...full,fill:bg,gradient:{from:bg,to:bg,angle:90,fromOpacity:strong?.65:.96,toOpacity:strong?1:.50}});}
  brand(.105);const up=profile.layout==='photo-bottom';const hy=has?(up?.265:.34):.45;const vy=up?.465:.57;const uy=up?.62:.75;
  text(heading,xx,hy,.84,scaled(.145),headlineSize,fg,{scrim:true});if(has){text('value',.5,vy,.91,scaled(.26),valueSize,accent,{scrim:true});text('unit',xx,uy,.84,.09,95,fg,{scrim:true});}
 }else if(v.mode==='editorial'){
  // Light magazine: image occupies lower or upper band, leaving a solid content field.
  const top=profile.layout==='photo-top';if(d.base.background&&profile.layout!=='graphic')photo({x:.5,y:top?.15:.79,w:1,h:top?.30:.42});
  shape('profile-panel',{x:.5,y:top?.65:.30,w:1,h:top?.70:.60,fill:bg});brand(top?.365:.095);
  const hy=top?.49:.235,vy=top?.665:.41,uy=top?.77:.545;text(heading,xx,has?hy:top?.57:.39,.85,scaled(.13),headlineSize,fg,{scrim:true});if(has){text('value',.5,vy,.90,scaled(.19),valueSize*.85,accent,{scrim:true});text('unit',xx,uy,.83,.075,73,fg,{scrim:true});}
 }else if(v.mode==='split'){
  const side=align==='left'?'left':'right';if(d.base.background&&profile.layout!=='graphic')photo({x:side==='right'?.22:.78,y:.41,w:.44,h:.82});const cx=side==='right'?.72:.28;shape('profile-split-panel',{x:cx,y:.41,w:.56,h:.82,fill:bg});brand(.105,fg,cx,.49);
  text(heading,cx,.28,.49,.15,headlineSize*.82,fg,{align:'center'});if(has){text('value',cx,.50,.50,scaled(.24),valueSize*.66,accent,{scrim:true});text('unit',cx,.68,.49,.11,74,fg,{align:'center',scrim:true});}
  shape('profile-bottom',{x:.5,y:.91,w:1,h:.18,fill:bg});
 }else{
  brand(.105);text(heading,xx,.25,.84,.13,headlineSize,fg,{scrim:true});if(has){const ring=milestone?.kind==='percent';const diameter=Math.min(.64*W,.48*H);shape('ring',{x:.5,y:.58,w:diameter/W,h:diameter/H,shape:ring?'progress-ring':'ellipse',fill:bg,stroke:'@accent',strokeWidth:12});text('value',.5,.55,diameter/W*.86,.15,valueSize*.68,accent,{scrim:true});text('unit',.5,.65,diameter/W*.77,.07,65,fg,{align:'center',scrim:true});}
 }
 // On photo-backed editorial variants, footer/secondary facts need a dedicated solid band.
 if(v.mode==='editorial')shape('profile-footer-panel',{x:.5,y:.90,w:1,h:.20,fill:bg});
 if(profile.frame.enabled){const i=profile.frame.inset;shape('frame',{x:.5,y:.5,w:1-2*i,h:1-2*i,fill:bg,stroke:'@accent',strokeWidth:profile.frame.width,gradient:transparent(bg)});}
 footer();if(profile.frame.enabled){const pad=profile.frame.inset+.015;for(const l of s.filter(l=>l.kind==='text')){l.w=Math.min(l.w,2*Math.min(l.x-pad,1-pad-l.x));}}d.scene=s;v.document=validatePro(d);v.label=({ 'photo-hero':'צילום והישג','editorial':'מגזין ותמונה','split':'חלוקה לצדדים','minimal':'הישג ממוסגר'})[v.mode];v.why+=' · פרופיל '+profile.name;
 }
 return out.sort((a,b)=>Number(b.mode===({'photo-top':'editorial','photo-bottom':'editorial','photo-full':'photo-hero','graphic':'minimal'})[profile.layout])-Number(a.mode===({'photo-top':'editorial','photo-bottom':'editorial','photo-full':'photo-hero','graphic':'minimal'})[profile.layout]));
}
