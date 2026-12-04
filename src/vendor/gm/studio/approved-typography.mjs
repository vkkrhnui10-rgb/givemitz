// R9: resolve only active server-issued asset IDs, not user-supplied IDs or URLs.
import {typographyRecipes} from './typography.mjs';
import {validateFontAsset} from './font-registry.mjs';
export const approvedFamilies=Object.freeze({'Gveret Levin':'gveretlevin','Secular One':'secularone','Noto Serif Hebrew':'notoserifhebrew','Suez One':'suezone','Assistant':'assistant','Heebo':'heebo'});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function availableTypography(assets,origin){
 if(!Array.isArray(assets))throw Error('ASSETS');
 function get(name){const found=assets.filter(a=>a?.name===name&&a?.spec?.family===approvedFamilies[name]&&a.active!==false&&uuid.test(a.id)&&(()=>{try{validateFontAsset(a,origin);return true}catch{return false}})());return found.length===1?found[0].id:null;}
 return typographyRecipes.map(({id,label,body,number})=>{const fontId=get(body),numberFontId=get(number);return {id,label,body,number,available:!!(fontId&&numberFontId),fontId,numberFontId};});
}
