import {availableTypes,composeMessage,messageFacts,phase} from './messages.mjs';
import {TYPES} from './core.mjs';
export function publicationTypes(d,now=Date.now()) {const p=phase(d,now);if(p==='ended')return ['achievement','thanks'];return availableTypes(d,now).filter(t=>TYPES.includes(t));}
const mapped=(d,t,now)=>phase(d,now)==='ended'&&t==='achievement'?'final-results':t;
export function publicationDraft(d,type,now=Date.now(),headline=null){
 if(!publicationTypes(d,now).includes(type))throw Error('MESSAGE_UNAVAILABLE');
 const mt=mapped(d,type,now),m=composeMessage(d,mt,{length:'short',emoji:false},now);
 let metrics=messageFacts(d,mt,now).filter(x=>x.value!==null).slice(0,3);
 if(type==='countdown') {const mins=Math.floor((Date.parse(d.ends_at)-now)/60000),hours=Math.floor(mins/60);metrics=hours>0?[{value:String(hours),label:hours===1?'שעה לסיום (בקירוב)':'שעות לסיום (בקירוב)'}]:mins>0?[{value:String(mins),label:'דקות לסיום (בקירוב)'}]:[{value:'< 1',label:'דקה לסיום'}];}
 if(type==='thanks')metrics=messageFacts(d,'final-results',now).filter(x=>x.value!==null).slice(0,3);
 // Ensure exported metrics (not only message text) carry provisional wording.
 const provisional=m.results_provisional===true;
 if(provisional)metrics=metrics.map(x=>({...x,label:`${x.label} · עד כה`}));
 const title=m.group_scoped?m.title.slice(0,80)+' · נתוני הקבוצה':m.title.slice(0,100);
 return {type,title,headline:headline||m.headline,primary:metrics[0]||null,metrics,text:headline?m.text.replace(`*${m.headline}*`,`*${headline}*`):m.text,as_of:m.as_of,phase:m.phase,group_scoped:m.group_scoped,requires_review:true,...(provisional?{results_provisional:true}:{}),generation:headline?'ai':'template'};
}
