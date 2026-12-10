import {themes} from './render.mjs';
import {validateDocument,newLayout} from './editor-model.mjs';
export const brandKeys=['schema','theme','palette','fontId','numberFontId','logo','background'];
const brandHex=/^#[0-9a-f]{6}$/i, brandUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function validateBrand(b){
 if(!b||typeof b!=='object'||Object.keys(b).sort().join()!==[...brandKeys].sort().join()||b.schema!==1||!Object.hasOwn(themes,b.theme)||Object.keys(b.palette||{}).sort().join()!=='accent,bg'||!brandHex.test(b.palette.bg)||!brandHex.test(b.palette.accent))throw Error('ערכת מיתוג לא תקינה');
 for(const k of ['fontId','numberFontId'])if(b[k]!==null&&(typeof b[k]!=='string'||!brandUuid.test(b[k])))throw Error('פונט לא תקין');
 for(const k of ['logo','background'])if(b[k]!==null&&(typeof b[k]!=='string'||b[k].length>1200000||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(b[k])))throw Error('תמונה לא תקינה');
 return structuredClone(b);
}
export function brandFromDocument(d){d=validateDocument(d);return validateBrand(Object.fromEntries(brandKeys.map(k=>[k,d[k]])));}
const luminance=color=>{const a=color.slice(1).match(/../g).map(s=>parseInt(s,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*a[0]+.7152*a[1]+.0722*a[2]};
export function contrast(a,b){const [x,y]=[luminance(a),luminance(b)].sort((a,b)=>b-a);return (x+.05)/(y+.05)}
export function textColor(bg){return contrast(bg,'#ffffff')>=contrast(bg,'#142033')?'#ffffff':'#142033'}
export function applyBrand(document,b,{resetLayout=false}={}){const d=validateDocument(document);if(b===null)return d;b=validateBrand(b);const n={...d,...b};n.layers=(resetLayout?newLayout(b.theme,d.type):d.layers).map(l=>({...l,color:['value','badge'].includes(l.id)&&contrast(b.palette.bg,b.palette.accent)>=3?b.palette.accent:textColor(b.palette.bg)}));return validateDocument(n);}
export function validateBrandState(s){if(!s||!Number.isInteger(s.version)||s.version<0||typeof s.can_edit!=='boolean'||(s.version===0&&s.brand!==null))throw Error('מצב מיתוג לא תקין');return {version:s.version,can_edit:s.can_edit,brand:s.brand===null?null:validateBrand(s.brand)};}
