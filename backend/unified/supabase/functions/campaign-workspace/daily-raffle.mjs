import {raffleAwards,rafflePrize} from '../_shared/raffle-awards.mjs';
// Shared validation and allowlist for private owner receipts, never public CDN.
const invalid=()=>{throw Error('INVALID_DAILY_RAFFLE');};
export const dailyUUID=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(x);
export const dailyDay=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&x.slice(0,4)!=='0000'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
const prize=rafflePrize;
export function dailySchedule(x){if(!x||typeof x!=='object'||Array.isArray(x))invalid();const entries=Object.entries(x);if(entries.length<1||entries.length>31||new TextEncoder().encode(JSON.stringify(x)).length>8000)invalid();return Object.fromEntries(entries.sort(([a],[b])=>a.localeCompare(b)).map(([d,ps])=>{if(!dailyDay(d)||!Array.isArray(ps)||ps.length<1||ps.length>5||!ps.every(prize))invalid();return [d,[...ps]];}));}
const awards=(x,expected)=>raffleAwards(x,{expected,invalid});
export function dailyApproval(x,c,s){if(x?.campaign_id!==c||x.approved!==true)invalid();const schedule=dailySchedule(x.schedule);if(JSON.stringify(schedule)!==JSON.stringify(dailySchedule(s)))invalid();return {campaign_id:c,schedule,approved:true};}
export function dailyReceipt(x,c,r,d,q){if(x?.campaign_id!==c||x.run_id!==r||x.day!==d||x.request_id!==q||typeof x.already_drawn!=='boolean')invalid();return {campaign_id:c,run_id:r,day:d,request_id:q,awards:awards(x.awards),already_drawn:x.already_drawn};}
export function dailyStatus(x,c,r){if(x?.campaign_id!==c||x.run_id!==r||!Array.isArray(x.results)||x.results.length>31)invalid();const schedule=x.schedule===null?null:dailySchedule(x.schedule),seen=new Set(),requests=new Set();const results=x.results.map(y=>{if(!y||!schedule||!dailyDay(y.day)||!Object.hasOwn(schedule,y.day)||seen.has(y.day)||!dailyUUID(y.request_id)||requests.has(y.request_id))invalid();seen.add(y.day);requests.add(y.request_id);return {day:y.day,request_id:y.request_id,awards:awards(y.awards,schedule[y.day])};});return {campaign_id:c,run_id:r,schedule,results};}
