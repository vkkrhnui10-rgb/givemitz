// Structural regression checks only. PostgreSQL execution is a separate acceptance gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=(name)=>readFileSync(new URL('../../operations/'+name,import.meta.url),'utf8');
const scheduler=read('r15_scheduler_install_candidate.sql');
const repair=read('r15_network_acl_candidate.sql');
const activation=read('r15_scheduler_activation_template.sql');
const health=read('r15_health_readonly.sql');
test('network repair fails closed and verifies effective privileges, not ACL text',()=>{
 assert.match(repair,/BEGIN;/);assert.match(repair,/REVOKE USAGE ON SCHEMA net FROM PUBLIC,anon,authenticated/);
 assert.match(repair,/REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA net FROM PUBLIC,anon,authenticated/);
 assert.match(repair,/REVOKE ALL ON ALL TABLES IN SCHEMA net/);assert.match(repair,/has_function_privilege\(role_name,p\.oid,'EXECUTE'\)/);assert.match(repair,/R15_NETWORK_ACL_INHERITANCE_REVIEW/);assert.match(repair,/COMMIT;/);
});
test('scheduler refuses uncorrected ACL and installs inactive cron',()=>{
 assert.match(scheduler,/R15_NETWORK_ACL_REQUIRED/);assert.match(scheduler,/SECURITY INVOKER SET search_path=''/);assert.match(scheduler,/current_user <> 'postgres'/);
 assert.match(scheduler,/cron\.alter_job\(jid,active:=false\)/);assert.doesNotMatch(scheduler,/active\s*:=\s*true/i);
});
test('scheduler checks lease and authoritative work conditions including manual score adjustment',()=>{
 for(const token of ['gm_effective_score_ledger','public.participations','public.audit_events',"interval '15 minutes'","interval '5 minutes'","interval '3 days'",'j.published_at IS NULL','j.revocation_completed_at IS NULL','j.leased_until<t'])assert.ok(scheduler.includes(token),token);
 assert.match(scheduler,/pg_try_advisory_xact_lock/);assert.match(scheduler,/LEFT JOIN net\._http_response/);assert.match(scheduler,/interval '3 minutes'/);
});
test('fixed HTTPS endpoint, Vault only, activation commented, health does not read payload',()=>{
 assert.match(scheduler,/url:='https:\/\/npzqmbtnmmdonupjpvlz\.supabase\.co\/functions\/v1\/snapshot-publisher'/);assert.match(scheduler,/SELECT decrypted_secret INTO STRICT secret FROM vault\.decrypted_secrets/);assert.match(scheduler,/dispatch_log\(request_id\) VALUES\(request\)/);
 assert.doesNotMatch(activation.split('\n').filter(x=>!x.startsWith('--')).join('\n'),/cron\.alter_job/);
 assert.doesNotMatch(health,/r\.content\b|r\.headers\b|decrypted_secret\b/);
});
