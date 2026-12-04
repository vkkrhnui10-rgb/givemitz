import {validateBrand,validateBrandState} from '../studio/brand-model.mjs';
import {validateDocument} from '../studio/editor-model.mjs';
// Mount only after the existing host has authenticated a user and selected a campaign.
export function createStudioEditorHost({client,campaignId,userId,confirmExport=()=>globalThis.confirm('הנתונים רועננו. האם בדקת את הכותרות ואת נתוני הפלייר לפני ייצוא?')}){
 if(!client||!campaignId||!userId)throw Error('Authenticated campaign required');
 const req=(action,fields={})=>client.studioEditor(action,{...fields,campaign_id:campaignId});
 return Object.freeze({storageScope:`${userId}:${campaignId}`,publicationOptions:()=>client.studioPublicationOptions(campaignId),generate:type=>client.studioDraft(campaignId,type),assets:()=>client.assets(campaignId),confirmExport,brand:Object.freeze({get:async()=>validateBrandState(await req('brand-get')),save:async(brand,version)=>validateBrandState(await req('brand-save',{brand:brand===null?null:validateBrand(brand),version}))}),drafts:Object.freeze({list:()=>req('list'),get:id=>req('get',{id}),save:({id,version,name,document})=>req('save',{id:id??crypto.randomUUID(),version,name,document:validateDocument(document)}),remove:(id,version)=>req('delete',{id,version})})});
}
