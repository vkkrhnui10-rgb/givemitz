import {finalInput,finalApproval,finalReceipt,finalStatus} from './final-raffle.mjs';
import {bonusConfig,bonusWrite} from '../_shared/bonus-windows.mjs';
import {itemInput,ownerCatalog,ownerItems,ownerOrders,ownerResolution} from '../_shared/reward-shop.mjs';
import {dailySchedule,dailyDay,dailyApproval,dailyReceipt,dailyStatus} from './daily-raffle.mjs';
import {raffleReview} from './raffle-review.mjs';
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {TYPES} from './core.mjs';
import {publicationTypes,publicationDraft} from './publication.mjs';
import {MESSAGE_TYPES,messageOptions,availableTypes,composeMessage,parseSelection,selectionPrompt,coachPlan} from './messages.mjs';
const api=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
const origins=(Deno.env.get('GIVEMITZ_ALLOWED_ORIGINS')||'').split(',').map(s=>s.trim()).filter(Boolean);
const uuid=(s:unknown)=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
function claimsOf(token:string){const part=token.split('.')[1];return JSON.parse(atob(part.replace(/-/g,'+').replace(/_/g,'/')));}
async function boundedBody(req:Request){const reader=req.body?.getReader();if(!reader)throw Error('INVALID_BODY');const chunks:Uint8Array[]=[];let n=0;try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>16384)throw Error('REQUEST_TOO_LARGE');chunks.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length}return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
async function rpc(name:string,args:Record<string,unknown>){const {data,error}=await api.rpc(name,args);if(error)throw error;return data;}
function configuredProvider(provider:string){if(Deno.env.get('GIVEMITZ_AI_LIVE_ENABLED')!=='true')return false;return provider==='gemini'?!!(Deno.env.get('GIVEMITZ_GEMINI_KEY')&&/^gemini-[a-z0-9.-]+$/.test(Deno.env.get('GIVEMITZ_GEMINI_MODEL')||'')):provider==='openai'?!!(Deno.env.get('GIVEMITZ_OPENAI_KEY')&&/^gpt-[a-z0-9.-]+$/.test(Deno.env.get('GIVEMITZ_OPENAI_MODEL')||'')):false;}
async function boundedProviderJson(res:Response){
 const reader=res.body?.getReader();if(!reader)throw Error('INVALID_PROVIDER_RESPONSE');
 const decoder=new TextDecoder('utf-8',{fatal:true});let bytes=0,text='';
 try{while(true){const {done,value}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>65536)throw Error('PROVIDER_RESPONSE_TOO_LARGE');text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
async function providerText(provider:string,prompt:string){
 if(!configuredProvider(provider)||new TextEncoder().encode(prompt).length>8192)return null;
 let out;
 if(provider==='gemini'){
  const key=Deno.env.get('GIVEMITZ_GEMINI_KEY'),model=Deno.env.get('GIVEMITZ_GEMINI_MODEL');if(!key||!model||!/^gemini-[a-z0-9.-]+$/.test(model))return null;
  const res=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,{method:'POST',redirect:'error',headers:{'content-type':'application/json','x-goog-api-key':key},body:JSON.stringify({contents:[{parts:[{text:prompt}]}],generationConfig:{maxOutputTokens:128}}),signal:AbortSignal.timeout(12000)});if(!res.ok)return null;out=(await boundedProviderJson(res)).candidates?.[0]?.content?.parts?.[0]?.text;
 } else if(provider==='openai'){
  const key=Deno.env.get('GIVEMITZ_OPENAI_KEY'),model=Deno.env.get('GIVEMITZ_OPENAI_MODEL');if(!key||!model||!/^gpt-[a-z0-9.-]+$/.test(model))return null;
  const res=await fetch('https://api.openai.com/v1/responses',{method:'POST',redirect:'error',headers:{'content-type':'application/json',authorization:`Bearer ${key}`},body:JSON.stringify({model,input:prompt,max_output_tokens:128}),signal:AbortSignal.timeout(12000)});if(!res.ok)return null;out=(await boundedProviderJson(res)).output?.flatMap((x:any)=>x.content||[]).find((x:any)=>x.type==='output_text')?.text;
 }
 return typeof out==='string'&&out.length<=512?out.trim():null;
}
async function generate(provider:string,style:string,type:string){
 const titles=messageOptions({org_kind:style},type).title;
 const out=await providerText(provider,'בחר רק כותרת אחת בדיוק כפי שהיא מופיעה ברשימה, ללא שינוי: '+JSON.stringify(titles));
 return titles.includes(out)?out:null;
}
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','vary':'Origin','x-content-type-options':'nosniff',...(origins.includes(origin)?{'access-control-allow-origin':origin}:{}),'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization,apikey,content-type'};
 const reply=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers});
 const fail=(code:string,status:number)=>reply({code,error:status===403?'אין הרשאה לפעולה זו.':status===401?'יש להתחבר מחדש.':'לא ניתן להשלים את הפעולה.'},status);
 if(!origins.includes(origin))return fail('FORBIDDEN',403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});if(req.method!=='POST')return fail('METHOD_NOT_ALLOWED',405);
 try{
  const token=req.headers.get('authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];if(!token||token.length>16384||token.split('.').length!==3||!token.split('.').every(Boolean))return fail('UNAUTHENTICATED',401);
  // M2 (finish 2): a live quiz Realtime token is never an account token; refused before any user lookup
  {let q;try{q=claimsOf(token)}catch{q=null};if(q&&typeof q==='object'&&(q.quiz_run!==undefined||q.quiz_role!==undefined||q.role==='gm_quiz_rt'||q.aud==='gm-quiz'||(Array.isArray(q.aud)&&q.aud.includes('gm-quiz'))))return fail('UNAUTHENTICATED',401);}
  const {data,error}=await api.auth.getUser(token);if(error||!data.user||!data.user.email_confirmed_at)return fail('UNAUTHENTICATED',401);const actor=data.user.id;
  let claims;try{claims=claimsOf(token)}catch{return fail('UNAUTHENTICATED',401)};if(!claims||claims.sub!==actor||claims.client_id!=null||claims.role!=='authenticated'||claims.aud!=='authenticated'||!Number.isFinite(claims.exp)||claims.exp<=Date.now()/1000)return fail('FORBIDDEN',403);
  if(await rpc('gm_s46_actor_allowed',{p_actor:actor})!==true)return fail('FORBIDDEN',403);
  let raw;try{raw=await boundedBody(req)}catch(e){return fail((e as Error).message==='REQUEST_TOO_LARGE'?'REQUEST_TOO_LARGE':'INVALID_INPUT',(e as Error).message==='REQUEST_TOO_LARGE'?413:400)};let b;try{b=JSON.parse(raw)}catch{return fail('INVALID_INPUT',400)};
  if(!b||typeof b!=='object'||Array.isArray(b)||typeof b.action!=='string')return fail('INVALID_INPUT',400);
  const c=b.campaign_id;if(!['team-accept','my-campaigns'].includes(b.action)&&!b.action.startsWith('control-')&&!uuid(c))return fail('INVALID_INPUT',400);
  const args={p_actor:actor,p_campaign:c};
  if(b.action.startsWith('control-')){
   const action=b.action.slice(8);
   // Owner's decision, 1.1.2027: a second factor is the operator's choice. Whoever set one up is asked for it here, on every route but the
   // emergency switch; whoever did not enters with the account alone. The SQL of every control route checks the operator row either way.
   const second=(Array.isArray(data.user.factors)?data.user.factors:[]).some((f:any)=>f?.status==='verified');
   if((second&&claims.aal!=='aal2'&&action!=='emergency-set')||claims.sub!==actor)return fail('MFA_REQUIRED',403);
   // R105: like platform-admin (R60), with a second factor set up an operator write needs a check from the last 10 minutes
   if(second&&['price-save','discount-save','grant','payment-record','capacity-set','account-suspend','extend','raffle-approve','raffle-daily-approve','raffle-final-approve','kind-defaults-set','style-library-save','setting','asset-save'].includes(action)){
    const now=Date.now()/1000,fresh=(Array.isArray(claims.amr)?claims.amr:[]).some((m:any)=>m&&typeof m==='object'&&['totp','mfa/totp','webauthn','mfa/webauthn','phone','mfa/phone'].includes(m.method)&&Number.isFinite(m.timestamp)&&now-m.timestamp>=-60&&now-m.timestamp<=600);
    if(!fresh)return fail('REAUTH_REQUIRED',403);
   }
   if(action==='raffle-review'){
    // R79: an operator reads the saved rules and the approvals before approving (reads only)
    if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true')return fail('DISABLED',409);
    if(!uuid(c))return fail('INVALID_INPUT',400);
    const campaign=c.toLowerCase();return reply(raffleReview(await rpc('gm_r79_raffle_review',{p_actor:actor,p_campaign:campaign}),campaign));
   }
   // R82: the raffles waiting for the operator's approval, and a read-only, audited view of one customer campaign
   if(action==='raffle-waiting'){
    if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true')return fail('DISABLED',409);
    return reply(await rpc('gm_r82_raffle_waiting',{p_actor:actor}));
   }
   if(action==='campaign-view'){
    if(!uuid(c)||typeof b.reason!=='string'||b.reason.trim().length<5||b.reason.length>300||/[\u0000-\u001f\u007f]/.test(b.reason))return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r82_operator_view',{p_actor:actor,p_campaign:c.toLowerCase(),p_reason:b.reason.trim()}));
   }
   // R122: the platform's emergency switch. An empty name turns it off.
   if(action==='emergency-set'){
    if(typeof b.name!=='string'||b.name.length>40||/[\u0000-\u001f\u007f]/.test(b.name))return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r122_emergency_set',{p_actor:actor,p_name:b.name.trim()}));
   }
   // R84: the recommended add-ons per kind of organization, set by the operator
   if(action==='kind-defaults')return reply(await rpc('gm_r84_kind_defaults_get',{p_actor:actor}));
   if(action==='kind-defaults-set'){
    if(typeof b.kind!=='string'||!/^[a-z]{3,12}$/.test(b.kind)||!Array.isArray(b.addons)||b.addons.length>6||b.addons.some((x:unknown)=>typeof x!=='string'||!/^[a-z-]{2,20}$/.test(x))||(b.reason!==undefined&&(typeof b.reason!=='string'||b.reason.length>300||/[\u0000-\u001f\u007f]/.test(b.reason))))return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r84_kind_defaults_set',{p_actor:actor,p_kind:b.kind,p_addons:b.addons,p_reason:b.reason??null}));
   }
   if(action==='raffle-final-approve'){
    if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true'||Deno.env.get('GIVEMITZ_R36_FINAL_RAFFLES_ENABLED')!=='true')return fail('DISABLED',409);
    if(!uuid(c)||b.confirmed!==true)return fail('INVALID_INPUT',400);
    let input;try{input=finalInput(b.prizes,b.terms_text)}catch{return fail('INVALID_INPUT',400);}
    const campaign=c.toLowerCase(),h=await sha(input.terms_text);
    return reply(finalApproval(await rpc('gm_r36_approve_final',{p_actor:actor,p_campaign:campaign,p_prizes:input.prizes,p_terms:input.terms_text}),campaign,input.prizes,h));
   }
   if(action==='raffle-daily-approve'){
    if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true'||Deno.env.get('GIVEMITZ_R29_DAILY_RAFFLES_ENABLED')!=='true')return fail('DISABLED',409);
    if(!uuid(c)||b.confirmed!==true)return fail('INVALID_INPUT',400);
    let schedule;try{schedule=dailySchedule(b.schedule)}catch{return fail('INVALID_INPUT',400)};
    const campaign=c.toLowerCase();return reply(dailyApproval(await rpc('gm_r29_approve_daily',{p_actor:actor,p_campaign:campaign,p_schedule:schedule}),campaign,schedule));
   }
   if(action==='raffle-approve'){
    if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true')return fail('DISABLED',409);
    if(!uuid(c)||b.confirmed!==true||typeof b.prize_name!=='string'||b.prize_name.trim().length<3||b.prize_name.trim().length>100||typeof b.terms_text!=='string'||b.terms_text.trim().length<40||b.terms_text.trim().length>1800||new TextEncoder().encode(b.terms_text.trim()).length>4000)return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r27_approve_raffle',{p_actor:actor,p_campaign:c,p_prize:b.prize_name,p_terms:b.terms_text}));
   }
   if(action==='campaigns-page'){
    if(Deno.env.get('GIVEMITZ_R22_HEALTH_ENABLED')!=='true')return fail('DISABLED',409);
    const cursor=b.before_at!=null||b.before_id!=null;const limit=b.limit??50;
    if(!Number.isSafeInteger(limit)||limit<1||limit>100||cursor&&(!uuid(b.before_id)||typeof b.before_at!=='string'||b.before_at.length>64||!Number.isFinite(Date.parse(b.before_at))))return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r22_campaign_page',{p_actor:actor,p_before:cursor?b.before_at:null,p_before_id:cursor?b.before_id:null,p_limit:limit}));
   }
   if(action==='resource-health'){
    if(Deno.env.get('GIVEMITZ_R22_HEALTH_ENABLED')!=='true')return fail('DISABLED',409);
    return reply(await rpc('gm_r22_control_health',{p_actor:actor}));
   }
   if(action==='style-library-list'||action==='style-library-save'){
    if(Deno.env.get('GIVEMITZ_R13_STYLE_LIBRARY_ENABLED')!=='true')return fail('DISABLED',409);
    const save=action==='style-library-save';
    if(save?(!uuid(b.id)||!Number.isSafeInteger(b.version)||b.version<0||b.version>=2147483647||typeof b.active!=='boolean'||!b.profile||typeof b.profile!=='object'||Array.isArray(b.profile)):(b.after_id!=null&&!uuid(b.after_id)))return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r13_style_library_rpc',{p_actor:actor,p_campaign:null,p_action:save?'save':'control-list',p_id:save?b.id??null:b.after_id??null,p_version:save?b.version:null,p_profile:save?b.profile:null,p_active:save?b.active:null}));
   }
   if(action==='payment-record'){
    // R114: a payment that was received outside the site (transfer, Bit, cash): a paid order that waits for its owner to activate
    if(!uuid(c)||!uuid(b.request_id)||!['regular','extended'].includes(b.plan_code)||!Number.isSafeInteger(b.amount_agorot)||b.amount_agorot<100||b.amount_agorot>10000000||!['transfer','bit','cash','other'].includes(b.method)||typeof b.receipt!=='string'||b.receipt.trim().length<2||b.receipt.length>60)return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r114_record_payment',{p_actor:actor,p_campaign:c.toLowerCase(),p_request:b.request_id.toLowerCase(),p_plan:b.plan_code,p_amount:b.amount_agorot,p_method:b.method,p_receipt:b.receipt.trim()}));
   }
   if(action==='capacity-set'){
    // R127: a city or a network above 350 people; the operator sets the places after agreeing with the customer
    if(!uuid(c)||!Number.isSafeInteger(b.limit)||b.limit<80||b.limit>20000||typeof b.reason!=='string'||b.reason.trim().length<5||b.reason.length>300)return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_r127_set_capacity',{p_actor:actor,p_campaign:c.toLowerCase(),p_limit:b.limit,p_reason:b.reason.trim()}));
   }
   if(['prices','price-save','discounts','discount-save','grant','account-suspend','accounts-page','health'].includes(action))return reply(await rpc('gm_s46_control',{p_actor:actor,p_action:action,p_args:{campaign_id:c,code:b.code,amount_agorot:b.amount_agorot,version:b.version,basis_points:b.basis_points,expires_at:b.expires_at,reason:b.reason,request_id:b.request_id,plan_code:b.plan_code,days:b.days,user_id:b.user_id,suspended:b.suspended,limit:b.limit,offset:b.offset}}));
   if(action==='campaign'||action==='extend'){
    if(!uuid(c))return fail('INVALID_INPUT',400);
    if(action==='campaign')return reply(await rpc('gm_s45_control_campaign',args));
    if(typeof b.ends_at!=='string'||!Number.isFinite(Date.parse(b.ends_at))||typeof b.reason!=='string'||b.reason.trim().length<5||b.reason.length>300)return fail('INVALID_INPUT',400);
    return reply(await rpc('gm_s45_control_extend',{...args,p_end:b.ends_at,p_reason:b.reason}));
   }
   if(action==='campaigns')return reply(await rpc('gm_s42_control',{p_actor:actor,p_action:action,p_args:{}}));
   return reply(await rpc('gm_s44_control',{p_actor:actor,p_action:action,p_args:{key:b.key,value:b.value,limit:b.limit,offset:b.offset,id:b.id,kind:b.kind,name:b.name,spec:b.spec,version:b.version,active:b.active}}));
  }
  if(b.action==='bonus-windows-read'||b.action==='bonus-windows-save'){
   if(Deno.env.get('GIVEMITZ_R33_BONUS_ENABLED')!=='true')return fail('DISABLED',409);
   const save=b.action==='bonus-windows-save',campaign=c.toLowerCase();let fields=null;
   if(save){try{fields=bonusWrite(b)}catch{return fail('INVALID_INPUT',400);}}
   return reply(bonusConfig(await rpc('gm_r33_bonus_config',{p_actor:actor,p_campaign:campaign,p_action:save?'save':'read',p_version:fields?.version??null,p_windows:fields?.windows??null}),campaign));
  }
  if(['shop-catalog','shop-toggle','shop-save-item','shop-orders','shop-resolve'].includes(b.action)){
   if(Deno.env.get('GIVEMITZ_R30_REWARD_SHOP_ENABLED')!=='true')return fail('DISABLED',409);
   const action=b.action.slice(5),campaign=c.toLowerCase();let fields:Record<string,unknown>={};
   try{
    if(!['catalog','orders'].includes(action)&&b.confirmed!==true)return fail('INVALID_INPUT',400);
    if(action==='toggle'){if(typeof b.enabled!=='boolean'||!Number.isSafeInteger(b.version)||b.version<0||b.version>2147483646)return fail('INVALID_INPUT',400);fields={enabled:b.enabled,version:b.version};}
    if(action==='save-item')fields=itemInput(b);
    if(action==='orders'){if(b.after_id!=null&&!uuid(b.after_id)||!Number.isSafeInteger(b.limit??50)||(b.limit??50)<1||(b.limit??50)>50)return fail('INVALID_INPUT',400);fields={after_id:b.after_id??null,limit:b.limit??50};}
    if(action==='resolve'){if(!uuid(b.order_id)||!['FULFILLED','CANCELLED'].includes(b.state))return fail('INVALID_INPUT',400);fields={order_id:b.order_id.toLowerCase(),state:b.state};}
   }catch{return fail('INVALID_INPUT',400);}
   const data=await rpc('gm_r30_owner',{p_actor:actor,p_campaign:campaign,p_action:action,p_args:fields});
   return reply(action==='save-item'?ownerItems(data,campaign):action==='orders'?ownerOrders(data,campaign):action==='resolve'?ownerResolution(data,campaign,b.order_id.toLowerCase(),b.state):ownerCatalog(data,campaign));
  }
  if(b.action==='raffle-review'){
   // R79: the owner sees whether the raffle plan in the rules was approved (before launch there is no run yet)
   if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true')return fail('DISABLED',409);
   const campaign=c.toLowerCase();return reply(raffleReview(await rpc('gm_r79_raffle_review',{p_actor:actor,p_campaign:campaign}),campaign));
  }
  if(b.action==='raffle-final-status'||b.action==='raffle-final-draw'){
   if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true'||Deno.env.get('GIVEMITZ_R36_FINAL_RAFFLES_ENABLED')!=='true')return fail('DISABLED',409);
   const draw=b.action==='raffle-final-draw';
   if(!uuid(b.run_id)||draw&&(b.confirmed!==true||!uuid(b.request_id)))return fail('INVALID_INPUT',400);
   const campaign=c.toLowerCase(),run=b.run_id.toLowerCase(),scope={p_actor:actor,p_campaign:campaign,p_run:run};
   if(!draw)return reply(finalStatus(await rpc('gm_r36_final_status',scope),campaign,run));
   const request=b.request_id.toLowerCase();return reply(finalReceipt(await rpc('gm_r36_final_draw',{...scope,p_request:request}),campaign,run,request));
  }
  if(b.action==='raffle-daily-status'||b.action==='raffle-daily-draw'){
   if(Deno.env.get('GIVEMITZ_ENABLE_RAFFLE_DRAWS')!=='true'||Deno.env.get('GIVEMITZ_R29_DAILY_RAFFLES_ENABLED')!=='true')return fail('DISABLED',409);
   const draw=b.action==='raffle-daily-draw';
   if(!uuid(b.run_id)||draw&&(b.confirmed!==true||!uuid(b.request_id)||!dailyDay(b.day)))return fail('INVALID_INPUT',400);
   const campaign=c.toLowerCase(),run=b.run_id.toLowerCase(),scope={p_actor:actor,p_campaign:campaign,p_run:run};
   if(!draw)return reply(dailyStatus(await rpc('gm_r29_daily_status',scope),campaign,run));
   const request=b.request_id.toLowerCase();return reply(dailyReceipt(await rpc('gm_r29_daily_draw',{...scope,p_day:b.day,p_request:request}),campaign,run,b.day,request));
  }
  if(b.action==='results-preview'||b.action==='results-approve'){
   if(Deno.env.get('GIVEMITZ_R21_RESULTS_ENABLED')!=='true')return fail('DISABLED',409);
   const approve=b.action==='results-approve';
   if(approve&&(b.confirmed!==true||!uuid(b.request_id)||typeof b.digest!=='string'||!/^[a-f0-9]{64}$/.test(b.digest)||!Number.isSafeInteger(b.version)||b.version<0||b.version>2147483646))return fail('INVALID_INPUT',400);
   return reply(await rpc('gm_r21_results',{...args,p_action:approve?'approve':'preview',p_request:approve?b.request_id:null,p_digest:approve?b.digest:null,p_version:approve?b.version:null}));
  }
  if(b.action==='owner-prices')return reply(await rpc('gm_s46_owner_prices',args));
  if(b.action==='team-update'){
   if(!uuid(b.user_id)||(b.group_id!=null&&!uuid(b.group_id))||!Array.isArray(b.permissions))return fail('INVALID_INPUT',400);
   return reply(await rpc('gm_s44_team_update',{...args,p_user:b.user_id,p_role:b.role,p_group:b.group_id??null,p_permissions:b.permissions}));
  }
  if(b.action==='studio-milestones'){
   if(Deno.env.get('GIVEMITZ_R5_MILESTONES_ENABLED')!=='true')return fail('DISABLED',409);
   if(!['list','verify','mark-published'].includes(b.operation)||(b.operation!=='list'&&!uuid(b.milestone_id)))return fail('INVALID_INPUT',400);
   return reply(await rpc('gm_r5_milestones',{...args,p_action:b.operation,p_id:b.operation==='list'?null:b.milestone_id}));
  }
  if(b.action==='studio-style-library'){if(Deno.env.get('GIVEMITZ_R13_STYLE_LIBRARY_ENABLED')!=='true')return fail('DISABLED',409);if(b.after_id!=null&&!uuid(b.after_id))return fail('INVALID_INPUT',400);return reply(await rpc('gm_r13_style_library_rpc',{...args,p_action:'list',p_id:b.after_id??null,p_version:null,p_profile:null,p_active:null}));}
  if(b.action==='studio-assets')return reply(await rpc('gm_s44_assets',args));
  if(b.action==='team-invite'){
   const secret=random();const value=await rpc('gm_s42_team',{...args,p_action:'invite',p_args:{email:b.email,role:b.role,group_id:b.group_id,permissions:b.permissions,token_hash:await sha(secret)}});return reply({...value,invite_token:secret});
  }
  if(b.action==='team-accept'){
   if(typeof b.invite_token!=='string'||!/^[a-f0-9]{64}$/.test(b.invite_token))return fail('INVALID_INPUT',400);
   return reply(await rpc('gm_s42_team',{p_actor:actor,p_campaign:null,p_action:'accept',p_args:{token_hash:await sha(b.invite_token)}}));
  }
  if(['team-list','team-revoke','team-cancel-invite','team-scope','my-campaigns'].includes(b.action))return reply(await rpc('gm_s42_team',{p_actor:actor,p_campaign:c||null,p_action:b.action==='my-campaigns'?b.action:b.action.slice(5),p_args:{user_id:b.user_id,invite_id:b.invite_id}}));
  if(b.action==='team-dashboard')return reply(await rpc('gm_s45_team_dashboard',args));
  if(b.action==='kind-defaults')return reply(await rpc('gm_r84_kind_defaults_for',args));
  if(b.action==='team-missions')return reply(await rpc('gm_s45_team_missions',args));
  if(b.action==='team-participants')return reply(await rpc('gm_s45_team_participants',{...args,p_before:b.before_at??null,p_before_id:b.before_id??null}));
  if(b.action==='team-queue')return reply(await rpc('gm_s42_queue',{...args,p_before:b.before_at||null,p_before_id:b.before_id||null}));
  if(b.action==='coach'||b.action==='coach-complete'){
   const d=await rpc('gm_s42_coach',{...args,p_key:b.action==='coach-complete'?b.task_key:null,p_done:b.action==='coach-complete'?b.completed:null});return reply({context:d,...coachPlan(d)});
  }
  if(b.action==='studio-message-options'||b.action==='studio-message'){
   let d=await rpc('gm_s43_studio',{...args,p_request:null});
   const now=Date.now();
   if(b.action==='studio-message-options')return reply({types:availableTypes(d,now),org_kind:d.org_kind,group_scoped:d.group_scoped===true,ai_configured:d.ai_enabled===true&&configuredProvider(d.provider)});
   if(!MESSAGE_TYPES.includes(b.type)||!['auto','warm','formal','energetic'].includes(b.tone??'auto')||!['short','normal','long'].includes(b.length??'normal')||(b.emoji!==undefined&&typeof b.emoji!=='boolean')||(b.ai!==undefined&&typeof b.ai!=='boolean')||(b.ai===true&&!uuid(b.request_id)))return fail('INVALID_INPUT',400);
   if(!availableTypes(d,now).includes(b.type))return fail('MESSAGE_UNAVAILABLE',409);
   const opts={tone:b.tone,length:b.length,emoji:b.emoji};let selection=null,ai_status=b.ai===true?(d.ai_enabled===true?'not_configured':'disabled'):'not_requested';
   if(b.ai===true&&d.ai_enabled===true&&configuredProvider(d.provider)){
    let reserved=false;
    try{d=await rpc('gm_s43_studio',{...args,p_request:b.request_id});reserved=true;}catch(e){const code=String((e as {code?:unknown}|null)?.code??'');if(code!=='23514'&&code!=='23505'&&code!=='P2301')throw e;ai_status=code==='P2301'?'disabled':'limit_or_replay';}
    if(reserved){
     if(!availableTypes(d,Date.now()).includes(b.type))return fail('MESSAGE_UNAVAILABLE',409);
     try{selection=parseSelection(await providerText(d.provider,selectionPrompt(messageOptions(d,b.type,opts),b.type)));}catch{selection=null;}
     ai_status=selection?'used':'fallback';
    }
    // Recheck scope and refresh facts after the slow external call; no second reservation.
    if(await rpc('gm_s46_actor_allowed',{p_actor:actor})!==true)return fail('FORBIDDEN',403);
    d=await rpc('gm_s43_studio',{...args,p_request:null});
   }
   if(!availableTypes(d,Date.now()).includes(b.type))return fail('MESSAGE_UNAVAILABLE',409);
   return reply({...composeMessage(d,b.type,opts,Date.now(),selection),ai_status});
  }
  if(b.action==='studio-draft-options'||b.action==='studio-draft'){
   let d=await rpc('gm_s43_studio',{...args,p_request:null});let headline=null;
   if(b.action==='studio-draft-options')return reply({types:publicationTypes(d),group_scoped:d.group_scoped===true});
   if(!TYPES.includes(b.type)||(b.ai!==undefined&&typeof b.ai!=='boolean')||(b.ai===true&&!uuid(b.request_id)))return fail('INVALID_INPUT',400);
   if(!publicationTypes(d).includes(b.type))return fail('MESSAGE_UNAVAILABLE',409);
   if(b.ai===true&&d.ai_enabled===true&&configuredProvider(d.provider)){
    let reserved=false;
    try{d=await rpc('gm_s43_studio',{...args,p_request:b.request_id});reserved=true;}catch(e){const code=String((e as {code?:unknown}|null)?.code??'');if(code!=='23514'&&code!=='23505'&&code!=='P2301')throw e;}
    if(reserved){if(!publicationTypes(d).includes(b.type))return fail('MESSAGE_UNAVAILABLE',409);
     try{headline=await generate(d.provider,d.org_kind,b.type)}catch{headline=null}}

    if(await rpc('gm_s46_actor_allowed',{p_actor:actor})!==true)return fail('FORBIDDEN',403);
    d=await rpc('gm_s43_studio',{...args,p_request:null});
    // Discard a suggestion generated for a different organization or now-invalid phase.
    if(!messageOptions(d,b.type).title.includes(headline))headline=null;
   }
   if(!publicationTypes(d).includes(b.type))return fail('MESSAGE_UNAVAILABLE',409);
   return reply(publicationDraft(d,b.type,Date.now(),headline));
  }
  return fail('INVALID_INPUT',400);
 }catch(e){const code=String((e as {code?:unknown}|null)?.code??'');return fail(code==='42501'?'FORBIDDEN':['23514','23505'].includes(code)?'LIMIT_OR_CONFLICT':code==='P2301'?'DISABLED':code==='22023'||code==='22P02'?'INVALID_INPUT':'UNAVAILABLE',code==='42501'?403:['23514','23505','P2301'].includes(code)?409:code==='22023'||code==='22P02'?400:503)}
});
