import {renderFlyer,themes,kinds} from '../studio/render.mjs';
import {loadLicensedFont} from '../studio/font-registry.mjs';
// A server-generated draft, a chosen approved design family, and an explicit export.
// Campaign facts are never re-created from user input or arbitrary AI output.
export function createStudioSession({client,campaignId,canvas,origin=location.origin}){
 let draft=null,assets=[],seq=0,blob=null;const fontCache=new Map();
 async function refreshAssets(){assets=await client.assets(campaignId);if(!Array.isArray(assets))throw Error('Invalid asset response');return assets;}
 async function generate(type,options={}){if(!kinds.includes(type))throw Error('Invalid publication type');const id=++seq;blob=null;draft=null;const d=await client.studioDraft(campaignId,type,options);if(id!==seq)return null;if(!d||d.type!==type||d.requires_review!==true||typeof d.text!=='string'||typeof d.headline!=='string'||!Array.isArray(d.metrics))throw Error('Invalid draft response');draft=d;return d;}
 async function approvedFont(id){if(!id)return 'Arial';const a=assets.find(x=>x.kind==='font'&&x.id===id);if(!a)throw Error('Font no longer approved');const key=a.spec.sha256;if(!fontCache.has(key))fontCache.set(key,loadLicensedFont(a,origin).catch(e=>{fontCache.delete(key);throw e}));return fontCache.get(key);}
 async function render({theme='youth',fontId=null,numberFontId=fontId,format='square',background=null,logo=null}={}){if(!draft||!themes[theme])throw Error('Generate a draft first');const id=++seq;blob=null;const snapshot=draft;const [font,numberFont]=await Promise.all([approvedFont(fontId),approvedFont(numberFontId)]);if(id!==seq||snapshot!==draft)return null;const result=await renderFlyer(canvas,snapshot,{theme,font,numberFont,format,background,logo});if(id!==seq||snapshot!==draft)return null;blob=result;return result;}
 return Object.freeze({refreshAssets,generate,render,exportPNG(){if(!blob)throw Error('No current rendered flyer');return blob;},getDraft(){return draft?structuredClone(draft):null;}});
}
