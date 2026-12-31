// R60 platform-admin Edge: server-side operator gate, aal2, recent MFA for writes, allow-listed arguments, no secrets.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {adminArgs,capabilities,createAdminHandler,READS,WRITES} from '../supabase/functions/platform-admin/core.mjs';
import {mfaAge} from '../supabase/functions/_shared/r60-edge.mjs';

const operator='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',owner='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',org='cccccccc-cccc-4ccc-8ccc-cccccccccccc',origin='https://app.example.test';
const NOW=1_800_000_000;
const jwt=(sub,extra={})=>'h.'+Buffer.from(JSON.stringify({sub,role:'authenticated',aud:'authenticated',exp:NOW+600,aal:'aal2',amr:[{method:'password',timestamp:NOW-3000},{method:'totp',timestamp:NOW-60}],...extra})).toString('base64url')+'.s';
function boot(envOver={},factors=[{status:'verified'}]){
 const calls=[];
 const env={GIVEMITZ_ALLOWED_ORIGINS:origin,GIVEMITZ_R60_ADMIN_ENABLED:'true',GIVEMITZ_GROW_MAKE_SIGNING_SECRET:'super-secret-value-'.repeat(3),GIVEMITZ_GROW_MAKE_MODE:'sandbox',GIVEMITZ_R22_HEALTH_ENABLED:'true',GIVEMITZ_ENVIRONMENT:'staging',...envOver};
 const rpc=async(name,args)=>{calls.push({name,args});
  if(name==='gm_s46_actor_allowed')return true;
  if((name==='gm_s46_operator'||name==='gm_r60_admin')&&args.p_actor!==operator)throw Object.assign(new Error('Forbidden'),{code:'42501'});
  if(name==='gm_s46_operator')return null;
  if(name==='gm_r60_admin'&&args.p_action==='support-update'&&args.p_args.version===1)throw Object.assign(new Error('Request version conflict'),{code:'23514',message:'Request version conflict'});
  return {ok:args.p_action};};
 const getUser=async t=>({data:{user:{id:JSON.parse(Buffer.from(t.split('.')[1],'base64url')).sub,email_confirmed_at:'2026-01-01',factors}}});
 const h=createAdminHandler({env:k=>env[k],rpc,getUser,now:()=>NOW});
 const post=(body,token=jwt(operator))=>h(new Request('https://edge.test/platform-admin',{method:'POST',headers:{'content-type':'application/json',origin,...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(body)}));
 return {post,calls,env};
}

test('operator reads pass through the SQL gate with allow-listed arguments only',async()=>{
 const b=boot();
 const r=await b.post({action:'customers',q:' noam ',limit:20,p_actor:owner,sql:'drop'});assert.equal(r.status,200);
 const c=b.calls.find(x=>x.name==='gm_r60_admin');assert.equal(c.args.p_actor,operator);assert.deepEqual(c.args.p_args,{limit:20,offset:0,q:'noam'});
 for(const a of READS){const x=boot();const body={action:a,...(a==='customer'?{organization_id:org}:{})};assert.equal((await x.post(body)).status,200,a);}
});

test('a signed-in owner who is not an operator is refused by the server (SQL gate), also for capabilities',async()=>{
 const b=boot();
 assert.equal((await b.post({action:'status'},jwt(owner))).status,403);
 assert.equal((await b.post({action:'capabilities'},jwt(owner))).status,403);
});

test('no second factor set up: reads and writes open to the operator with the account alone, and to nobody else',async()=>{
 const aal1={aal:'aal1',amr:[{method:'oauth',timestamp:NOW-3000}]},write={action:'price-save',code:'regular',amount_agorot:9900,version:1,reason:'price change'};
 for(const f of [undefined,[],[{status:'unverified'}]]){
  for(const body of [{action:'status'},write]){const b=boot({},f===undefined?null:f);assert.equal((await b.post(body,jwt(operator,aal1))).status,200);assert.equal((await b.post(body,jwt(owner,aal1))).status,403);}
 }
 const set=boot();assert.equal((await (await set.post(write,jwt(operator,aal1))).json()).code,'MFA_REQUIRED');
});
test('aal1 session, OAuth token, missing token, foreign origin and disabled console are refused before any query',async()=>{
 const b=boot();
 assert.equal((await b.post({action:'status'},jwt(operator,{aal:'aal1'}))).status,403);
 assert.equal((await b.post({action:'status'},jwt(operator,{client_id:'mcp-client'}))).status,403);
 assert.equal((await b.post({action:'status'},null)).status,401);
 assert.ok(!b.calls.some(x=>x.name==='gm_r60_admin'));
 const r=await boot().post;void r;
 const off=boot({GIVEMITZ_R60_ADMIN_ENABLED:''});assert.equal((await off.post({action:'status'})).status,409);assert.equal(off.calls.length,0);
 const evil=createAdminHandler({env:k=>({GIVEMITZ_ALLOWED_ORIGINS:origin,GIVEMITZ_R60_ADMIN_ENABLED:'true'})[k],rpc:async()=>{throw new Error('no')},getUser:async()=>({})});
 assert.equal((await evil(new Request('https://e.test',{method:'POST',headers:{origin:'https://evil.test','content-type':'application/json'},body:'{"action":"status"}'}))).status,403);
});

test('sensitive actions need a second factor from the last 10 minutes (re-authentication)',async()=>{
 const stale=jwt(operator,{amr:[{method:'totp',timestamp:NOW-3600}]});
 const fresh=jwt(operator);
 const writes={'exception-resolve':{id:org,status:'REFUNDED',reason:'Refunded in sandbox'},'support-update':{id:org,status:'RESOLVED',reply:'Done',version:2},'incident-save':{title:'Payments slow',severity:'minor',status:'investigating'},
  'coupon-save':{code:'SPRING27',basis_points:1500,max_redemptions:10,expires_at:'2027-03-01T00:00:00Z',active:true,applies_to:['regular'],reason:'Spring campaign'},
  'agreement-save':{organization_id:org,basis_points:2000,campaign_quota:10,expires_at:'2027-09-01T00:00:00Z',reason:'Network agreement'},'price-save':{code:'regular',amount_agorot:25900,version:3,reason:'Price review'}};
 assert.deepEqual(Object.keys(writes).sort(),[...WRITES].sort());
 for(const [action,body] of Object.entries(writes)){
  const b=boot();
  const r=await b.post({action,...body},stale);assert.equal(r.status,403,action);assert.equal((await r.json()).code,'REAUTH_REQUIRED');
  assert.ok(!b.calls.some(x=>x.name==='gm_r60_admin'),action);
  assert.equal((await b.post({action,...body},fresh)).status,200,action);
 }
 // Reads do not need re-authentication.
 assert.equal((await boot().post({action:'status'},stale)).status,200);
 assert.equal(mfaAge({amr:[{method:'password',timestamp:NOW}]},NOW),Infinity);
});

test('optimistic versions surface as VERSION_CONFLICT; invalid write arguments never reach SQL',async()=>{
 const b=boot();
 const r=await b.post({action:'support-update',id:org,status:'IN_PROGRESS',version:1});assert.equal(r.status,409);assert.equal((await r.json()).code,'VERSION_CONFLICT');
 for(const [a,body] of [['coupon-save',{code:'x',basis_points:1500,max_redemptions:1,expires_at:'2027-01-01',active:true,applies_to:['regular'],reason:'short code'}],['coupon-save',{code:'GOODCODE',basis_points:9500,max_redemptions:1,expires_at:'2027-01-01',active:true,applies_to:['regular'],reason:'too much off'}],
  ['coupon-save',{code:'GOODCODE',basis_points:500,max_redemptions:1,expires_at:'2027-01-01',active:true,applies_to:['vip'],reason:'bad target'}],['support-update',{id:org,status:'RESOLVED',version:2}],['exception-resolve',{id:org,status:'APPLIED',reason:'not allowed'}],
  ['price-save',{code:'regular',amount_agorot:50,version:1,reason:'too cheap'}],['incident-save',{title:'x',severity:'minor',status:'investigating'}],['customers',{q:'x'.repeat(61)}],['purchases',{state:'ALL'}],['audit',{before:'yesterday'}]]){
  const x=boot();assert.equal((await x.post({action:a,...body})).status,400,`${a} ${JSON.stringify(body)}`);assert.ok(!x.calls.some(c=>c.name==='gm_r60_admin'));
 }
 assert.deepEqual(adminArgs('coupon-save',{code:' spring27 ',basis_points:1500,max_redemptions:10,expires_at:'2027-03-01T00:00:00Z',active:true,applies_to:['regular','regular','upgrade'],reason:' Spring '}),{basis_points:1500,max_redemptions:10,expires_at:'2027-03-01T00:00:00.000Z',active:true,applies_to:['regular','upgrade'],reason:'Spring',code:'SPRING27',version:0});
});

test('capabilities report environment switches as booleans and secrets only as configured or not',async()=>{
 const b=boot();const r=await b.post({action:'capabilities'});assert.equal(r.status,200);const c=await r.json();
 assert.equal(c.environment,'staging');assert.equal(c.flags.billing_sandbox,true);assert.equal(c.flags.control_health,true);assert.equal(c.flags.raffle_draws,false);assert.equal(c.configured.grow_make_signing,true);assert.equal(c.configured.turnstile,false);
 const s=JSON.stringify(c);assert.ok(!s.includes('super-secret'));assert.ok(Object.values(c.flags).every(v=>typeof v==='boolean'));
 assert.equal(capabilities(k=>({GIVEMITZ_ENVIRONMENT:'<script>'})[k]).environment,'unknown');
});
