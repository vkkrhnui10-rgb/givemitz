import test from 'node:test';import assert from 'node:assert/strict';
import {availableTypography,approvedFamilies} from '../studio/approved-typography.mjs';
import {createStudioProHost} from '../integration/studio-pro-host.mjs';
const origin='https://app.example.test';
const assets=Object.entries(approvedFamilies).map(([name,family],i)=>({id:`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`,kind:'font',name,spec:{family,path:`/studio-fonts/${family}.woff2`,sha256:'a'.repeat(64),license:'OFL-1.1',redistribution_approved:true}}));
test('three approved pairs resolve server asset IDs',()=>{const options=availableTypography(assets,origin);assert.equal(options.length,3);assert.ok(options.every(x=>x.available&&x.fontId!==x.numberFontId));});
test('inactive, missing, duplicate, bad path and unapproved assets are unavailable',()=>{for(const bad of [assets.slice(1),[...assets,assets[0]],[{...assets[0],active:false},...assets.slice(1)],[{...assets[0],spec:{...assets[0].spec,path:'https://evil.test/a.woff2'}},...assets.slice(1)],[{...assets[0],spec:{...assets[0].spec,redistribution_approved:false}},...assets.slice(1)]])assert.equal(availableTypography(bad,origin)[0].available,false);});
test('host lists recipes from scoped registry, does not fabricate font IDs',async()=>{let calls=0;const h=createStudioProHost({client:{assets:async c=>{assert.equal(c,'campaign');calls++;return assets;}},campaignId:'campaign',userId:'user',confirmExport:()=>false,origin});assert.ok((await h.typographyOptions()).every(x=>x.available));assert.equal(calls,1);});
