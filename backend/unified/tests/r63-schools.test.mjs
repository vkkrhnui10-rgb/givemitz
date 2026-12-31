// R63 schools / remote learning: static candidate checks + campaign-api route behaviour (no DB, no network).
// DB behaviour: tests/r63_schools_remote_learning_pg17.sql (rolled back).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as schools from '../supabase/functions/_shared/schools.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const r63=read('supabase/candidates/r63_schools_remote_learning_candidate.sql').replace(/--.*$/gm,'');
const fn=name=>{const i=r63.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`));assert.ok(i>=0,name);return r63.slice(i,r63.indexOf('$f$;',i));};
const U=n=>`c6300000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const sha=s=>createHash('sha256').update(s).digest('hex');

test('R63 is guarded, transactional, never grants to browsers, no cron or network, verified at the end',()=>{
 assert.match(r63,/R63_VERSION_DRIFT/);
 assert.ok(r63.includes('e1e36955a3c65d1aa5c976bbe5243f99'),'gm_adjust_score md5 guard');
 assert.match(r63,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(r63,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(r63,/cron\.|net\.http|pg_cron|zoom/i);
 assert.match(r63,/\$verify\$/);
 assert.doesNotMatch(r63,/CREATE OR REPLACE FUNCTION public\.gm_approve\b/,'gm_approve is not redefined');
});
test('R63 one scoring engine: marks approve through gm_approve, bonus and undo only through gm_adjust_score',()=>{
 assert.doesNotMatch(r63,/CREATE TABLE public\.\w*(score|points|wallet|ledger)/i);
 assert.doesNotMatch(r63,/INSERT INTO public\.(score_ledger|gm_score_adjustments|impact_ledger|reward_ledger)/);
 assert.match(fn('gm_r63_mark_core'),/PERFORM public\.gm_approve\(p_actor,sid\)/);
 assert.match(fn('gm_r63_adjust'),/public\.gm_adjust_score\(p_actor,p_campaign,p_run,p_profile,p_request,p_delta,p_reason\)/);
 assert.match(fn('gm_r63_adjust'),/set_config\('givemitz\.r63_delegate','',true\)/,'delegation reset after the call');
 // the only change to gm_adjust_score: owner OR an in-transaction delegation re-checked against the R63 scope
 assert.match(r63,/AND \(o\.owner_id=p_owner OR public\.gm_r63_adjust_delegated\(p_owner,p_campaign,p_profile\)\)/);
 assert.match(fn('gm_r63_adjust_delegated'),/gm_r63_scope\(p_actor,p_campaign,need\)/);
 // idempotent per task / student / day
 assert.match(fn('gm_r63_mark_core'),/gm_r63_uuid\('gm:r63:mark:'\|\|p_mission\|\|':'\|\|p_profile\|\|':'\|\|p_day\)/);
 assert.match(r63,/UNIQUE\(mission_id,profile_id,day\)/);
});
test('R63 minimal data: no PII column, roster refuses extra fields, names refuse ID/phone digits and e-mails',()=>{
 assert.doesNotMatch(r63.replace(/\$verify\$[\s\S]*\$verify\$/,''),/\b\w*(email|phone|mobile|address|birth|passport|id_number)\w*\s+(text|varchar|date)/i);
 assert.match(fn('gm_r63_admin'),/k2 NOT IN \('class','name','key'\)/);
 assert.match(fn('gm_r63_clean'),/\[0-9\]\{5,\}/);
 assert.match(fn('gm_r63_erase'),/DELETE FROM public\.gm_profile_recovery/);
 assert.match(fn('gm_r63_erase'),/state='DELETING'/);
});
test('R63 input validation (route layer) mirrors the database',()=>{
 const bad=(f)=>assert.throws(f,e=>e.schoolInput===true);
 assert.deepEqual(schools.adminArgs('import',{request_id:U(1),rows:[{class:' א1 ',name:'נועה  כהן'}]}),{request_id:U(1),rows:[{class:'א1',name:'נועה כהן'}]});
 bad(()=>schools.adminArgs('import',{request_id:U(1),rows:[{class:'א1',name:'נועה',phone:'0521234567'}]}));
 bad(()=>schools.adminArgs('import',{request_id:U(1),rows:[{class:'א1',name:'נועה 123456789'}]}));
 bad(()=>schools.adminArgs('import',{request_id:U(1),rows:[{class:'א1',name:'x@y.z'}]}));
 bad(()=>schools.adminArgs('import',{rows:[{class:'א1',name:'נועה'}]}),'request id required unless dry run');
 assert.equal(schools.adminArgs('import',{dry_run:true,rows:[{class:'א1',name:'נועה'}]}).dry_run,true);
 bad(()=>schools.adminArgs('import',{request_id:U(1),rows:Array.from({length:2001},()=>({class:'א',name:'ב'}))}));
 bad(()=>schools.adminArgs('task-mode',{mission_id:U(2),mode:'teacher',window_start:'08:00',window_end:'09:00'}));
 bad(()=>schools.adminArgs('task-mode',{mission_id:U(2),mode:'self',window_start:'09:00',window_end:'08:00'}));
 assert.deepEqual(schools.adminArgs('task-mode',{mission_id:U(2),mode:'both',window_start:'08:00',window_end:'09:30'}),{mission_id:U(2),mode:'both',window_start:'08:00',window_end:'09:30'});
 bad(()=>schools.teacherArgs('bonus',{profile_id:U(3),request_id:U(4),points:0,reason:'יופי'}));
 bad(()=>schools.teacherArgs('bonus',{profile_id:U(3),request_id:U(4),points:3,reason:'<b>'}));
 bad(()=>schools.teacherArgs('mark',{items:[]}));
 bad(()=>schools.adminArgs('settings',{bonus_student_daily:0,bonus_teacher_daily:5,undo_minutes:5}));
 bad(()=>schools.adminArgs('drop-table',{}));
});
function ctx(handler){
 const calls=[];
 return {calls,ctx:{rpc:async(n,a)=>{calls.push([n,a]);return handler(n,a);},tokenHash:async s=>sha(s),verifyHuman:async()=>{calls.push(['human']);},
  derive:async(p,k)=>sha(p+':'+k),respond:(d,status)=>({status,body:d})}};
}
test('teacher routes: scope from the verified user, answers rebuilt from allowlists, errors mapped',async()=>{
 const {calls,ctx:c}=ctx(n=>({data:{day:'2026-12-11',results:[{mission_id:U(2),profile_id:U(3),state:'MARKED',secret:'x'}]}}));
 const res=await schools.adminSchoolRoute({action:'school-teacher',campaign_id:U(1),op:'mark',args:{items:[{mission_id:U(2),profile_id:U(3),extra:1}]}},U(9),c);
 assert.equal(res.status,200);
 assert.deepEqual(res.body,{day:'2026-12-11',results:[{mission_id:U(2),profile_id:U(3),state:'MARKED'}]});
 assert.deepEqual(calls[0],['gm_r63_teacher',{p_actor:U(9),p_campaign:U(1),p_action:'mark',p_args:{items:[{mission_id:U(2),profile_id:U(3)}]}}]);
 const lock=ctx(()=>({error:{code:'PGRST202'}}));
 assert.equal((await schools.adminSchoolRoute({action:'school-stats',campaign_id:U(1)},U(9),lock.ctx)).body.code,'MODULE_LOCKED');
 const cap=ctx(()=>({error:{code:'23514',message:'GIVEMITZ_BONUS_STUDENT_CAP'}}));
 const r2=await schools.adminSchoolRoute({action:'school-teacher',campaign_id:U(1),op:'bonus',args:{profile_id:U(3),request_id:U(4),points:3,reason:'עזר'}},U(9),cap.ctx);
 assert.deepEqual([r2.status,r2.body.code],[409,'BONUS_STUDENT_CAP']);
 const forb=ctx(()=>({error:{code:'42501',message:'Forbidden'}}));
 assert.equal((await schools.adminSchoolRoute({action:'school-teacher',campaign_id:U(1),op:'roster',args:{}},U(9),forb.ctx)).status,403);
 const inv=ctx(()=>{throw new Error('no db call expected');});
 assert.equal((await schools.adminSchoolRoute({action:'school-admin',campaign_id:'x',op:'state'},U(9),inv.ctx)).status,400);
 assert.equal((await schools.adminSchoolRoute({action:'school-admin',campaign_id:U(1),op:'nope'},U(9),inv.ctx)).status,400);
 assert.equal(await schools.adminSchoolRoute({action:'admin-box-list'},U(9),inv.ctx),null);
 const boom=ctx(()=>({error:{code:'57014',message:'timeout'}}));
 await assert.rejects(()=>schools.adminSchoolRoute({action:'school-stats',campaign_id:U(1)},U(9),boom.ctx),'a real fault stays a 5xx (uncertain write)');
});
test('a corrected name goes to its own function (R129), and a bad one never reaches the database',async()=>{
 const {calls,ctx:c}=ctx(()=>({data:{profile_id:U(3),alias:'דנה לוי',unchanged:false,x:1}}));
 const r=await schools.adminSchoolRoute({action:'school-admin',campaign_id:U(1),op:'rename',args:{profile_id:U(3),name:' דנה  לוי '}},U(9),c);
 assert.deepEqual(r.body,{profile_id:U(3),alias:'דנה לוי'});
 assert.deepEqual(calls,[['gm_r129_rename',{p_actor:U(9),p_campaign:U(1),p_profile:U(3),p_name:'דנה לוי'}]]);
 for(const name of ['','x'.repeat(51),5])assert.equal((await schools.adminSchoolRoute({action:'school-admin',campaign_id:U(1),op:'rename',args:{profile_id:U(3),name}},U(9),c)).status,400);
 assert.equal((await schools.adminSchoolRoute({action:'school-teacher',campaign_id:U(1),op:'rename',args:{profile_id:U(3),name:'א'}},U(9),c)).status,400);
 assert.equal(calls.length,1);
});
test('roster answer: only allowlisted fields leave (no credential, no hash, no other class data)',()=>{
 const v=schools.rosterView({day:'2026-12-11',run_id:U(5),scope:{role:'teacher',group_id:U(6),can_mark:true,can_bonus:true,manage:false},settings:{bonus_student_daily:10,bonus_teacher_daily:100,undo_minutes:15},
  classes:[{id:U(6),name:'א1'}],group_id:U(6),tasks:[{id:U(2),title:'זום',mode:'teacher',points:5,open:true,window_start:null,window_end:null}],
  students:[{id:U(3),alias:'נועה',group_id:U(6),claimed:true,card_issued:false,bonus_today:2,token_hash:'secret',marks:[{mission_id:U(2),marked_at:'2026-12-11T08:00:00Z',source:'teacher',undo_until:'2026-12-11T08:15:00Z'}]}],my_bonus_today:2});
 assert.equal(JSON.stringify(v).includes('secret'),false);
 assert.deepEqual(Object.keys(v.students[0]).sort(),['alias','bonus_today','card_issued','claimed','group_id','id','marks']);
});
test('class-code claim: Turnstile first, secrets derived server-side, only hashes reach the database',async()=>{
 const {calls,ctx:c}=ctx(n=>n==='gm_r63_class_claim'?{data:{profile_id:U(3),run_id:U(5),alias:'נועה',group_id:U(6),replayed:false}}:{data:{group_id:U(6),group_name:'א1',students:[{id:U(3),alias:'נועה',x:1}]}});
 const list=await schools.participantSchoolRoute({action:'participant-school-class',campaign_id:U(1),class_code:'abcd-2345'},c);
 assert.deepEqual(list.body,{group_id:U(6),group_name:'א1',students:[{id:U(3),alias:'נועה'}]});
 assert.equal(calls[0][1].p_code_hash,sha('givemitz:r63:class:ABCD2345'));
 const key='ab'.repeat(32);
 const res=await schools.participantSchoolRoute({action:'participant-school-claim',campaign_id:U(1),class_code:'ABCD2345',profile_id:U(3),claim_key:key,challenge:'x'.repeat(20)},c);
 assert.equal(res.status,201);
 assert.deepEqual(calls[1],['human']);
 const args=calls[2][1];
 assert.equal(args.p_credential_hash,sha(sha('session:'+key)));
 assert.equal(args.p_recovery_hash,sha(sha('recovery:'+key)));
 assert.equal(JSON.stringify(args).includes(key),false,'the raw claim key never reaches the database');
 assert.equal(res.body.device_token,sha('session:'+key));
 assert.equal(res.body.recovery_key,`${U(3)}.${sha('recovery:'+key)}`);
 const bad=await schools.participantSchoolRoute({action:'participant-school-class',campaign_id:U(1),class_code:'ab'},c);
 assert.equal(bad.status,400);
 const dup=ctx(()=>({error:{code:'23505',message:'GIVEMITZ_ALREADY_CLAIMED'}}));
 assert.equal((await schools.participantSchoolRoute({action:'participant-school-claim',campaign_id:U(1),class_code:'ABCD2345',profile_id:U(3),claim_key:key,challenge:'x'.repeat(20)},dup.ctx)).body.code,'ALREADY_CLAIMED');
});
test('campaign-api registers the routes behind the right boundary',()=>{
 const idx=read('supabase/functions/campaign-api/index.ts');
 const auth=idx.indexOf('const user=await callerUser(req);');
 const pub=idx.indexOf("b.action.startsWith('participant-school-')");
 const adm=idx.indexOf("b.action.startsWith('school-')");
 assert.ok(pub>0&&pub<auth,'public claim before the Auth boundary');
 assert.ok(adm>auth,'organiser/teacher routes after the Auth boundary');
 assert.match(idx,/enrollmentDerivedSecret\(p,'r63-claim:'\+k\)/,'claim secrets in their own derivation domain');
});
