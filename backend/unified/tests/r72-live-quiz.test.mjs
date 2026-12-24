// R72 live quiz routes without a database: input checks, error mapping, tokens, rate-limit routes, fail-closed.
import test from 'node:test'
import assert from 'node:assert/strict'
import {quizInput,adminLiveRoute,participantLiveRoute,publicLiveRoute,channelFor} from '../supabase/functions/_shared/live-quiz.mjs'
import {campaignApiRoute,RULES} from '../supabase/functions/_shared/abuse-guard.mjs'

const opts=(...t)=>t.map((x,i)=>({id:`o${i+1}`,text:x}));
const S={scoring:'speed',competition:'solo',teamScore:'average',flow:'board_then_reveal',boardEvery:1,autoAdvanceSec:0,shuffleOptions:false,streakBonus:true,lateJoin:true,theme:'classic',campaign:{affects:true,participation:10,ratePer100:1,winners:[50,30,20],cap:200}};
const Q={title:'חידון',description:'',cover_emoji:'🎯',scheduled_at:null,settings:S,questions:[{id:'q1',kind:'single',text:'?',options:opts('א','ב'),correct:['o1'],timeSec:20,points:'standard'}]};
const CID='11111111-1111-4111-8111-111111111111',U='22222222-2222-4222-8222-222222222222';
const ctx=(rpc)=>({rpc,tokenHash:async t=>'h'.repeat(64),respond:(d,st)=>({status:st,body:d}),env:k=>({})[k],fetch:()=>{throw new Error('no network')}});

test('quizInput keeps only known fields and refuses bad shapes',()=>{
  const q=quizInput({...Q,extra:1,settings:{...S,evil:1}});
  assert.equal(q.extra,undefined);assert.equal(q.settings.evil,undefined);
  for(const bad of [{...Q,title:''},{...Q,title:'<b>x</b>'},{...Q,questions:[]},{...Q,questions:[{...Q.questions[0],options:opts('א')}]},{...Q,questions:[{...Q.questions[0],timeSec:500}]},
    {...Q,settings:{...S,campaign:{...S.campaign,cap:9999}}},{...Q,questions:[{...Q.questions[0],correct:['o9']}]},{...Q,settings:{...S,theme:'neon'}}])
    assert.throws(()=>quizInput(bad));
});
test('a question picture: only this campaign\'s own media file, on our own origin',()=>{
  const m={origin:'https://media.example.com',campaign:CID},f='33333333-3333-4333-8333-333333333333',ok=`https://media.example.com/campaigns/${CID}/cover-${f}.png`;
  const q=(image)=>({...Q,questions:[{...Q.questions[0],image}]});
  assert.deepEqual(quizInput(q({url:ok,alt:' הכותל ',extra:1}),m).questions[0].image,{url:ok,alt:'הכותל'});
  assert.equal(quizInput(Q,m).questions[0].image,undefined);
  for(const bad of [{url:'https://evil.example/x.png',alt:''},{url:ok.replace(CID,U),alt:''},{url:ok+'?x=1',alt:''},{url:'data:image/png;base64,AA',alt:''},{url:ok.replace('.com/','.com.evil.io/'),alt:''},{url:ok,alt:'x'.repeat(121)},{url:ok},'x'])
    assert.throws(()=>quizInput(q(bad),m));
  assert.throws(()=>quizInput(q({url:ok,alt:''}),{origin:undefined,campaign:CID})); // no media storage configured: no pictures
});
test('fails closed: R72 not applied → MODULE_LOCKED, never a crash',async()=>{
  const r=await adminLiveRoute({action:'admin-live-list',campaign_id:CID},U,ctx(async()=>({data:null,error:{code:'PGRST202'}})));
  assert.deepEqual(r,{status:409,body:{code:'MODULE_LOCKED'}});
});
test('database errors map to stable codes',async()=>{
  const map=[['42501','x','FORBIDDEN',403],['P0002','x','NOT_FOUND',404],['40001','Version','VERSION',409],['23514','Closed','CLOSED',409],['23514','Locked','LOCKED',409],['23505','x','ALREADY_RUNNING',409]];
  for(const [code,message,want,st] of map){
    const r=await adminLiveRoute({action:'admin-live-list',campaign_id:CID},U,ctx(async()=>({data:null,error:{code,message}})));
    assert.equal(r.status,st);assert.equal(r.body.code,want);
  }
});
test('participant: an answer never says right or wrong; bad choices are 400 before the database',async()=>{
  let called=0;const c=ctx(async()=>{called++;return {data:{accepted:true},error:null};});
  const base={campaign_id:CID,run_id:CID,profile_id:CID,live_run_id:CID,device_token:'a'.repeat(64)};
  const ok=await participantLiveRoute({...base,action:'participant-live-answer',q:0,choice:['o1']},c);
  assert.deepEqual(ok.body,{accepted:true});
  const bad=await participantLiveRoute({...base,action:'participant-live-answer',q:0,choice:['<x>']},c);
  assert.equal(bad.status,400);assert.equal(called,1);
  const noTok=await participantLiveRoute({...base,device_token:'x',action:'participant-live-state'},c);
  assert.equal(noTok.status,400);
});
test('public: a code that is not a live code is NOT_FOUND without touching the database',async()=>{
  let called=0;const r=await publicLiveRoute({action:'public-live-screen',code:'9abcde'},ctx(async()=>{called++;return {data:null};}));
  assert.equal(r.status,404);assert.equal(called,0);
});
test('realtime token: only with the secret; HS256, one run, short-lived, quiz role (M2: never role authenticated or the user id)',async()=>{
  assert.equal(await channelFor(()=>undefined,CID,'host'),null);
  const env=k=>({GIVEMITZ_QUIZ_RT_SECRET:'s'.repeat(40),SUPABASE_URL:'https://x.supabase.co',GIVEMITZ_PUBLISHABLE_KEY:'sb_publishable_x'})[k];
  const ch=await channelFor(env,CID,'host');
  assert.equal(ch.topic,'quiz:'+CID);assert.equal(ch.url,'wss://x.supabase.co/realtime/v1');
  const body=JSON.parse(Buffer.from(ch.token.split('.')[1],'base64url').toString());
  assert.equal(body.quiz_run,CID);assert.equal(body.role,'gm_quiz_rt');assert.notEqual(body.sub,U);assert.ok(body.exp-body.iat<=15*60);
});
test('camera is refused by the server unless the account has it',async()=>{
  const r=await adminLiveRoute({action:'admin-live-act',campaign_id:CID,run_id:CID,request_id:CID,expected:1,a:{t:'media',mode:'camera',live:true,micOn:true}},U,ctx(async()=>({data:null})));
  assert.deepEqual(r,{status:403,body:{code:'VIDEO_NOT_INCLUDED'}});
});
test('rate limits: per-credential buckets for live play, wide per-network buckets (one school, many phones)',()=>{
  assert.equal(campaignApiRoute({action:'participant-live-answer',device_token:'a'.repeat(64)}).route,'livea');
  assert.equal(campaignApiRoute({action:'participant-live-state',device_token:'a'.repeat(64)}).route,'live');
  assert.equal(campaignApiRoute({action:'public-live-lookup'}).route,'lookup');
  assert.ok(RULES.lookup.ip[0]>=1500); // 500 phones in one hall, a few codes each
  assert.ok(RULES.live.ip[0]>=10000&&RULES.live.cred[0]<=200);
});

const RUN={id:CID,quiz_id:CID,campaign_id:CID,title:'ח',practice:false,code:'123456',settings:S,questions:Q.questions,state:'ANSWER_REVEAL',version:7,q:0,opened_at:null,ends_at:null,paused_from:null,paused_remaining_ms:null,locked:false,state_at:null,host:{},media:{mode:'none',live:false,micOn:false},shown:0,fx:null};
test('the control room reads the split of the answers with the reveal, and only then',async()=>{
  const asked=[];const load=run=>ctx(async n=>{asked.push(n);return {data:n==='gm_r72_distribution'?{counts:{o1:1},answered:1,correct:1,wrong:0,noAnswer:0,eligible:1}:{run,now:1000,players:[{id:U,name:'ד',avatar:'star.4.1'}],answered_now:1,standings:[]}};});
  const read=run=>adminLiveRoute({action:'admin-live-host',campaign_id:CID,run_id:CID},U,load(run));
  assert.equal((await read(RUN)).body.view.reveal.dist.correct,1);
  asked.length=0;await read({...RUN,state:'QUESTION_LOCKED'});assert.deepEqual(asked,['gm_r72_host_load']);
});
test('a player gets the rank together with the result, and a pause does not cost speed points',async()=>{
  const pub={state:'ANSWER_REVEAL',version:7,competition:'solo',question:{index:0,total:1}};
  const c=ctx(async()=>({data:{now:1000,players:1,public:pub,me:{player:{name:'ד',avatar:'star.4.1',removed:false},standing:{score:900,correct:1},rank:3,answers:[{q:0,choice:['o1'],correct:true,points:900}]}}}));
  const r=await participantLiveRoute({action:'participant-live-state',campaign_id:CID,run_id:CID,profile_id:CID,live_run_id:CID,device_token:'a'.repeat(64)},c);
  assert.equal(r.body.me.rank,3);assert.equal(r.body.me.last.points,900);
  const at=t=>new Date(t).toISOString();let core;
  await adminLiveRoute({action:'admin-live-act',campaign_id:CID,run_id:CID,request_id:U,expected:7,a:{t:'resume'}},U,ctx(async(n,a)=>{if(n==='gm_r72_commit'){core=a.p_core;return {data:8};}
    return {data:{run:{...RUN,state:'PAUSED',paused_from:'QUESTION_OPEN',paused_remaining_ms:18000,opened_at:at(1000),ends_at:at(21000)},now:63000,players:[],answered_now:0,standings:[]}};}));
  assert.equal(core.opened_at,61000);assert.equal(core.ends_at,81000);
});
