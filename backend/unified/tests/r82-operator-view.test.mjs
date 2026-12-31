import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveCapabilities,routeAllowed} from '../integration/feature-policy.mjs';
const src=readFileSync(new URL('../supabase/functions/campaign-workspace/index.ts',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/candidates/r82_operator_view_candidate.sql',import.meta.url),'utf8');
test('R82 routes live under control- (aal2 checked before any control action)', ()=>{
 const gate=src.indexOf("if((second&&claims.aal!=='aal2'&&action!=='emergency-set')||claims.sub!==actor)return fail('MFA_REQUIRED',403);");
 assert.ok(gate>0);
 for(const r of ["action==='raffle-waiting'","action==='campaign-view'"]){const i=src.indexOf(r);assert.ok(i>gate,r);}
});
test('R82 campaign view needs a campaign id and a 5..300 character reason without control characters', ()=>{
 const i=src.indexOf("action==='campaign-view'");const block=src.slice(i,i+500);
 assert.match(block,/!uuid\(c\)/);assert.match(block,/reason\.trim\(\)\.length<5/);assert.match(block,/reason\.length>300/);assert.match(block,/u0000-\\u001f/);
});
test('R82 raffle inbox follows the raffle-draws switch on the client and on the server', ()=>{
 assert.equal(routeAllowed(resolveCapabilities({}),'control',['raffle-waiting',{}]),false);
 assert.equal(routeAllowed(resolveCapabilities({raffleDraws:true}),'control',['raffle-waiting',{}]),true);
 const i=src.indexOf("action==='raffle-waiting'");assert.match(src.slice(i,i+200),/GIVEMITZ_ENABLE_RAFFLE_DRAWS/);
});
test('R82 SQL: service role only, audited view, no participant names', ()=>{
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.gm_r82_operator_view\(uuid,uuid,text\) FROM PUBLIC,anon,authenticated/);
 assert.match(sql,/INSERT INTO public\.gm_operator_audit\(actor_id,action,metadata\)/);
 assert.doesNotMatch(sql,/alias/);assert.doesNotMatch(sql,/email/);
});

test('the emergency switch is the only control route that opens without a second factor',()=>{
 assert.equal(src.match(/claims\.aal/g).length,1);
 assert.equal(src.match(/action!=='[^']+'\)\|\|claims\.sub/g).join(),"action!=='emergency-set')||claims.sub");
 assert.match(src,/rpc\('gm_r122_emergency_set',\{p_actor:actor,/); // the operator row is still checked, with the signed-in user
});
