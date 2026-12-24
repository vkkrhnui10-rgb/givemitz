export const TYPES=['teaser','launch','encourage','daily-summary','achievement','countdown','goal','thanks'];
const branch={teaser:'משהו גדול בדרך! 🤩',launch:'זה קורה עכשיו! 🔥',encourage:'יאללה, ממשיכים בכל הכוח! 💪','daily-summary':'איזה יום היה לנו! 🔥',achievement:'אתם פשוט תותחים! 🤩',countdown:'הזמן רץ, זה הזמן להפציץ! 🚀',goal:'ביחד מגיעים ליעד!',thanks:'כל הכבוד לכל מי שלקח חלק! ❤️'};
const neutral={teaser:'מתכוננים לפתיחת הקמפיין',launch:'יוצאים לדרך!',encourage:'כל מעשה קטן יוצר שינוי','daily-summary':'סיכום הפעילות היום',achievement:'חוגגים את ההישגים שלנו',countdown:'מתקרבים לסיום הקמפיין',goal:'מתקדמים יחד אל היעד',thanks:'תודה לכל המשתתפים'};
export function coach(d,now=Date.now()){
 const kind=d.org_kind,team=kind==='youth'?'גייסו את צוות המדריכים והשבטים':kind==='school'?'תאמו עם המחנכים והכיתות':'גייסו מובילי קבוצות ושותפים';
 const start=Date.parse(d.starts_at),end=Date.parse(d.ends_at),active=Number.isFinite(start)&&now>=start&&now<end&&['LIVE','FREE_ACTIVE'].includes(d.status),ended=d.status==='ENDED'||Number.isFinite(end)&&now>=end;
 return [['teaser','לפני הפתיחה','שלחו הודעת הכנה יום לפני הקמפיין',!active&&!ended],['team','לפני הפתיחה',team,!active&&!ended],['launch','בפתיחה','שתפו קישור והסבירו איך משתתפים',active],['daily-review','במהלך הקמפיין',d.pending>0?`ממתינים ${d.pending} דיווחים לאישור`:'עברו על דיווחים חדשים באופן קבוע',active],['daily-summary','בסוף היום','פרסמו סיכום של הישגים מאושרים',active],['final-push','לקראת הסיום','שלחו תזכורת לקראת הסיום',active&&end-now<=86400000],['thank-you','בסיום','שתפו תוצאות והודו לכל המשתתפים',ended]].map(([key,stage,text,recommended])=>({key,stage,text,recommended,completed:d.completed?.[key]===true}));
}
export function recommendations(d,now=Date.now()){
 const start=Date.parse(d.starts_at),end=Date.parse(d.ends_at),active=['LIVE','FREE_ACTIVE'].includes(d.status)&&Number.isFinite(start)&&Number.isFinite(end)&&start<=now&&now<end;
 if(!active)return [];
 const out=[];if(Number(d.pending)>0)out.push({key:'review',priority:Number(d.pending)>=20?'high':'normal',title:`${Number(d.pending)} דיווחים ממתינים`,action:'review-queue'});
 const participants=Number(d.participants);if(participants===0)out.push({key:'first-participants',priority:'high',title:'עדיין אין משתתפים — שתפו את הקמפיין עם מובילי הקבוצות',action:'launch'});
 const pct=Number(d.goal_progress??d.impact?.[d.goal_unit])/Number(d.goal)*100;if(Number.isFinite(pct)&&pct>=90&&pct<100)out.push({key:'near-goal',priority:'high',title:'מתקרבים ליעד — הציגו את ההתקדמות האמיתית',action:'goal'});
 if(end-now<=24*3600000)out.push({key:'countdown',priority:'high',title:'הזמן אוזל — הכינו הודעת המרצה',action:'countdown'});
 return out;
}
export function draft(d,type,now=Date.now(),headlineOverride=null){
 if(!TYPES.includes(type))throw Error('INVALID_TYPE');
 const headline=headlineOverride|| (d.org_kind==='youth'?branch:neutral)[type];
 const metric=type==='daily-summary'?d.today_impact:d.impact;
 const facts=Object.entries(metric||{}).filter(([u,n])=>u.length<=60&&Number.isFinite(Number(n))&&Number(n)>=0).slice(0,3).map(([u,n])=>({label:u,value:Number(n).toLocaleString('he-IL')}));
 let lines=[];let primary=facts[0]||null;
 if(type==='countdown'){const t=Date.parse(d.ends_at)-now;if(!Number.isFinite(t)||t<=0)throw Error('COUNTDOWN_UNAVAILABLE');const min=Math.ceil(t/60000),h=Math.floor(t/3600000);primary=h>=1?{label:'שעות לסיום (בקירוב)',value:String(h)}:{label:'דקות לסיום (בקירוב)',value:String(min)};lines=[`${primary.value} ${primary.label}`];}
 if(type==='goal'){const amount=Number(d.goal_progress??d.impact?.[d.goal_unit]);if(!d.goal||!Number.isFinite(amount)||amount<0)throw Error('GOAL_UNAVAILABLE');primary={label:'מהיעד',value:Math.floor(amount/Number(d.goal)*100)+'%'};lines=[`${primary.value} מהיעד`];}
 if(['daily-summary','achievement','thanks'].includes(type))lines=facts.map(f=>`${f.value} ${f.label}`);
 const title=String(d.name||'הקמפיין').slice(0,100);return {type,headline,title,primary,metrics:lines.length&&['daily-summary','achievement','thanks'].includes(type)?facts:primary&&['countdown','goal'].includes(type)?[primary]:[],text:[`*${headline}*`,title,...lines, type==='thanks'?'תודה על כל מעשה ומאמץ!':'מוזמנים להמשיך ולהשתתף.'].join('\n'),requires_review:true};
}
export function validAIHeadline(x){return typeof x==='string'&&x.length>=3&&x.length<=85&&!/[0-9<>@]|https?:|www\.|\n|פרס|הגרלה|ניצח|זכ[יה]/i.test(x);}
