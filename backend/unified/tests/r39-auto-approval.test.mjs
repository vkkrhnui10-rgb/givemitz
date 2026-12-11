// R39 static source check (no DB). Proves the drift guards' assumptions against the last source definitions
// (after R3's patch) and the safety properties of the trigger. NOT PG17 acceptance.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('../../',import.meta.url);
const plan=JSON.parse(readFileSync(new URL('operations/r34_release_plan.json',root)));
const read=p=>readFileSync(new URL(p,root),'utf8');
const r39=read('unified/supabase/candidates/r39_auto_approval_candidate.sql');
const code=r39.replace(/--.*$/gm,'');
const s41=read('unified/supabase/migrations/20261123220811_s41_integrated_backend_closure.sql');
const r3=read('unified/supabase/candidates/r3_private_proof_candidate.sql');
const body=(src,name)=>{const i=src.search(new RegExp(`CREATE FUNCTION public\\.${name}\\(`));const open=src.indexOf('$',src.indexOf(' AS ',i));const tag=src.slice(open,src.indexOf('$',open+1)+1);return src.slice(i,src.indexOf(tag,open+tag.length));};
const count=(s,x)=>s.split(x).length-1;
const save=body(s41,'gm_save_mission_s39'), create=body(s41,'gm_create_campaign_s39');
test('ordered after R38 and R3, hash-pinned; later candidates never touch the functions R39 patches',()=>{
 const paths=plan.candidates.map(c=>c.path), i39=paths.findIndex(p=>p.endsWith('r39_auto_approval_candidate.sql'));
 assert.ok(i39>paths.findIndex(p=>p.includes('r38_'))&&i39>paths.findIndex(p=>p.includes('r3_private_proof')));
 for(const later of paths.slice(i39+1)){
  const src=readFileSync(new URL('../../'+later,import.meta.url),'utf8');
  // 'touch' = redefine, alter or drop. Calling these canonical functions (R57 duplication does) is allowed.
  assert.ok(!/(CREATE\s+(OR\s+REPLACE\s+)?FUNCTION|ALTER\s+FUNCTION|DROP\s+FUNCTION(\s+IF\s+EXISTS)?)\s+public\.(gm_save_mission_s39|gm_create_campaign_s39)\b/i.test(src.replace(/--.*$/gm,'')),later+' touches an R39 function');
 }
});
test('each patched literal exists exactly once in the source (R3 does not touch them)',()=>{
 for(const x of ["coalesce(p_spec->>'verify_mode','')<>'MANUAL'","v_existing.verify_mode='MANUAL'","field_schema=v_schema,verify_mode='MANUAL',is_active","v_schema,'MANUAL',v_active"]){assert.equal(count(save,x),1,x);for(const line of r3.split('\n').filter(l=>l.includes('gm_save_mission_s39')||l.startsWith(' (')))assert.ok(!line.includes(x),'R3 rewrites '+x);}
 for(const x of ["upper(coalesce(t->>'approval','MANUAL'))<>'MANUAL'","'scheduled_from',t->'scheduled_from'))"])assert.equal(count(create,x),1,x);
 assert.ok(!save.includes('AUTO_TRUSTED')&&!create.includes('AUTO_TRUSTED'));
});
test('proof and auto never combine: R3 CHECK exists and the trigger refuses proof missions too',()=>{
 assert.match(r3,/proof_mode='NONE' OR verify_mode='MANUAL'/);
 assert.match(code,/coalesce\(v_proof,'NONE'\) <> 'NONE' THEN RETURN NULL/);
});
test('one scoring engine: approval goes through gm_approve only; no direct ledger writes',()=>{
 assert.match(code,/public\.gm_approve\(v_owner, NEW\.id\)/);
 assert.ok(!/INSERT INTO public\.(score_ledger|reward_ledger|impact_ledger)/i.test(code));
 assert.ok(!/UPDATE public\.submissions/i.test(code));
});
test('frozen rule decides (snapshot), only new PENDING inserts, one transaction, no grant widening',()=>{
 assert.match(code,/NEW\.rules_snapshot->>'verify_mode'/);
 assert.match(code,/AFTER INSERT ON public\.submissions/);
 assert.ok(!/AFTER (INSERT OR )?UPDATE/i.test(code));
 assert.match(code,/^BEGIN;$/m);assert.match(code,/^COMMIT;$/m);
 assert.ok(!/\bGRANT\b/i.test(code));
});
test('gm_submit snapshots verify_mode into rules_snapshot (the trigger depends on it)',()=>{
 assert.match(read('unified/supabase/migrations/20261122133428_campaign_write_fencing.sql'),/'verify_mode',v_mission\.verify_mode/);
});
