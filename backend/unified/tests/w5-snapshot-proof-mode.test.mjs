// Worker 5: the V2 publisher allowlist carries a mission's proof_mode enum (owner decision 10.12.2026)
// and nothing else about proofs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
import {webcrypto} from 'node:crypto';
const src=readFileSync(new URL('../supabase/functions/snapshot-publisher/index.ts',import.meta.url),'utf8').replace(/^import \{createClient\} from .*;$/m,'');
const sandbox={Deno:{env:{get:()=>''},serve:()=>{}},console,URL,TextEncoder,crypto:webcrypto,Response,Request,Headers,createClient:()=>({})};
runInNewContext(stripTypeScriptTypes(src,{mode:'strip'})+'\nglobalThis.curate=curatedSnapshotV2;',sandbox);
const campaign='00000000-0000-4000-8000-000000000001',m1='00000000-0000-4000-8000-000000000011',m2='00000000-0000-4000-8000-000000000012',m3='00000000-0000-4000-8000-000000000013';
const base=(id)=>({id,title:'T',impact_unit:'u',scheduled_from:null,is_special:false,verify_mode:'MANUAL',field_schema:[]});
const cfg={campaign_id:campaign,name_privacy:'hidden',missions:[base(m1),base(m2),base(m3)]};
const stats={slug:'test-givemitz',campaign:{name:'QA'},totals:{}};
const data={version:2,slug:'test-givemitz',campaign:{id:campaign,name_privacy:'hidden'},groups:[],feed:[],people:[],
  missions:[{id:m1,proof_mode:'REQUIRED',proof_key:'proofs/x/y.png',proof_hash:'a'.repeat(64)},{id:m2,proof_mode:'bogus'},{id:m3}]};
test('V2 publisher keeps only the proof_mode enum, and omits it when the projection does not report it',()=>{
  const out=sandbox.curate(data,cfg,stats,{},{});
  assert.equal(out.missions[0].proof_mode,'REQUIRED');
  assert.equal('proof_mode' in out.missions[1],false);
  assert.equal('proof_mode' in out.missions[2],false);
  const s=JSON.stringify(out);
  assert.ok(!s.includes('proofs/')&&!s.includes('a'.repeat(64))&&!s.includes('proof_key')&&!s.includes('proof_hash'));
});
