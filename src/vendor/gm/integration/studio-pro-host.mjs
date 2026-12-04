import {availableTypography} from '../studio/approved-typography.mjs';
import {applyCountdownRecipe} from '../studio/typography.mjs';
import {validateProfile,composeProfileVariants} from '../studio/design-profile.mjs';
import {validateKit,composeKitVariants} from '../studio/brand-reference.mjs';
import {validatePro,upgradeLegacy,composeVariants,validateMilestone,milestoneFacts} from '../studio/pro-model.mjs';
import {validateBrandState} from '../studio/brand-model.mjs';
import {factsFor,validateDocument} from '../studio/editor-model.mjs';
import {loadLicensedFont,validateFontAsset} from '../studio/font-registry.mjs';
import {exportPro} from '../studio/pro-render.mjs';
export class StudioProError extends Error{constructor(code,status=400){super(code);this.code=code;this.status=status;}}
const error=(code,status)=>new StudioProError(code,status);
const sameMilestone=(a,b)=>['id','kind','threshold','unit'].every(k=>a[k]===b[k])&&Date.parse(a.observed_at)===Date.parse(b.observed_at);
export function createStudioProHost({client,campaignId,userId,confirmExport,origin=globalThis.location?.origin,saveEnabled=false,historyEnabled=false}){
 if(!client||!campaignId||!userId||typeof confirmExport!=='function')throw error('AUTHENTICATED_HOST_REQUIRED',401);
 const req=(action,fields={})=>client.studioEditor(action,{...fields,campaign_id:campaignId});let seq=0;const cache=new Map();
 async function draft(type){const allowed=await client.studioPublicationOptions(campaignId);if(!allowed.types?.includes(type))throw error('PUBLICATION_NOT_ALLOWED',403);const d=await client.studioDraft(campaignId,type);if(d.type!==type||d.requires_review!==true||!Array.isArray(d.metrics))throw error('INVALID_DRAFT',503);return d;}
 async function milestone(operation,id){if(typeof client.workspace!=='function')throw error('MILESTONE_UNAVAILABLE',503);return client.workspace('studio-milestones',{campaign_id:campaignId,operation,...(id?{milestone_id:id}:{})});}
 async function verify(m){const expected=validateMilestone(m),actual=validateMilestone(await milestone('verify',expected.id));if(!sameMilestone(expected,actual))throw error('MILESTONE_CONFLICT',409);return actual;}
 async function fontResolver(){const assets=await client.assets(campaignId);if(!Array.isArray(assets))throw error('ASSETS',503);return async id=>{if(!id)return 'Arial';const a=assets.find(a=>a.id===id&&a.kind==='font');if(!a)throw error('FONT_NOT_APPROVED',403);const validated=validateFontAsset(a,origin);const key=validated.family+':'+validated.sha256;if(!cache.has(key))cache.set(key,loadLicensedFont(a,origin).catch(e=>{cache.delete(key);throw e}));return cache.get(key);};}
 function stale(i){if(i!==seq)throw error('STALE_REQUEST',409);}
 const validId=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
 const versionOk=v=>Number.isSafeInteger(v)&&v>=0&&v<2147483647;
 async function saveDesign({id,version,name,document}={}){
  if(!validId(id)||!versionOk(version)||typeof name!=='string'||!name.trim()||name.trim().length>100)throw error('INVALID_SAVE',400);
  id=id.toLowerCase();name=name.trim();const d=validatePro(document);const i=seq;
  if(version>0){const previous=await req('get',{id});stale(i);if(previous?.id!==id||previous.document?.schema!==2)throw error('COPY_REQUIRED',409);}
  if(d.meta?.milestone){await verify(d.meta.milestone);stale(i);}
  const result=await req('save',{id,version,name,document:d});stale(i);
  if(result?.id!==id||result.version!==version+1||result.name!==name)throw error('SAVE_UNCONFIRMED',503);
  return {id,version:result.version,name};
 }
 async function removeDesign(id,version,confirmed){if(!confirmed||!validId(id)||!versionOk(version)||version===0)throw error('INVALID_DELETE',400);id=id.toLowerCase();const i=seq;const result=await req('delete',{id,version});stale(i);if(result?.id!==id||result.deleted!==true)throw error('DELETE_UNCONFIRMED',503);return {id,deleted:true};}
 const historyAllowed=()=>{if(!saveEnabled||!historyEnabled)throw error('HISTORY_NOT_AVAILABLE',503);};
 const historyId=id=>{if(!validId(id))throw error('INVALID_HISTORY',400);return id.toLowerCase();};
 const historicalVersion=v=>versionOk(v)&&v>0;
 const validName=v=>typeof v==='string'&&v.trim().length>0&&v.length<=100;
 async function historyList(id){historyAllowed();id=historyId(id);const i=seq,r=await req('history-list',{id});stale(i);if(r?.id!==id||!historicalVersion(r.current_version)||!Array.isArray(r.revisions)||r.revisions.length>5)throw error('INVALID_HISTORY_RECEIPT',503);let upper=r.current_version;const revisions=r.revisions.map(x=>{if(!x||!historicalVersion(x.version)||x.version>=upper||!validName(x.name)||typeof x.saved_at!=='string'||!Number.isFinite(Date.parse(x.saved_at)))throw error('INVALID_HISTORY_RECEIPT',503);upper=x.version;return {version:x.version,name:x.name,saved_at:x.saved_at};});return {id,current_version:r.current_version,revisions};}
 async function historyGet(id,version){historyAllowed();id=historyId(id);if(!historicalVersion(version))throw error('INVALID_HISTORY',400);const i=seq,r=await req('history-get',{id,version});stale(i);if(r?.id!==id||r.version!==version||!historicalVersion(r.current_version)||r.current_version<=version||!validName(r.name))throw error('INVALID_HISTORY_RECEIPT',503);return {id,version,current_version:r.current_version,name:r.name,document:validatePro(r.document)};}
 async function historyRestore({id,version,currentVersion,confirmed=false}={}){historyAllowed();if(confirmed!==true||!historicalVersion(currentVersion)||!historicalVersion(version)||version>=currentVersion)throw error('INVALID_RESTORE',400);const i=seq,r=await historyGet(id,version);stale(i);if(r.current_version!==currentVersion)throw error('VERSION_CONFLICT',409);return saveDesign({id:r.id,version:currentVersion,name:r.name,document:r.document});}
 return Object.freeze({storageScope:`${userId}:${campaignId}`,publicationOptions:()=>client.studioPublicationOptions(campaignId),brand:()=>req('brand-get').then(validateBrandState),fontResolver,
 async typographyOptions(){return availableTypography(await client.assets(campaignId),origin);},
 async capabilities(){const [p,a]=await Promise.allSettled([client.studioPublicationOptions(campaignId),client.assets(campaignId)]);return {save:saveEnabled===true,history:saveEnabled===true&&historyEnabled===true,export:p.status==='fulfilled'&&Array.isArray(p.value?.types)&&p.value.types.length>0,fonts:a.status==='fulfilled'&&Array.isArray(a.value)&&a.value.some(x=>{try{validateFontAsset(x,origin);return true}catch{return false}})};},
 async milestones(){const i=++seq;const rows=await milestone('list');stale(i);if(!Array.isArray(rows))throw error('INVALID_MILESTONES',503);return rows.map(validateMilestone);},
 async markPublished(m,{confirmed=false}={}){if(!confirmed)throw error('CONFIRMATION_REQUIRED',400);const expected=await verify(m),actual=validateMilestone(await milestone('mark-published',expected.id));if(!sameMilestone(expected,actual))throw error('MILESTONE_CONFLICT',409);return actual;},
 async generate(type,format='square',{milestone:m=null,kit=null,profile=null,acceptProfilePalette=false,countdownCard=false}={}){if(typeof countdownCard!=='boolean'||(countdownCard&&type!=='countdown'))throw error('COUNTDOWN_STYLE_TYPE',400);const i=++seq;const [d,b,verified]=await Promise.all([draft(type),req('brand-get').then(validateBrandState),m?verify(m):null]);stale(i);if(verified&&(type!=='achievement'||d.group_scoped))throw error('MILESTONE_SCOPE',403);if(profile!==null){profile=validateProfile(profile);if(kit===null)throw error('DESIGN_PROFILE_KIT_REQUIRED',400);}if(kit!==null){kit=validateKit(kit);if(!b.can_edit)throw error('BRAND_EDIT_FORBIDDEN',403);const ids=[...new Set([kit.brand.fontId,kit.brand.numberFontId].filter(Boolean))];if(ids.length){const resolver=await fontResolver();await Promise.all(ids.map(resolver));stale(i);}}const variants=profile?composeProfileVariants(d,{kit,profile,format,milestone:verified,acceptPalette:acceptProfilePalette}):kit?composeKitVariants(d,{kit,format,milestone:verified}):composeVariants(d,{brand:b.brand,format,milestone:verified});return {variants:countdownCard?applyCountdownRecipe(variants):variants,facts:verified?milestoneFacts(verified):factsFor(d)};},
 history:{list:historyList,get:historyGet,restore:historyRestore},
 drafts:{list:()=>req('list'),async get(id){const row=await req('get',{id});if(row.document.schema===2)return {...row,document:validatePro(row.document),requiresCopy:false};return {...row,document:upgradeLegacy(validateDocument(row.document)),requiresCopy:true};},save(input){if(saveEnabled!==true)throw error('SAVE_NOT_AVAILABLE',503);return saveDesign(input);},remove(id,version,{confirmed=false}={}){if(saveEnabled!==true)throw error('SAVE_NOT_AVAILABLE',503);return removeDesign(id,version,confirmed);}},
 async export(canvas,doc,{scale=1}={}){const d=validatePro(doc),i=++seq,m=d.meta?.milestone;let fresh=await draft(d.base.type);stale(i);if(m){if(fresh.group_scoped)throw error('MILESTONE_SCOPE',403);await verify(m);stale(i);}if(!await confirmExport(d,fresh))return null;stale(i);const [latest,resolveFont]=await Promise.all([draft(d.base.type),fontResolver()]);stale(i);if(m){if(latest.group_scoped)throw error('MILESTONE_SCOPE',403);await verify(m);stale(i);}const result=await exportPro(canvas,d,m?milestoneFacts(m):factsFor(latest),{scale,resolveFont});stale(i);return result;},invalidate:()=>{seq++;}});
}
