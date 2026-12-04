import {themes,kinds} from './render.mjs';
export const formats={square:[1080,1080],portrait:[1080,1350],story:[1080,1920]};
export const labels={title:'שם הקמפיין',headline:'כותרת ראשית',value:'מספר מרכזי · נתון מערכת',unit:'תיאור המדד · נתון מערכת',second:'מדד נוסף · נתון מערכת',third:'מדד נוסף · נתון מערכת',footer:'מסר תחתון',badge:'תג מיוחד',logo:'לוגו'};
export const editable=['title','headline','footer','badge'];
const keys=Object.keys(labels), hex=/^#[0-9a-f]{6}$/i;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
const clone=structuredClone;
const defaults={title:[.50,.155,.82,.064,54],headline:[.50,.26,.86,.13,100],value:[.50,.48,.88,.25,240],unit:[.50,.65,.85,.085,65],second:[.50,.755,.82,.065,49],third:[.50,.83,.82,.065,49],footer:[.50,.93,.88,.07,46],badge:[.83,.07,.24,.055,35],logo:[.14,.075,.17,.10,40]};
export function newLayout(theme='youth',type='achievement'){
 if(!themes[theme])throw Error('THEME');const p=themes[theme];return keys.map(id=>{let [x,y,w,h,size]=defaults[id];if(theme==='premium'||theme==='torah'){if(id==='headline'){y=.25;size=90}if(id==='value'){y=.48;size=270}}if(theme==='school'||theme==='night'){if(id==='headline'){y=.23;size=85}if(id==='value'){y=.45;size=230}if(id==='unit')y=.61}if(theme==='minimal'){if(id==='headline'){y=.25;size=82}if(id==='value'){y=.48;size=220}}if(theme==='community'&&id==='headline'){y=.29;size=92}if(theme==='bright'&&id==='value'){y=.49;size=270}if(type==='countdown'&&id==='value'){h=.28;size=300}if(type==='goal'&&id==='value'){h=.27;size=225}if(['teaser','launch','encourage'].includes(type)&&id==='headline'){y=.48;h=.24;size=130}return {id,x,y,w,h,size,color:id==='value'||id==='badge'?p.accent:(p.fg==='#fff'?'#ffffff':p.fg),align:'center',weight: id==='footer'||id==='title'?700:900,visible:true};});
}
export function makeDocument(draft,{theme='youth',format='square'}={}){
 if(!draft||!kinds.includes(draft.type)||!Array.isArray(draft.metrics)||!themes[theme]||!formats[format])throw Error('DRAFT');
 return {schema:1,type:draft.type,theme,format,content:{title:String(draft.title||'').slice(0,100),headline:String(draft.headline||'').slice(0,160),footer:draft.type==='thanks'?'תודה על כל מעשה ומאמץ!':'כל מעשה נחשב',badge:''},palette:{bg:themes[theme].bg,accent:themes[theme].accent},fontId:null,numberFontId:null,background:null,logo:null,layers:newLayout(theme,draft.type)};
}
export function validateDocument(d){
 if(!d||Object.keys(d).sort().join()!==['schema','type','theme','format','content','palette','fontId','numberFontId','background','logo','layers'].sort().join()||d.schema!==1||!kinds.includes(d.type)||!themes[d.theme]||!formats[d.format]||!hex.test(d.palette?.bg)||!hex.test(d.palette?.accent)||!d.content||!Array.isArray(d.layers)||d.layers.length!==keys.length)throw Error('DOCUMENT');
 if(Object.keys(d.content).sort().join()!==[...editable].sort().join())throw Error('CONTENT');for(const k of editable)if(typeof d.content[k]!=='string'||d.content[k].length>(k==='headline'?160:k==='badge'?40:100))throw Error('CONTENT');
 const ids=new Set();for(const l of d.layers){if(Object.keys(l).sort().join()!==['id','x','y','w','h','size','color','align','weight','visible'].sort().join()||!keys.includes(l.id)||ids.has(l.id)||!['left','center','right'].includes(l.align)||![400,700,900].includes(l.weight)||!hex.test(l.color)||typeof l.visible!=='boolean'||!['x','y','w','h','size'].every(k=>Number.isFinite(l[k]))||l.w<.08||l.w>1||l.h<.025||l.h>.6||l.x<l.w/2-1e-8||l.x>1-l.w/2+1e-8||l.y<l.h/2-1e-8||l.y>1-l.h/2+1e-8||l.size<18||l.size>360)throw Error('LAYER');ids.add(l.id);}
 for(const k of ['fontId','numberFontId'])if(d[k]!==null&&(typeof d[k]!=='string'||!/^[0-9a-f-]{36}$/i.test(d[k])))throw Error('FONT');
 for(const k of ['background','logo'])if(d[k]!==null&&(typeof d[k]!=='string'||d[k].length>1200000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d[k])))throw Error('IMAGE');return clone(d);
}
export function normalizeLayer(l){l.w=clamp(l.w,.08,1);l.h=clamp(l.h,.025,.6);l.x=clamp(l.x,l.w/2,1-l.w/2);l.y=clamp(l.y,l.h/2,1-l.h/2);l.size=clamp(l.size,18,360);return l;}
export function switchTheme(d,theme){if(!themes[theme])throw Error('THEME');const n=clone(d);n.theme=theme;n.palette={bg:themes[theme].bg,accent:themes[theme].accent};n.layers=newLayout(theme,d.type).map(l=>({...l,visible:d.layers.find(x=>x.id===l.id).visible}));return validateDocument(n);}
export function factsFor(draft){if(!draft||!Array.isArray(draft.metrics))throw Error('FACTS');const m=draft.metrics.slice(0,3);return {...(draft.group_scoped===true?{group_scoped:true}:{}),value:String(m[0]?.value??''),unit:String(m[0]?.label??''),second:m[1]?`${m[1].value} ${m[1].label}`:'',third:m[2]?`${m[2].value} ${m[2].label}`:''};}
export function layerText(doc,facts,id){return editable.includes(id)?doc.content[id]:facts[id]||'';}
export function history(initial){let present=validateDocument(initial),past=[],future=[];return {get:()=>clone(present),set(d){d=validateDocument(d);if(JSON.stringify(d)===JSON.stringify(present))return;past.push(present);past=past.slice(-50);present=d;future=[];},undo(){if(past.length){future.push(present);present=past.pop();}return clone(present);},redo(){if(future.length){past.push(present);present=future.pop();}return clone(present);},canUndo:()=>!!past.length,canRedo:()=>!!future.length};}
// Saved layouts contain presentation data only; the authoritative facts never enter this JSON.
export function serialize(d){return JSON.stringify(validateDocument(d));}
export function restore(s){return validateDocument(JSON.parse(s));}
export function hitTest(d,x,y){return [...d.layers].reverse().find(l=>l.visible&&x>=l.x-l.w/2&&x<=l.x+l.w/2&&y>=l.y-l.h/2&&y<=l.y+l.h/2)?.id||null;}
