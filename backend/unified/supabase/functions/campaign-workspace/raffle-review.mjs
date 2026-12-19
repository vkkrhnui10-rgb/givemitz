import {dailySchedule} from './daily-raffle.mjs';
import {finalPrizes} from './final-raffle.mjs';
// R79: the raffle approval state of one campaign (owner dashboard and operator console). Explicit allowlist, never public.
const invalid=()=>{throw Error('INVALID_RAFFLE_REVIEW');};
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const STATUS=['DRAFT','FREE_ACTIVE','LIVE','ENDED','CANCELLED','PAYMENT_PENDING','EXPIRED'];
export function raffleReview(x,c){
 if(!x||x.campaign_id!==c||typeof x.status!=='string'||x.status.length>40||typeof x.has_run!=='boolean'||typeof x.private_progress!=='boolean')invalid();
 if(!(x.rules_text===null||typeof x.rules_text==='string'&&Array.from(x.rules_text).length<=1800))invalid();
 if(x.rules_text===null?x.rules_sha256!==null:!digest(x.rules_sha256))invalid();
 let approval=null;
 if(x.approval!==null){const a=x.approval;if(!a||typeof a.prize_name!=='string'||Array.from(a.prize_name).length<3||Array.from(a.prize_name).length>100||!digest(a.terms_sha256)||typeof a.approved_at!=='string')invalid();approval={prize_name:a.prize_name,terms_sha256:a.terms_sha256,approved_at:a.approved_at};}
 const daily=x.daily===null?null:dailySchedule(x.daily);
 const final=x.final===null?null:finalPrizes(x.final);
 if((daily||final)&&!approval)invalid();
 return {campaign_id:c,status:STATUS.includes(x.status)?x.status:'OTHER',timezone:typeof x.timezone==='string'&&x.timezone.length<=64?x.timezone:null,has_run:x.has_run,private_progress:x.private_progress,rules_text:x.rules_text,rules_sha256:x.rules_sha256,approval,daily,final};
}
