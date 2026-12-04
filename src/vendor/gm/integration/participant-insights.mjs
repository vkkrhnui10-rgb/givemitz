import {finalTicketEntries} from '../supabase/functions/_shared/final-ticket-wallet.mjs';
// Private, on-demand participant reads only. No poller and no direct database calls.
const invalid=()=>{throw Error('INVALID_ACK')};
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const bounded=(x,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
const date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
const bool=x=>typeof x==='boolean';
const disabled=x=>{if(x?.available===false&&x.reason==='MODULE_DISABLED')return {available:false,reason:'MODULE_DISABLED'};if(!obj(x)||x.available!==true)invalid();return null};
export function createParticipantInsights({transport,runId,profileId,deviceToken,check=()=>{}}){
 async function read(action,field,validate){check();const res=await transport({action,run_id:runId,profile_id:profileId,device_token:deviceToken});check();if(res?.status!==200)throw Error(res?.status===403?'FORBIDDEN':'INSIGHT_UNAVAILABLE');return validate(res.data?.[field]);}
 return Object.freeze({
 progress:()=>read('participant-progress','progress',x=>{if(!obj(x)||!['score','entries','impact','approved','pending'].every(k=>typeof x[k]==='number'&&Number.isFinite(x[k]))||!bounded(x.approved)||!bounded(x.pending))invalid();return {score:x.score,entries:x.entries,impact:x.impact,approved:x.approved,pending:x.pending};}),
 achievements:()=>read('participant-achievements','achievements',x=>{const off=disabled(x);if(off)return off;if(!bool(x.levels_enabled)||!bool(x.streaks_enabled)||x.streak_window_days!==90|| (x.levels_enabled?(!bounded(x.level,1,6)||!bounded(x.approved_points)):x.level!==null||x.approved_points!==null)||(x.streaks_enabled?(!bounded(x.streak_days,0,90)||(x.last_activity_day!==null&&!date(x.last_activity_day))):x.streak_days!==null||x.last_activity_day!==null))invalid();return {available:true,levels_enabled:x.levels_enabled,streaks_enabled:x.streaks_enabled,level:x.level,approved_points:x.approved_points,streak_days:x.streak_days,last_activity_day:x.last_activity_day,streak_window_days:90};}),
 privateRank:()=>read('participant-private-rank','insight',x=>{const off=disabled(x);if(off)return off;if(!bounded(x.rank,1,100000)||!bounded(x.participants,x.rank,100000)||!bounded(x.approved_points)||!bounded(x.tied_at_rank,1,x.participants)||x.privacy_mode!=='SELF_ONLY')invalid();return {available:true,rank:x.rank,participants:x.participants,approved_points:x.approved_points,tied_at_rank:x.tied_at_rank,privacy_mode:'SELF_ONLY'};}),
 ticketWallet:()=>read('participant-ticket-wallet','insight',x=>{const off=disabled(x);if(off)return off;if(!bounded(x.issued_tickets,0,365)||!bool(x.claimed_today)||!date(x.campaign_day)||x.tickets_are_draw_entries_only!==true)invalid();return {available:true,issued_tickets:x.issued_tickets,claimed_today:x.claimed_today,campaign_day:x.campaign_day,tickets_are_draw_entries_only:true,...finalTicketEntries(x)};}),
 surpriseState:()=>read('participant-daily-surprise-state','surprise',x=>{if(!obj(x)||!bool(x.available)||!bool(x.claimed_today)||!bool(x.enabled)||!date(x.campaign_day)||x.award_kind!=='BONUS_TICKET'||x.available&&(!x.enabled||x.claimed_today))invalid();return {available:x.available,claimed_today:x.claimed_today,enabled:x.enabled,campaign_day:x.campaign_day,award_kind:'BONUS_TICKET'};})
 });
}
