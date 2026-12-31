import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveCapabilities,routeAllowed} from '../integration/feature-policy.mjs';
const src=readFileSync(new URL('../supabase/functions/campaign-workspace/index.ts',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/candidates/r84_kind_defaults_candidate.sql',import.meta.url),'utf8');
test('R84 operator routes are under control- (after the aal2 gate); the owner read is campaign scoped', ()=>{
 const gate=src.indexOf("if((second&&claims.aal!=='aal2'&&action!=='emergency-set')||claims.sub!==actor)return fail('MFA_REQUIRED',403);");
 assert.ok(gate>0);
 for(const r of ["action==='kind-defaults'","action==='kind-defaults-set'"]){assert.ok(src.indexOf(r)>gate,r);}
 assert.match(src,/b\.action==='kind-defaults'\)return reply\(await rpc\('gm_r84_kind_defaults_for',args\)\)/);
});
test('R84 set validates kind, at most 6 ids, id shape and reason before the database', ()=>{
 const i=src.indexOf("action==='kind-defaults-set'");const block=src.slice(i,i+700);
 assert.match(block,/b\.addons\.length>6/);assert.match(block,/\[a-z-\]\{2,20\}/);assert.match(block,/b\.reason\.length>300/);
});
test('R84 routes are allowed by the client policy without extra switches', ()=>{
 const c=resolveCapabilities({});
 assert.equal(routeAllowed(c,'control',['kind-defaults',{}]),true);
 assert.equal(routeAllowed(c,'control',['kind-defaults-set',{}]),true);
});
test('R84 SQL: service role only, audited, trigger copies at creation, existing campaigns untouched', ()=>{
 assert.match(sql,/REVOKE ALL ON FUNCTION[\s\S]*gm_r84_kind_defaults_set\(uuid,text,text\[\],text\) FROM PUBLIC,anon,authenticated/);
 assert.match(sql,/INSERT INTO public\.gm_operator_audit\(actor_id,action,metadata\)/);
 assert.match(sql,/BEFORE INSERT ON public\.campaigns/);
 assert.doesNotMatch(sql,/UPDATE public\.campaigns/);
});
