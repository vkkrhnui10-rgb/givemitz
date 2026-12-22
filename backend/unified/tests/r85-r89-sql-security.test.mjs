// Finish 2, part A (M4-M8, A1): static checks of the new candidates and the campaign-api answers for their new SQL errors.
// The real behaviour (attacks refused) is in supabase/candidates/tests/r70_test.sql and r85..r89_test.sql (npm run test:sql).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as shopCore from '../supabase/functions/_shared/reward-shop.mjs';
import * as boxes from '../supabase/functions/_shared/surprise-boxes.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const cand=n=>read('supabase/candidates/'+n).replace(/--.*$/gm,'');
const source=read('supabase/functions/campaign-api/index.ts');
const js=stripTypeScriptTypes(source.replace(/^import .*;$/gm,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',profile='cccccccc-cccc-4ccc-8ccc-cccccccccccc',
 box='dddddddd-dddd-4ddd-8ddd-dddddddddddd',run='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',token='f'.repeat(64);
function ctx({error=null}={}){
 let handler;const calls=[];
 const sdk={auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return {data:true,error:null};calls.push({name,args});return {data:null,error}}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test'};
 runInNewContext(js,{...shopCore,...boxes,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}});
 const jwt='Bearer h.'+Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s';
 return {calls,run:(action,body={},auth=true)=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json',...(auth?{authorization:jwt}:{})},body:JSON.stringify({action,...body})}))};
}

test('M6: a run past its end answers 409 RUN_OVER in Hebrew (manual box, daily catch), never "unavailable"',async()=>{
 for(const [action,body,auth] of [['admin-box-grant',{campaign_id:campaign,box_id:box,profile_id:profile,request_id:run},true],
   ['participant-box-catch-claim',{campaign_id:campaign,run_id:run,profile_id:profile,device_token:token},false]]){
  const h=ctx({error:{code:'P2606',message:'Run is over'}});
  const r=await h.run(action,body,auth);
  assert.equal(r.status,409,action);
  const d=await r.json();
  assert.deepEqual(Object.keys(d).sort(),['code','error']);
  assert.equal(d.code,'RUN_OVER');assert.match(d.error,/הקמפיין הסתיים/);
  assert.ok(!JSON.stringify(d).includes('Run is over'));
 }
});
test('M4: a staff member past 20 boxes a day answers 409 BOX_DAILY_LIMIT in Hebrew',async()=>{
 const h=ctx({error:{code:'P2607',message:'Daily box limit reached'}});
 const r=await h.run('admin-box-grant',{campaign_id:campaign,box_id:box,profile_id:profile,request_id:run});
 assert.equal(r.status,409);const d=await r.json();assert.equal(d.code,'BOX_DAILY_LIMIT');assert.match(d.error,/20/);
 assert.equal(h.calls[0].name,'gm_r56_box_grant');assert.equal(h.calls[0].args.p_actor,owner);
});
test('M4/M5/M6/M7/M8 candidates: drift guards pin the replaced bodies by md5 and refuse a second run',()=>{
 for(const n of ['r85_box_grant_staff_scope_candidate.sql','r86_ticket_table_scope_candidate.sql','r87_run_window_candidate.sql','r88_raffle_ticket_caps_candidate.sql','r89_erase_quiz_names_candidate.sql']){
  const s=cand(n);
  assert.match(s,/md5\(prosrc\)/,n);assert.match(s,/^BEGIN;/m,n);assert.match(s,/^COMMIT;/m,n);
  assert.match(s,/VERSION_DRIFT/,n);
  assert.doesNotMatch(s,/GRANT EXECUTE[^;]*TO (anon|authenticated)/,n);
 }
 assert.match(cand('r85_box_grant_staff_scope_candidate.sql'),/v_group IS NULL THEN RAISE EXCEPTION 'Forbidden'/);
 assert.match(cand('r85_box_grant_staff_scope_candidate.sql'),/errcode='P2607'/);
 assert.match(cand('r86_ticket_table_scope_candidate.sql'),/v_mode='summary' THEN '\[\]'::jsonb/);
 assert.match(cand('r87_run_window_candidate.sql'),/status='ACTIVE' AND clock_timestamp\(\)<ends_at/);
 assert.match(cand('r88_raffle_ticket_caps_candidate.sql'),/"task_per_day":100,"per_run":3000/);
 assert.match(cand('r89_erase_quiz_names_candidate.sql'),/gm_r72_players SET name=/);
});
test('A1: R70 keeps raffle_ticket and the R56 pick_mode key locked (P2302), not invalid',()=>{
 const s=cand('r70_box_draw_candidate.sql');
 assert.match(s,/k='raffle_ticket' THEN RAISE EXCEPTION 'Random rewards are locked' USING errcode='P2302'/);
 assert.match(s,/p_input \? 'pick_mode' AND p_input->>'pick_mode' IS DISTINCT FROM 'all' THEN RAISE EXCEPTION 'Random rewards are locked' USING errcode='P2302'/);
});
test('the PENDING list names each candidate and says it is applied on staging (2026-12-21)',()=>{
 const p=read('supabase/candidates/PENDING.md');
 for(const n of ['r85','r86','r87','r88','r89'])assert.match(p,new RegExp('`'+n+'_[a-z0-9_]+_candidate\\.sql`[^\\n]*STATUS: applied on staging 2026-12-21'),n);
});
