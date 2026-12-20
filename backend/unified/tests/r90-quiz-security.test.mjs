// Finish 2, part C (M1, M2): live quiz tokens and the listener media routes, without a database or network.
// The database side (the gm_quiz_rt role and its Realtime policies) is in supabase/candidates/tests/r90_test.sql.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {runInNewContext} from 'node:vm'
import {webcrypto} from 'node:crypto'
import * as shopCore from '../supabase/functions/_shared/reward-shop.mjs'
import {participantLiveRoute,channelFor,isQuizToken,mediaHandle,QUIZ_RT_TTL} from '../supabase/functions/_shared/live-quiz.mjs'

const RUN='11111111-1111-4111-8111-111111111111',P='22222222-2222-4222-8222-222222222222',U='33333333-3333-4333-8333-333333333333'
const ENV={GIVEMITZ_QUIZ_RT_SECRET:'s'.repeat(40),SUPABASE_URL:'https://x.supabase.co',GIVEMITZ_PUBLISHABLE_KEY:'sb_publishable_x',
  GIVEMITZ_QUIZ_MEDIA_ENABLED:'true',GIVEMITZ_CF_RT_APP_ID:'app',GIVEMITZ_CF_RT_APP_SECRET:'cf-secret'}
const env=k=>ENV[k]
const claims=t=>JSON.parse(Buffer.from(t.split('.')[1],'base64url').toString())
const base={campaign_id:RUN,run_id:RUN,profile_id:P,live_run_id:RUN,device_token:'a'.repeat(64)}
function ctx({media={host_session:'host-session-1234',tracks:[{trackName:'audio-x',kind:'audio'}]},mediaError=null,state=null}={}){
  const rpcs=[],sfu=[]
  return {rpcs,sfu,
    rpc:async(name,args)=>{rpcs.push({name,args});if(name==='gm_r72_media_get')return mediaError?{data:null,error:mediaError}:{data:media,error:null};if(name==='gm_r72_state')return {data:state,error:null};return {data:null,error:null}},
    tokenHash:async()=>'h'.repeat(64),respond:(d,st)=>({status:st,body:d}),env,
    fetch:async(url,init)=>{sfu.push({url,method:init.method});const j=url.endsWith('/sessions/new')?{sessionId:'sess-'+sfu.length}:url.includes('/tracks/new')?{tracks:[{mid:'0'}],requiresImmediateRenegotiation:false}:{};return {ok:true,json:async()=>j}}}
}

test('M2: the channel token is not an account token: own role and audience, random subject, 15 minutes, one run',async()=>{
  const a=await channelFor(env,RUN,'player'),b=await channelFor(env,RUN,'player')
  const c=claims(a.token)
  assert.equal(c.role,'gm_quiz_rt');assert.equal(c.aud,'gm-quiz');assert.equal(c.quiz_run,RUN);assert.equal(c.quiz_role,'player')
  assert.notEqual(c.role,'authenticated')
  assert.match(c.sub,/^[0-9a-f-]{36}$/);assert.notEqual(c.sub,claims(b.token).sub);assert.ok(![P,U,RUN].includes(c.sub))
  assert.ok(c.exp-c.iat<=15*60&&QUIZ_RT_TTL===900);assert.ok(a.expiresAt<=Date.now()+15*60*1000+1000)
  assert.equal(await channelFor(env,RUN,'admin'),null)
  assert.equal(await channelFor(()=>undefined,RUN,'player'),null)
  assert.ok(isQuizToken(a.token))
  const account='h.'+Buffer.from(JSON.stringify({sub:U,role:'authenticated',aud:'authenticated',exp:9e9,session_id:RUN})).toString('base64url')+'.s'
  assert.equal(isQuizToken(account),false);assert.equal(isQuizToken('garbage'),false)
})

test('M2: campaign-api refuses a quiz token before it looks up a user',async()=>{
  const js=stripTypeScriptTypes(readFileSync(new URL('../supabase/functions/campaign-api/index.ts',import.meta.url),'utf8').replace(/^import .*;$/gm,''),{mode:'strip'})
  let handler,getUser=0;const calls=[]
  const sdk={auth:{getUser:async()=>{getUser++;return {data:{user:{id:U}},error:null}}},rpc:async(name,args)=>{calls.push(name);return {data:true,error:null}}}
  const e={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fake',GIVEMITZ_ALLOWED_ORIGINS:'https://app.givemitz.test'}
  runInNewContext(js,{...shopCore,Deno:{env:{get:k=>e[k]},serve:h=>handler=h},createClient:()=>sdk,Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,atob,crypto:webcrypto,console,fetch:async()=>{throw Error('Unexpected network')}})
  // the old token shape (role authenticated + the real user id + quiz claims) and the new one: both refused, 401, no lookup
  const old='h.'+Buffer.from(JSON.stringify({sub:U,role:'authenticated',aud:'authenticated',quiz_run:RUN,quiz_role:'host',exp:Math.floor(Date.now()/1000)+600})).toString('base64url')+'.s'
  const now=(await channelFor(env,RUN,'host')).token
  for(const t of [old,now]){
    const r=await handler(new Request('https://project.supabase.co/functions/v1/campaign-api',{method:'POST',headers:{origin:'https://app.givemitz.test','content-type':'application/json',authorization:'Bearer '+t},body:JSON.stringify({action:'admin-list-participants',campaign_id:RUN})}))
    assert.equal(r.status,401);assert.equal((await r.json()).code,'UNAUTHENTICATED')
  }
  assert.equal(getUser,0);assert.equal(calls.length,0)
})

test('M1: answer and close need the signed handle of a session made for this player, after the database says they still play',async()=>{
  // listen: a handle bound to (run, player, session)
  let h=ctx();const l=await participantLiveRoute({...base,action:'participant-live-media',op:'listen'},h)
  assert.equal(l.status,200);assert.equal(typeof l.body.handle,'string');assert.equal(l.body.handle,await mediaHandle(env,RUN,P,l.body.sessionId))
  const sdp='v=0\r\no=- 1 1 IN IP4 0.0.0.0\r\ns=-\r\nt=0 0\r\n'
  // no handle, or a handle of another player or another session: refused before the SFU is touched
  for(const handle of [undefined,'x'.repeat(43),await mediaHandle(env,RUN,U,l.body.sessionId),await mediaHandle(env,RUN,P,'someone-elses-session')]){
    h=ctx()
    const r=await participantLiveRoute({...base,action:'participant-live-media',op:'close',session:l.body.sessionId,handle,mids:['0']},h)
    assert.ok(r.status===400||r.status===403,String(r.status));assert.equal(h.sfu.length,0)
  }
  // a valid handle, but the database says this is not a player of the run (removed, other run, bad credential): refused, no SFU call
  h=ctx({mediaError:{code:'42501',message:'Not player'}})
  let r=await participantLiveRoute({...base,action:'participant-live-media',op:'close',session:l.body.sessionId,handle:l.body.handle,mids:['0']},h)
  assert.equal(r.status,403);assert.equal(h.sfu.length,0);assert.equal(h.rpcs[0].name,'gm_r72_media_get')
  // the right player, the right session: allowed
  h=ctx()
  r=await participantLiveRoute({...base,action:'participant-live-media',op:'close',session:l.body.sessionId,handle:l.body.handle,mids:['0']},h)
  assert.equal(r.status,200);assert.equal(h.sfu.length,1);assert.match(h.sfu[0].url,/tracks\/close$/)
  h=ctx()
  r=await participantLiveRoute({...base,action:'participant-live-media',op:'answer',session:l.body.sessionId,handle:l.body.handle,answer:sdp},h)
  assert.equal(r.status,200);assert.match(h.sfu[0].url,/renegotiate$/)
  // media off without the secret: no handle, no listening
  const noSecret={...ctx(),env:k=>k==='GIVEMITZ_QUIZ_RT_SECRET'?undefined:ENV[k]}
  r=await participantLiveRoute({...base,action:'participant-live-media',op:'listen'},noSecret)
  assert.equal(r.status,409)
})

test('M2: renewing the channel needs a joined player who was not removed',async()=>{
  const me=(player)=>({now:Date.now(),players:1,lobby:[],public:null,me:{player}})
  let r=await participantLiveRoute({...base,action:'participant-live-state',renew:true},ctx({state:me(null)}))
  assert.equal(r.status,403)
  r=await participantLiveRoute({...base,action:'participant-live-state',renew:true},ctx({state:me({name:'א',avatar:'fox.1.2',removed:true})}))
  assert.equal(r.status,403)
  r=await participantLiveRoute({...base,action:'participant-live-state',renew:true},ctx({state:me({name:'א',avatar:'fox.1.2',removed:false})}))
  assert.equal(r.status,200);assert.equal(claims(r.body.channel.token).role,'gm_quiz_rt')
  r=await participantLiveRoute({...base,action:'participant-live-state'},ctx({state:me({name:'א',avatar:'fox.1.2',removed:false})}))
  assert.equal(r.status,200);assert.equal(r.body.channel,undefined)
})
