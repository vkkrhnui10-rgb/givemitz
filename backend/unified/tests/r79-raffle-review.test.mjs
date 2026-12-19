import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {raffleReview} from '../supabase/functions/campaign-workspace/raffle-review.mjs';
import {resolveCapabilities,routeAllowed} from '../integration/feature-policy.mjs';
const C='00000000-0000-4000-8000-000000000079',H='a'.repeat(64);
const base={campaign_id:C,status:'DRAFT',timezone:'Asia/Jerusalem',has_run:false,private_progress:true,rules_text:null,rules_sha256:null,approval:null,daily:null,final:null};
test('R79 review: empty state passes through', ()=>{assert.deepEqual(raffleReview(base,C),{...base});});
test('R79 review: approved plans are validated and copied by allowlist', ()=>{
 const r=raffleReview({...base,rules_text:'x'.repeat(50),rules_sha256:H,approval:{prize_name:'אופניים',terms_sha256:H,approved_at:'2026-12-19T00:00:00Z',approved_by:'secret'},daily:{'2027-01-03':['שובר ספרים']},final:['אופניים','קסדה'],extra:'no'},C);
 assert.equal(r.approval.approved_by,undefined);assert.equal(r.extra,undefined);assert.deepEqual(r.final,['אופניים','קסדה']);
});
test('R79 review: refuses another campaign, plans without approval, broken hashes', ()=>{
 assert.throws(()=>raffleReview({...base,campaign_id:'00000000-0000-4000-8000-000000000001'},C));
 assert.throws(()=>raffleReview({...base,final:['אופניים','קסדה']},C));
 assert.throws(()=>raffleReview({...base,rules_text:'abc',rules_sha256:null},C));
 assert.throws(()=>raffleReview({...base,final:['רק אחד']},C));
});
test('R79 routes stay closed unless raffle draws are accepted', ()=>{
 const off=resolveCapabilities({}),on=resolveCapabilities({raffleDraws:true});
 assert.equal(routeAllowed(off,'workspace',['raffle-review',{}]),false);
 assert.equal(routeAllowed(off,'control',['raffle-review',{}]),false);
 assert.equal(routeAllowed(on,'workspace',['raffle-review',{}]),true);
 assert.equal(routeAllowed(on,'control',['raffle-review',{}]),true);
});
test('R79 workspace route is behind the raffle server flag and reads only', ()=>{
 const s=readFileSync(new URL('../supabase/functions/campaign-workspace/index.ts',import.meta.url),'utf8');
 assert.equal((s.match(/gm_r79_raffle_review/g)||[]).length,2);
 for(const m of s.matchAll(/action==='raffle-review'\)\{[\s\S]{0,200}/g))assert.match(m[0],/GIVEMITZ_ENABLE_RAFFLE_DRAWS/);
});
