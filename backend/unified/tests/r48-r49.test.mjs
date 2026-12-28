// R48 (private personal goal) + R49 (double hour) static checks. No DB, no network.
// Behaviour: tests/r48_personal_goal_pg17.sql (rolled back) and tests/r49_double_hour_pg17.sql (throwaway DB only).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const strip=s=>s.replace(/--.*$/gm,'');
const r48=strip(read('supabase/candidates/r48_personal_goal_candidate.sql'));
const r49=strip(read('supabase/candidates/r49_double_hour_candidate.sql'));
const api=read('supabase/functions/campaign-api/index.ts');
const action=(name,next)=>api.slice(api.indexOf(`b.action==='${name}'`),api.indexOf(next,api.indexOf(`b.action==='${name}'`)+10));
for(const [n,code] of [['R48',r48],['R49',r49]])test(`${n} is guarded, transactional and never widens grants`,()=>{
 assert.match(code,new RegExp(`${n}_VERSION_DRIFT`));
 assert.match(code,/md5\(pg_get_functiondef\('public\.gm_public_snapshot_payload_v2/);
 assert.match(code,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(code,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(code,/cron\.|net\.http/);
});
test('R48: the goal table is private and the snapshot never reads it',()=>{
 assert.match(r48,/REVOKE ALL ON public\.gm_personal_goals FROM PUBLIC,anon,authenticated,service_role/);
 assert.match(r48,/ENABLE ROW LEVEL SECURITY/);
 const snap=r48.slice(r48.indexOf('CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload_v2'));
 assert.doesNotMatch(snap.slice(0,snap.indexOf('$function$;')),/gm_personal_goals/);
 const owner=r48.slice(r48.indexOf('CREATE OR REPLACE FUNCTION public.gm_admin_campaign_record'));
 assert.doesNotMatch(owner.slice(0,owner.indexOf('$function$;')),/gm_personal_goals/);
});
test('R48: a no-op goal or switch write changes nothing',()=>{
 const g=r48.slice(r48.indexOf('CREATE FUNCTION public.gm_set_personal_goal'));
 assert.ok(g.indexOf("'changed',false")<g.indexOf('INSERT INTO public.gm_personal_goals'));
 const s=r48.slice(r48.indexOf('CREATE FUNCTION public.gm_set_campaign_personal_goal'));
 assert.ok(s.indexOf("'changed',false")<s.indexOf('INSERT INTO public.audit_events'));
});
test('R49: reuses R33 (one scoring engine), owner only, bounded',()=>{
 assert.match(r49,/gm_s46_actor_allowed\(p_actor\)/);
 assert.match(r49,/gm_s42_owner\(p_actor,p_campaign\)/);
 assert.doesNotMatch(r49,/CREATE (OR REPLACE )?(FUNCTION public\.gm_r33_apply_bonus|TRIGGER)/);
 const fn=r49.slice(r49.indexOf('CREATE FUNCTION public.gm_r49_double_hour'),r49.indexOf('CREATE OR REPLACE FUNCTION public.gm_public_snapshot_payload_v2'));
 assert.doesNotMatch(fn,/score_ledger/);
 assert.match(r49,/interval '1 hour'/);
 assert.match(r49,/jsonb_array_length\(ws\)>=5/);
});
test('edge: participant goal uses the profile credential only; bounded input; mapped errors',()=>{
 const a=action('participant-set-goal','// Everything below');
 assert.match(a,/tokenHash\(token\)/);
 assert.doesNotMatch(a,/callerUser|user\.id/);
 assert.match(a,/goal<=1_000_000/);
 assert.match(a,/'23514'\)return respond\(\{error:'Personal goal is off'\},409/);
 assert.ok(api.indexOf("b.action==='participant-set-goal'")<api.indexOf('const user=await callerUser(req)'));
});
test('edge: organizer actions take the owner from the session',()=>{
 for(const n of ['admin-set-personal-goal','admin-double-hour']){
  const a=action(n,"b.action==='admin-set-search'");
  assert.match(a,/user\.id/);
  assert.ok(api.indexOf(`b.action==='${n}'`)>api.indexOf('const user=await callerUser(req)'));
 }
 assert.match(action('admin-double-hour',"b.action==='admin-set-search'"),/\['read','start','stop'\]\.includes/);
});

// R50: 30-day activation window after payment.
const r50=strip(read('supabase/candidates/r50_paid_activation_window_candidate.sql'));
const grow=read('supabase/functions/grow-make-billing/index.ts');
test('R50 is guarded, transactional and never widens grants',()=>{
 assert.match(r50,/R50_VERSION_DRIFT/);
 assert.match(r50,/md5\(pg_get_functiondef\('public\.gm_apply_verified_order/);
 assert.match(r50,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(r50,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(r50,/CREATE (OR REPLACE )?FUNCTION public\.gm_apply_verified_order/);
});
test('R50: the webhook settles instead of activating; only a running paid period is applied at once',()=>{
 const hook=grow.slice(grow.indexOf("b.action==='verified-payment'"),grow.indexOf("if(!cors)return fail(403"));
 assert.match(hook,/await accept\(b\)/);
 assert.match(grow.slice(grow.indexOf('async function accept('),grow.indexOf('function linkParts')),/gm_settle_verified_order/);
 assert.doesNotMatch(grow,/rpc\('gm_apply_verified_order/);
 const fn=r50.slice(r50.indexOf('CREATE FUNCTION public.gm_settle_verified_order'));
 assert.match(fn,/entitlement_kind='PAID' AND r\.entitlement_deadline_at>clock_timestamp\(\)/);
 assert.match(fn,/'activated',false/);
 assert.match(fn,/interval '30 days'/);
});

// R51: late activation counts the paid 30 days from the end of the 30-day window.
const r51=strip(read('supabase/candidates/r51_late_paid_activation_candidate.sql'));
test('R51 is guarded on the exact paid redemption and keeps it service-role only',()=>{
 assert.match(r51,/R51_VERSION_DRIFT/);
 assert.match(r51,/37f11898af481da5a35f41e83da3bd40/);
 assert.match(r51,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(r51,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.match(r51,/REVOKE ALL ON FUNCTION public\.gm_apply_verified_order\(uuid,uuid,uuid\) FROM PUBLIC,anon,authenticated/);
});
test('R51 only changes a late activation with no running paid period',()=>{
 assert.match(r51,/if v_deadline=v_now\+interval '30 days' and v_now>v_order\.verified_at\+interval '30 days' then/);
 assert.match(r51,/v_deadline:=v_order\.verified_at\+interval '60 days'/);
 assert.match(r51,/'Paid activation period passed' using errcode='23514'/);
});
