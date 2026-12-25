// R52/R54 + publisher allowlist fix: the CDN v2 object carries proof TYPE, task points, flash end, quiz flag, levels,
// personal goal switch, double hour, daily challenge and shop switch, rebuilt field by field. No DB, no network.
import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';import {stripTypeScriptTypes} from 'node:module';import {runInNewContext} from 'node:vm';
const src=readFileSync(new URL('../supabase/functions/snapshot-publisher/index.ts',import.meta.url),'utf8').replace(/^import \{createClient\} from .*;$/m,'');
const box={Deno:{env:{get:k=>({SUPABASE_URL:'https://qa.supabase.co'}[k])},serve(){}},console,URL,TextEncoder,crypto,Response,Request,Headers,Blob,AbortSignal,fetch,createClient:()=>({})};
runInNewContext(stripTypeScriptTypes(src,{mode:'strip'})+'\nglobalThis.v2=curatedSnapshotV2;',box);
const id=n=>`abcdef00-0000-4000-8000-${String(n).padStart(12,'0')}`;
const cfg={campaign_id:id(1),name_privacy:'full',missions:[{id:id(10),title:'T',impact_unit:'u',scheduled_from:null,is_special:true,verify_mode:'MANUAL',field_schema:[{id:'answer',type:'choice',required:true,options:['א','ב']}]}]};
const stats={slug:'campaign-01',generated_at:new Date().toISOString(),campaign:{name:'QA',status:'RUNNING',end_at:null,goal:null,goal_unit:null},totals:{participants:1,points:2,approved_reports:1}};
const now=Date.now(),iso=t=>new Date(t).toISOString();
const mission=x=>({id:id(10),description:'',task_kind:'quiz',repeat_mode:'once',daily_limit:null,...x});
const payload=(m,c={})=>({version:2,slug:'campaign-01',campaign:{id:id(1),name_privacy:'full',...c},groups:[],missions:[m],feed:[],people:[]});
const run=(m,c)=>JSON.parse(JSON.stringify(box.v2(payload(m,c),cfg,stats,{},{version:1})));
test('old SQL (no new keys): nothing new is published (capability = key present)',()=>{
 const out=run(mission({}));
 for(const k of ['proof_mode','points_per_step','available_until','quiz'])assert.equal(k in out.missions[0],false,k);
 for(const k of ['levels','personal_goal_enabled','double_hour','daily_challenge','reward_shop','has_quiz'])assert.equal(k in out.campaign,false,k);
});
test('mission fields: only proof TYPE, points, flash end, quiz flag; junk is normalised, never copied',()=>{
 const out=run(mission({proof_mode:'REQUIRED',points_per_step:30,available_until:iso(now+60000),quiz:true,storage_path:'proofs/x',correct:'ב',proof_id:id(5)}));
 const m=out.missions[0];
 assert.deepEqual([m.proof_mode,m.points_per_step,m.quiz],['REQUIRED',30,true]);
 assert.equal(m.available_until,iso(now+60000));
 assert.doesNotMatch(JSON.stringify(out),/proofs\/|correct|proof_id/);
 const bad=run(mission({proof_mode:'PATH',points_per_step:-1,available_until:'soon',quiz:'yes'})).missions[0];
 assert.equal('proof_mode' in bad,false);assert.equal('points_per_step' in bad,false);assert.equal(bad.available_until,null);assert.equal(bad.quiz,false);
});
test('campaign fields: levels, goal switch, double hour, daily challenge (missions of this campaign only), shop switch',()=>{
 const day={mission_id:id(10),starts_at:iso(now-1000),ends_at:iso(now+1000)};
 const out=run(mission({}),{levels:[{name:'א',icon:'🌱',at:0,extra:1},{name:'ב',icon:'🏆',at:20}],personal_goal_enabled:true,has_quiz:false,double_hour:{starts_at:iso(now),ends_at:iso(now+3600000),x:1},daily_challenge:{multiplier:2,days:[{...day,secret:1}]},reward_shop:true,wallet:{spent:1}});
 assert.deepEqual(out.campaign.levels,[{name:'א',icon:'🌱',at:0},{name:'ב',icon:'🏆',at:20}]);
 assert.equal(out.campaign.personal_goal_enabled,true);assert.deepEqual(Object.keys(out.campaign.double_hour),['starts_at','ends_at']);
 assert.deepEqual(out.campaign.daily_challenge,{multiplier:2,days:[day]});assert.equal(out.campaign.reward_shop,true);assert.equal(out.campaign.has_quiz,false);
 assert.equal('wallet' in out.campaign,false);
 const foreign=run(mission({}),{daily_challenge:{multiplier:2,days:[{...day,mission_id:id(99)}]},double_hour:{starts_at:iso(now+5),ends_at:iso(now)},levels:'<b>',reward_shop:'yes'});
 assert.equal(foreign.campaign.daily_challenge,null);assert.equal(foreign.campaign.double_hour,null);assert.deepEqual(foreign.campaign.levels,[]);assert.equal(foreign.campaign.reward_shop,false);
 assert.equal(run(mission({}),{daily_challenge:{multiplier:4,days:[day]}}).campaign.daily_challenge,null);
});
