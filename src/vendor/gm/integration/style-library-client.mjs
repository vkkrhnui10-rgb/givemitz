import {validateProfile} from '../studio/design-profile.mjs';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId=v=>typeof v==='string'&&UUID.test(v);
const invalid=()=>{throw Error('STYLE_LIBRARY_INVALID');};
const canonical=v=>v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
function row(r){if(!r||!validId(r.id)||!Number.isSafeInteger(r.version)||r.version<1||typeof r.active!=='boolean')invalid();return {id:r.id,version:r.version,active:r.active,profile:validateProfile(r.profile)};}
function page(data,activeOnly){if(!Array.isArray(data)||data.length>50)invalid();const rows=data.map(row);if(new Set(rows.map(r=>r.id)).size!==rows.length||activeOnly&&rows.some(r=>!r.active))invalid();return rows;}
export function createStyleLibraryClient({client,campaignId=null}){
 if(typeof client?.workspace!=='function')invalid();
 const list=async(after=null,control=false)=>{if(after!==null&&!validId(after))invalid();if(!control&&!validId(campaignId))invalid();return page(await client.workspace(control?'control-style-library-list':'studio-style-library',{...(control?{}:{campaign_id:campaignId}),after_id:after}),!control);};
 return Object.freeze({list:after=>list(after),controlList:after=>list(after,true),async save({id,version=0,profile,active,confirmed=false}){if(!confirmed||typeof active!=='boolean'||(!validId(id)||!Number.isSafeInteger(version)||version<0||version>=2147483647))invalid();const spec=validateProfile(profile);const saved=row(await client.workspace('control-style-library-save',{id,version,profile:spec,active}));if(saved.active!==active||saved.version!==version+1||saved.id.toLowerCase()!==id.toLowerCase()||JSON.stringify(canonical(saved.profile))!==JSON.stringify(canonical(spec)))invalid();return saved;}});
}
