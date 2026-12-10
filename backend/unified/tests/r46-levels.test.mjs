// R46 static checks (no DB, no network). The behaviour test is tests/r46_levels_pg17.sql (disposable DB only).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('supabase/candidates/r46_levels_candidate.sql'), code=sql.replace(/--.*$/gm,'');
const api=read('supabase/functions/campaign-api/index.ts');
test('candidate is guarded, transactional and never widens grants',()=>{
 assert.match(code,/R46_VERSION_DRIFT: R44 not applied/);
 assert.match(code,/md5\(pg_get_functiondef\('public\.gm_admin_campaign_record/);
 assert.match(code,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(code,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(code,/SECURITY DEFINER[\s\S]*gm_set_campaign_levels/);
 assert.match(code,/REVOKE ALL ON FUNCTION public\.gm_set_campaign_levels\(uuid,uuid,jsonb\) FROM PUBLIC,anon,authenticated/);
 assert.doesNotMatch(code,/cron\.|net\.http/);
});
test('a no-op write does not audit or republish (resource saving at scale)',()=>{
 const fn=code.slice(code.indexOf('CREATE FUNCTION public.gm_set_campaign_levels'));
 const noop=fn.indexOf("'changed',false"), audit=fn.indexOf('INSERT INTO public.audit_events'), snap=fn.indexOf('gm_public_snapshot_jobs');
 assert.ok(noop>0&&noop<audit&&noop<snap);
});
test('edge action: owner from the session, bounded input, mapped errors, bounded ACK',()=>{
 const a=api.slice(api.indexOf("b.action==='admin-set-levels'"),api.indexOf("b.action==='admin-set-search'"));
 assert.match(a,/p_owner:user\.id/);
 assert.match(a,/levels\.length>=2&&levels\.length<=8/);
 assert.match(a,/JSON\.stringify\(levels\)\.length<=1200/);
 assert.match(a,/'22023'[\s\S]*400[\s\S]*'42501'[\s\S]*403/);
 assert.match(a,/Invalid levels acknowledgment/);
});
