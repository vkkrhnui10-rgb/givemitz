// R67 city campaigns: static candidate checks, campaign-api route behaviour, public city snapshot curation and the publisher's
// city wave (no DB, no network). DB behaviour: tests/r67_city_campaigns_pg17.sql (rolled back); scale: tools/r67/explain_city_150.sql.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import * as city from '../supabase/functions/_shared/city.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const r67=read('supabase/candidates/r67_city_campaigns_candidate.sql').replace(/--.*$/gm,'');
const fn=name=>{const i=r67.search(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${name}\\(`));assert.ok(i>=0,name);return r67.slice(i,r67.indexOf('$f$;',i));};
const U=n=>`c6700000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const H='a'.repeat(64);

test('R67 is guarded, transactional, redefines nothing, never grants to browsers, verified at the end',()=>{
 assert.match(r67,/R67_VERSION_DRIFT/);
 assert.match(r67,/^BEGIN;[\s\S]*COMMIT;\s*$/m);
 assert.doesNotMatch(r67,/CREATE OR REPLACE FUNCTION/,'only new functions');
 assert.doesNotMatch(r67,/GRANT[^;]*\bTO\b[^;]*\b(anon|authenticated|PUBLIC)\b/);
 assert.doesNotMatch(r67,/cron\.|net\.http|pg_cron/i);
 assert.match(r67,/\$verify\$/);
});
test('R67 one scoring engine: the city never writes points; it only reads ledgers into its own aggregate counters',()=>{
 assert.doesNotMatch(r67,/INSERT INTO public\.(score_ledger|gm_score_adjustments|impact_ledger|submissions|participations)/);
 assert.doesNotMatch(r67,/gm_adjust_score|gm_approve\(/);
 assert.doesNotMatch(r67,/UPDATE public\.(score_ledger|submissions|participant_profiles|campaigns)\b/);
});
test('R67 isolation: no city answer or table carries a participant, alias, group or report detail',()=>{
 for(const f of ['gm_r67_board','gm_r67_city_snapshot_payload','gm_r67_city_admin'])assert.doesNotMatch(fn(f),/'alias'|'profile_id'|'group_id'|p\.alias|answers|decision_reason/,f);
 assert.doesNotMatch(r67.replace(/\$verify\$[\s\S]*\$verify\$/,''),/\b(alias|email|phone|profile_id)\s+(text|uuid)/i);
 // the public payload keys of a unit (membership key, never a campaign id)
 assert.match(fn('gm_r67_city_snapshot_payload'),/jsonb_build_object\('key',u->'key','name',u->'name','kind',u->'kind','participants',u->'participants','value',u->'value',\s*'score',u->'score','rank',u->'rank','population'/);
});
test('R67 scale: deltas only for active members (one partial-index probe), bounded recounts, throttled claim',()=>{
 assert.match(r67,/CREATE UNIQUE INDEX gm_r67_members_campaign_open ON public\.gm_r67_members\(campaign_id\) WHERE status IN \('requested','active'\)/);
 for(const f of ['gm_r67_on_points','gm_r67_on_join','gm_r67_on_report','gm_r67_on_impact'])assert.match(fn(f),/m\.campaign_id=NEW\.campaign_id AND m\.status='active'/,f);
 assert.match(fn('gm_r67_fold'),/LIMIT 5 LOOP/);
 assert.match(fn('gm_r67_fold'),/ORDER BY k\.campaign_id FOR UPDATE OF k/);
 assert.match(fn('gm_r67_reconcile'),/WITH del AS \(DELETE FROM public\.gm_r67_deltas/,'recount and delta removal in one statement');
 assert.match(fn('gm_r67_complete_city_snapshot'),/interval '90 seconds'/);
 assert.match(fn('gm_r67_claim_city_snapshots'),/interval '15 minutes'/);
 assert.match(fn('gm_r67_claim_city_snapshots'),/FOR UPDATE OF j SKIP LOCKED/);
});
test('R67 consent: owner only, versioned explicit consent, audited on both sides, revocable',()=>{
 const u=fn('gm_r67_unit');
 assert.match(u,/a->'consent' IS DISTINCT FROM 'true'::jsonb OR a->>'consent_version' IS DISTINCT FROM 'city-consent-v1'/);
 assert.match(u,/NOT public\.gm_s42_owner\(p_actor,ca\.id\)/);
 assert.match(u,/'city\.unit\.consented'/);assert.match(u,/'city\.unit\.left'/);
 assert.match(fn('gm_r67_deactivate'),/DELETE FROM public\.gm_r67_counters[\s\S]*DELETE FROM public\.gm_r67_deltas/);
});

const inv=(ret={data:{ok:true},error:null})=>{const calls=[];return {calls,ctx:{userId:U(9),rpc:async(n,a)=>{calls.push([n,a]);return typeof ret==='function'?ret(n,a):ret;},respond:(d,status)=>({status,body:d})}};};
const spec={name:'מבצע חנוכה העירוני',city_name:'בית שמש',mode:'schools',metric:'approved',normalization:'per_participant',min_participants:5,goal_amount:1000,
 starts_at:'2026-12-14T06:00:00.000Z',ends_at:'2026-12-22T20:00:00.000Z',description:''};
test('city-admin: input validated before the database; unknown op, bad text, bad hash and bad window refused (400)',async()=>{
 const x=inv();
 for(const body of [{op:'nope'},{op:'create',args:{...spec,mode:'x'}},{op:'create',args:{...spec,name:'<b>'}},{op:'create',args:{...spec,city_name:'052-1234567'}},
   {op:'create',args:{...spec,city_name:'0521234567'}},{op:'create',args:{...spec,ends_at:spec.starts_at}},{op:'create',args:{...spec,mode:'city_goal',goal_amount:null}},
   {op:'create',args:{...spec,metric:'impact'}},{op:'invite',args:{city_id:U(1),token_hash:'abc',label:'x',kind:'school'}},{op:'invite',args:{city_id:U(1),token_hash:H,label:'x',kind:'army'}},
   {op:'get',args:{city_id:'x'}},{op:'message-add',args:{city_id:U(1),text:'a@b.co'}}])
  assert.equal((await city.handleCityAction({action:'city-admin',...body},x.ctx)).status,400,JSON.stringify(body));
 assert.equal(x.calls.length,0);
 assert.equal(await city.handleCityAction({action:'ops-org'},x.ctx),null,'not a city action');
});
test('city-unit join: consent true + exact version required; the user id comes from the verified token, never the body',async()=>{
 const x=inv({data:{status:'active',replayed:false},error:null});
 const base={token_hash:H,campaign_id:U(2),consent:true,consent_version:'city-consent-v1'};
 for(const a of [{...base,consent:'yes'},{...base,consent_version:'v0'},{...base,campaign_id:'x'},{...base,population:0},{...base,display_name:'0521234567'}])
  assert.equal((await city.handleCityAction({action:'city-unit',op:'join',args:a},x.ctx)).status,400);
 const r=await city.handleCityAction({action:'city-unit',op:'join',args:{...base,p_actor:U(7),display_name:'אולפנה',population:300}},x.ctx);
 assert.equal(r.status,200);assert.deepEqual(r.body,{status:'active',replayed:false});
 assert.deepEqual(x.calls[0],['gm_r67_unit',{p_actor:U(9),p_op:'join',p_args:{token_hash:H,campaign_id:U(2),consent:true,consent_version:'city-consent-v1',display_name:'אולפנה',population:300}}]);
});
test('errors: missing candidate is MODULE_LOCKED, known refusals have codes, unknown faults rethrow',async()=>{
 const call=e=>city.handleCityAction({action:'city-admin',op:'capability',args:{}},inv({data:null,error:e}).ctx);
 assert.deepEqual(await call({code:'PGRST202'}),{status:409,body:{code:'MODULE_LOCKED'}});
 assert.deepEqual(await call({code:'42501',message:'Forbidden'}),{status:403,body:{code:'FORBIDDEN'}});
 assert.deepEqual(await call({code:'42501',message:'Invite unavailable'}),{status:404,body:{code:'INVITE_UNAVAILABLE'}});
 assert.deepEqual(await call({code:'23514',message:'Mode locked'}),{status:409,body:{code:'MODE_LOCKED'}});
 assert.deepEqual(await call({code:'40001',message:'Version conflict'}),{status:409,body:{code:'VERSION_CONFLICT'}});
 await assert.rejects(call({code:'XX000',message:'boom'}));
});
test('answers are rebuilt from allowlists: an unexpected private field never leaves campaign-api',async()=>{
 const board={units:[{key:U(3),name:'בית ספר א',kind:'school',participants:10,points:50,approved:7,impact:0,value:7,score:0.7,rank:1,population:null,pending:false,alias:'נועה',campaign_id:U(4)}],
  totals:{units:1,participants:10,points:50,approved:7,impact:0,value:7},goal:null};
 const c={id:U(1),slug:'city-abcdef1234',name:'מבצע',city_name:'עיר',mode:'schools',metric:'approved',impact_unit:null,normalization:'per_participant',min_participants:5,goal_amount:null,description:'',
  starts_at:spec.starts_at,ends_at:spec.ends_at,status:'LIVE',phase:'RUNNING',version:2,secret:'x'};
 const r=await city.handleCityAction({action:'city-admin',op:'export',args:{city_id:U(1)}},inv({data:{city:c,board,generated_at:spec.starts_at},error:null}).ctx);
 const s=JSON.stringify(r.body);assert.equal(r.status,200);
 assert.ok(!s.includes('נועה')&&!s.includes(U(4))&&!s.includes('secret'));
 await assert.rejects(city.handleCityAction({action:'city-admin',op:'export',args:{city_id:U(1)}},inv({data:{city:{...c,slug:'../x'},board,generated_at:spec.starts_at},error:null}).ctx));
});

const payload=(over={})=>({version:1,slug:'city-abcdef1234',generated_at:new Date().toISOString(),
 city:{name:'מבצע',city_name:'עיר',mode:'schools',metric:'approved',impact_unit:null,normalization:'per_participant',min_participants:5,description:'',starts_at:spec.starts_at,ends_at:spec.ends_at,phase:'RUNNING'},
 totals:{units:2,participants:30,value:12,points:99},goal:{amount:100,value:12,milestones:[{pct:25,reached:false}]},
 units:[{key:U(5),name:'א',kind:'school',participants:20,value:8,score:0.4,rank:1,population:250},{key:U(6),name:'ב',kind:'school',participants:3,value:4,score:null,rank:null,population:null}],
 messages:[{text:'עצרת ב-10:00',at:spec.starts_at}],badges:[{campaign_id:U(7),op:'put',version:3},{campaign_id:'bad',op:'put',version:1},{campaign_id:U(8),op:'remove',version:2}],...over});
test('public city snapshot: field-level allowlist, population only for per capita, no campaign id, stale or foreign refused',()=>{
 const out=city.curatedCitySnapshot(payload(),'city-abcdef1234');
 assert.deepEqual(Object.keys(out.units[0]).sort(),['key','kind','name','participants','population','rank','score','value']);
 assert.equal(out.units[0].population,null,'population hidden unless per_capita');
 assert.ok(!JSON.stringify(out).includes(U(7)),'badges are not in the public city object');
 assert.equal('points' in out.totals,false);
 assert.equal(city.curatedCitySnapshot(payload({city:{...payload().city,normalization:'per_capita'}}),'city-abcdef1234').units[0].population,250);
 assert.throws(()=>city.curatedCitySnapshot(payload(),'city-0000000000'));
 assert.throws(()=>city.curatedCitySnapshot(payload({generated_at:new Date(Date.now()-600000).toISOString()}),'city-abcdef1234'));
 assert.throws(()=>city.curatedCitySnapshot(payload({units:[{...payload().units[0],name:'<script>'}]}),'city-abcdef1234'));
 const b=city.badgeOps(payload(),out);
 assert.deepEqual(b.map(x=>[x.campaign_id,x.op]),[[U(7),'put'],[U(8),'remove']]);
 assert.deepEqual(b[0].body,{version:1,campaign_id:U(7),city:{name:'מבצע',city_name:'עיר',slug:'city-abcdef1234',mode:'schools',phase:'RUNNING'}});
});

// the publisher's city wave, run for real inside a sandbox (dynamic import of _shared/city.mjs through the main loader)
const src=stripTypeScriptTypes(read('supabase/functions/snapshot-publisher/index.ts').replace(/^import \{createClient\} from .*;$/m,''),{mode:'strip'})
 .replace("import('../_shared/city.mjs')","import(globalThis.__cityUrl)");
function boot(api,env){let handler;const box={Deno:{env:{get:k=>env[k]},serve:f=>handler=f},console:{error(){}},URL,TextEncoder,crypto:webcrypto,Response,Request,Headers,Blob,AbortSignal,fetch,createClient:()=>api,
 __cityUrl:new URL('../supabase/functions/_shared/city.mjs',import.meta.url).href};
 vm.runInNewContext(src,box,{importModuleDynamically:vm.constants.USE_MAIN_CONTEXT_DEFAULT_LOADER});return handler;}
function cityApi(){const calls=[],writes=[],removed=[];const ok=d=>({data:d,error:null});let claimed=false;
 return {calls,writes,removed,async rpc(f,p){calls.push([f,p]);switch(f){
  case 'gm_claim_public_revocations':case 'gm_claim_public_snapshots':return ok([]);
  case 'gm_r67_claim_city_snapshots':if(claimed)return ok([]);claimed=true;return ok([{city_id:U(1),claim_token:U(2),slug:'city-abcdef1234'}]);
  case 'gm_r67_city_snapshot_payload':return ok(payload());
  case 'gm_r67_complete_city_snapshot':return ok(true);}return ok(null);},
  storage:{from:()=>({upload:async(path,blob)=>{writes.push([path,JSON.parse(await blob.text())]);return {error:null};},remove:async(paths)=>{removed.push(...paths);return {error:null};}})}};}
const env={SUPABASE_URL:'https://qa.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'k',GIVEMITZ_SNAPSHOT_JOB_SECRET:'x'.repeat(40)};
const req=()=>new Request('https://qa.supabase.co/functions/v1/snapshot-publisher',{method:'POST',headers:{'x-givemitz-job-secret':'x'.repeat(40)}});
test('publisher: the city wave is off by default (no claim, response unchanged)',async()=>{
 const api=cityApi();const r=await boot(api,env)(req());const body=await r.json();
 assert.equal(r.status,200);assert.equal('city_claimed' in body,false);assert.ok(!api.calls.some(([f])=>f.startsWith('gm_r67')));
});
test('publisher: with GIVEMITZ_CITY_SNAPSHOTS_ENABLED=1 one city JSON + badges are written, acked with the published badge versions',async()=>{
 const api=cityApi();const r=await boot(api,{...env,GIVEMITZ_CITY_SNAPSHOTS_ENABLED:'1'})(req());const body=await r.json();
 assert.equal(r.status,200,JSON.stringify(body));assert.equal(body.city_published,1);
 const cityObj=api.writes.find(([p])=>p==='cities/city-abcdef1234.json');assert.ok(cityObj);
 assert.ok(!JSON.stringify(cityObj[1]).includes(U(7)));
 assert.deepEqual(api.writes.filter(([p])=>p.startsWith('city-badges/')).map(([p])=>p),[`city-badges/${U(7)}.json`]);
 assert.deepEqual(api.removed,[`city-badges/${U(8)}.json`]);
 const ack=api.calls.find(([f])=>f==='gm_r67_complete_city_snapshot')[1];
 assert.equal(ack.p_success,true);assert.deepEqual(JSON.parse(JSON.stringify(ack.p_badges)),[{campaign_id:U(7),version:3},{campaign_id:U(8),version:2}]);
});
