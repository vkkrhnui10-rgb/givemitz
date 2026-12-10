import {validRaffleSample} from './raffle-sample.mjs';
export const raffleUUID=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
export const rafflePrize=x=>typeof x==='string'&&x===x.trim()&&Array.from(x).length>=3&&Array.from(x).length<=100&&!/[<>|\u0000-\u001f\u007f]/u.test(x);
// Daily pool has at most one ticket/profile. Final pool can have many per profile.
// After each winner, final count must strictly decrease, not necessarily by one.
export function raffleAwards(x,{expected,max=5,onePerProfile=true,invalid=()=>{throw Error('INVALID_RAFFLE_RECEIPT');}}={}){
 if(!Array.isArray(x)||x.length<1||x.length>max||expected&&x.length!==expected.length)invalid();
 const seen=new Set();let previous=null,exhausted=false;
 return x.map((a,i)=>{
  if(!a||!rafflePrize(a.prize)||expected&&a.prize!==expected[i])invalid();
  if(a.state==='UNAWARDED'){
   if(['winning_claim_id','winning_reward_id','winning_reward_ordinal'].some(k=>Object.hasOwn(a,k)))invalid();
   if(onePerProfile&&previous!==null&&previous!==1&&!exhausted)invalid();
   exhausted=true;return {prize:a.prize,state:a.state};
  }
  const task=Object.hasOwn(a,'winning_reward_id')||Object.hasOwn(a,'winning_reward_ordinal');
  const entry=task?a.winning_reward_id:a.winning_claim_id;
  if(task&&(onePerProfile||Object.hasOwn(a,'winning_claim_id')||!Number.isSafeInteger(a.winning_reward_ordinal)||a.winning_reward_ordinal<0||a.winning_reward_ordinal>a.selected_index))invalid();
  const key=(task?'TASK:':'BONUS:')+(typeof entry==='string'?entry.toLowerCase():'');
  if(exhausted||a.state!=='AWARDED'||!raffleUUID(entry)||seen.has(key)||!(a.winner_alias===null||typeof a.winner_alias==='string'&&Array.from(a.winner_alias).length<=50)||!validRaffleSample(a)||previous!==null&&(onePerProfile?a.eligible_tickets!==previous-1:a.eligible_tickets>=previous))invalid();
  previous=a.eligible_tickets;seen.add(key);
  return {prize:a.prize,state:a.state,...(task?{winning_reward_id:entry,winning_reward_ordinal:a.winning_reward_ordinal}:{winning_claim_id:entry}),winner_alias:a.winner_alias,eligible_tickets:a.eligible_tickets,selected_index:a.selected_index,entropy_hex:a.entropy_hex};
 });
}
