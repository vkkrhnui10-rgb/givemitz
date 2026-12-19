// R73 tehillim, R74 wheel, R75 tickets: campaign-api routes (no DB, no network). DB behaviour: candidates/tests/r73_r76_test.sql.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as ex from '../supabase/functions/_shared/campaign-extras.mjs';
import {campaignApiRoute} from '../supabase/functions/_shared/abuse-guard.mjs';

const C='11111111-1111-4111-8111-111111111111',R='22222222-2222-4222-8222-222222222222',P='33333333-3333-4333-8333-333333333333',U='44444444-4444-4444-8444-444444444444',Q='55555555-5555-4555-8555-555555555555';
const TOKEN='a'.repeat(64);
const mk=(reply)=>{const calls=[];return {calls,ctx:{rpc:async(n,a)=>{calls.push([n,a]);return typeof reply==='function'?reply(n,a):reply;},tokenHash:async t=>'h'+t.slice(0,3),respond:(d,s)=>({d,s})}};};
const body=(action,extra={})=>({action,campaign_id:C,run_id:R,profile_id:P,device_token:TOKEN,...extra});
const COUNTS={enabled:true,mode:'both',round:2,books_done:1,read:40,reading:3,free:107};

test('participant: bad ids or token are refused before the database',async()=>{
  const {ctx,calls}=mk({data:COUNTS});
  for(const b of [body('participant-tehillim-state',{device_token:'x'}),body('participant-wheel-spin',{run_id:'nope'}),body('participant-tehillim-done',{chapter:151}),body('participant-tehillim-book',{chapters:[3,3]}),body('participant-tehillim-book',{chapters:[]})])
    assert.equal((await ex.participantExtrasRoute(b,ctx)).s,400,b.action);
  assert.equal(calls.length,0);
  assert.equal(await ex.participantExtrasRoute({action:'participant-box-open'},ctx),null,'not ours');
});

test('participant: the credential is hashed, never sent as is; answers are rebuilt from an allowlist',async()=>{
  const {ctx,calls}=mk({data:{...COUNTS,mine:17,my_pending:2,free_chapters:[1,2,999],secret:'x',holder:P}});
  const r=await ex.participantExtrasRoute(body('participant-tehillim-state'),ctx);
  assert.equal(r.s,200);
  assert.deepEqual(r.d,{...COUNTS,mine:17,my_pending:2,free_chapters:[1,2]});
  assert.equal(calls[0][0],'gm_r73_state');
  assert.equal(calls[0][1].p_credential_hash,'haaa');
  assert.ok(!JSON.stringify(calls[0][1]).includes(TOKEN));
});

test('tehillim claim / done / book map to the right functions and shapes',async()=>{
  let {ctx,calls}=mk({data:{state:'claimed',chapter:23,round:2}});
  assert.deepEqual((await ex.participantExtrasRoute(body('participant-tehillim-claim'),ctx)).d,{state:'claimed',chapter:23,round:2});
  ({ctx,calls}=mk({data:{...COUNTS,counted:true,book_completed:false}}));
  const d=await ex.participantExtrasRoute(body('participant-tehillim-done',{chapter:23}),ctx);
  assert.deepEqual(d.d,{...COUNTS,counted:true,book_completed:false});
  assert.equal(calls[0][1].p_chapter,23);
  ({ctx,calls}=mk({data:{...COUNTS,request_id:Q,pending:3}}));
  const b=await ex.participantExtrasRoute(body('participant-tehillim-book',{chapters:[9,1,5]}),ctx);
  assert.deepEqual(calls[0][1].p_chapters,[1,5,9]);
  assert.equal(b.d.pending,3);
  ({ctx}=mk({data:{state:'off'}}));
  assert.deepEqual((await ex.participantExtrasRoute(body('participant-tehillim-done',{chapter:4}),ctx)).d,{enabled:false,counted:false,book_completed:false});
});

test('database errors become clear answers; missing migration = MODULE_LOCKED; anything else is thrown',async()=>{
  const cases=[['PGRST202',409,'MODULE_LOCKED'],['42501',403,'FORBIDDEN'],['40001',409,'TAKEN'],['P2601',409,'TOO_MANY_PENDING'],['23514',409,'OFF'],['P0002',404,'NOT_FOUND']];
  for(const [code,s,c] of cases){const {ctx}=mk({error:{code}});const r=await ex.participantExtrasRoute(body('participant-tehillim-book',{chapters:[1]}),ctx);assert.equal(r.s,s,code);assert.equal(r.d.code,c);}
  const {ctx}=mk({error:{code:'XX000',message:'boom'}});
  await assert.rejects(ex.participantExtrasRoute(body('participant-wheel-spin'),ctx));
});

test('wheel: spin result and state; slices validated like the database',async()=>{
  const {ctx}=mk({data:{slice:3,label:'15 נקודות',points:15,again:false,extra:1}});
  assert.deepEqual((await ex.participantExtrasRoute(body('participant-wheel-spin'),ctx)).d,{slice:3,label:'15 נקודות',points:15,again:false});
  assert.equal(ex.wheelInput({enabled:true,slices:[{label:'a',points:5}]}),null,'one slice');
  assert.equal(ex.wheelInput({enabled:true,slices:[{label:'<b>',points:5},{label:'x',points:1}]}),null,'markup');
  assert.equal(ex.wheelInput({enabled:true,slices:[{label:'a',points:101},{label:'x',points:1}]}),null,'too many points');
  assert.equal(ex.wheelInput({enabled:true,slices:[{label:'123456789012345',points:1},{label:'x',points:1}]}),null,'15 characters');
  assert.deepEqual(ex.wheelInput({enabled:false,slices:[{label:' a ',points:0},{label:'b',points:100}]}),{enabled:false,slices:[{label:'a',points:0},{label:'b',points:100}]});
  assert.deepEqual(ex.wheelState({enabled:false,slices:[]}),{enabled:false});
});

test('tickets (R78): three sources, chance clamped, owner table keeps names and counts only',async()=>{
  const mine={daily:1,tasks:3,manager:5,total:9,counts_in_final:true,final_tickets:9,final_pool:20,chance_pct:45,grants:[{tickets:5,reason:'עזרה',at:'2026-12-19T10:00:00Z',extra:1}]};
  const v=ex.ticketsMine(mine);
  assert.deepEqual(v.grants,[{tickets:5,reason:'עזרה',at:'2026-12-19T10:00:00Z'}]);
  assert.equal(v.chance_pct,45);
  assert.equal(ex.ticketsMine({...mine,chance_pct:150}).chance_pct,100);
  assert.throws(()=>ex.ticketsMine({...mine,total:-1}));
  assert.throws(()=>ex.ticketsMine({...mine,counts_in_final:'yes'}));
  const row={profile_id:P,name:'נועה',daily:1,tasks:2,manager:3,total:6};
  const t=ex.ticketTable({people:2,tickets:8,counts_in_final:false,rows:[row,{...row,name:'<b>x</b>'},{name:'איתי',total:2}]});
  assert.deepEqual(t.rows,[row]);
  assert.equal(t.counts_in_final,false);
});

test('manager grant (R78): inputs checked first, database errors mapped, answer rebuilt',async()=>{
  const ok={action:'admin-tickets-grant',campaign_id:C,run_id:R,profile_id:P,request_id:Q,tickets:5,reason:'  עזרה באירוע  '};
  const {ctx,calls}=mk({data:{tickets:5,manual_total:5,already_granted:false,secret:'x'}});
  const g=await ex.adminExtrasRoute(ok,U,ctx);
  assert.equal(g.s,200);
  assert.deepEqual(g.d,{tickets:5,manual_total:5,already_granted:false});
  assert.deepEqual(calls[0],['gm_r78_grant',{p_actor:U,p_campaign:C,p_run:R,p_profile:P,p_tickets:5,p_reason:'עזרה באירוע',p_request:Q}]);
  for(const bad of [{tickets:0},{tickets:101},{tickets:1.5},{tickets:'5'},{reason:'   '},{reason:'<b>'},{reason:'א'.repeat(121)},{profile_id:'nope'},{request_id:undefined},{run_id:undefined}])
    assert.equal((await ex.adminExtrasRoute({...ok,...bad},U,ctx)).s,400,JSON.stringify(bad));
  assert.equal(calls.length,1,'bad input never reaches the database');
  for(const [code,status,body] of [['42501',403,'FORBIDDEN'],['P2602',409,'GRANT_LIMIT'],['23505',409,'REQUEST_REUSED'],['55000',409,'RUN_CLOSED'],['PGRST202',409,'MODULE_LOCKED']]){
    const {ctx:c2}=mk({error:{code}});
    const r=await ex.adminExtrasRoute(ok,U,c2);
    assert.equal(r.s,status,code);assert.equal(r.d.code,body,code);
  }
});

test('owner routes: the role is the database\'s decision; inputs checked first',async()=>{
  const {ctx,calls}=mk({data:{configured:true,...COUNTS,pending:[{id:Q,name:'נועה',chapters:[1,2],at:'2026-12-15T10:00:00Z',profile_id:P}]}});
  const g=await ex.adminExtrasRoute({action:'admin-tehillim-get',campaign_id:C},U,ctx);
  assert.equal(g.s,200);
  assert.deepEqual(g.d.pending,[{id:Q,name:'נועה',chapters:[1,2],at:'2026-12-15T10:00:00Z'}]);
  assert.deepEqual(calls[0],['gm_r73_get',{p_user:U,p_campaign:C}]);
  assert.equal((await ex.adminExtrasRoute({action:'admin-tehillim-save',campaign_id:C,tehillim:{enabled:true,mode:'all'}},U,ctx)).s,400);
  assert.equal((await ex.adminExtrasRoute({action:'admin-tehillim-decide',campaign_id:C,request_id:Q,approve:'yes'},U,ctx)).s,400);
  assert.equal((await ex.adminExtrasRoute({action:'admin-tickets',campaign_id:C},U,ctx)).s,400);
  assert.equal((await ex.adminExtrasRoute({action:'admin-wheel-get',campaign_id:C},'not-a-user',ctx)).s,400);
  const {ctx:c2}=mk({error:{code:'42501'}});
  assert.equal((await ex.adminExtrasRoute({action:'admin-tehillim-decide',campaign_id:C,request_id:Q,approve:true},U,c2)).s,403);
});

test('public counter: no names, no chapters',async()=>{
  const {ctx,calls}=mk({data:{...COUNTS,holder:P}});
  const r=await ex.publicExtrasRoute({action:'public-tehillim',campaign_id:C},ctx);
  assert.deepEqual(r.d,COUNTS);
  assert.deepEqual(calls[0],['gm_r73_public',{p_campaign:C}]);
});

test('table route calls the R78 function without a day',async()=>{
  const {ctx,calls}=mk({data:{people:0,tickets:0,counts_in_final:false,rows:[]}});
  assert.equal((await ex.adminExtrasRoute({action:'admin-tickets',campaign_id:C,run_id:R},U,ctx)).s,200);
  assert.deepEqual(calls[0],['gm_r78_ticket_table',{p_user:U,p_campaign:C,p_run:R,p_query:null}]);
  await ex.adminExtrasRoute({action:'admin-tickets',campaign_id:C,run_id:R,q:' דו '},U,ctx);
  assert.equal(calls[1][1].p_query,'דו');
  assert.equal((await ex.adminExtrasRoute({action:'admin-tickets',campaign_id:C,run_id:R,q:'א'.repeat(41)},U,ctx)).s,400);
  assert.equal((await ex.adminExtrasRoute({action:'admin-tickets',campaign_id:C,run_id:R,q:7},U,ctx)).s,400);
});

test('rate limits: writes are participant writes, reads are reads',()=>{
  for(const a of ['participant-tehillim-claim','participant-tehillim-done','participant-tehillim-book','participant-tehillim-release','participant-wheel-spin'])
    assert.deepEqual(campaignApiRoute({action:a,device_token:TOKEN}),{route:'pwrite',cred:TOKEN},a);
  assert.equal(campaignApiRoute({action:'participant-tickets'}).route,'read');
  assert.equal(campaignApiRoute({action:'public-tehillim'}).route,'read');
});

test('campaign-api registers the three routes (participant and public before sign-in, owner after)',()=>{
  const src=readFileSync(new URL('../supabase/functions/campaign-api/index.ts',import.meta.url),'utf8');
  const i=src.indexOf('participantExtrasRoute(b,'),a=src.indexOf('adminExtrasRoute(b,user.id'),auth=src.indexOf('const user=await callerUser(req);');
  assert.ok(i>0&&a>0&&auth>0);
  assert.ok(i<auth&&a>auth);
});
