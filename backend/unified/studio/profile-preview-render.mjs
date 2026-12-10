import {preparePro,paintPro} from './pro-render.mjs';
// Reuse decoded assets/fonts for a generated gallery only, never across campaigns.
export async function paintProfileGallery(variants,facts,{makeCanvas=()=>document.createElement('canvas'),resolveFont,scale=.4}={}){
 if(!Array.isArray(variants)||variants.length!==4||!Number.isFinite(scale)||scale<.1||scale>.5)throw Error('DESIGN_GALLERY');
 const first=variants[0].document;const same=v=>['logo','background','fontId','numberFontId'].every(k=>v.document.base[k]===first.base[k])&&v.document.assets.length===0;
 if(!variants.every(same))throw Error('DESIGN_GALLERY_ASSETS');
 const resources=await preparePro(first,{resolveFont});return variants.map(v=>({variant:v,canvas:paintPro(makeCanvas(),v.document,facts,resources,{scale,quality:'draft'})}));
}
