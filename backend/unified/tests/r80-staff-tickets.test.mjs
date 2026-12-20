import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as ex from '../supabase/functions/_shared/campaign-extras.mjs';
const C='00000000-0000-4000-8000-0000000000c1',R='00000000-0000-4000-8000-0000000000d1',P='00000000-0000-4000-8000-0000000000e1',Q='00000000-0000-4000-8000-0000000000f1',U='00000000-0000-4000-8000-0000000000a1',G='00000000-0000-4000-8000-0000000000b1';
const mk=(res)=>{const calls=[];return {calls,ctx:{rpc:async(n,a)=>{calls.push([n,a]);return res;},respond:(d,s)=>({d,s})}};};

test('R80 staff grant: 1..5 tickets, inputs checked before the database, errors mapped, answer rebuilt',async()=>{
  const ok={action:'staff-tickets-grant',campaign_id:C,run_id:R,profile_id:P,request_id:Q,tickets:3,reason:' השתתפות '};
  const {ctx,calls}=mk({data:{grant_id:Q,tickets:3,manual_total:3,given_today:3,left_today:27,already_granted:false,secret:1}});
  const g=await ex.adminExtrasRoute(ok,U,ctx);
  assert.equal(g.s,200);assert.deepEqual(g.d,{grant_id:Q,tickets:3,manual_total:3,given_today:3,left_today:27,already_granted:false});
  assert.deepEqual(calls[0],['gm_r80_staff_grant',{p_actor:U,p_campaign:C,p_run:R,p_profile:P,p_tickets:3,p_reason:'השתתפות',p_request:Q}]);
  for(const bad of [{tickets:0},{tickets:6},{tickets:'3'},{reason:' '},{reason:'<i>'},{profile_id:'x'},{run_id:undefined},{request_id:undefined}])
    assert.equal((await ex.adminExtrasRoute({...ok,...bad},U,ctx)).s,400,JSON.stringify(bad));
  assert.equal(calls.length,1);
  for(const [code,status,body] of [['P2603',409,'STAFF_TICKETS_OFF'],['P2604',409,'DAILY_GIVE_LIMIT'],['P2605',409,'STUDENT_DAY_LIMIT'],['P2602',409,'GRANT_LIMIT'],['42501',403,'FORBIDDEN'],['PGRST202',409,'MODULE_LOCKED']]){
    const {ctx:c2}=mk({error:{code}});const r=await ex.adminExtrasRoute(ok,U,c2);assert.equal(r.s,status,code);assert.equal(r.d.code,body,code);
  }
});
test('R80 staff view: own group rows by allowlist, caps fixed, broken answers refused',async()=>{
  const v={enabled:true,group_id:G,given_today:5,left_today:25,per_student_day:5,per_grant:5,rows:[{profile_id:P,name:'נועה',manual:7,mine_today:2,extra:'x'}]};
  const {ctx,calls}=mk({data:v});
  const r=await ex.adminExtrasRoute({action:'staff-tickets',campaign_id:C,run_id:R},U,ctx);
  assert.equal(r.s,200);assert.deepEqual(r.d.rows,[{profile_id:P,name:'נועה',manual:7,mine_today:2}]);
  assert.deepEqual(calls[0],['gm_r80_staff_ticket_view',{p_actor:U,p_campaign:C,p_run:R}]);
  assert.throws(()=>ex.staffTicketView({...v,left_today:31}));
  assert.throws(()=>ex.staffTicketView({...v,rows:[{...v.rows[0],name:'<b>'}]}));
  assert.equal((await ex.adminExtrasRoute({action:'staff-tickets',campaign_id:C},U,ctx)).s,400);
});
test('R80 owner switch: boolean only',async()=>{
  const {ctx,calls}=mk({data:{enabled:true}});
  assert.deepEqual((await ex.adminExtrasRoute({action:'admin-tickets-staff-set',campaign_id:C,enabled:true},U,ctx)).d,{enabled:true});
  assert.deepEqual(calls[0],['gm_r80_set_staff_tickets',{p_actor:U,p_campaign:C,p_enabled:true}]);
  assert.equal((await ex.adminExtrasRoute({action:'admin-tickets-staff-set',campaign_id:C,enabled:'yes'},U,ctx)).s,400);
  assert.deepEqual((await ex.adminExtrasRoute({action:'admin-tickets-staff-state',campaign_id:C},U,ctx)).d,{enabled:true});
});
test('R80 routes reach the extras router in campaign-api',()=>{
  const s=readFileSync(new URL('../supabase/functions/campaign-api/index.ts',import.meta.url),'utf8');
  assert.match(s,/b\.action\.startsWith\('admin-tickets-staff-'\)\|\|b\.action==='staff-tickets'\|\|b\.action==='staff-tickets-grant'/);
});
