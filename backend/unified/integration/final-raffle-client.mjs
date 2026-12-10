import {raffleUUID} from '../supabase/functions/_shared/raffle-awards.mjs';
import {finalInput,finalApproval,finalReceipt,finalStatus} from '../supabase/functions/campaign-workspace/final-raffle.mjs';
const id=x=>{if(!raffleUUID(x))throw Error('INVALID_FINAL_RAFFLE');return x.toLowerCase();};
const enable=x=>{if(!x)throw Error('FEATURE_NOT_ACCEPTED');};
const confirmed=x=>{if(x!==true)throw Error('CONFIRMATION_REQUIRED');};
const sha=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(x))),n=>n.toString(16).padStart(2,'0')).join('');
export async function approveFinalRaffle({enabled=false,call,options={}}){enable(enabled);confirmed(options.confirmed);const c=id(options.campaignId),input=finalInput(options.prizes,options.termsText),h=await sha(input.terms_text);return finalApproval(await call('raffle-final-approve',{campaign_id:c,...input,confirmed:true}),c,input.prizes,h);}
export function createFinalRaffleClient({enabled=false,campaignId,call}){const c=id(campaignId);return Object.freeze({async status(runId){enable(enabled);const r=id(runId);return finalStatus(await call('raffle-final-status',{run_id:r}),c,r);},async draw({runId,requestId,confirmed:yes=false}={}){enable(enabled);confirmed(yes);const r=id(runId),q=id(requestId);return finalReceipt(await call('raffle-final-draw',{run_id:r,request_id:q,confirmed:true}),c,r,q);}});}
