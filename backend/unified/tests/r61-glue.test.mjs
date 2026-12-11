// R61 (ws-glue): static checks of the candidate and of the R56/R58 seam (no DB, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const read=p=>readFileSync(join(root,p),'utf8');
const strip=s=>s.replace(/--.*$/gm,'');
const r61=strip(read('supabase/candidates/r61_glue_candidate.sql'));
const r58=strip(read('supabase/candidates/r58_automations_analytics_candidate.sql'));
const r56=strip(read('supabase/candidates/r56_surprise_boxes_candidate.sql'));

test('R61: transactional, drift-guarded, redefines only the R58 extension point, verify block',()=>{
 assert.match(r61,/^\s*BEGIN;/m); assert.match(r61,/COMMIT;\s*$/);
 assert.match(r61,/R61_VERSION_DRIFT/);
 for(const f of ['gm_r58_analytics_ext(uuid,uuid,uuid)','gm_r58_act(public.gm_r58_queue,public.gm_r58_rules)','gm_r58_validate(uuid,text,jsonb,text,jsonb)'])
  assert.ok(r61.includes(`md5(pg_get_functiondef('public.${f}'::regprocedure))`),f);
 const redefs=[...r61.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)/g)].map(m=>m[1]);
 assert.deepEqual(redefs,['gm_r58_analytics_ext']);
 assert.match(r61,/DO \$verify\$/);
 assert.doesNotMatch(r61,/GRANT EXECUTE/); // no new grant to any API role
 assert.match(r61,/REVOKE ALL ON FUNCTION public\.gm_r61_box_stats\(uuid,uuid,uuid\) FROM PUBLIC,anon,authenticated,service_role/);
});
test('R61 box counters: run-scoped, group-scoped, read-only, no names or texts',()=>{
 const f=r61.slice(r61.indexOf('CREATE FUNCTION public.gm_r61_box_stats'),r61.indexOf('$f$;',r61.indexOf('CREATE FUNCTION public.gm_r61_box_stats')));
 assert.match(f,/gr\.run_id=p_run/); assert.match(f,/p_group IS NULL OR/); assert.match(f,/STABLE/);
 assert.doesNotMatch(f,/\b(INSERT|UPDATE|DELETE)\b/);
 assert.doesNotMatch(f,/alias|content|prize_name|code/);
});
test('R58 → R56 seam: the box action uses gm_r56_box_grant with the same signature R56 defines',()=>{
 assert.match(r56,/CREATE FUNCTION public\.gm_r56_box_grant\(p_actor uuid, p_campaign uuid, p_box uuid, p_profile uuid, p_request uuid\) RETURNS jsonb/);
 assert.match(r58,/EXECUTE 'SELECT public\.gm_r56_box_grant\(\$1,\$2,\$3,\$4,\$5\)' INTO res USING v_owner,c\.id,\(ru\.action_params->>'box_id'\)::uuid,q\.subject_profile,v_req/);
 assert.match(r58,/BOX_MODULE_ABSENT/);
 assert.match(r58,/EXCEPTION WHEN SQLSTATE 'P2601' THEN RETURN jsonb_build_object\('status','skipped','code','BOX_UNAVAILABLE'\)/);
 // the rule must name a box of this campaign when R56 is there
 assert.match(r58,/SELECT EXISTS\(SELECT 1 FROM public\.gm_r56_boxes WHERE id=\$1 AND campaign_id=\$2\)/);
 assert.match(r58,/'grant_box',to_regprocedure\('public\.gm_r56_box_grant\(uuid,uuid,uuid,uuid,uuid\)'\) IS NOT NULL/);
});
