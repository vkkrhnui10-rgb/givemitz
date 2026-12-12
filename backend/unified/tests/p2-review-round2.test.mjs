// Phase 2 review round 2 (independent reviewer, 2026-12-12): node checks for the findings fixed outside SQL, plus static guards
// for the SQL fix. DB repro: tests/p2_review_round2_pg17.sql (prints P2_REVIEW_R2_CLEAN).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as city from '../supabase/functions/_shared/city.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const U=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const now=new Date().toISOString();
// the shape gm_r67_city_snapshot_payload returned in the repro: one unit with window points -30 (correction inside the window
// for points earned before it; the run balance itself stays >= 0)
const payload=(over={})=>({version:1,slug:'city-abcdef1234',generated_at:now,
 city:{name:'מבצע עירוני',city_name:'בית שמש',mode:'schools',metric:'points',impact_unit:null,normalization:'none',min_participants:5,description:'',starts_at:now,ends_at:now,phase:'RUNNING'},
 totals:{units:2,participants:12,value:-10},goal:null,
 units:[{key:U(1),name:'א',kind:'school',participants:2,value:20,score:20,rank:1,population:null},{key:U(2),name:'ב',kind:'school',participants:10,value:-30,score:-30,rank:2,population:null}],
 messages:[],badges:[],...over});

test('P2-R2-02: a negative window value is published (it no longer stops the whole city board)',()=>{
 const out=city.curatedCitySnapshot(payload(),'city-abcdef1234');
 assert.equal(out.units[1].value,-30);
 assert.equal(out.units[1].score,-30);
 assert.equal(out.totals.value,-10);
 const goal=city.curatedCitySnapshot(payload({city:{...payload().city,mode:'city_goal'},goal:{amount:100,value:-10,milestones:[{pct:25,reached:false}]}}),'city-abcdef1234');
 assert.equal(goal.goal.value,-10);
});

test('P2-R2-02: counts stay non-negative and non-finite numbers are still refused',()=>{
 assert.throws(()=>city.curatedCitySnapshot(payload({units:[{...payload().units[0],participants:-1}]}),'city-abcdef1234'));
 assert.throws(()=>city.curatedCitySnapshot(payload({totals:{units:2,participants:-3,value:1}}),'city-abcdef1234'));
 assert.throws(()=>city.curatedCitySnapshot(payload({units:[{...payload().units[0],value:Number.NaN}]}),'city-abcdef1234'));
 assert.throws(()=>city.curatedCitySnapshot(payload({units:[{...payload().units[0],score:'1'}]}),'city-abcdef1234'));
 assert.throws(()=>city.curatedCitySnapshot(payload({goal:{amount:-1,value:1,milestones:[]}}),'city-abcdef1234'));
});

test('P2-R2-01: removing a student also scrubs the copies of the name (R56 box greeting, R58 certificate drafts)',()=>{
 const r63=read('supabase/candidates/r63_schools_remote_learning_candidate.sql');
 const i=r63.indexOf('CREATE FUNCTION public.gm_r63_erase('),body=r63.slice(i,r63.indexOf('$f$;',i));
 assert.ok(i>=0);
 assert.match(body,/UPDATE public\.gm_r56_box_grants SET content=/);
 assert.match(body,/kind'='greeting'/);
 assert.match(body,/UPDATE public\.gm_r58_drafts SET data=jsonb_set\(data,'\{people\}'/);
 assert.match(body,/to_regclass\('public\.gm_r56_box_grants'\) IS NOT NULL/,'R63 still applies without R56');
});
