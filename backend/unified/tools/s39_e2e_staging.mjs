// Real HTTP only. Run on isolated disposable staging with verified owner accounts,
// two freshly issued Turnstile tokens and approved cleanup procedure. No bypass.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
const env=process.env;
const required=['GIVEMITZ_ORIGIN','GIVEMITZ_PUBLISHABLE_KEY','GIVEMITZ_OWNER_EMAIL','GIVEMITZ_OWNER_PASSWORD','GIVEMITZ_FOREIGN_EMAIL','GIVEMITZ_FOREIGN_PASSWORD','GIVEMITZ_TURNSTILE_A','GIVEMITZ_TURNSTILE_B','GIVEMITZ_TEST_SLUG'];
const missing=required.filter(k=>!env[k]);
if(missing.length||env.GIVEMITZ_E2E_CONFIRM!=='disposable-staging'){console.error('BLOCKED: verified disposable staging authorization and configuration required',missing.join(', '));process.exit(2)}
const url='https://npzqmbtnmmdonupjpvlz.supabase.co', origin=env.GIVEMITZ_ORIGIN,key=env.GIVEMITZ_PUBLISHABLE_KEY;
async function login(email,password){const r=await fetch(`${url}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email,password})});assert.ok(r.ok,'verified email login required');const d=await r.json();assert.ok(d.access_token&&d.user?.email_confirmed_at);return d.access_token}
async function request(action,body={},jwt=null,expected=200,code=null,o=origin){const r=await fetch(`${url}/functions/v1/campaign-api`,{method:'POST',headers:{apikey:key,origin:o,'Content-Type':'application/json',...(jwt?{authorization:`Bearer ${jwt}`}:{})},body:JSON.stringify({action,...body})});const d=await r.json();assert.equal(r.status,expected,`${action}: ${d.code||r.status}`);if(code)assert.equal(d.code,code);return d}
async function step(name,f){try{const d=await f();console.log('PASS',name);return d}catch(e){console.error('FAIL',name,e.message);throw e}}
const owner=await login(env.GIVEMITZ_OWNER_EMAIL,env.GIVEMITZ_OWNER_PASSWORD),foreign=await login(env.GIVEMITZ_FOREIGN_EMAIL,env.GIVEMITZ_FOREIGN_PASSWORD);
const {campaign_id:c}=await step('create-campaign',()=>request('create-campaign',{draft:{name:'S39 disposable E2E',org_kind:'community',competition:'group',duration_hours:72,start_mode:'now',groups:[{name:'A',color:'spark'},{name:'B',color:'sky'},{name:'C',color:'sun'}],tasks:[{kind:'good-deed',title:'Daily',points:10,repeat:'daily',daily_limit:2,approval:'MANUAL'}]}},owner));
console.log('TEST_CAMPAIGN_ID',c); // public UUID, not credential
await step('admin-set-slug',()=>request('admin-set-slug',{campaign_id:c,slug:env.GIVEMITZ_TEST_SLUG},owner));
for(const [title,repeat] of [['Once','once'],['Unlimited','unlimited'],['Special','unlimited']])await step(`save mission ${title}`,()=>request('admin-save-draft-mission',{campaign_id:c,mission_id:randomUUID(),expected_version:0,spec:{title,activity_key:'custom',task_kind:'custom',impact_unit:'פעולות',points_per_step:10,repeat_mode:repeat,is_special:title==='Special',...(title==='Special'?{scheduled_from:new Date(Date.now()+86400000).toISOString()}:{})}},owner));
let {campaign}=await request('get-admin-campaign',{campaign_id:c},owner);
await step('brand update',()=>request('admin-update-campaign',{campaign_id:c,expected_version:campaign.version,patch:{name_privacy:'full',description:'QA fixture'}},owner));
await step('activate-free',()=>request('activate-free',{campaign_id:c},owner));
({campaign}=await request('get-admin-campaign',{campaign_id:c},owner));assert.equal(campaign.run_status,'ACTIVE');const run=campaign.run_id;
const {catalog}=await request('admin-mission-catalog',{campaign_id:c},owner);const mission=catalog.missions.find(m=>m.title==='Daily');assert.ok(mission);
const aliasA='S39QA'+randomUUID().slice(0,8),aliasB='S39QB'+randomUUID().slice(0,8);
const enroll=(alias,challenge)=>request('enroll-participant',{campaign_id:c,run_id:run,alias,group_id:campaign.groups[0].id,challenge},null,201);
let a=await step('enroll A',()=>enroll(aliasA,env.GIVEMITZ_TURNSTILE_A));const b=await step('enroll B',()=>enroll(aliasB,env.GIVEMITZ_TURNSTILE_B));
const items=Array.from({length:3},()=>({campaign_id:c,run_id:run,mission_id:mission.id,profile_id:a.profile_id,device_token:a.device_token,client_request_id:randomUUID(),quantity:1,answers:{quantity:1}}));
const results=[];for(const item of items){const r=await request('submit-report-batch',{reports:[item]});results.push(r.results[0])}assert.deepEqual(results.map(r=>r.status),['accepted','accepted','rejected']);assert.equal(results[2].code,'DAILY_LIMIT_REACHED');console.log('PASS recurrence');
const history=(profile=a.profile_id,token=a.device_token)=>request('participant-report-history',{campaign_id:c,profile_id:profile,device_token:token});let h=await history();assert.equal(h.reports.filter(r=>r.status==='PENDING').length,2);assert.equal(h.reports.length,2);
const recovered=await step('recover profile',()=>request('recover-profile',{campaign_id:c,recovery_key:a.recovery_key}));assert.equal(recovered.profile_id,a.profile_id);a=recovered;
await step('owner queue',()=>request('admin-submission-queue',{campaign_id:c,status:'ALL'},owner));await step('approve',()=>request('approve-submissions-batch',{submission_ids:[results[0].submission_id]},owner));await step('reject',()=>request('reject-submissions-batch',{submission_ids:[results[1].submission_id],reason:'בדיקת QA'},owner));
h=await history();assert.ok(h.reports.some(r=>r.status==='APPROVED'));assert.ok(h.reports.some(r=>r.status==='REJECTED'&&r.reason==='בדיקת QA'));await step('progress',()=>request('participant-progress',{run_id:run,profile_id:a.profile_id,device_token:a.device_token}));
await step('foreign campaign denied',()=>request('admin-list-participants',{campaign_id:c},foreign,403,'FORBIDDEN'));await step('foreign profile denied',()=>request('participant-report-history',{campaign_id:c,profile_id:b.profile_id,device_token:a.device_token},null,403,'FORBIDDEN'));await step('foreign origin denied',()=>request('get-admin-campaign',{campaign_id:c},owner,403,'FORBIDDEN','https://unapproved.invalid'));
const cdn=`${url}/storage/v1/object/public/givemitz-public-snapshots/snapshots-v2/${env.GIVEMITZ_TEST_SLUG}.json`;
async function waitSnapshot(pred){const until=Date.now()+180000;while(Date.now()<until){const r=await fetch(cdn,{cache:'no-store'});if(r.ok){const d=await r.json();if(d.version===2&&pred(d))return d}await new Promise(r=>setTimeout(r,5000))}throw Error('CDN snapshot condition not met in 180 seconds')}
await step('public v2 approved points and delayed feed',()=>waitSnapshot(d=>d.groups.some(g=>g.points===10)&&d.feed.some(f=>f.name===aliasA)));
({campaign}=await request('get-admin-campaign',{campaign_id:c},owner));await request('admin-update-campaign',{campaign_id:c,expected_version:campaign.version,patch:{name_privacy:'hidden'}},owner);await step('hidden removes aliases',()=>waitSnapshot(d=>d.campaign.name_privacy==='hidden'&&!JSON.stringify(d).includes(aliasA)&&!JSON.stringify(d).includes(aliasB)&&d.people.length===0));
console.log('Candidate flow complete; run approved cleanup before repeating.');
