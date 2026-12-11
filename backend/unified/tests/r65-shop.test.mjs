// R65 (ws-shop): reward-shop categories through the shared validator. Contract only (no database here; SQL is in
// tests/r65_shop_pg17.sql). The category is a key from a closed list, never free text.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {itemInput,participantView,ownerCatalog,createRewardShopOwner,SHOP_CATEGORIES} from '../integration/reward-shop-client.mjs';
const id=n=>`abcdef00-0000-4000-8000-${String(n).padStart(12,'0')}`;
const c=id(1),r=id(2),p=id(3),i=id(4);
const item={id:i,name:'פרס',description:'',points:40,stock:2,active:true,version:1,available:2};
const view={campaign_id:c,run_id:r,profile_id:p,enabled:true,can_buy:true,wallet:{earned:100,spent:0,available:100,deficit:0},orders:[]};
test('category: omitted stays omitted (R30/R31 server), null clears, only the six keys pass',()=>{
 assert.deepEqual(SHOP_CATEGORIES,['treat','game','book','gear','experience','gift']);
 assert.equal(Object.hasOwn(itemInput(item),'category'),false);
 assert.equal(itemInput({...item,category:null}).category,null);
 for(const k of SHOP_CATEGORIES)assert.equal(itemInput({...item,category:k}).category,k);
 for(const k of ['other','TREAT','',' treat','<b>',1,true,undefined,{}])assert.throws(()=>itemInput({...item,category:k}),/INVALID_REWARD_SHOP/);
});
test('participant view and owner catalog carry the category; a bad key fails the whole answer',()=>{
 assert.equal(participantView({...view,items:[{...item,category:'book'}]},c,r,p).items[0].category,'book');
 assert.equal(Object.hasOwn(participantView({...view,items:[item]},c,r,p).items[0],'category'),false);
 assert.throws(()=>participantView({...view,items:[{...item,category:'weapons'}]},c,r,p),/INVALID_REWARD_SHOP/);
 const cat=ownerCatalog({campaign_id:c,enabled:true,version:2,categories:true,items:[{...item,category:null}]},c);
 assert.equal(cat.categories,true);assert.equal(cat.items[0].category,null);
 assert.equal(Object.hasOwn(ownerCatalog({campaign_id:c,enabled:true,version:2,items:[]},c),'categories'),false);
 assert.equal(Object.hasOwn(ownerCatalog({campaign_id:c,enabled:true,version:2,categories:'yes',items:[]},c),'categories'),false);
});
test('owner save sends the key only when given',async()=>{
 const bodies=[];const owner=createRewardShopOwner({enabled:true,campaignId:c,call:async(_,b)=>{bodies.push(b);return {campaign_id:c,items:[{...item,category:b.category??null}]}}});
 await owner.saveItem({...item,version:0,confirmed:true});await owner.saveItem({...item,category:'gift',confirmed:true});
 assert.equal(Object.hasOwn(bodies[0],'category'),false);assert.equal(bodies[1].category,'gift');
 await assert.rejects(owner.saveItem({...item,category:'cash',confirmed:true}),/INVALID_REWARD_SHOP/);assert.equal(bodies.length,2);
});
test('R65 candidate: drift guard, closed list in the table and the function, grants restated',()=>{
 const s=readFileSync(new URL('../supabase/candidates/r65_shop_candidate.sql',import.meta.url),'utf8');
 assert.match(s,/^BEGIN;$/m);assert.match(s,/^COMMIT;$/m);
 assert.match(s,/md5\(pg_get_functiondef\('public\.gm_r30_catalog\(uuid,boolean\)'::regprocedure\)\)<>'[0-9a-f]{32}'/);
 assert.match(s,/md5\(pg_get_functiondef\('public\.gm_r30_owner\(uuid,uuid,text,jsonb\)'::regprocedure\)\)<>'[0-9a-f]{32}'/);
 const list="('treat','game','book','gear','experience','gift')";assert.equal(s.split(list).length-1,2);
 assert.match(s,/GRANT EXECUTE ON FUNCTION public\.gm_r30_catalog\(uuid,boolean\),public\.gm_r30_owner\(uuid,uuid,text,jsonb\) TO service_role;/);
 assert.doesNotMatch(s,/TO (anon|authenticated)/);
});
