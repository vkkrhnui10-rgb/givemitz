// R56 surprise boxes: static candidate checks + campaign-api route behaviour (no DB, no network).
// DB behaviour: tests/r56_surprise_boxes_pg17.sql (rolled back) and tests/r56_surprise_boxes_race.sh (two sessions).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {webcrypto,createHash} from 'node:crypto';
import * as shopCore from '../supabase/functions/_shared/reward-shop.mjs';
import * as boxes from '../supabase/functions/_shared/surprise-boxes.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const r56=read('supabase/candidates/r56_surprise_boxes_candidate.sql').replace(/--.*$/gm,'');
const fn=name=>{const i=r56.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`));assert.ok(i>=0,name);return r56.slice(i,r56.indexOf('$f$;',i));};

test('R56 is guarded, transactional, never widens grants, no cron, verified at the end',()=>{
 assert.match(r56,/R56_VERSION_DRIFT/);
 for(const md5 of ['72c1c15beb66b8d7d1850ed5c4e2381b','b0c92398dde1eaa3fe06a0be2eec0bbc','7f4ccdbe75c7690bfcb78b0bdae8a7e7'])assert.ok(r56.includes(md5),md5);
 assert.match(r56,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(r56,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(r56,/cron\.|net\.http|pg_cron/);
 assert.match(r56,/\$verify\$/);
 assert.doesNotMatch(r56,/CREATE OR REPLACE FUNCTION public\.gm_approve\b/,'gm_approve is not redefined');
});
test('R56 one scoring engine: no new score table, box points only through gm_adjust_score, chain excluded',()=>{
 assert.doesNotMatch(r56,/CREATE TABLE public\.\w*(score|points|wallet|ledger)/i);
 assert.doesNotMatch(r56,/INSERT INTO public\.(score_ledger|gm_score_adjustments)/);
 assert.match(fn('gm_r56_grant_core'),/PERFORM public\.gm_adjust_score\(v_owner,b\.campaign_id,p_run,p_profile,v_id,/);
 // one rule for boxes and automations (review P2-R1-02): derived points (box/automation payouts) never count for a trigger
 assert.match(fn('gm_r56_trigger_points'),/NOT EXISTS\(SELECT 1 FROM public\.gm_r56_derived_requests d WHERE d\.run_id=a\.run_id AND d\.request_id=a\.request_id\)/);
 assert.match(fn('gm_r56_own_points'),/gm_r56_trigger_points\(p_run,p_profile\)/);
 assert.match(fn('gm_r56_grant_core'),/INSERT INTO public\.gm_r56_derived_requests\(run_id,request_id,source\) VALUES\(p_run,v_id,'box'\);\s*PERFORM public\.gm_adjust_score/);
 assert.match(r56,/AFTER INSERT ON public\.score_ledger FOR EACH ROW EXECUTE FUNCTION public\.gm_r56_after_score\(\)/);
 // box points never fire an evaluation: the only R56 trigger on adjustments is the commit-time goal-totals keeper (no grant there)
 assert.deepEqual([...r56.matchAll(/TRIGGER (\w+)[^;]*ON public\.gm_score_adjustments/g)].map(m=>m[1]),['gm_r56_totals_adjust']);
 assert.match(r56,/CREATE CONSTRAINT TRIGGER gm_r56_totals_adjust AFTER INSERT ON public\.gm_score_adjustments DEFERRABLE INITIALLY DEFERRED/);
 assert.doesNotMatch(fn('gm_r56_totals_after'),/grant_core|gm_r56_evaluate/);
 assert.match(fn('gm_r56_after_score'),/WHEN OTHERS THEN/,'a box never blocks an approval');
});
test('R56 legal locks: guaranteed rewards only, no random, no raffle tickets, nothing sold',()=>{
 assert.match(r56,/pick_mode text NOT NULL DEFAULT 'all' CHECK\(pick_mode='all'\)/);
 const v=fn('gm_r56_validate');
 assert.match(v,/raffle_ticket[\s\S]*errcode='P2302'/);assert.match(v,/group_points[\s\S]*errcode='P2302'/);assert.match(v,/Random rewards are locked' USING errcode='P2302'/);
 assert.doesNotMatch(r56,/\b(price|purchase|buy|random\(\)|gen_random_uuid\(\)\s*<)/i,'no price/purchase/random draw');
 assert.doesNotMatch(r56,/\brandom\(/);
});
test('R56 privacy: snapshots get only the hidden-task filter; codes never in audit; sealed boxes carry no content',()=>{
 const patch=r56.slice(r56.indexOf('DO $patch$'),r56.indexOf('END $patch$'));
 assert.doesNotMatch(patch,/gm_r56_box/);
 assert.match(fn('gm_r56_grant_core'),/'code',v_code\.id IS NOT NULL/);
 assert.match(fn('gm_r56_my_boxes'),/'content',CASE WHEN g\.state='OPENED' THEN g\.content END/);
 assert.match(fn('gm_r56_box_grants'),/Never returns codes|'prize_name'/);
 assert.doesNotMatch(fn('gm_r56_box_grants'),/g[r]?\.content/);
});
test('R56 permissions: owner manages; staff review scope grants in group; participant calls are credential-checked',()=>{
 assert.match(fn('gm_r56_actor_scope'),/gm_s42_scope\(p_actor,p_campaign,'review'\)/);
 for(const f of ['gm_r56_box_save','gm_r56_box_codes_add','gm_r56_box_history','gm_r56_mission_hidden'])assert.match(fn(f),/gm_r56_actor_scope\(p_owner,p_campaign,'manage'\)/,f);
 for(const f of ['gm_r56_box_grant','gm_r56_box_redeem'])assert.match(fn(f),/gm_s42_review_allowed\(p_actor,p_campaign,/,f);
 for(const f of ['gm_r56_my_boxes','gm_r56_open_box'])assert.match(fn(f),/gm_r56_participant\(p_campaign,p_run,p_profile,p_credential_hash\)/,f);
 assert.match(fn('gm_r56_participant'),/pc\.token_hash=p_credential_hash AND pc\.revoked_at IS NULL AND pc\.expires_at>now\(\)/);
 assert.match(r56,/REVOKE ALL ON FUNCTION public\.gm_r56_grant_core\(uuid,uuid,uuid,text,uuid,uuid\) FROM PUBLIC,anon,authenticated,service_role;/);
});

// ---- module input validation ----
test('boxInput: same limits as the database; locked rewards refused before the network',()=>{
 const ok={design:'gift',title:'קופסה',rewards:[{kind:'points',amount:50},{kind:'badge',name:'אלוף',icon:'🏆'}],trigger:{kind:'level',value:2}};
 assert.deepEqual(boxes.boxInput(ok),{design:'gift',title:'קופסה',teaser:'',rewards:ok.rewards,trigger:{kind:'level',value:2},prize_stock:null,max_grants:null,active:true,mode:'all'});
 for(const bad of [{...ok,design:'loot'},{...ok,title:'<b>'},{...ok,rewards:[]},{...ok,rewards:[{kind:'raffle_ticket'}]},{...ok,rewards:[{kind:'group_points',amount:5}]},
   {...ok,mode:'random'},{...ok,rewards:[{kind:'points',amount:5001}]},{...ok,trigger:{kind:'level',value:8}},{...ok,trigger:{kind:'streak',value:1}},
   {...ok,prize_stock:3},{...ok,rewards:[{kind:'points',amount:1},{kind:'points',amount:2}]},{...ok,trigger:{kind:'special_mission'}},{...ok,active:'yes'}])
  assert.throws(()=>boxes.boxInput(bad),/INVALID_BOX_REQUEST/,JSON.stringify(bad));
});

// ---- campaign-api routes ----
const js=stripTypeScriptTypes(read('supabase/functions/campaign-api/index.ts').replace(/^import .*;$/gm,''),{mode:'strip'});
const owner='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',campaign='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',profile='cccccccc-cccc-4ccc-8ccc-cccccccccccc',run='dddddddd-dddd-4ddd-8ddd-dddddddddddd',grant='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',token='f'.repeat(64);
function ctx({data=null,error=null}={}){
 let handler;const calls=[];
 const sdk={auth:{getUser:async()=>({data:{user:{id:owner}},error:null})},rpc:async(name,args)=>{if(name==='gm_s46_actor_allowed')return {data:true,error:null};calls.push({name,args});return {data:typeof data==='function'?data(name,args):data,error}}};
 const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test'};
 runInNewContext(js,{...shopCore,...boxes,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}});
 const jwt='Bearer h.'+Buffer.from(JSON.stringify({sub:owner,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s';
 return {calls,run:(action,body={},auth=true)=>handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json',...(auth?{authorization:jwt}:{})},body:JSON.stringify({action,...body})}))};
}
const pbody={campaign_id:campaign,run_id:run,profile_id:profile,device_token:token};
test('participant-boxes: credential hashed, sealed boxes stripped of content even if sent, unknown fields dropped',async()=>{
 const h=ctx({data:{campaign_id:campaign,run_id:run,profile_id:profile,own_points:60,extra:'x',
  boxes:[{grant_id:grant,design:'gold',title:'t',teaser:'',state:'SEALED',granted_at:'2026-12-11T10:00:00.000Z',content:[{kind:'code',label:'l',code:'LEAK'}]}],
  next:[{design:'gift',title:'n',teaser:'',kind:'level',at:150,level:2}],missions:[],streak:{current:2,best:3,last_day:'2026-12-11'}}});
 const r=await h.run('participant-boxes',pbody,false);assert.equal(r.status,200);
 const j=await r.json();
 assert.equal(j.boxes[0].content,null);assert.ok(!JSON.stringify(j).includes('LEAK'));assert.equal(j.extra,undefined);assert.deepEqual(j.streak,{current:2,best:3});
 assert.equal(h.calls[0].name,'gm_r56_my_boxes');assert.equal(h.calls[0].args.p_credential_hash,createHash('sha256').update(token).digest('hex'));
 assert.ok(!JSON.stringify(h.calls).includes(token));
 for(const bad of [{device_token:'x'},{profile_id:'nope'},{run_id:null}])assert.equal((await ctx().run('participant-boxes',{...pbody,...bad},false)).status,400);
});
test('participant-box-open: request id required, strict ACK, wrong grant id in the answer fails closed',async()=>{
 const req='12345678-1234-4234-8234-123456789012';
 const ack={grant_id:grant,design:'treasure',title:'t',state:'OPENED',opened_at:'2026-12-11T10:00:00.000Z',replayed:false,prize_state:null,
  content:[{kind:'points',amount:50},{kind:'code',label:'שובר',code:'ABC'},{kind:'unlock_mission',mission_id:run,title:'בונוס'}]};
 const h=ctx({data:ack});
 const r=await h.run('participant-box-open',{...pbody,grant_id:grant,request_id:req},false);assert.equal(r.status,200);
 const j=await r.json();assert.equal(j.content[1].code,'ABC');assert.equal(j.replayed,false);
 assert.equal(h.calls[0].name,'gm_r56_open_box');assert.equal(h.calls[0].args.p_request,req);
 assert.equal((await ctx({data:ack}).run('participant-box-open',{...pbody,grant_id:grant},false)).status,400);
 assert.equal((await ctx({data:{...ack,grant_id:run}}).run('participant-box-open',{...pbody,grant_id:grant,request_id:req},false)).status,503);
 assert.equal((await ctx({data:{...ack,state:'SEALED'}}).run('participant-box-open',{...pbody,grant_id:grant,request_id:req},false)).status,503);
});
test('box routes fail closed without R56 (MODULE_LOCKED), map "not available now" to a conflict, and forbid strangers',async()=>{
 assert.equal((await ctx({error:{code:'PGRST202'}}).run('participant-boxes',pbody,false)).status,409);
 const l=await (await ctx({error:{code:'PGRST202'}}).run('admin-boxes',{campaign_id:campaign})).json();assert.equal(l.code,'MODULE_LOCKED');
 const c=await ctx({error:{code:'P2601',message:'Box not available now'}}).run('admin-box-grant',{campaign_id:campaign,box_id:grant,profile_id:profile,request_id:run});
 assert.equal(c.status,409);assert.equal((await c.json()).code,'CONFLICT');
 assert.equal((await ctx({error:{code:'42501',message:'Forbidden'}}).run('admin-boxes',{campaign_id:campaign})).status,403);
 assert.equal((await ctx({error:{code:'P2302',message:'Raffles are locked'}}).run('admin-box-save',{campaign_id:campaign,box:{design:'gift',title:'t',rewards:[{kind:'points',amount:1}],trigger:{kind:'manual'}}})).status,409);
 assert.equal((await ctx().run('admin-boxes',{campaign_id:campaign},false)).status,401,'admin routes need a signed-in user');
});
test('admin-box-save: validated input reaches the DB unchanged; locked rewards never reach it',async()=>{
 const box={id:grant,version:1,design:'hanukkah',title:'חנוכה',teaser:'',rewards:[{kind:'points',amount:5}],trigger:{kind:'manual'},prize_stock:null,prize_reserved:0,max_grants:null,granted_count:0,opened_count:0,codes_total:0,codes_left:0,active:true,created_at:'2026-12-11T10:00:00.000Z',updated_at:'2026-12-11T10:00:00.000Z',secret:'x'};
 const h=ctx({data:{box,changed:true}});
 const r=await h.run('admin-box-save',{campaign_id:campaign,box:{design:'hanukkah',title:'חנוכה',rewards:[{kind:'points',amount:5}],trigger:{kind:'manual'}}});
 assert.equal(r.status,200);const j=await r.json();assert.equal(j.box.secret,undefined);assert.equal(j.box.design,'hanukkah');
 assert.equal(h.calls[0].name,'gm_r56_box_save');assert.equal(h.calls[0].args.p_owner,owner);assert.equal(h.calls[0].args.p_input.mode,'all');
 const h2=ctx({data:{box,changed:true}});
 assert.equal((await h2.run('admin-box-save',{campaign_id:campaign,box:{design:'gift',title:'x',rewards:[{kind:'raffle_ticket'}],trigger:{kind:'manual'}}})).status,400);
 assert.equal((await h2.run('admin-box-save',{campaign_id:campaign,box_id:grant,box:{design:'gift',title:'x',rewards:[{kind:'points',amount:1}],trigger:{kind:'manual'}}})).status,400,'update needs a version');
 assert.equal(h2.calls.length,0);
});
test('admin-box-grants / codes / redeem / history / hidden: strict shapes, codes never echoed',async()=>{
 const row={grant_id:grant,box_id:grant,title:'t',design:'gift',profile_id:profile,alias:'א',group_id:null,source:'manual',state:'SEALED',granted_at:'2026-12-11T10:00:00.000Z',opened_at:null,points:5,prize_name:'כדור',prize_state:'PENDING',code:'LEAK'};
 const g=await (await ctx({data:{grants:[row],next:null}}).run('admin-box-grants',{campaign_id:campaign,filter:'pending'})).json();
 assert.equal(g.grants[0].prize_state,'PENDING');assert.ok(!JSON.stringify(g).includes('LEAK'));
 const hc=ctx({data:{box_id:grant,added:2,total:2,left:2}});
 assert.equal((await hc.run('admin-box-codes',{campaign_id:campaign,box_id:grant,codes:['A1','B2']})).status,200);
 assert.equal((await ctx().run('admin-box-codes',{campaign_id:campaign,box_id:grant,codes:['has space']})).status,400);
 assert.equal((await ctx({data:{grant_id:grant,prize_state:'REDEEMED',changed:true}}).run('admin-box-redeem',{campaign_id:campaign,grant_id:grant,state:'REDEEMED'})).status,200);
 assert.equal((await ctx().run('admin-box-redeem',{campaign_id:campaign,grant_id:grant,state:'PENDING'})).status,400);
 const hist=await (await ctx({data:{events:[{id:grant,action:'box.granted',subject_id:grant,actor:'owner',metadata:{box_id:grant,code:true,secret:'LEAK'},at:'2026-12-11T10:00:00.000Z'}]}}).run('admin-box-history',{campaign_id:campaign})).json();
 assert.ok(!JSON.stringify(hist).includes('LEAK'));assert.equal(hist.events[0].metadata.code,true);
 assert.equal((await ctx({data:{mission_id:run,hidden:true,changed:true}}).run('admin-box-hidden',{campaign_id:campaign,mission_id:run,hidden:true})).status,200);
});
test('campaign-api registers the box module with two guarded lines only',()=>{
 const src=read('supabase/functions/campaign-api/index.ts');
 assert.equal((src.match(/ws-boxes/g)||[]).length,3);
 assert.match(src,/startsWith\('participant-box'\)[^\n]*participantBoxRoute\(b,/);
 assert.match(src,/const user=await callerUser\(req\);\n[^\n]*startsWith\('admin-box'\)[^\n]*adminBoxRoute\(b,user\.id,/);
});

test('review round 1 fixes in R56: unlock on open, per-box savepoint, goal totals without re-summing the run',()=>{
 // P2-R1-03: the bonus task unlock is written when the box is opened, never at grant time
 assert.doesNotMatch(fn('gm_r56_grant_core'),/INSERT INTO public\.gm_r56_mission_unlocks/);
 assert.match(fn('gm_r56_open_box'),/INSERT INTO public\.gm_r56_mission_unlocks/);
 // P2-R1-14: each box is granted in its own subtransaction; transient errors still abort, others are audited with the box id
 const ev=fn('gm_r56_evaluate');
 assert.match(ev,/BEGIN\s*IF public\.gm_r56_grant_core\(b\.id,p_run,p_profile,'auto',NULL,NULL\) IS NOT NULL THEN granted:=granted\+1; END IF;\s*EXCEPTION/);
 assert.match(ev,/'box\.grant_failed'[\s\S]*'box_id',b\.id/);
 // P2-R1-07: the approval path never sums the run or a group; it probes gm_r56_goal_reached
 assert.doesNotMatch(ev,/sum\(/);
 assert.match(ev,/gm_r56_goal_reached x WHERE x\.box_id=b\.id AND x\.run_id=p_run AND x\.scope_id=p_run/);
 const tot=fn('gm_r56_totals_after');
 assert.match(tot,/pg_advisory_xact_lock_shared\(public\.gm_r56_totals_lock_key\(NEW\.campaign_id\)\)/);
 assert.doesNotMatch(tot,/INSERT INTO public\.gm_r56_run_totals/,'writers never start a totals row');
 assert.match(fn('gm_r56_totals_prepare'),/pg_advisory_xact_lock\(public\.gm_r56_totals_lock_key\(p_campaign\)\)/);
 const fan=fn('gm_r56_goal_fanout');
 assert.match(fan,/FOR UPDATE NOWAIT/);assert.match(fan,/FOR UPDATE SKIP LOCKED/);
 assert.match(r56,/REVOKE ALL ON FUNCTION public\.gm_r56_goal_fanout\(integer,uuid\) FROM PUBLIC,anon,authenticated,service_role;/);
});

test('boxInput draw mode (R70): weights are whole percents summing to 100; tickets and repeated kinds allowed only in draw',()=>{
  const base={design:'gift',title:'הגרלה',trigger:{kind:'manual'}};
  const rw=[{kind:'prize',name:'כדורגל'},{kind:'prize',name:'שובר'},{kind:'ticket',label:'סוף הקמפיין'}];
  const ok=boxes.boxInput({...base,mode:'draw',rewards:rw,weights:[10,30,60]});
  assert.equal(ok.mode,'draw');assert.deepEqual(ok.weights,[10,30,60]);assert.deepEqual(ok.rewards[2],{kind:'ticket',label:'סוף הקמפיין'});
  for(const bad of [{mode:'draw',rewards:rw,weights:[10,30,50]},{mode:'draw',rewards:rw,weights:[0,40,60]},{mode:'draw',rewards:rw,weights:[50,50]},{mode:'draw',rewards:[rw[0]],weights:[100]},{mode:'all',rewards:rw}])
    assert.throws(()=>boxes.boxInput({...base,...bad}));
  assert.equal(boxes.boxInput({...base,rewards:[{kind:'points',amount:5},{kind:'ticket',label:'x'}]}).mode,'all');
});
