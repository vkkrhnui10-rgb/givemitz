// ws-fixes (phase 2 review round 1, evidence p2_fixes_round3.md): Edge-side and static checks. Database behaviour:
// tests/p2_review_round1_pg17.sql (prints P2_REVIEW_R1_CLEAN), tests/r56_goal_totals_race.sh (real commits, 9 sessions).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publicMissions,hiddenTableAbsent} from '../supabase/functions/_shared/public-missions.mjs';
import {handleOpsAction} from '../supabase/functions/_shared/ops-routes.mjs';
import {aiDailyLimit} from '../supabase/functions/_shared/campaign-generator.mjs';

const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const strip=s=>s.replace(/--.*$/gm,'');
const r56=strip(read('supabase/candidates/r56_surprise_boxes_candidate.sql'));
const r57=strip(read('supabase/candidates/r57_templates_duplication_candidate.sql'));
const r58=strip(read('supabase/candidates/r58_automations_analytics_candidate.sql'));
const fn=(src,name)=>{const i=src.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`));assert.ok(i>=0,name);return src.slice(i,src.indexOf('$f$;',i));};
const U='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',C='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',S='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const M1='11111111-1111-4111-8111-111111111111',M2='22222222-2222-4222-8222-222222222222';

test('P2-R1-06 public-get never returns a hidden bonus task, and fails closed when it cannot tell',()=>{
 const ms=[{id:M1,title:'גלוי'},{id:M2,title:'סוד'}];
 assert.deepEqual(publicMissions(ms,[{mission_id:M2.toUpperCase()}],null).map(m=>m.id),[M1]);
 assert.deepEqual(publicMissions(ms,[],null).map(m=>m.id),[M1,M2]);
 assert.deepEqual(publicMissions(ms,null,{code:'PGRST205'}).map(m=>m.id),[M1,M2],'without R56 nothing is hidden');
 assert.ok(hiddenTableAbsent({code:'42P01'}));
 assert.throws(()=>publicMissions(ms,null,{code:'57014'}),/Hidden task list unavailable/);
 const api=read('supabase/functions/campaign-api/index.ts');
 const at=api.indexOf("if(b.action==='public-get')");
 const block=api.slice(at,api.indexOf('// Participant endpoints',at));
 assert.match(block,/api\.from\('gm_r56_hidden_missions'\)\.select\('mission_id'\)\.eq\('campaign_id',campaign\.id\)/);
 assert.match(block,/missions:publicMissions\(missions,hiddenRows,hiddenError\)/);
 assert.doesNotMatch(block,/\bmissions,groups/,'raw missions never reach the response');
});

test('P2-R1-02 one rule for boxes and automations: R58 levels read the R56 trigger points and skip derived payouts',()=>{
 const onp=fn(r58,'gm_r58_on_points');
 assert.match(onp,/v_after:=public\.gm_r56_trigger_points\(NEW\.run_id,NEW\.profile_id\)/);
 assert.match(onp,/v_at:=public\.gm_r56_level_at\(lv,ru\.lvl\)/);
 assert.match(onp,/gm_r56_derived_requests d WHERE d\.run_id=NEW\.run_id AND d\.request_id=NEW\.request_id\) THEN RETURN NULL/);
 assert.doesNotMatch(onp,/gm_effective_score_ledger/);
 assert.match(fn(r58,'gm_r58_act'),/INSERT INTO public\.gm_r56_derived_requests\(run_id,request_id,source\) VALUES\(r\.id,v_req,'automation'\)[^;]*;\s*res:=public\.gm_adjust_score/);
 assert.match(r58,/R58_VERSION_DRIFT: R56 trigger points missing/);
});

test('P2-R1-04 duplication: hidden tasks stay hidden, real boxes/automations/task rules copied as definitions only',()=>{
 const d=fn(r57,'gm_r57_duplicate_campaign');
 assert.match(d,/hidden_bonus_task_needs_boxes/);
 assert.match(d,/PERFORM public\.gm_r56_mission_hidden\(p_owner,n,mid,true\)/);
 assert.match(d,/public\.gm_r56_box_save\(p_owner,n,NULL,NULL,/);
 assert.match(d,/gm_r58_rule_save\(\$1,\$2,''pause'',\$3\)/,'copied automations are paused');
 assert.match(d,/gm_r59_save_mission_rules\(\$1,\$2,\$3,0,\$4\)/);
 assert.doesNotMatch(d,/INSERT INTO public\.gm_r56_box_(grants|codes)|INSERT INTO public\.gm_r58_(queue|runs)/,'never grants, codes, queue items or runs');
 assert.doesNotMatch(d,/'none_in_source'\}\]'::jsonb; END IF;\s*IF EXISTS\(SELECT 1 FROM public\.gm_studio_documents/,'no unconditional none_in_source');
 const p=fn(r57,'gm_r57_duplicate_preview');
 assert.match(p,/'automations',jsonb_build_object\('present',n_rules>0,'count',n_rules/);
 assert.match(p,/'mission_rules',jsonb_build_object\('present',n_mrules>0,'count',n_mrules\)/);
 assert.match(fn(r57,'gm_r57_campaign_blueprint'),/NOT EXISTS\(SELECT 1 FROM public\.gm_r56_hidden_missions h WHERE h\.mission_id=mm\.id\)/);
});

test('P2-R1-12 transfer: blocked while money is open; staff confirm/drop and past receipts go to the database as asked',async()=>{
 const b=fn(r58,'gm_r58_transfer_blocker');
 assert.match(b,/state='VERIFIED'\s*AND NOT EXISTS\(SELECT 1 FROM public\.gm_paid_redemptions pr WHERE pr\.order_id=po\.id\)/);
 assert.match(b,/gm_r60_payment_exceptions/);
 const t=fn(r58,'gm_r58_transfer');
 assert.equal((t.match(/v_block:=public\.gm_r58_transfer_blocker\(c\.id\)/g)||[]).length,2,'checked at start AND at accept');
 assert.match(t,/UPDATE public\.gm_campaign_staff SET active=false WHERE campaign_id=c\.id AND active;/);
 const calls=[];const c={userId:U,token:'x',rpc:async(n,a)=>{calls.push({n,a});return {data:a.p_op==='past-receipts'?{receipts:[]}:{campaign_id:C,user_id:S,decided:'confirmed'}}},respond:(d,s)=>({status:s,body:d})};
 assert.equal((await handleOpsAction({action:'ops-transfer',op:'staff-confirm',campaign_id:C,user_id:S},c)).status,200);
 assert.deepEqual(calls[0].a,{p_actor:U,p_op:'staff-confirm',p_args:{campaign_id:C,user_id:S}});
 assert.equal((await handleOpsAction({action:'ops-transfer',op:'staff-drop',campaign_id:C,user_id:'nope'},c)).status,400);
 assert.equal((await handleOpsAction({action:'ops-transfer',op:'past-receipts'},c)).status,200);
 assert.deepEqual(calls.at(-1).a,{p_actor:U,p_op:'past-receipts',p_args:{}});
});

test('P2-R1-13 AI draft daily limit: owner setting, bounded, default 20',()=>{
 assert.equal(aiDailyLimit({}),20);assert.equal(aiDailyLimit({GIVEMITZ_GENERATOR_AI_DAILY_LIMIT:'5'}),5);
 assert.equal(aiDailyLimit({GIVEMITZ_GENERATOR_AI_DAILY_LIMIT:'0'}),20);assert.equal(aiDailyLimit({GIVEMITZ_GENERATOR_AI_DAILY_LIMIT:'9999'}),20);
 assert.equal(aiDailyLimit({get:k=>k==='GIVEMITZ_GENERATOR_AI_DAILY_LIMIT'?'7':undefined}),7);
 assert.match(fn(r57,'gm_r57_ai_draft_take'),/ON CONFLICT \(user_id,day\) DO UPDATE SET uses=public\.gm_r57_ai_draft_uses\.uses\+1 WHERE public\.gm_r57_ai_draft_uses\.uses<v_lim/);
 assert.match(r56,/CREATE TABLE public\.gm_r56_derived_requests/);
});
