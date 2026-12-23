import {createFinalRaffleClient,approveFinalRaffle} from './final-raffle-client.mjs';
import {createResultsClient,createControlHealthClient} from './results-control-client.mjs';
import {resolveCapabilities,routeAllowed} from './feature-policy.mjs';
export {candidateCapabilities} from './feature-policy.mjs';
import {createDurableReportSession} from './durable-report-session.mjs';
import {createBonusClient} from './bonus-client.mjs';
import {createLaunchKit} from './campaign-launch-kit.mjs';
import {createRewardShopOwner,createRewardShopParticipant} from './reward-shop-client.mjs';
// R14 composition root for Claude. Browser lifecycle fence, NOT a server permission check.
import {createWorkspaceClient} from './workspace-client.mjs';
import {createPublicSnapshotClient} from './public-snapshot-client.mjs';
import {createReportBatchClient,createReportTransport} from './report-batch-client.mjs';
import {createStyleLibraryClient} from './style-library-client.mjs';
import {createDailyRaffleClient,approveDailyRaffles} from './daily-raffle-client.mjs';
import {createRaffleClient,claimDailyTicket,approveRaffle} from './raffle-client.mjs';
import {createParticipantInsights} from './participant-insights.mjs';
import {createProofReportSession} from './proof-report-session.mjs';
import {createPrivateProofClient} from './private-proof-client.mjs';
import {createStudioEditorHost} from './studio-editor-host.mjs';
import {createStudioProHost} from './studio-pro-host.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const id=x=>{if(typeof x!=='string'||!uuid.test(x))throw new RuntimeError('INVALID_SCOPE');return x.toLowerCase();};
export class RuntimeError extends Error{constructor(code){super(code);this.code=code;}}
const blocked=()=>{throw new RuntimeError('FEATURE_NOT_ACCEPTED');};
function fence(fetchImpl,parent=null){
 let closed=false;const pending=new Set(),children=new Set();
 const check=()=>{if(closed)throw new RuntimeError('SCOPE_CLOSED');parent?.check();};
 const close=()=>{if(closed)return;closed=true;for(const c of [...children])c.close();for(const a of pending)a.abort();pending.clear();parent?.children.delete(api);};
 const api={check,close,children,async fetch(url,opts={}){
  check();const a=new AbortController();pending.add(a);const signal=opts.signal?AbortSignal.any([a.signal,opts.signal]):a.signal;
  try{const res=await fetchImpl(url,{...opts,signal});check();return res;}finally{pending.delete(a);}
 },async call(fn){check();const result=await fn();check();return result;}};
 parent?.check();parent?.children.add(api);return api;
}
const campaignMethods=['dashboard','teamList','teamUpdate','invite','revoke','queue','participants','missions','coach','coachComplete','assets','messageOptions','studioMessage','studioPublicationOptions','studioDraft','ownerPrices'];
export function createProductRuntime({projectUrl,publishableKey,readSession,fetchImpl=globalThis.fetch,visibility=globalThis.document,confirmExport,acceptedFeatures={},openReportStore}={}){
 const base=new URL(projectUrl);if(base.protocol!=='https:'||!base.hostname.endsWith('.supabase.co')||base.port||base.username||base.password||base.pathname!=='/'||base.search||base.hash||typeof publishableKey!=='string'||!publishableKey.startsWith('sb_publishable_')||typeof readSession!=='function'||typeof confirmExport!=='function')throw new RuntimeError('INVALID_CONFIG');
 // Deployment integration config only, never read from localStorage or user preferences.
 const capabilities=resolveCapabilities(acceptedFeatures);
 const root=fence(fetchImpl);const snapshots=createPublicSnapshotClient({projectUrl:base.href,fetchImpl,visibility});let account=null,participant=null;
 // readSession must return the current session of the existing auth provider, not trigger an extra
 // network auth call per API request. A rotated access token is fine; a changed session is not.
 function openAccount({userId,sessionId}){
  root.check();const uid=id(userId),sid=id(sessionId);account?.close();const life=fence(fetchImpl,root);let campaign=null;
  async function getToken(){return life.call(async()=>{const s=await readSession();if(!s||String(s.userId).toLowerCase()!==uid||String(s.sessionId).toLowerCase()!==sid){life.close();throw new RuntimeError('SESSION_CHANGED');}if(typeof s.accessToken!=='string'||!s.accessToken||/\s/.test(s.accessToken))throw new RuntimeError('UNAUTHENTICATED');return s.accessToken;});}
  function clientFor(scope){const client=createWorkspaceClient({projectUrl:base.href,publishableKey,getAccessToken:getToken,fetchImpl:scope.fetch});return Object.freeze(Object.fromEntries(Object.entries(client).map(([k,fn])=>[k,(...args)=>scope.call(()=>{if(!routeAllowed(capabilities,k,args))blocked();return (async()=>{const result=await fn(...args);await getToken();return result;})();})])));}
  const client=clientFor(life);
  function acceptedWorkspace(scope,feature,action,fields){return scope.call(async()=>{if(!capabilities[feature])blocked();const w=createWorkspaceClient({projectUrl:base.href,publishableKey,getAccessToken:getToken,fetchImpl:scope.fetch});const result=await w.workspace(action,fields);await getToken();return result;});}
  const controlHealth=createControlHealthClient({call:(action,fields)=>acceptedWorkspace(life,'resourceHealth',action,fields)});
  function openCampaign(campaignId){life.check();const cid=id(campaignId);campaign?.close();const scope=fence(fetchImpl,life),raw=clientFor(scope);
   const scoped={};for(const k of campaignMethods)scoped[k]=(...args)=>raw[k](cid,...args);
   // No arbitrary campaign override. These methods remain subject to existing Edge authorization.
   scoped.workspace=(action,fields={})=>raw.workspace(action,{...fields,campaign_id:cid});
   scoped.campaign=(action,fields={})=>raw.campaign(action,{...fields,campaign_id:cid});
   const v1=createStudioEditorHost({client:raw,campaignId:cid,userId:uid,confirmExport});
   const studioRaw=Object.freeze({...raw,workspace:(action,fields)=>action==='studio-milestones'?acceptedWorkspace(scope,'milestones',action,{...fields,campaign_id:cid}):raw.workspace(action,fields)});
   const pro=createStudioProHost({client:studioRaw,campaignId:cid,userId:uid,confirmExport,saveEnabled:capabilities.studioV2Save,historyEnabled:capabilities.studioHistory});
   const results=createResultsClient({campaignId:cid,call:(action,fields)=>acceptedWorkspace(scope,'resultsCertification',action,{...fields,campaign_id:cid})});
   const guardHost=host=>Object.freeze(Object.fromEntries(Object.entries(host).map(([k,v])=>[k,typeof v==='function'?(...a)=>scope.call(()=>v(...a)):v&&typeof v==='object'?guardHost(v):v])));
   const proofClient=createPrivateProofClient({supabaseUrl:base.href,publishableKey,getAccessToken:getToken,fetchImpl:scope.fetch});
   const proof=Object.freeze({read:submissionId=>scope.call(async()=>{if(!capabilities.proof)blocked();const image=await proofClient.read({campaignId:cid,submissionId:id(submissionId)});await getToken();return image}),inventory:({beforeAt,beforeId}={})=>scope.call(async()=>{if(!capabilities.proof)blocked();const result=await proofClient.inventory({campaignId:cid,beforeAt,beforeId});await getToken();return result}),remove:({proofId,confirmed}={})=>scope.call(async()=>{if(!capabilities.proof)blocked();if(confirmed!==true)throw new RuntimeError('CONFIRMATION_REQUIRED');const result=await proofClient.remove({campaignId:cid,proofId:id(proofId)});await getToken();return result})});
   const result=Object.freeze({campaignId:cid,proof,results:guardHost(results),api:Object.freeze(scoped),studio:guardHost(pro),styles:Object.freeze({list:after=>scope.call(()=>createStyleLibraryClient({client:raw,campaignId:cid}).list(after))}),raffle:createRaffleClient({enabled:capabilities.raffleDraws,call:(action,fields)=>scope.call(async()=>{const result=await createWorkspaceClient({projectUrl:base.href,publishableKey,getAccessToken:getToken,fetchImpl:scope.fetch}).campaign(action,{...fields,campaign_id:cid});await getToken();return result;})}),finalRaffles:guardHost(createFinalRaffleClient({enabled:capabilities.finalRaffles,campaignId:cid,call:(action,fields)=>raw.workspace(action,{...fields,campaign_id:cid})})),dailyRaffles:createDailyRaffleClient({enabled:capabilities.raffleDraws&&capabilities.dailyRaffles,campaignId:cid,call:(action,fields)=>raw.workspace(action,{...fields,campaign_id:cid})}),bonus:guardHost(createBonusClient({campaignId:cid,enabled:capabilities.bonusWindows,call:(action,fields)=>raw.workspace(action,{...fields,campaign_id:cid})})),rewardShop:guardHost(createRewardShopOwner({enabled:capabilities.rewardShop,campaignId:cid,call:(action,fields)=>raw.workspace(action,{...fields,campaign_id:cid})})),studioV1:guardHost(v1),close(){pro.invalidate();scope.close();}});campaign=result;return result;
  }
  const result=Object.freeze({userId:uid,api:client,controlHealth:Object.freeze({read:()=>life.call(controlHealth.read),campaigns:options=>life.call(()=>controlHealth.campaigns(options))}),launchKit:createLaunchKit({campaign:client.campaign,check:life.check}),raffle:Object.freeze({approve:options=>life.call(()=>approveRaffle({enabled:capabilities.raffleDraws,call:client.control,options}))}),finalRaffles:Object.freeze({approve:options=>life.call(()=>approveFinalRaffle({enabled:capabilities.finalRaffles,call:client.control,options}))}),dailyRaffles:Object.freeze({approve:options=>life.call(()=>approveDailyRaffles({enabled:capabilities.raffleDraws&&capabilities.dailyRaffles,call:client.control,options}))}),styles:Object.freeze({list:after=>life.call(()=>createStyleLibraryClient({client}).controlList(after)),save:input=>life.call(()=>createStyleLibraryClient({client}).save(input))}),openCampaign,close(){campaign?.close();life.close();}});account=result;return result;
 }
 const reportUnresolved=()=>{if(!participant)return false;const s=participant.status();return !s.closed&&(s.pending>0||s.busy||s.ready===false||capabilities.reportRecovery&&s.terminal>0);};
 function openParticipant({campaignId,runId,profileId,deviceToken}){
  root.check();const c=id(campaignId),r=id(runId),p=id(profileId);if(typeof deviceToken!=='string'||!/^[0-9a-f]{64}$/i.test(deviceToken))throw new RuntimeError('INVALID_SCOPE');
  if(participant){if(reportUnresolved())throw new RuntimeError('REPORT_UNCONFIRMED');participant.invalidate();}
  const life=fence(fetchImpl,root);const transport=createReportTransport({url:new URL('/functions/v1/campaign-api',base).href,publishableKey,fetchImpl:life.fetch});
  const batch=createReportBatchClient({transport,maxAttempts:1}); // explicit retry; no extra send after scope closure
  const queue=capabilities.reportRecovery?createDurableReportSession({scope:{campaign_id:c,run_id:r,profile_id:p,device_token:deviceToken},batchClient:batch,check:life.check,openStore:openReportStore,proofClient:capabilities.proof?createPrivateProofClient({supabaseUrl:base.href,publishableKey,fetchImpl:life.fetch}):null}):createProofReportSession({proofClient:{upload:blocked},batchClient:batch,proofEnabled:false});
  async function history({cursor=null,limit=30}={}){if(cursor!==null&&(typeof cursor!=='string'||cursor.length>100)||!Number.isInteger(limit)||limit<1||limit>100)throw new RuntimeError('INVALID_CURSOR');const res=await transport({action:'participant-report-history',campaign_id:c,run_id:r,profile_id:p,device_token:deviceToken,cursor,limit});if(res.status!==200)throw new RuntimeError(res.status===403?'FORBIDDEN':'HISTORY_UNAVAILABLE');const data=res.data;if(!Array.isArray(data?.reports)||data.reports.length>limit||!(data.next_cursor===null||typeof data.next_cursor==='string'&&data.next_cursor.length<=100)||!(data.points_total===undefined||Number.isSafeInteger(data.points_total)))throw new RuntimeError('INVALID_ACK');return data;}
  const insights=createParticipantInsights({transport,runId:r,profileId:p,deviceToken,check:life.check});
  const shop=createRewardShopParticipant({enabled:capabilities.rewardShop,campaignId:c,runId:r,profileId:p,deviceToken,transport});
  const result=Object.freeze({ready:()=>life.call(()=>queue.ready?.()),rewardShop:Object.freeze({view:()=>life.call(shop.view),buy:options=>life.call(()=>shop.buy(options))}),history:options=>life.call(()=>history(options)),progress:()=>life.call(insights.progress),achievements:()=>life.call(insights.achievements),privateRank:()=>life.call(insights.privateRank),ticketWallet:()=>life.call(insights.ticketWallet),surpriseState:()=>life.call(insights.surpriseState),claimDailyTicket:options=>life.call(()=>claimDailyTicket({enabled:capabilities.dailySurpriseClaim,transport,runId:r,profileId:p,deviceToken,options})),enqueue({missionId,requestId,quantity,answers},options={}){life.check();return queue.enqueue({campaign_id:c,run_id:r,profile_id:p,mission_id:id(missionId),client_request_id:id(requestId),device_token:deviceToken,quantity,answers},options);},provideProofImage:(requestId,image)=>life.call(()=>{if(!capabilities.proof)blocked();return queue.provideImage(id(requestId),image)}),discardUnsentProof:(requestId,options)=>life.call(()=>{if(!capabilities.reportRecovery)blocked();return queue.discardUnsentProof(id(requestId),options)}),flush:()=>life.call(()=>queue.flush()),acknowledge:x=>{life.check();return queue.acknowledge(x);},status:()=>queue.status(),close(){queue.close();life.close();},invalidate(){queue.invalidate();life.close();}});participant=result;return result;
 }
 return Object.freeze({capabilities,openAccount,openParticipant,subscribePublic:(slug,listener)=>{root.check();return snapshots.subscribe(slug,listener);},resetAccount(){account?.close();account=null;},resetParticipant({confirmed=false}={}){if(participant&&(reportUnresolved())&&confirmed!==true)throw new RuntimeError('REPORT_UNCONFIRMED');participant?.invalidate();participant=null;},dispose(){account?.close();participant?.invalidate();snapshots.dispose();root.close();}});
}
