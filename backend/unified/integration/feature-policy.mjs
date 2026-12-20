// Only deployed/accepted paths may be exposed. These values are a build-time contract,
// not claims of live acceptance and not permission flags derived from localStorage.
export const candidateCapabilities=Object.freeze({proof:false,studioV2Save:false,studioHistory:false,styleLibrary:false,milestones:false,publicMedia:false,billingLive:false,mcpLive:false,aiLive:false,resultsCertification:false,resourceHealth:false,reportRecovery:false,raffleDraws:false,dailyRaffles:false,finalRaffles:false,dailySurpriseClaim:false,rewardShop:false,bonusWindows:false,proofMode:false});
// Deployment configuration only. Unknown keys and unimplemented paths stay closed.
const configurable=['studioV2Save','studioHistory','styleLibrary','raffleDraws','dailyRaffles','finalRaffles','dailySurpriseClaim','rewardShop','bonusWindows','reportRecovery','proof','resultsCertification','resourceHealth','milestones','proofMode'];
export function resolveCapabilities(input={}){
 const c={...candidateCapabilities};for(const k of configurable)c[k]=Object.hasOwn(input??{},k)&&input[k]===true;
 // The dependent feature is not advertised if its prerequisite is unavailable.
 c.proof=c.proof&&c.reportRecovery;c.dailyRaffles=c.dailyRaffles&&c.raffleDraws;c.finalRaffles=c.finalRaffles&&c.raffleDraws;
 // R53: studio-editor history serves schema 1 and 2; the schema-2 pro host still checks saveEnabled itself.
 return Object.freeze(c);
}
const workspaceRules=new Map([
 ['raffle-review','raffleDraws'],['control-raffle-review','raffleDraws'],['control-raffle-final-approve','finalRaffles'],['raffle-final-status','finalRaffles'],['raffle-final-draw','finalRaffles'],
 ['control-raffle-approve','raffleDraws'],['control-raffle-waiting','raffleDraws'],['raffle-daily-status','dailyRaffles'],['raffle-daily-draw','dailyRaffles'],['control-raffle-daily-approve','dailyRaffles'],
 ['studio-style-library','styleLibrary'],['control-style-library-list','styleLibrary'],['control-style-library-save','styleLibrary'],
 ['studio-milestones',null],['results-preview',null],['results-approve',null],['control-resource-health',null],['control-campaigns-page',null]
]);
const reservedCampaign=new Set(['public-list','public-get','admin-media-upload-url','admin-raffle-draw','participant-daily-surprise-claim','activate-paid']);
export function routeAllowed(c,method,args){
 const [action,fields]=args;
 if(method==='checkout')return false;
 if(method==='campaign'&&reservedCampaign.has(action))return false;
 // R59 (F1): the owner's photo setting on a task has its own gate (proofMode); the participant runtime proof queue keeps proof+reportRecovery.
 if(method==='campaign'&&action==='admin-save-draft-mission'&&fields?.spec?.proof_mode!=null&&fields.spec.proof_mode!=='NONE'&&!c.proof&&!c.proofMode)return false;
 if(method==='studioEditor'){
  if(['history-list','history-get'].includes(action))return c.studioHistory===true;
  if(action==='save'&&fields?.document?.schema===2)return c.studioV2Save===true;
 }
 if(['studioMessage','studioDraft'].includes(method)&&args[2]?.ai)return false;
 if(method==='workspace'||method==='control'){
  const route=method==='control'?'control-'+action:action;
  if(workspaceRules.has(route)){const f=workspaceRules.get(route);return f!==null&&c[f]===true;}
  if(method==='workspace'&&String(route).startsWith('bonus-windows-'))return c.bonusWindows===true;
  if(method==='workspace'&&String(route).startsWith('shop-'))return c.rewardShop===true;
  if(method==='workspace'&&['studio-message','studio-draft'].includes(route)&&fields?.ai)return false;
 }
 return true;
}
