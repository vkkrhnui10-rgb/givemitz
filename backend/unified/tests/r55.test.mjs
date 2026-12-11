// R55 (scale fixes from the local load test, W5 findings L1-L5): static candidate checks. No DB, no network.
// DB behaviour: tests/r55_scale_locks_indexes_pg17.sql (rolled back); identity proof and load numbers in
// evidence/unified/w1b_r55_identity.txt and w1b_r55_load.txt.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const strip=s=>s.replace(/--.*$/gm,'');
const raw=read('supabase/candidates/r55_scale_locks_indexes_candidate.sql');
const r55=strip(raw);
const r54=strip(read('supabase/candidates/r54_game_modules_candidate.sql'));
const fn=(code,name)=>{const i=code.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`));assert.ok(i>=0,name);return code.slice(i,code.indexOf('$function$;',i));};
const squash=s=>s.replace(/\s+/g,' ').trim();

test('R55 is guarded by md5 of the R54 state of all four functions, transactional, never widens grants, no scheduler',()=>{
 for(const [sig,md5] of [['gm_approve_batch(uuid,uuid[])','862b74ec1cf10b733044cfd8ba87608f'],['gm_s45_team_dashboard(uuid,uuid)','c927db4f95410615f555ef2cf85c111c'],
   ['gm_public_snapshot_payload(uuid)','5af6f2ed74af1408958efa62cb7bbbb5'],['gm_public_snapshot_payload_v2(uuid)','3d41c8f3510d284213148d6c7662cd48']])
  assert.ok(r55.includes(`md5(pg_get_functiondef('public.${sig}'::regprocedure))<>'${md5}'`),sig);
 assert.match(r55,/R55_VERSION_DRIFT: R54 not applied/);
 assert.ok(r55.indexOf('$guard$')<r55.indexOf('CREATE OR REPLACE FUNCTION'),'guard runs before any replacement');
 assert.match(r55,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(r55,/\bGRANT\b|\bREVOKE\b/);
 // security mode unchanged: approve_batch and v1 were SECURITY DEFINER, dashboard and v2 were not
 assert.match(fn(r55,'gm_approve_batch'),/SECURITY DEFINER/);assert.match(fn(r55,'gm_public_snapshot_payload'),/SECURITY DEFINER/);
 assert.doesNotMatch(fn(r55,'gm_s45_team_dashboard'),/SECURITY DEFINER/);assert.doesNotMatch(fn(r55,'gm_public_snapshot_payload_v2'),/SECURITY DEFINER/);
 assert.doesNotMatch(r55,/cron\.|net\.http|pg_cron|CONCURRENTLY/);
 assert.match(r55,/\$verify\$/);
 assert.equal((r55.match(/CREATE OR REPLACE FUNCTION/g)||[]).length,4);
});
test('R55 L1: the batch locks its reports, then their participants, both sorted, before the loop',()=>{
 const b=fn(r55,'gm_approve_batch');
 const s=b.indexOf('perform 1 from public.submissions s where s.id=any(p_submission_ids) order by s.id for update;');
 const p=b.indexOf('order by p.id for update;');
 const loop=b.indexOf('foreach v_id in array p_submission_ids loop');
 assert.ok(s>0&&p>s&&loop>p,'report locks, then participant locks, then the loop');
 assert.match(b,/'RETRY' else 'REJECTED'/,'per-item result mapping unchanged');
 assert.match(b,/SECURITY DEFINER\s+SET search_path TO 'public', 'pg_temp'/);
});
test('R55 L2: team dashboard counts carry the campaign key; nothing else in it changes',()=>{
 const d=fn(r55,'gm_s45_team_dashboard');
 assert.match(d,/WHERE a\.campaign_id=c\.id AND p\.campaign_id=c\.id AND a\.run_id=r\.id AND \(g IS NULL OR p\.group_id=g\)/);
 assert.match(d,/WHERE s\.campaign_id=c\.id AND p\.campaign_id=c\.id AND s\.run_id=r\.id AND s\.status='PENDING' AND \(g IS NULL OR p\.group_id=g\)/);
 assert.match(d,/gm_s42_scope\(p_actor,p_campaign,'read'\)/,'scope check kept');
});
test('R55 L4: v1 feed walks the newest ledger rows; v2 feed is bounded and falls back to the R54 statement verbatim',()=>{
 const v1=fn(r55,'gm_public_snapshot_payload');
 assert.match(v1,/from public\.score_ledger l\s+where l\.run_id=r\.id and l\.created_at<=v_now-interval '120 seconds'\s+order by l\.created_at desc,l\.id desc limit 6\) s/);
 assert.doesNotMatch(v1,/gm_effective_score_ledger s\b/);
 const v2=fn(r55,'gm_public_snapshot_payload_v2'),old=fn(r54,'gm_public_snapshot_payload_v2');
 const oldFeed=old.slice(old.indexOf("IF coalesce((flags->>'approved_activity_feed')::boolean,false) THEN")+"IF coalesce((flags->>'approved_activity_feed')::boolean,false) THEN".length,old.indexOf("ELSE v_feed:='[]';END IF;"));
 assert.ok(squash(oldFeed).length>200);
 assert.ok(squash(v2).includes(squash(oldFeed)),'unchanged statement kept as the exact fallback');
 assert.match(v2,/FROM \(SELECT l0\.\* FROM public\.score_ledger l0 WHERE l0\.campaign_id=c\.id AND l0\.run_id=r\.id AND l0\.created_at<=v_now-interval '120 seconds' ORDER BY l0\.created_at DESC,l0\.id DESC LIMIT 200\) l JOIN/);
 assert.match(v2,/IF jsonb_array_length\(v_feed\)<12 AND EXISTS\(SELECT 1 FROM public\.score_ledger l1 WHERE l1\.campaign_id=c\.id AND l1\.run_id=r\.id AND l1\.created_at<=v_now-interval '120 seconds' OFFSET 200\) THEN/);
 // everything outside the feed block is the R54 function unchanged (daily challenge, missions, people, payload keys)
 const outside=s=>squash(s.slice(0,s.indexOf("IF coalesce((flags->>'approved_activity_feed')"))+s.slice(s.indexOf("ELSE v_feed:='[]';END IF;")));
 assert.equal(outside(v2),outside(old));
 assert.doesNotMatch(v2,/gm_private_proofs|storage_path|token_hash|email/);
});
test('R55 L3/L5: two plain indexes, idempotent',()=>{
 assert.match(r55,/CREATE INDEX IF NOT EXISTS gm_score_ledger_profile_idx ON public\.score_ledger\(profile_id\);/);
 assert.match(r55,/CREATE INDEX IF NOT EXISTS gm_impact_ledger_run_profile_idx ON public\.impact_ledger\(run_id, profile_id\);/);
});
test('R55 pg17 test exists, is rolled back and checks both feed paths',()=>{
 const t=read('tests/r55_scale_locks_indexes_pg17.sql');
 assert.match(t,/^BEGIN;/m);assert.match(t,/ROLLBACK;\s*$/);assert.doesNotMatch(t,/^COMMIT;/m);
 assert.match(t,/R55_DB_QA_PASS/);assert.match(t,/fixture does not force the fallback/);
});
